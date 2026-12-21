# Folders: Product Design

| | |
|---|---|
| **Status** | Agreed |
| **Last updated** | 2026-12-18 |
| **Technical design** | [folders-technical-design.md](folders-technical-design.md) |

## 1. Summary

Admins can organise queries and dashboards into folders. Folders can be nested to any depth, and the same query or dashboard can be in **several folders** at once. Each folder lists the user groups that can open it, so admins can decide which teams see which content.

The same release adds a screen for managing each group's **permissions** with checkboxes. The `default` group, which every user is in, becomes **read only**, so only admins create and change content unless an admin grants more.

## 2. Problem

Today a user sees a query, or a dashboard built from it, whenever their group has access to the query's **data source**. Everyone is in the `default` group, which normally has every data source, so in practice almost everyone sees almost everything. There's also no way to group related content: the Queries and Dashboards lists are flat and can only be filtered by tags.

We need to:

- organise content into a structure people can browse, for example `Finance › Reports › Monthly`
- limit who can see a piece of content by team, not only by data source

## 3. Goals and non-goals

**Goals**
- Nested folders that hold queries and dashboards together.
- Per-folder access for groups, set by admins.
- Admins can move existing content into folders from the places they already work.
- No change for content that isn't in a folder.
- Group permissions managed from the UI, not only the command line, with `default` set to read only.

**Non-goals for this version**
- Regular users creating or managing folders. Folders are always admin-only, whatever a group's permissions are.
- Different access levels per folder. Folder access only means "can view".
- Folder rules for alerts, public share links or API-key links.
- Folder ids in dashboard or query URLs. The folder a user came from is remembered by the app instead (Section 7.5).

## 4. Who does what

| Role | Can do |
|---|---|
| **Admin** (member of the `admin` group) | Everything: create, edit and delete queries, dashboards, folders, alerts and snippets. Choose which groups can open each folder. Move items between folders. Manage groups and their permissions. Admins see every folder. |
| **Regular user** (any other group) | Read only, through the `default` group. Browse the folders their groups can open, view dashboards and query results, and refresh them or change dashboard parameters. Regular users can't see SQL and can't create, edit, move or delete anything. |

What a group can do is set **per group** with permission checkboxes; see [Section 9](#9-group-permissions). A user gets the permissions of every group they're in.

## 5. Concepts

- **Folder:** a named container that can hold sub-folders, queries and dashboards.
- **Sub-folder:** a folder inside another folder. There's no depth limit.
- **Folder groups:** the groups that can open a folder.
- **No folder:** content that isn't in any folder. It behaves exactly as it does today.
- **An item can be in several folders:** the same query or dashboard can be put in any number of folders, for example the Revenue dashboard in both `Finance › Reports` and `Sales`. It's the same item, not a copy, so a change to it shows in every folder.

## 6. Access rules

### 6.1 Rules

1. **Content that isn't in a folder works as it does today.** Nothing changes for it.
2. **Content inside folders is an extra lock.** To see it, you need **both**:
   - access to **at least one** of the folders it's in, through one of your groups, **and**
   - the data source access Redash already requires.
3. **Sub-folders use their parent's groups unless an admin sets their own.** If an admin sets groups on a sub-folder, those replace the parent's. This lets a sub-folder be more private than its parent.
4. **A folder that has no groups set anywhere up its chain is open to admins only.** New folders start private until an admin gives a group access.
5. **Creators always see what they created**, even if it later moves into a folder they can't open.
6. **Admins see everything.**

### 6.2 Examples

**Folder lock.** Ravi is in the `Sales` group, and `Sales` can use the MySQL data source. An admin moves some MySQL queries into the `Finance` folder, which only the `Finance` group can open. **Ravi no longer sees those queries.** He still sees every other MySQL query.

**Inheritance.** The `Finance` group can open the `Finance` folder. An admin creates `Finance › Reports` and sets no groups on it, so **the Finance group can open `Reports`**. The admin then creates `Finance › Salaries` and sets only the `HR` group on it. **Only HR can open `Salaries`**, and the Finance group can't.

**Creator.** Priya created a dashboard. An admin moves it into a folder her group can't open. **Priya still sees her dashboard** in the Dashboards list, but she won't see that folder on the Folders page.

**Several folders.** The Revenue dashboard is in `Finance › Reports` (open to the Finance group) and `Sales › North` (open to the North group). **Finance and North members can both open it**, each through their own folder. Sales members who aren't in North can't, because `North` sets its own group, which replaces Sales'. HR members can't either, because neither folder is open to HR.

**Charts on a dashboard.** Ravi can open the `Sales` dashboard. One chart on it comes from a query in `Finance`, which Ravi can't open. **Ravi still sees the chart**, because whatever an admin puts on a dashboard is meant to be seen there. If he clicks through to the query itself, he's blocked.

## 7. User experience

### 7.1 Browsing (everyone)

- **Folders** is the first item in the main left navigation bar, above Dashboards and Queries. It opens a dedicated **Folders page** that works like a file manager on a laptop.
- **Non-admins browse only through Folders.** They don't see the **Dashboards** and **Queries** items in the navigation bar, and their Home page (after login, or when clicking the logo) is the Folders page. If they type a Dashboards or Queries list address (`/dashboards`, `/queries`, and their My / Favorites / Archived pages), they're shown the Folders page instead. They can still open a single dashboard or query from a folder or a shared link. Admins keep the Dashboards and Queries items and the usual Home page.
- The top of the Folders page (`/folders`) shows **only the top-level folders**. Dashboards and queries that aren't in any folder are still found on the normal Dashboards and Queries pages.
- Opening a folder shows its **sub-folders first**, then the **dashboards and queries directly inside it**, sorted by name. A path bar at the top, for example `Folders › Finance › Reports`, links back to each level.
- Two views, with the choice remembered per browser:
  - **Icons** (default): a grid of large tiles. Folders are yellow folder icons, dashboards have a bar-chart icon and queries a code icon. Names longer than two lines are cut off, and the full name shows on hover.
  - **List**: a table with Name, Type, Created By and Updated columns, sortable by name, type and date.
- A **search box** filters what's shown in the current folder (or the top-level folders) by name.
- **Links to folders** look like dashboard links: `/folders/42-reports`. Only the number is used to find the folder, so renaming it doesn't break links that were already shared.
- **Dashboard and query addresses.** Folders never appear in them, and adding or removing an item's folders doesn't change them.
  - **Opened from the Folders page, for everyone (admins too):** `/share-dashboard/5-sales` and `/share-query/12`. The app sends the folder the user came from; for admins the server skips every check. While on one of these pages, links stay in this form, for example "View Query" on a chart opens `/share-query/...`.
  - **Admins anywhere else** (Dashboards and Queries lists, search, editing): `/dashboards/5-sales` and `/queries/12`, as today. The query editor `/queries/12/source` is admin-only.
  - **Everyone else** always gets `/share-...` links, with the same id and name part.
  - Each role can only use its own form. A non-admin who opens an admin address, for example a link an admin copied or a link in an alert email, sees "You don't have access" and needs the `/share-...` link instead. Admins can open both forms.
- **Folder path above the title.** A dashboard or query page shows a small folder path above its title, such as `Folders › Finance › Reports`, linking to each folder:
  - if the user came from a folder, the path shows **that** folder
  - otherwise it shows the item's first folder, plus "+2 more" when it's in others
- **What the Folders page shows:** only the folders you can open. If you can open `Finance › Salaries` but not `Finance`, then `Salaries` appears as a top-level folder for you, and the name `Finance` never appears. Opening a folder you can't access shows "This folder doesn't exist, or you don't have access to it."
- The Queries and Dashboards list pages don't show folders. Search, tags, favorites and "My queries" there keep working as before, and only show content you're allowed to see.
- A folder you can open is shown even if it's empty.

### 7.2 Managing folders (admins only)

On the Folders page, a **New Folder** button creates a folder in the place you're looking at (the top level, or inside the open folder). Each folder tile or row has a **⋯** menu:
- **New Sub-folder** creates a folder inside it.
- **Rename** changes the name. Two folders in the same parent can't have the same name.
- **Move** puts a folder, with everything inside it, under another folder or at the top level. A folder can't be moved into itself or one of its own sub-folders.
- **Delete** is only allowed when the folder has no sub-folders and no active queries or dashboards. Archived items don't count. If the folder holds archived items, they're taken out of it, and if one is ever restored it comes back without that folder.

### 7.3 Putting queries and dashboards in folders (admins only)

**Every place where a folder is chosen shows the folders as a tree**, with folder icons and the same look: moving a folder, Manage Folders, and a group's Add Folders.

Because an item can be in several folders, admins **add** items to folders and **remove** them, rather than moving them:

1. **Inside a folder on the Folders page:**
   - An **Add** button (Dashboards… / Queries…) opens a dialog where the admin searches existing dashboards or queries, picks one or more, and adds them to this folder. Their other folders are kept.
   - Each dashboard or query tile has a **⋯** menu with **Manage Folders** and **Remove from this folder**, which leaves it in its other folders.
2. **On the Queries and Dashboards lists:** each row has a **Manage Folders** button (folder icon). Hovering it says how many folders the item is in, for example "In 2 folders. Choose which folders this dashboard is in."
3. **On a query or dashboard page:** a **Manage Folders** option in the page's menu.

**Manage Folders** dialog:
- It says which item it's for, for example "Folders for **Sales**".
- Folders are shown as a tree with folder icons and a **tick box** on each folder. The item's current folders start ticked, and any number can be ticked.
- Under the tree, the chosen folders are listed by full path, for example `Finance › Reports` and `Sales`. Unticking all of them takes the item out of every folder.
- A search box finds folders by name, and shows each match's full path so folders with the same name can be told apart.
- **Save** stays disabled until something changes, and saves everything in one go.

Regular users never see these controls, and the server also rejects these requests from non-admins.

### 7.4 Choosing which groups can open a folder (admins only)

- The **Group** page (Settings › Groups › *group*) gets a new **Folders** tab next to **Members** and **Data Sources**. It works like the Data Sources tab: the admin adds folders to the group or removes them. **Add Folders** shows the same folder tree with tick boxes as Manage Folders; folders the group already has are ticked and greyed out.
- Each folder also shows its groups to admins, so they can see who has access.

### 7.5 Opening a dashboard or query

How the app checks whether someone may open an item depends on how they got there.

| How they got there | What's checked |
|---|---|
| **Admin**, any way | Nothing; admins can open everything. |
| **Non-admin, by clicking through the Folders page** (the app remembers which folder they were in) | Only that the item really is in that folder. They could already open the folder, so this is enough. |
| **Non-admin, any other way**: a pasted link, a bookmark, a reloaded page, a new tab, search, or the remembered folder doesn't hold this item | The full check from Section 6: at least one of the item's folders must be open to one of their groups. Their own items, and items with no folders, are always allowed. |

Things to know:
- The remembered folder only lives in the open browser tab. Reloading the page, or opening it in a new tab, forgets it, and the full check is used instead. Users don't notice a difference.
- If an admin takes a group's access away from a folder, a member who has that folder open can keep opening its items until they reload the page. After that they're blocked. This is an accepted trade-off for the simpler check.
- Anyone without access sees "You don't have access to this dashboard" (or query).

## 8. Other behaviour

| Situation | Behaviour |
|---|---|
| Existing content when this ships | Not in any folder. Nothing changes for anyone until admins start using folders. |
| Admin copies (forks) a query or dashboard that's in folders | The copy goes into all the same folders. |
| Query or dashboard is archived | It keeps its folders. It's hidden from lists as it is today, and doesn't stop a folder from being deleted. |
| Public dashboard links and API-key links | Unchanged. Folders don't affect them. |
| Alerts | Not tied to folders: who sees an alert still follows data source access. Only users with **Create alerts** (admins by default) can create them. |
| Query snippets | Only users with **Create snippets** (admins by default) can create them. |
| User opens a direct link to a query or dashboard that's only in folders they can't open | They get a "no access" page (Section 7.5). |
| Admin changes a folder's groups, a user's groups, or moves an item while someone is using Redash | The change applies from that person's **next page load or action**, with no logout needed. A page that's already open keeps showing what it loaded until it's refreshed. Any further request, such as opening an item, refreshing a chart or searching, follows the new rules. |

## 9. Group permissions

Today Redash has no screen for a group's permissions. They can only be changed from the command line, and every new group quietly gets create and edit rights. We're adding a screen for this.

### 9.1 Creating a group

The **Create a New Group** dialog shows the group name plus every permission as a checkbox with a short explanation. **All boxes start ticked.** The admin unticks whatever the group shouldn't have, then saves.

| Checkbox | What it means |
|---|---|
| **View queries** (`view_query`) | Open the Queries menu and query pages, and see their results. It also enables "View query" on a dashboard chart. |
| **View SQL** (`view_source`) | See the SQL behind a query. Without it, the user sees only charts and result tables. |
| **Run and refresh queries** (`execute_query`) | Press Refresh on a query or dashboard and change dashboard parameters, which re-runs the queries. |
| **Create queries** (`create_query`) | Create new queries ("New Query" button). |
| **Edit queries** (`edit_query`) | Change, save, copy (fork) and archive queries, and add, edit or delete their charts. |
| **Schedule queries** (`schedule_query`) | Set a query to refresh automatically on a schedule. |
| **List dashboards** (`list_dashboards`) | See the Dashboards menu and list, and open dashboards. Without it, the user can't open any dashboard. |
| **Create dashboards** (`create_dashboard`) | Create new dashboards ("New Dashboard" button). |
| **Edit dashboards** (`edit_dashboard`) | Change dashboards (add, move or remove charts and text, rename, filters), copy (fork), archive, and create or remove public share links. |
| **List alerts** (`list_alerts`) | See the Alerts menu and alerts list. |
| **Create alerts** (`create_alert`) **new** | Create new alerts. |
| **Create snippets** (`create_snippet`) **new** | Create query snippets (reusable bits of SQL for the query editor). |
| **List users** (`list_users`) | See the Users list and the members of groups. |
| **List data sources** (`list_data_sources`) | See the Data Sources list and choose a data source when writing a query. |

Notes:
- "Edit" permissions only cover items the user **created**, unless an admin shares an item with them, which is existing Redash behaviour. Admins can edit everything.
- Folder management isn't a checkbox. It's always admin-only.
- Which **data** a group can query is still set on the group's **Data Sources** tab, and which **folders** it can open on its **Folders** tab.

### 9.2 Changing an existing group

The Group page gets a **Permissions** tab next to **Members**, **Data Sources** and **Folders**. It shows the same checkboxes, and the admin can change them and save at any time. Changes apply from each member's next page load (see Section 8).

- The `default` group (which every user is in) **can** be edited here.
- The `admin` group is shown with everything ticked and **locked**. Admins always have every permission, so nobody can lock themselves out.

### 9.3 What happens when this ships

- The `default` group (and any other non-admin group) is set to **read only**: **View queries**, **Run and refresh queries** and **List dashboards**. Everything else is unticked, including View SQL. Every user is in `default`, so this is what makes everyone read-only unless an admin decides otherwise.
- Today every user is an admin, so nobody loses access.
- Groups created after this start with every box ticked (9.1). The admin chooses what to untick.

### 9.4 Read-only users and SQL

Users without **View SQL** see charts and result tables, but not the SQL. Hiding it on screen isn't enough: the server also stops sending the SQL to them, so it can't be read from the browser's network tab either.

### 9.5 API keys are admin-only

Only admins see API keys:
- **Their own:** on the account page, a non-admin sees no API Key section and no Regenerate button.
- **Other users':** on any user's profile page.
- **Queries':** through **Show API Key** in a query's menu.

The server also leaves the keys out of its responses for non-admins, and refuses to regenerate a user's key for them. A key a non-admin copied earlier keeps working, but only with that user's own (read-only) permissions.

### 9.6 Permissions add up across groups

A user gets every permission from every group they're in, and every user is in `default`. So unticking a permission on one group doesn't take it away from someone who still gets it from `default`. To stop non-admins opening query pages, untick **View queries** on `default` and tick it only on the groups that need it. Dashboards keep working without View queries: chart data only needs **Run and refresh queries**.

Don't take users out of `default` to restrict them. New data sources are given to `default`, so a user outside it loses access to the data behind dashboards, and the dashboards disappear from their folders.

## 10. Future ideas (not in this version)

- Managing a folder's groups from the folder itself, not only from the Group page.
- Drag and drop on the Folders page.
- Applying folder rules to alerts.
- Per-folder access levels, so a group could edit inside one folder and only view another.
