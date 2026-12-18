# Folders: Technical Design

| | |
|---|---|
| **Status** | Agreed |
| **Last updated** | 2026-12-18 |
| **Product design** | [folders-product-design.md](folders-product-design.md) |

This document covers how the Folders feature is built in our Redash fork. For the behaviour and the reasons behind it, read the product design first.

## 1. Approach

- **Copy the `DataSource` / `DataSourceGroup` pattern.** `Folder` + `FolderGroup` mirror `DataSource` + `DataSourceGroup`. Group-side endpoints mirror `/api/groups/<id>/data_sources`, and the Group page tab mirrors `GroupDataSources.jsx`.
- **Store the hierarchy as a materialized path of ids** (`/3/17/42/`) instead of a `parent_id` column. Subtree, ancestor and move operations become prefix operations on a string, so they need no recursive queries.
- **Link to folders the way dashboards are linked:** `<id>-<slug>`. Only the id is used for lookup.
- **Put items in folders through link tables** (`dashboard_folders`, `query_folders`), so one query or dashboard can be in any number of folders.
- **Treat folders as an extra filter.** Existing data-source checks stay as they are. Folder visibility is added on top: an item is visible when **any one** of its folders is, and items in no folder skip the check entirely.
- **Two ways to load one item** (section 4.6): the existing `GET` becomes admin-only, and a new `POST` takes the folder the user came from, so a click-through only needs one link-row lookup.
- **Separate page URLs by role:** admins keep `/dashboards/<id>-<slug>` and `/queries/<id>`. Everyone else uses `/share-dashboard/<id>-<slug>` and `/share-query/<id>`. No URL contains a folder id.
- **Use Redash's group permissions for "only admins write".** Admins manage permissions from a new UI, new groups start read-only, and admin implies every permission (section 6).
- **Keep existing content unchanged.** Existing queries and dashboards start in no folder, so behaviour doesn't change until folders are used.

## 2. Data model

### 2.1 Tables

**`folders`**

| Column | Type | Notes |
|---|---|---|
| `id` | serial, PK | |
| `org_id` | FK → `organizations.id` | |
| `name` | varchar(255) | |
| `path` | varchar(1024) | Ancestor ids **plus the folder's own id**, with `/` at both ends: `/3/17/42/`. A top-level folder is `/<id>/`. |
| `user_id` | FK → `users.id` | Creator, always an admin |
| `created_at`, `updated_at` | timestamptz | From `TimestampMixin` |

Index: `folders_org_id_path` on `(org_id, path text_pattern_ops)`, so `LIKE 'prefix%'` can use the index.

**`folder_groups`**

| Column | Type | Notes |
|---|---|---|
| `id` | serial, PK | Kept for consistency with `data_source_groups` |
| `folder_id` | FK → `folders.id` | |
| `group_id` | FK → `groups.id` | |

Unique constraint on `(folder_id, group_id)`. There's no `view_only` column, because folder access is view-only by definition.

**`dashboard_folders`** and **`query_folders`** (link tables, same shape)

| Column | Type | Notes |
|---|---|---|
| `id` | serial, PK | Kept for consistency with `folder_groups` |
| `dashboard_id` / `query_id` | FK → `dashboards.id` / `queries.id` | |
| `folder_id` | FK → `folders.id` | |
| `created_at` | timestamptz | When the item was added to the folder |

- Unique constraint on `(dashboard_id, folder_id)` / `(query_id, folder_id)`. Its index also serves the click-through check (4.6), which looks up exactly this pair.
- Index on `folder_id`, for listing a folder's items.
- No rows for an item = not in any folder. `queries` and `dashboards` get no new columns.

### 2.2 Models (`redash/models/__init__.py`, next to `DataSourceGroup`)

```python
@generic_repr("id", "org_id", "name", "path")
class Folder(TimestampMixin, BelongsToOrgMixin, db.Model):
    id = primary_key("Folder")
    org_id = Column(key_type("Organization"), db.ForeignKey("organizations.id"))
    org = db.relationship(Organization, backref="folders")
    name = Column(db.String(255))
    path = Column(db.String(1024))
    user_id = Column(key_type("User"), db.ForeignKey("users.id"))
    user = db.relationship(User)
    folder_groups = db.relationship("FolderGroup", back_populates="folder", cascade="all")

    __tablename__ = "folders"
    __table_args__ = (
        db.Index("folders_org_id_path", "org_id", "path", postgresql_ops={"path": "text_pattern_ops"}),
    )


@generic_repr("id", "folder_id", "group_id")
class FolderGroup(db.Model):
    id = primary_key("FolderGroup")
    folder_id = Column(key_type("Folder"), db.ForeignKey("folders.id"))
    folder = db.relationship(Folder, back_populates="folder_groups")
    group_id = Column(key_type("Group"), db.ForeignKey("groups.id"))
    group = db.relationship(Group, back_populates="folders")

    __tablename__ = "folder_groups"
    __table_args__ = (db.UniqueConstraint("folder_id", "group_id"),)
```

```python
@generic_repr("id", "dashboard_id", "folder_id")
class DashboardFolder(db.Model):
    id = primary_key("DashboardFolder")
    dashboard_id = Column(key_type("Dashboard"), db.ForeignKey("dashboards.id"))
    dashboard = db.relationship(Dashboard, back_populates="dashboard_folders")
    folder_id = Column(key_type("Folder"), db.ForeignKey("folders.id"), index=True)
    folder = db.relationship(Folder, back_populates="dashboard_folders")
    created_at = Column(db.DateTime(True), default=db.func.now())

    __tablename__ = "dashboard_folders"
    __table_args__ = (db.UniqueConstraint("dashboard_id", "folder_id"),)
```

`QueryFolder` is the same with `query_id` / `queries.id`.

Changes to existing models:
- `Dashboard`: `folder_links = db.relationship("DashboardFolder", back_populates="dashboard", cascade="all, delete-orphan")`. `Query`: the same with `QueryFolder`, whose item relationship is called `query_rel` (as on `Visualization`), because `query` clashes with `Model.query`.
- `InFoldersMixin`, shared by `Query` and `Dashboard`: `folders` and `folder_ids` (in the order the item was added, one query), `set_folders(folders)` (keeps existing links, adds and removes the rest) and `is_open_to(group_ids, folder_id=None)` (the item rule, 4.4).
- `Folder`: `query_links` / `dashboard_links` relationships with `cascade="all"`, so deleting a folder removes its link rows.
- `Group` (`redash/models/users.py`): `folders = db.relationship("FolderGroup", back_populates="group", cascade="all")`, the same as `data_sources`.
- `Query.fork` / `Dashboard.fork`: after creating the copy, add one link row per folder of the original, so the copy is in all the same folders.

### 2.3 `Folder` methods

| Method | Purpose |
|---|---|
| `ancestor_ids` (property) | Parses `path`, e.g. `/3/17/42/` → `[3, 17]` |
| `parent_id` (property) | Last ancestor id, or `None` |
| `slug` (property) | `utils.slugify(name)`, used in URLs |
| `children()` | Direct sub-folders: `path ~ '^<self.path>[0-9]+/$'` |
| `descendants()` | `path LIKE self.path || '%' AND id != self.id` |
| `is_empty()` | No descendants, and no **non-archived** queries or dashboards linked to it |
| `move_to(new_parent)` | Rewrites the subtree path (see 3.2). Raises if `new_parent` is self or a descendant. |
| `add_group(group)` / `remove_group(group)` | Same shape as `DataSource.add_group` / `remove_group` |
| `groups` (property) | **Effective** groups, as `{group_id: True}` (see 4.2) |
| `visible_ids(group_ids)` (classmethod) | Ids of folders visible to these groups, or `None` for admins (see 4.3) |
| `visibility_filter(model, group_ids, user_id)` (classmethod) | List filter for queries or dashboards (see 4.1) |
| `any_open_to(folders, group_ids)` (classmethod) | True when at least one of these folders is open to the groups (see 4.4) |
| `contains_item(model, item_id, folder_id)` (classmethod) | One indexed lookup: is this item directly in this folder (see 4.6) |
| `in_folder_filter(model, folder_id)` (classmethod) | List filter for `?folder=` (see 5.5) |
| `folder_ids_by_item(model, item_ids, group_ids)` (classmethod) | Each item's visible folder ids, for a whole list in one query (see 5.3) |
| `all(org)` (classmethod) | All folders in the org, ordered by `path` |
| `to_dict(with_groups=False)` | Serializer (see 5.3) |

## 3. Path operations

### 3.1 Create

The path contains the folder's own id, which only exists after insert. So, in one transaction:

1. `folder = Folder(org=..., name=..., user=..., path="")`, `db.session.add(folder)`, `db.session.flush()` to get `folder.id`.
2. `folder.path = (parent.path if parent else "/") + f"{folder.id}/"`
3. Commit.

### 3.2 Move

You can't move a folder into itself or into one of its descendants: check `new_parent.path.startswith(folder.path)` and return 400. Then run a single update over the subtree:

```sql
UPDATE folders
SET path = :new_prefix || substr(path, length(:old_prefix) + 1)
WHERE org_id = :org_id AND path LIKE :old_prefix || '%'
```

`old_prefix` is `folder.path`, and `new_prefix` is `(new_parent.path or "/") + f"{folder.id}/"`. Link rows reference folder ids, so they aren't touched.

### 3.3 Rename

This only updates `name`. Neither `path` nor URLs change.

### 3.4 Delete

1. If `not folder.is_empty()`, return 400 with the message "Folder is not empty".
2. Delete the folder. Its `folder_groups` rows and its link rows, which can only point at archived items, are removed by the cascade. The archived items keep their other folders.

### 3.5 Duplicate sibling names

Without a `parent_id` column, a database constraint can't enforce this, so the handler checks it before create, rename and move: `lower(name)` must not already exist among the target parent's `children()`. If it does, the handler returns 400.

## 4. Access control

### 4.1 Rules

For a non-admin user U and an item I (a query or dashboard):

```
visible(I, U) =
    I has no folder links                                  -- no folder: unchanged
    OR I.user_id == U.id                                   -- creator always sees own
    OR any folder linked to I is in visible_ids(U.groups)  -- any one folder is enough
  AND <existing data-source rule, unchanged>
```

Admins skip the folder check: `visible_ids` returns `None` when any of the user's groups has the `admin` permission, and the filter then becomes `true()`, so call sites don't need a separate `is_admin` argument.

`Folder.visibility_filter` builds this for lists, for example for dashboards:

```sql
NOT EXISTS (SELECT 1 FROM dashboard_folders df WHERE df.dashboard_id = dashboards.id)
OR dashboards.user_id = :user_id
OR EXISTS (SELECT 1 FROM dashboard_folders df
           WHERE df.dashboard_id = dashboards.id AND df.folder_id IN :visible_ids)
```

### 4.2 Effective groups (inheritance)

A folder's effective groups are its own `folder_groups` if it has any. Otherwise they're the groups of the **nearest ancestor** that has some. If no folder in the chain has groups, the set is empty, so only admins can see the folder.

`Folder.groups` returns `{group_id: True for each effective group}`, the same shape as `DataSource.groups`. That means `require_access(folder, user, view_only)` from `redash/permissions.py` works unchanged.

### 4.3 `Folder.visible_ids(group_ids)`

Returns the ids of folders these groups can open, or `None` for admins. It runs two queries, then works in memory:

1. `SELECT id, path FROM folders WHERE org_id = :org_id`
2. `SELECT folder_id, group_id FROM folder_groups WHERE folder_id IN (...)`
3. For each folder, walk its path from itself up to the top and take the groups of the first folder that has any (4.2). The folder is visible when those groups overlap `group_ids`.

We expect tens to low hundreds of folders per org, so this is cheap: about F × D steps for F folders of depth D. If it ever shows up in profiling, the result can be cached per request, or stored in a `folder_effective_groups` table kept up to date on every folder or group change. We don't add that table now.

### 4.4 Where the folder check goes

| Place | Change |
|---|---|
| `Query.all_queries` | Add the folder filter. `search`, `search_by_user`, `favorites`, `all_tags`, `by_user` and `QueryListResource` / `MyQueriesResource` all go through it. |
| `Query.recent` | Add the same filter. It builds its own query instead of using `all_queries`. |
| `Dashboard.all` | Add the folder filter (keeping today's data-source-or-owner condition). `search`, `favorites`, `all_tags`, `by_user` all go through it. |
| `QueryResource.get` (`redash/handlers/queries.py`) | Admin-only (4.6). API-key callers are still let through, for embeds. |
| `DashboardResource.get` (`redash/handlers/dashboards.py`) | Admin-only (4.6). |
| New `POST` view endpoints for one query or dashboard | The checks in 4.6. |

**Full check for one item** (`require_folder_access(item, user, folder_id=None)` in `redash/permissions.py`, which calls `item.is_open_to(...)`):
- Allowed straight away for admins, API-key users, the item's creator, and items with no folder links.
- Otherwise: load the item's folders (one query on the link table joined to `folders`), and the `folder_groups` rows for those folders and their ancestors (one query, ancestor ids taken from the paths). For each linked folder, walk up to the nearest folder with groups. Stop at the first one whose groups overlap `user.group_ids`.
- Cost: two small queries plus about F × D steps, for an item in F folders of depth D. An item in 50 folders of depth 5 is about 250 steps in memory.
- Not allowed → 403.

**Deliberately unchanged:**
- `Query.groups` keeps returning data-source groups. This is what the widget serializer (`redash/serializers/__init__.py:218`) and the results endpoints (`redash/handlers/query_results.py`) use. Leaving it alone means **charts on a visible dashboard keep working even when their query is in a folder the viewer can't open** (product decision). The trade-off: a user who knows a query id and has data-source access could still call `/api/queries/<id>/results` directly. We accept this.
- Public dashboards (`/api/dashboards/public/<token>`), embeds and API-key access.
- Alert visibility (`Alert.all`). Alert *creation* becomes permission-gated; see section 6.

### 4.6 Loading one query or dashboard

There are two endpoints for each:

| Endpoint | Who | Checks |
|---|---|---|
| `GET /api/dashboards/<id>`, `GET /api/queries/<id>` (existing) | Admins, plus API-key callers for queries | `@require_admin` (with the API-key exception for queries). No folder check. |
| `POST /api/dashboards/<id>/view`, `POST /api/queries/<id>/view` (new), body `{"folder_id": 17}` or `{}` | Users with `list_dashboards` / `view_query` | See below |

The `POST` handler:

```python
@require_permission("list_dashboards")
def post(self, dashboard_id):
    dashboard = get_object_or_404(models.Dashboard.get_by_id_and_org, dashboard_id, self.current_org)
    require_folder_access(dashboard, self.current_user, opened_from_folder_id())
    return view_dashboard(self, dashboard)  # same response and "view" event as the GET
```

`require_folder_access` does, in order:
1. Admin, API-key user or the item's creator: allowed, no checks.
2. Folder sent and `Folder.contains_item(...)` finds the `(dashboard, folder)` row: allowed.
3. Otherwise the full check (4.4).

`opened_from_folder_id()` (`redash/handlers/base.py`) reads `folder_id` from the body and ignores anything that isn't a number.

- **Click-through:** `Folder.contains_item` is one lookup on the `(dashboard_id, folder_id)` unique index. It doesn't check the user's access to `folder_id` again: the user reached the item from that folder, which they could open, and the platform is internal, so the client is trusted to send the folder it came from.
- **Folder sent but the row doesn't exist** (the item was removed from that folder, or the context is out of date): falls back to the full check, so the user isn't blocked wrongly.
- **No folder sent:** pasted link, bookmark, reload or new tab. Full check.
- **Queries:** the same, plus the existing data-source `require_access(query, user, view_only)`, which always runs.
- **Trade-off:** if an admin removes a group from a folder, a member with that folder still in context keeps passing the click-through check until they reload. This is accepted.

### 4.7 Charts that use other queries

Multi-query and preprocessor charts (`useReferencedQueries.js`) fetch `GET /api/queries/<id>` from the viewer's browser to read the referenced visualization's `preProcessorCode`. That `GET` is admin-only now, so for non-admins these charts would show "No access to this query".

Fix: `serialize_visualization` adds `referenced_pre_processors` (`{visualization_id: options.preProcessorCode}`) to every visualization that references others, and the hook reads the code from there instead of calling `GET /api/queries/<id>`. Because it's on the visualization, it covers dashboard widgets, widget downloads and the query page alike. It's a top-level key, not part of `options`, so it's never saved back. This keeps the rule that charts on a dashboard the user can open keep working (4.4). The `results.json` call is unchanged. While an admin edits a chart, references that aren't saved yet aren't in the map, so the hook falls back to the `GET`; `ReferencedQueriesEditor.jsx` keeps using the `GET` too (admin-only screens).
### 4.5 When permission changes take effect

Changes take effect on the user's **next request**:

- Flask-Login's `load_user` (`redash/authentication/__init__.py`) reloads the `User` row, including `group_ids`, from the database on every request.
- `User.permissions` is read from `groups` on every call, with no cache.
- `Folder.visible_ids` / `Folder.groups` read `folders` and `folder_groups` on every request.

So when an admin changes a folder's groups, a user's groups, or an item's folders, the user sees the change as soon as the browser makes its next API call: a page refresh, opening an item, searching or refreshing a chart. The user doesn't need to log in again. A page that's already rendered isn't pushed an update, so it shows stale data until the next request. That's the same as every other permission in Redash. Don't add caching to `visible_ids` without considering this.

## 5. API

All handlers go in a new `redash/handlers/folders.py`, built on `BaseResource` and registered in `redash/handlers/api.py` with `api.add_org_resource`. Each write calls `models.db.session.commit()` then `self.record_event(...)`, with `object_type: "folder"`.

### 5.1 Folder endpoints

| Method & path | Who | Body | Result |
|---|---|---|---|
| `GET /api/folders` | any logged-in user | | Flat list of folders **visible to the caller** (see 5.4) |
| `POST /api/folders` | admin | `{name, parent_id?}` | Created folder |
| `GET /api/folders/<id>` | user who can see it | | Folder, with `ancestors` |
| `POST /api/folders/<id>` | admin | `{name?}` and/or `{parent_id?}` (`null` = top level) | Updated folder (rename / move) |
| `DELETE /api/folders/<id>` | admin | | 200, or 400 if not empty |
| `POST /api/folders/<id>/items` | admin | `{query_ids: [], dashboard_ids: []}` | Adds the items to this folder. Items already in it are skipped; their other folders are kept. |
| `DELETE /api/folders/<id>/items` | admin | `{query_ids: [], dashboard_ids: []}` | Removes the items from this folder only |
| `POST /api/queries/<id>/folders`, `POST /api/dashboards/<id>/folders` | admin | `{folder_ids: [...]}` | Replaces the item's folders with this list (Manage Folders dialog). `[]` = no folder. |

Folder membership has its own endpoints instead of going through `POST /api/queries/<id>` / `POST /api/dashboards/<id>`, which ignore folders. The reasons:
- one admin check, and one event per change, in one place
- bulk adds for the Folders page "Add" dialog
- no clash with the optimistic version checks on queries and dashboards (`version_id_col`), which a membership change would otherwise bump or trip on

### 5.2 Group-side endpoints (copy `GroupDataSourceListResource` / `GroupDataSourceResource`)

| Method & path | Who | Body |
|---|---|---|
| `GET /api/groups/<group_id>/folders` | admin | |
| `POST /api/groups/<group_id>/folders` | admin | `{folder_id}` |
| `DELETE /api/groups/<group_id>/folders/<folder_id>` | admin | |

### 5.3 Serialization

`Folder.to_dict()`:

```json
{
  "id": 42,
  "name": "Salaries",
  "slug": "salaries",
  "path": "/3/42/",
  "parent_id": 3,
  "display_parent_id": 3,
  "ancestors": [{"id": 3, "name": "Finance", "slug": "finance"}],
  "groups": [{"id": 5, "name": "HR"}],
  "created_at": "...",
  "updated_at": "..."
}
```

- `groups` is only included for admins.
- `ancestors` only includes folders the caller can see, which keeps hidden parent names out of breadcrumbs.

Queries and dashboards: add `folder_ids` (a list) to `QuerySerializer` and `serialize_dashboard` in `redash/serializers/`. It only lists folders the caller can open, so names of hidden folders don't leak.

### 5.4 `GET /api/folders` for the tree

The endpoint returns visible folders only. Each one has a `display_parent_id`: the id of its **nearest visible ancestor**, or `null`. The client builds the tree from `display_parent_id`. This is how a sub-folder whose parent is hidden ends up at the top level (product decision), and it also covers deeper hidden chains.

### 5.5 Folder filter on lists

`QueryListResource.get` and `DashboardListResource.get` accept an optional `folder` query param (folder id). They return items with a link row for that folder (an `EXISTS` on the link table), **direct** items only, not sub-folders (`filter_by_folder` in `redash/handlers/base.py`, next to `filter_by_tags`). Items in folders the caller can't open are already excluded by `Query.all_queries` / `Dashboard.all`, so a hidden folder just shows an empty list. Other params (search, tags, paging, ordering) work as they do today.

## 6. Group permissions and read-only users

Only admins write anything, and every other group is read-only by default. We enforce this with Redash's existing group permissions (`groups.permissions`, `require_permission`), not by hard-coding admin checks. The difference is that admins can now manage permissions from the UI.

### 6.1 What's missing today

| Gap | Where |
|---|---|
| A group's permissions can only be changed from the CLI (`manage.py groups change_permissions`). | `redash/cli/groups.py` |
| New groups get `Group.DEFAULT_PERMISSIONS`, which include `create_*` / `edit_*`. | `redash/models/users.py:247` |
| The `admin` group only has `["admin", "super_admin"]`. Admins get `create_query` etc. only because they're also in `default`. | `Group.ADMIN_PERMISSIONS` |
| `GroupResource.post` refuses to change built-in groups (`default`, `admin`) and only updates `name`. | `redash/handlers/groups.py:34` |
| `view_source` is only checked in the client. The API always returns the SQL. | `serialize_query` (`redash/serializers/__init__.py:114`), `QueryResult.to_dict` (`redash/models/__init__.py:333`) |
| Archiving a query (`QueryResource.delete`) and creating or removing a dashboard's public link (`DashboardShareResource`) only check owner or admin, with no permission check. | `redash/handlers/queries.py:406`, `redash/handlers/dashboards.py:~300` |
| Creating alerts and snippets has no permission check. | `AlertListResource.post`, `QuerySnippetListResource.post` |

### 6.2 Changes

**Model (`redash/models/users.py`)**
- `Group.ALL_PERMISSIONS`: the ordered list of regular (non-admin) permissions shown as checkboxes: `view_query, view_source, execute_query, create_query, edit_query, schedule_query, list_dashboards, create_dashboard, edit_dashboard, list_alerts, create_alert, create_snippet, list_users, list_data_sources`.
- `Group.DEFAULT_PERMISSIONS` = `ALL_PERMISSIONS`: the upstream list plus `create_alert` and `create_snippet`. The create dialog ticks all of them in advance (product decision). The CLI and API use the same list when no `permissions` are sent.
- `Group.READ_ONLY_PERMISSIONS = ["view_query", "execute_query", "list_dashboards"]`, which the data migration applies to `default` and other non-admin groups (6.3).
- Labels and explanations for the checkboxes live in the client (`client/app/components/groups/groupPermissions.js`, same order as `ALL_PERMISSIONS`), with the wording from product design 9.1.
- `User.permissions`: when the list includes `admin`, every permission in `Group.ALL_PERMISSIONS` is added. `super_admin` stays separate. Admins never depend on the `default` group's permissions, can't be locked out, and get future permissions automatically. The session API sends this same list to the browser, so `currentUser.hasPermission` follows the rule with no client change.

**API (`redash/handlers/groups.py`)**
- `GroupListResource.post` accepts an optional `permissions` list. If none is sent, it uses `DEFAULT_PERMISSIONS`.
- `GroupResource.post` accepts `name` and/or `permissions`:
  - Renaming built-in groups stays blocked.
  - Changing `permissions` is allowed for `default` and for regular groups. Permissions only count as changed when the sent list differs from the stored one, because the rename screen (`GroupName.jsx`) sends the whole group.
  - Changing `permissions` on any group holding `admin` returns 400.
  - Every value must be in `Group.ALL_PERMISSIONS`. Anything else, including `admin` and `super_admin`, returns 400.
  - Records the event `{"action": "change_permissions", "object_type": "group", ...}`.
- Saved permissions are kept in `ALL_PERMISSIONS` order.

**Closing the gaps**

| Endpoint | Add |
|---|---|
| `QueryResource.delete` (archive) | `@require_permission("edit_query")` |
| `DashboardShareResource.post` / `.delete` | `@require_permission("edit_dashboard")` |
| `AlertListResource.post` | `@require_permission("create_alert")` (edit and delete stay owner-or-admin) |
| `QuerySnippetListResource.post` | `@require_permission("create_snippet")` (edit and delete stay owner-or-admin) |
| `QueryResource.post` | If the body changes `schedule`, require `schedule_query`. Today this is only checked in the client (`useQueryFlags.js`). |
| Client "New Alert" entry points (`DesktopNavbar.jsx`, `AlertsList.jsx`) | Check `create_alert` instead of `list_alerts` |
| Client "New Alert" / "New Snippet" policy (`services/policy/DefaultPolicy.js`: `canCreateAlert`, `isCreateQuerySnippetEnabled`) | Check `create_alert` / `create_snippet` instead of always allowing |

**Hiding SQL (`view_source`)**

Without `view_source`, the SQL (`query` / `query_text`) is left out of:
- `serialize_query` / `QuerySerializer`, which covers query pages, lists and search
- query results from the `/api/query_results/...` and `/api/queries/<id>/results` endpoints (the `query` field of `QueryResult.to_dict`)
- dashboard widget serialization (`serialize_widget` → visualization → query)

The `query` key is **left out**, not set to an empty string. The client's `parseQuery` then falls back to the saved `options.parameters`, so parameters keep working. Queries still run on the server, so Refresh and parameters keep working. `useQueryFlags.canExecute` treats a missing `query` key as runnable, because Refresh runs the saved query by id. The check lives in `can_view_query_text()` (`redash/permissions.py`). API-key users and code running outside a request are unaffected.

**API keys (admin only)**

`can_view_api_keys()` (`redash/permissions.py`) is true only for admins, and also for code running outside a request:
- **Users' keys:** `redash/handlers/users.py` uses it for `with_api_key` in every user response. `POST /api/users/<id>/regenerate_api_key` returns 403 for non-admins, including for their own key.
- **Queries' keys:** `serialize_query` adds `api_key` only when it's true.
- **Client:** `EditableUserProfile.jsx` shows `ApiKeyForm` to admins only, and the query page's "Show API Key" item is admin-only.
- **API-key logins:** keys still authenticate, with the owner's own permissions.

**Refresh for read-only users**

`execute_query` lets them refresh. As today, running a saved query with a group that has **view-only** data source access only works when the query's parameters are safe (`query.parameterized.is_safe`, `redash/handlers/query_results.py:272`). Queries with free-text parameters need full data source access. This is unchanged Redash behaviour, and is noted here for admins setting up data source access.

### 6.3 Data migration

Part of the same Alembic migration (section 7):
- Set `permissions` on every group that doesn't hold `admin` to `READ_ONLY_PERMISSIONS`. Today every user is an admin, so nobody loses access.
- The admin group isn't changed: admin's implied permissions come from code (6.2).
- `downgrade()` restores the upstream default permission list on those groups.

## 7. Migration

Two Alembic files in `migrations/versions/`, generated with the repo's usual migration command:

1. **`1680b055e35b_add_folders.py`** (exists, already applied on dev): creates `folders` and `folder_groups`, adds a `folder_id` column to `queries` and `dashboards`, and applies the group permission update from 6.3.
2. **New migration**, `down_revision = "1680b055e35b"`:
   - `upgrade()`: create `dashboard_folders` and `query_folders` with their unique constraints and `folder_id` indexes. Copy every non-null `folder_id` into them (`INSERT INTO dashboard_folders (dashboard_id, folder_id, created_at) SELECT id, folder_id, now() FROM dashboards WHERE folder_id IS NOT NULL`, and the same for queries). Then drop the `folder_id` columns and their indexes.
   - `downgrade()`: add the columns back, copy one folder per item back (the lowest `folder_id`, since a column holds only one), then drop the link tables.

Alembic runs them in order, so the same files work on both databases:
- **Dev** is already at `1680b055e35b`, so only the new migration runs, and it copies the items already in folders.
- **Prod** runs both. The first creates the tables and an empty `folder_id` column, and the second finds nothing to copy and drops the column.

Existing content isn't changed: on prod no query or dashboard starts in a folder.

## 8. Frontend (`client/app`)

| Piece | Location | Based on |
|---|---|---|
| Folder API service plus `urlForFolder({id, slug})` (`folders/<id>-<slug>`), `folderPath`, `getChildFolders`, `buildFolderTree` | `services/folder.js` | `services/query-snippet.js`, `urlForDashboard` in `services/dashboard.js` |
| **Current folder context**: the id of the folder the user last opened on the Folders page. `FoldersPage` sets it; dashboard and query pages read it. Only kept in memory, so a reload or new tab starts empty | `components/folders/CurrentFolderContext.jsx`, provider in `components/ApplicationArea/index.jsx` | existing React contexts in `client/app` |
| **Share routes for non-admins**: `Dashboards.Shared` `/share-dashboard/:dashboardId([^-]+)(-.*)?` and `Queries.Shared` `/share-query/:queryId`, rendering the same view pages with `isShared`. `urlForDashboard`, `urlForQuery` and `Query.getUrl` return the share form for non-admins (the query editor URL `/queries/<id>/source` has no share form). The Folders navbar item is active on these routes. No cross-role redirects: a non-admin on `/dashboards/...` or `/queries/...` gets the admin-only `GET`, so sees the normal "no access" page. Admins can open share URLs, because the `POST` lets admins through. Server-generated links (alert emails, Slack and webhook messages) keep the admin form | `pages/dashboards/DashboardPage.jsx`, `pages/queries/QueryView.jsx`, `services/dashboard.js`, `services/query.js` | existing `/dashboards/:dashboardId([^-]+)(-.*)?` route |
| **Loading one item**: admin routes call `Dashboard.get` / `Query.get` (the `GET`), share routes call `Dashboard.view` / `Query.view` (the `POST .../view` with `{folder_id}` from context, 4.6). Other `GET` callers (Add Widget, Edit Parameter, Add to Dashboard, embeds) are unchanged | `pages/dashboards/DashboardPage.jsx`, `pages/queries/components/wrapQueryPage.jsx`, `services/dashboard.js`, `services/query.js` | existing service methods |
| Multi-query charts read `referenced_pre_processors` from the visualization instead of calling `GET /api/queries/<id>` (4.7) | `components/visualizations/useReferencedQueries.js`, `VisualizationRenderer.jsx`, `VisualizationWidget.jsx`, `QueryControlDropdown.jsx` | |
| Folders page, routes `Folders.List` (`/folders`) and `Folders.View` (`/folders/:folderId([^-]+)(-.*)?`). Top level lists folders only; inside a folder it loads sub-folders from `GET /api/folders` plus `GET /api/dashboards?folder=` and `GET /api/queries?folder=` (`page_size` 250, `order=name`). Icon/list toggle stored with `lib/localOptions` (`folders.viewMode`), client-side name search, admin "New Folder" and "Add" (Dashboards… / Queries…) | `pages/folders/FoldersPage.jsx`, `FoldersPage.less` | `/dashboards/:dashboardId([^-]+)(-.*)?` route, `PageHeader`, `BigMessage` |
| Icon grid and list (antd `Table`) views, entry icons, admin "⋯" menu per entry (folder: new sub-folder, rename, move, delete; item: manage folders, remove from this folder) | `pages/folders/components/` (`FolderGrid`, `FolderTable`, `FolderEntryIcon`, `FolderEntryActions`) | `components/cards-list/CardsList.less` styling |
| "Folders" navbar item, first in the list, for admins and users with `list_dashboards` or `view_query`; active on `Folders.*` routes. Dashboards and Queries items are admin-only. For non-admins, `renderForAdminsOrFolders` (in `pages/folders/FoldersPage.jsx`) makes the `Home` and Dashboards/Queries list routes render the top-level Folders page and switch the URL to `/folders` with `navigateTo("folders", true)`, which replaces the URL without re-resolving the route | `components/ApplicationArea/ApplicationLayout/DesktopNavbar.jsx`, `MobileNavbar.jsx` | existing Dashboards / Queries items |
| **Every folder choice uses a folder tree**, with folder icons, sub-folder counts, Expand all / Collapse all, and search as a flat list with full paths. Two dialogs share the styles: | | |
| — one folder: moving a folder ("Top level" option, "Current" tag, highlighted selection, From → To line) | `components/folders/SelectFolderDialog.jsx`, `SelectFolderDialog.less` | `wrapDialog` from `@/components/DialogWrapper`, antd `Tree` |
| — several folders: a tick box per folder (`checkStrictly`, so a folder and its sub-folders are ticked separately; clicking the name ticks too), chosen folders listed by full path with a remove button, Save disabled until something changes. `lockedFolderIds` are shown ticked and greyed out. Used by Manage Folders (an item's folders) and by the group page's Add Folders (folders the group already has are locked) | `components/folders/SelectFoldersDialog.jsx`, `SelectFoldersDialog.less` | antd `Tree` `checkable` |
| Folder actions (create, rename, move, delete, manage an item's folders, add items to a folder, remove items from a folder, "Add" search dialog for queries and dashboards) | `components/folders/folderActions.jsx` | `SelectItemsDialog`, as used by `GroupDataSources.jsx` |
| Loads the folders the user can open (`null` until loaded) | `components/folders/useFolders.js` | |
| Create / rename folder dialog | `components/folders/EditFolderDialog.jsx` | `components/groups/CreateGroupDialog.jsx` |
| Folder breadcrumb (`Folders › … › folder`) for the Folders page | `components/folders/FolderBreadcrumb.jsx` | |
| Folder path above a dashboard or query title: the context folder when the item is in it, otherwise the item's first folder from `folder_ids` plus "+N more". Fetches `GET /api/folders/<id>` and renders nothing on 403 or when there's no folder | `components/folders/ItemFolderBreadcrumb.jsx`, used in `DashboardHeader.jsx` and `QueryPageHeader.jsx` | |
| Row "Folders" action (admin) on the Queries and Dashboards lists, opening Manage Folders. These pages have no folder tree or folder routes. | `pages/queries-list/QueriesList.jsx`, `pages/dashboards/DashboardList.jsx` | existing `Columns.custom` |
| "Manage Folders" menu item (admin) | query page header menu, dashboard header menu | existing more-menu items |
| Group page "Folders" tab, route `/groups/:groupId/folders`, with "Add Folders" (the several-folders tree dialog) in `components/groups/DetailsPageSidebar.jsx` | `pages/groups/GroupFolders.jsx` | `pages/groups/GroupDataSources.jsx` |
| Permission names, titles and explanations | `components/groups/groupPermissions.js` | |
| Create group dialog: name plus checkboxes with explanations, all `defaultGroupPermissions` (= all) ticked in advance | `components/groups/CreateGroupDialog.jsx` | existing dialog |
| Group page "Permissions" tab, route `/groups/:groupId/permissions`: one row per permission with a checkbox. Ticks are kept on the page and sent in one `POST /api/groups/<id>` when the admin clicks Save; "Discard Changes" restores the saved set. Admin group shown all-ticked and disabled, with no Save button. | `pages/groups/GroupPermissions.jsx`, menu entry in every group page's `sidebarMenu` | `pages/groups/GroupDataSources.jsx` |

All admin-only controls are hidden with `currentUser.isAdmin`. The server enforces admin access regardless. Follow the usual client rules: per-component antd imports, Prettier 120, and co-located `.less` files.

## 9. Tests

| File | Covers |
|---|---|
| `tests/factories.py` | `Factory.create_folder(name, parent, groups=[...])` |
| `tests/factories.py` (extend) | `folders=[...]` on `create_query` / `create_dashboard`, creating link rows |
| `tests/models/test_folders.py` (new) | Path on create; children and descendants; `move_to` subtree rewrite and moving to the top level; `is_empty` ignoring archived items; group inheritance and override; `visible_ids` (inherited, overridden, no groups, admin); items in several folders: visible when any one folder is, hidden when none is, in lists (`all_queries` / `Dashboard.all`, no duplicate rows) and in `is_open_to` (including the opened-from folder); the creator and admins still see them; fork copies every folder link; admin implies every permission except `super_admin` |
| `tests/handlers/test_folders.py` (new) | Folder CRUD and membership: admin-only (403 for others), duplicate sibling names and empty names (400), moving into own sub-folder (400), deleting a non-empty folder (400), delete removes archived items' link rows and keeps their other folders; adding an item already in the folder is skipped; removing from one folder keeps the others; replacing an item's folder list; tree `display_parent_id` when a parent is hidden; `?folder=` list filter; query updates can't change folders; group-side folder endpoints. |
| `tests/handlers/test_folders.py`, opening items | `GET` one item: 403 for non-admins, allowed for admins and (queries) API keys. `POST .../view`: admin always allowed; folder sent with a matching link row allowed; folder sent with no matching row falls back to the full check (allowed and denied cases); no folder sent runs the full check; creator allowed; queries still check data-source access; `referenced_pre_processors` in the dashboard response. Read-only users: no `query` text without `view_source`; archive needs `edit_query`; share needs `edit_dashboard`; creating alerts and snippets needs `create_alert` / `create_snippet`; changing a schedule needs `schedule_query` |
| `tests/handlers/test_groups.py` (extend) | Create with default and chosen permissions; editing `default` group permissions; 400 for unknown, `admin` or `super_admin` values; 400 when editing the admin group's permissions; renaming with an unchanged permissions list (including legacy values) still works; non-admins get 403 |
| `tests/test_cli.py` (update) | `groups list` output with the new default permission list |

## 10. Rollout

1. Deploy the backend, frontend and migration together, because the item `GET`s become admin-only and the non-admin pages need the new `POST`. No folders exist yet, and non-admin groups become read-only. Today every user is an admin, so nobody notices a change.
3. Admins create folders, assign groups, and adjust group permissions from the new Permissions tab if needed.

**Rollback:** the Alembic downgrade drops the new tables and restores the upstream group permission list. The only data lost is the folder structure itself.
