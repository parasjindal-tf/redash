# Folders: Technical Design

| | |
|---|---|
| **Status** | Agreed, not yet built |
| **Last updated** | 2026-12-16 |
| **Product design** | [folders-product-design.md](folders-product-design.md) |

This document covers how the Folders feature is built in our Redash fork. For the behaviour and the reasons behind it, read the product design first.

## 1. Approach

- **Copy the `DataSource` / `DataSourceGroup` pattern.** `Folder` + `FolderGroup` mirror `DataSource` + `DataSourceGroup`. Group-side endpoints mirror `/api/groups/<id>/data_sources`, and the Group page tab mirrors `GroupDataSources.jsx`.
- **Store the hierarchy as a materialized path of ids** (`/3/17/42/`) instead of a `parent_id` column. Subtree, ancestor and move operations become prefix operations on a string, so they need no recursive queries.
- **Link to folders the way dashboards are linked:** `<id>-<slug>`. Only the id is used for lookup.
- **Treat a folder as an extra filter.** Existing data-source checks stay as they are. Folder visibility is added on top, and rows with `folder_id IS NULL` skip it entirely.
- **Use Redash's group permissions for "only admins write".** Admins manage permissions from a new UI, new groups start read-only, and admin implies every permission (section 6).
- **Make every schema change additive.** Existing rows get `folder_id = NULL`, so behaviour doesn't change until folders are used.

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

**New columns on existing tables**

| Table | Column | Notes |
|---|---|---|
| `queries` | `folder_id` FK → `folders.id`, nullable, indexed | `NULL` = not in a folder |
| `dashboards` | `folder_id` FK → `folders.id`, nullable, indexed | `NULL` = not in a folder |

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

Changes to existing models:
- `Query` and `Dashboard`: `folder_id = Column(key_type("Folder"), db.ForeignKey("folders.id"), nullable=True, index=True)` and `folder = db.relationship(Folder)`.
- `Group` (`redash/models/users.py`): `folders = db.relationship("FolderGroup", back_populates="group", cascade="all")`, the same as `data_sources`.
- `Query.fork` / `Dashboard.fork`: add `"folder_id"` to `forked_list`, so a copy stays in the same folder.

### 2.3 `Folder` methods

| Method | Purpose |
|---|---|
| `ancestor_ids` (property) | Parses `path`, e.g. `/3/17/42/` → `[3, 17]` |
| `parent_id` (property) | Last ancestor id, or `None` |
| `slug` (property) | `utils.slugify(name)`, used in URLs |
| `children()` | Direct sub-folders: `path ~ '^<self.path>[0-9]+/$'` |
| `descendants()` | `path LIKE self.path || '%' AND id != self.id` |
| `is_empty()` | No descendants, and no **non-archived** queries or dashboards with this `folder_id` |
| `move_to(new_parent)` | Rewrites the subtree path (see 3.2). Raises if `new_parent` is self or a descendant. |
| `add_group(group)` / `remove_group(group)` | Same shape as `DataSource.add_group` / `remove_group` |
| `groups` (property) | **Effective** groups, as `{group_id: True}` (see 4.2) |
| `visible_ids(org, group_ids)` (classmethod) | Subquery of folder ids visible to these groups (see 4.3) |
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

`old_prefix` is `folder.path`, and `new_prefix` is `(new_parent.path or "/") + f"{folder.id}/"`. Queries and dashboards reference `folder_id`, so they aren't touched.

### 3.3 Rename

This only updates `name`. Neither `path` nor URLs change.

### 3.4 Delete

1. If `not folder.is_empty()`, return 400 with the message "Folder is not empty".
2. Set `folder_id = NULL` on archived queries and dashboards that still point at the folder.
3. Delete the folder. Its `folder_groups` rows are removed by the cascade.

### 3.5 Duplicate sibling names

Without a `parent_id` column, a database constraint can't enforce this, so the handler checks it before create, rename and move: `lower(name)` must not already exist among the target parent's `children()`. If it does, the handler returns 400.

## 4. Access control

### 4.1 Rules

For a non-admin user U and an item I (a query or dashboard):

```
visible(I, U) =
    I.folder_id IS NULL                      -- no folder: unchanged
    OR I.user_id == U.id                     -- creator always sees own
    OR I.folder_id IN visible_ids(U.groups)  -- folder grants access
  AND <existing data-source rule, unchanged>
```

Admins skip the folder check. `visible_ids` returns every folder in the org when any of the user's groups has the `admin` permission, so call sites don't need a separate `is_admin` argument.

### 4.2 Effective groups (inheritance)

A folder's effective groups are its own `folder_groups` if it has any. Otherwise they're the groups of the **nearest ancestor** that has some. If no folder in the chain has groups, the set is empty, so only admins can see the folder.

`Folder.groups` returns `{group_id: True for each effective group}`, the same shape as `DataSource.groups`. That means `require_access(folder, user, view_only)` from `redash/permissions.py` works unchanged.

### 4.3 `Folder.visible_ids(org, group_ids)`

Returns a subquery of folder ids that can be passed to `.in_(...)`. Logic, shown as SQL (it will be written with the SQLAlchemy query API):

```sql
WITH granted AS (SELECT DISTINCT folder_id FROM folder_groups),
nearest AS (                                  -- nearest ancestor-or-self that has groups
  SELECT DISTINCT ON (f.id) f.id AS folder_id, a.id AS source_id
  FROM folders f
  JOIN folders a ON f.path LIKE a.path || '%'
  WHERE f.org_id = :org_id AND a.id IN (SELECT folder_id FROM granted)
  ORDER BY f.id, length(a.path) DESC
)
SELECT n.folder_id
FROM nearest n
JOIN folder_groups fg ON fg.folder_id = n.source_id
WHERE fg.group_id IN :group_ids
```

We expect tens to low hundreds of folders per org, so this is cheap, and the `(org_id, path)` index covers the prefix join. If it ever shows up in profiling, the result can be cached per request.

### 4.4 Where the folder check goes

| Place | Change |
|---|---|
| `Query.all_queries` | Add the folder filter. `search`, `search_by_user`, `favorites`, `all_tags`, `by_user` and `QueryListResource` / `MyQueriesResource` all go through it. |
| `Query.recent` | Add the same filter. It builds its own query instead of using `all_queries`. |
| `Dashboard.all` | Add the folder filter (keeping today's data-source-or-owner condition). `search`, `favorites`, `all_tags`, `by_user` all go through it. |
| `QueryResource.get` (`redash/handlers/queries.py`) | After the existing `require_access(q, ...)`, add a folder check (skipped for the owner and admins). |
| `DashboardResource.get` (`redash/handlers/dashboards.py`) | Add a folder check (skipped for the owner and admins). Today there is no dashboard-level check here, only per-widget filtering. |

**Deliberately unchanged:**
- `Query.groups` keeps returning data-source groups. This is what the widget serializer (`redash/serializers/__init__.py:218`) and the results endpoints (`redash/handlers/query_results.py`) use. Leaving it alone means **charts on a visible dashboard keep working even when their query is in a folder the viewer can't open** (product decision). The trade-off: a user who knows a query id and has data-source access could still call `/api/queries/<id>/results` directly. We accept this for this version.
- Public dashboards (`/api/dashboards/public/<token>`), embeds and API-key access.
- Alert visibility (`Alert.all`). Alert *creation* becomes permission-gated; see section 6.

### 4.5 When permission changes take effect

Changes take effect on the user's **next request**:

- Flask-Login's `load_user` (`redash/authentication/__init__.py`) reloads the `User` row, including `group_ids`, from the database on every request.
- `User.permissions` is read from `groups` on every call, with no cache.
- `Folder.visible_ids` / `Folder.groups` read `folders` and `folder_groups` on every request.

So when an admin changes a folder's groups, a user's groups, or an item's folder, the user sees the change as soon as the browser makes its next API call: a page refresh, opening an item, searching or refreshing a chart. The user doesn't need to log in again. A page that's already rendered isn't pushed an update, so it shows stale data until the next request. That's the same as every other permission in Redash. Don't add caching to `visible_ids` without considering this.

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
| `POST /api/folders/items` | admin | `{folder_id, query_ids: [], dashboard_ids: []}` (`folder_id: null` = no folder) | Moves the items into the folder, or out of any folder |

Item moves have their own endpoint instead of going through `POST /api/queries/<id>` / `POST /api/dashboards/<id>`, which ignore `folder_id`. The reasons:
- one admin check, and one event per move, in one place
- bulk moves for the Folders page "Add" dialog
- no clash with the optimistic version checks on queries and dashboards (`version_id_col`), which a move would otherwise bump or trip on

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

Queries and dashboards: add `folder_id` to `QuerySerializer` and `serialize_dashboard` in `redash/serializers/`.

### 5.4 `GET /api/folders` for the tree

The endpoint returns visible folders only. Each one has a `display_parent_id`: the id of its **nearest visible ancestor**, or `null`. The client builds the tree from `display_parent_id`. This is how a sub-folder whose parent is hidden ends up at the top level (product decision), and it also covers deeper hidden chains.

### 5.5 Folder filter on lists

`QueryListResource.get` and `DashboardListResource.get` accept an optional `folder` query param (folder id). They filter on `folder_id == folder`, returning **direct** items only, not sub-folders (`filter_by_folder` in `redash/handlers/base.py`, next to `filter_by_tags`). Items in folders the caller can't open are already excluded by `Query.all_queries` / `Dashboard.all`, so a hidden folder just shows an empty list. Other params (search, tags, paging, ordering) work as they do today.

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

One Alembic file in `migrations/versions/`, generated with the repo's usual migration command, with `down_revision` set to the current head.

- `upgrade()`:
  1. Create `folders` with its index, then `folder_groups` with its unique constraint, then add `queries.folder_id` and `dashboards.folder_id` with their indexes and foreign keys.
  2. Apply the group permission update from 6.3.
- `downgrade()`: undo these in reverse order.

The schema part doesn't touch existing content: every existing row gets `folder_id = NULL`.

## 8. Frontend (`client/app`)

| Piece | Location | Based on |
|---|---|---|
| Folder API service plus `urlForFolder({id, slug})` (`folders/<id>-<slug>`), `folderPath`, `getChildFolders`, `buildFolderTree` | `services/folder.js` | `services/query-snippet.js`, `urlForDashboard` in `services/dashboard.js` |
| Folders page, routes `Folders.List` (`/folders`) and `Folders.View` (`/folders/:folderId([^-]+)(-.*)?`). Top level lists folders only; inside a folder it loads sub-folders from `GET /api/folders` plus `GET /api/dashboards?folder=` and `GET /api/queries?folder=` (`page_size` 250, `order=name`). Icon/list toggle stored with `lib/localOptions` (`folders.viewMode`), client-side name search, admin "New Folder" and "Add" (Dashboards… / Queries…) | `pages/folders/FoldersPage.jsx`, `FoldersPage.less` | `/dashboards/:dashboardId([^-]+)(-.*)?` route, `PageHeader`, `BigMessage` |
| Icon grid and list (antd `Table`) views, entry icons, admin "⋯" menu per entry (folder: new sub-folder, rename, move, delete; item: move to folder, remove from folder) | `pages/folders/components/` (`FolderGrid`, `FolderTable`, `FolderEntryIcon`, `FolderEntryActions`) | `components/cards-list/CardsList.less` styling |
| "Folders" navbar item, first in the list, for admins and users with `list_dashboards` or `view_query`; active on `Folders.*` routes. Dashboards and Queries items are admin-only. For non-admins, `renderForAdminsOrFolders` (in `pages/folders/FoldersPage.jsx`) makes the `Home` and Dashboards/Queries list routes render the top-level Folders page and switch the URL to `/folders` with `navigateTo("folders", true)`, which replaces the URL without re-resolving the route | `components/ApplicationArea/ApplicationLayout/DesktopNavbar.jsx`, `MobileNavbar.jsx` | existing Dashboards / Queries items |
| Folder picker dialog: "No folder" option, folder icons, "Current" tag, highlighted selection with a check mark, "Destination" path line, folder search (flat list with full paths), Move disabled until the destination changes | `components/folders/SelectFolderDialog.jsx`, `SelectFolderDialog.less` | `wrapDialog` from `@/components/DialogWrapper` |
| Folder actions (create, rename, move, delete, move items, remove items, "Add" search dialog) | `components/folders/folderActions.jsx` | `SelectItemsDialog`, as used by `GroupDataSources.jsx` |
| Loads the folders the user can open (`null` until loaded) | `components/folders/useFolders.js` | |
| Create / rename folder dialog | `components/folders/EditFolderDialog.jsx` | `components/groups/CreateGroupDialog.jsx` |
| Folder breadcrumb (`Folders › … › folder`) for the Folders page | `components/folders/FolderBreadcrumb.jsx` | |
| Folder path above a dashboard or query title; fetches `GET /api/folders/<id>` and renders nothing on 403 or when there's no folder | `components/folders/ItemFolderBreadcrumb.jsx`, used in `DashboardHeader.jsx` and `QueryPageHeader.jsx` | |
| Row "Move" action (admin) on the Queries and Dashboards lists. These pages have no folder tree or folder routes. | `pages/queries-list/QueriesList.jsx`, `pages/dashboards/DashboardList.jsx` | existing `Columns.custom` |
| "Move to Folder" menu item (admin) | query page header menu, dashboard header menu | existing more-menu items |
| Group page "Folders" tab, route `/groups/:groupId/folders`, with "Add Folders" in `components/groups/DetailsPageSidebar.jsx` | `pages/groups/GroupFolders.jsx` | `pages/groups/GroupDataSources.jsx` |
| Permission names, titles and explanations | `components/groups/groupPermissions.js` | |
| Create group dialog: name plus checkboxes with explanations, all `defaultGroupPermissions` (= all) ticked in advance | `components/groups/CreateGroupDialog.jsx` | existing dialog |
| Group page "Permissions" tab, route `/groups/:groupId/permissions`: one row per permission with a checkbox. Ticks are kept on the page and sent in one `POST /api/groups/<id>` when the admin clicks Save; "Discard Changes" restores the saved set. Admin group shown all-ticked and disabled, with no Save button. | `pages/groups/GroupPermissions.jsx`, menu entry in every group page's `sidebarMenu` | `pages/groups/GroupDataSources.jsx` |

All admin-only controls are hidden with `currentUser.isAdmin`. The server enforces admin access regardless. Follow the usual client rules: per-component antd imports, Prettier 120, and co-located `.less` files.

## 9. Tests

| File | Covers |
|---|---|
| `tests/factories.py` | `Factory.create_folder(name, parent, groups=[...])` |
| `tests/models/test_folders.py` (new) | Path on create; children and descendants; `move_to` subtree rewrite and moving to the top level; `is_empty` ignoring archived items; group inheritance and override; `visible_ids` (inherited, overridden, no groups, admin); queries and dashboards in hidden folders left out of `all_queries` / `Dashboard.all`, with the creator and admins still seeing them; fork keeps `folder_id`; admin implies every permission except `super_admin` |
| `tests/handlers/test_folders.py` (new) | Folder CRUD and item moves: admin-only (403 for others), duplicate sibling names and empty names (400), moving into own sub-folder (400), deleting a non-empty folder (400), delete clears archived `folder_id`; tree `display_parent_id` when a parent is hidden; `GET` on a query or dashboard in a hidden folder returns 403, creator allowed; a chart from a hidden folder still shows on a visible dashboard; `?folder=` list filter; query updates can't change `folder_id`; group-side folder endpoints. Read-only users: no `query` text without `view_source`; archive needs `edit_query`; share needs `edit_dashboard`; creating alerts and snippets needs `create_alert` / `create_snippet`; changing a schedule needs `schedule_query` |
| `tests/handlers/test_groups.py` (extend) | Create with default and chosen permissions; editing `default` group permissions; 400 for unknown, `admin` or `super_admin` values; 400 when editing the admin group's permissions; renaming with an unchanged permissions list (including legacy values) still works; non-admins get 403 |
| `tests/test_cli.py` (update) | `groups list` output with the new default permission list |

## 10. Rollout

1. Deploy the backend and migration. No folders exist yet, and non-admin groups become read-only. Today every user is an admin, so nobody notices a change.
2. Deploy the frontend.
3. Admins create folders, assign groups, and adjust group permissions from the new Permissions tab if needed.

**Rollback:** the Alembic downgrade drops the new tables and columns and restores the upstream group permission list. The only data lost is the folder structure itself.
