// Permissions an admin can grant to a group, in the same order as Group.ALL_PERMISSIONS on the server.
const GROUP_PERMISSIONS = [
  {
    name: "view_query",
    title: "View queries",
    description: "Open the Queries menu and query pages, and see their results.",
  },
  {
    name: "view_source",
    title: "View SQL",
    description: "See the SQL behind a query. Without it, only charts and result tables are shown.",
  },
  {
    name: "execute_query",
    title: "Run and refresh queries",
    description: "Refresh queries and dashboards, and change dashboard parameters.",
  },
  {
    name: "create_query",
    title: "Create queries",
    description: "Create new queries.",
  },
  {
    name: "edit_query",
    title: "Edit queries",
    description: "Change, save, fork and archive queries, and add, edit or delete their charts.",
  },
  {
    name: "schedule_query",
    title: "Schedule queries",
    description: "Set a query to refresh automatically on a schedule.",
  },
  {
    name: "list_dashboards",
    title: "List dashboards",
    description: "See the Dashboards menu and list, and open dashboards.",
  },
  {
    name: "create_dashboard",
    title: "Create dashboards",
    description: "Create new dashboards.",
  },
  {
    name: "edit_dashboard",
    title: "Edit dashboards",
    description: "Change, fork and archive dashboards, and create or remove public share links.",
  },
  {
    name: "list_alerts",
    title: "List alerts",
    description: "See the Alerts menu and alerts list.",
  },
  {
    name: "create_alert",
    title: "Create alerts",
    description: "Create new alerts.",
  },
  {
    name: "create_snippet",
    title: "Create snippets",
    description: "Create query snippets (reusable bits of SQL for the query editor).",
  },
  {
    name: "list_users",
    title: "List users",
    description: "See the Users list and the members of groups.",
  },
  {
    name: "list_data_sources",
    title: "List data sources",
    description: "See the Data Sources list and choose a data source when writing a query.",
  },
];

export default GROUP_PERMISSIONS;
