const now = new Date().toISOString();
const yesterday = new Date(Date.now() - 86400000).toISOString();
const lastWeek = new Date(Date.now() - 7 * 86400000).toISOString();

const mockUser = {
  id: 1,
  name: "Dev User",
  email: "dev@threadfactory.local",
  profile_image_url: "https://www.gravatar.com/avatar/00000000000000000000000000000000?d=mp",
  groups: [1, 2],
  permissions: [
    "admin", "super_admin", "list_users", "create_query", "edit_query",
    "execute_query", "list_dashboards", "create_dashboard", "edit_dashboard",
    "list_alerts", "create_alert", "list_data_sources", "view_source",
    "view_query", "schedule_query",
  ],
  updated_at: now,
  created_at: lastWeek,
  disabled_at: null,
  is_disabled: false,
  active_at: now,
  is_invitation_pending: false,
  is_email_verified: true,
  auth_type: "password",
};

const session = {
  user: mockUser,
  messages: [],
  org_slug: "default",
  client_config: {
    newVersionAvailable: false,
    version: "26.10.0-dev",
    allowScriptsInUserInput: true,
    showPermissionsControl: false,
    hidePlotlyModeBar: false,
    disablePublicUrls: false,
    multiByteSearchEnabled: false,
    allowCustomJSVisualizations: true,
    autoPublishNamedQueries: true,
    extendedAlertOptions: false,
    mailSettingsMissing: false,
    dashboardRefreshIntervals: [60, 300, 600, 1800, 3600, 43200, 86400],
    queryRefreshIntervals: [60, 300, 600, 900, 1800, 3600, 7200, 10800, 14400, 18000, 21600, 25200, 28800, 32400, 36000, 39600, 43200, 86400, 604800, 1209600, 2592000],
    googleLoginEnabled: false,
    ldapLoginEnabled: false,
    pageSize: 25,
    pageSizeOptions: [25, 50, 100],
    tableCellMaxJSONSize: 50000,
    basePath: "/",
    dateFormat: "DD/MM/YY",
    dateFormatList: ["DD/MM/YY", "YYYY-MM-DD", "MM/DD/YY"],
    timeFormatList: ["HH:mm", "HH:mm:ss", "HH:mm:ss.SSS"],
    dateTimeFormat: "DD/MM/YY HH:mm",
    integerFormat: "0,0",
    floatFormat: "0,0.00",
    thousandsSeparator: ",",
    decimalSeparator: ".",
    nullValue: "N/A",
  },
};

const dataSources = [
  {
    id: 1,
    name: "MongoDB (Mock)",
    type: "mongodb",
    syntax: "json",
    paused: 0,
    pause_reason: null,
    supports_auto_limit: false,
    view_only: false,
  },
];

// --- Query result data sets (MongoDB-flavored) ---

const ordersColumns = [
  { name: "order_id", type: "string", friendly_name: "Order ID" },
  { name: "customer_name", type: "string", friendly_name: "Customer Name" },
  { name: "product", type: "string", friendly_name: "Product" },
  { name: "category", type: "string", friendly_name: "Category" },
  { name: "quantity", type: "integer", friendly_name: "Quantity" },
  { name: "unit_price", type: "float", friendly_name: "Unit Price" },
  { name: "total", type: "float", friendly_name: "Total" },
  { name: "status", type: "string", friendly_name: "Status" },
  { name: "order_date", type: "datetime", friendly_name: "Order Date" },
  { name: "city", type: "string", friendly_name: "City" },
];

const ordersRows = [
  { order_id: "ORD-1001", customer_name: "Rahul Sharma", product: "Classic White Tee", category: "T-Shirts", quantity: 3, unit_price: 599, total: 1797, status: "delivered", order_date: "2026-11-25T10:30:00Z", city: "Mumbai" },
  { order_id: "ORD-1002", customer_name: "Priya Patel", product: "Slim Fit Jeans", category: "Bottoms", quantity: 1, unit_price: 1899, total: 1899, status: "shipped", order_date: "2026-11-26T14:15:00Z", city: "Delhi" },
  { order_id: "ORD-1003", customer_name: "Amit Kumar", product: "Oversized Hoodie", category: "Outerwear", quantity: 2, unit_price: 1499, total: 2998, status: "delivered", order_date: "2026-11-24T09:00:00Z", city: "Bangalore" },
  { order_id: "ORD-1004", customer_name: "Sneha Reddy", product: "Printed Kurti", category: "Ethnic", quantity: 4, unit_price: 799, total: 3196, status: "processing", order_date: "2026-11-27T16:45:00Z", city: "Hyderabad" },
  { order_id: "ORD-1005", customer_name: "Vikram Singh", product: "Cargo Pants", category: "Bottoms", quantity: 1, unit_price: 1299, total: 1299, status: "delivered", order_date: "2026-11-23T11:20:00Z", city: "Jaipur" },
  { order_id: "ORD-1006", customer_name: "Ananya Iyer", product: "Cotton Saree", category: "Ethnic", quantity: 1, unit_price: 2499, total: 2499, status: "shipped", order_date: "2026-11-26T08:30:00Z", city: "Chennai" },
  { order_id: "ORD-1007", customer_name: "Rohit Mehra", product: "Polo Shirt", category: "T-Shirts", quantity: 2, unit_price: 899, total: 1798, status: "delivered", order_date: "2026-11-22T13:10:00Z", city: "Pune" },
  { order_id: "ORD-1008", customer_name: "Kavita Nair", product: "Denim Jacket", category: "Outerwear", quantity: 1, unit_price: 2199, total: 2199, status: "returned", order_date: "2026-11-21T15:00:00Z", city: "Kochi" },
  { order_id: "ORD-1009", customer_name: "Deepak Joshi", product: "Formal Shirt", category: "Shirts", quantity: 3, unit_price: 1099, total: 3297, status: "delivered", order_date: "2026-11-25T17:30:00Z", city: "Ahmedabad" },
  { order_id: "ORD-1010", customer_name: "Neha Gupta", product: "Palazzo Pants", category: "Bottoms", quantity: 2, unit_price: 999, total: 1998, status: "processing", order_date: "2026-11-27T12:00:00Z", city: "Lucknow" },
  { order_id: "ORD-1011", customer_name: "Suresh Pillai", product: "Classic White Tee", category: "T-Shirts", quantity: 5, unit_price: 599, total: 2995, status: "delivered", order_date: "2026-11-20T10:00:00Z", city: "Trivandrum" },
  { order_id: "ORD-1012", customer_name: "Meera Das", product: "Printed Kurti", category: "Ethnic", quantity: 2, unit_price: 799, total: 1598, status: "shipped", order_date: "2026-11-26T19:45:00Z", city: "Kolkata" },
  { order_id: "ORD-1013", customer_name: "Arjun Rao", product: "Oversized Hoodie", category: "Outerwear", quantity: 1, unit_price: 1499, total: 1499, status: "delivered", order_date: "2026-11-24T14:30:00Z", city: "Bangalore" },
  { order_id: "ORD-1014", customer_name: "Pooja Verma", product: "Slim Fit Jeans", category: "Bottoms", quantity: 2, unit_price: 1899, total: 3798, status: "delivered", order_date: "2026-11-23T08:15:00Z", city: "Delhi" },
  { order_id: "ORD-1015", customer_name: "Karan Malhotra", product: "Bomber Jacket", category: "Outerwear", quantity: 1, unit_price: 2799, total: 2799, status: "processing", order_date: "2026-11-28T07:00:00Z", city: "Mumbai" },
];

const salesByCategoryColumns = [
  { name: "category", type: "string", friendly_name: "Category" },
  { name: "total_orders", type: "integer", friendly_name: "Total Orders" },
  { name: "total_revenue", type: "float", friendly_name: "Total Revenue" },
  { name: "avg_order_value", type: "float", friendly_name: "Avg Order Value" },
];

const salesByCategoryRows = [
  { category: "T-Shirts", total_orders: 10, total_revenue: 6590, avg_order_value: 659 },
  { category: "Bottoms", total_orders: 6, total_revenue: 8994, avg_order_value: 1499 },
  { category: "Outerwear", total_orders: 5, total_revenue: 9495, avg_order_value: 1899 },
  { category: "Ethnic", total_orders: 7, total_revenue: 7293, avg_order_value: 1042 },
  { category: "Shirts", total_orders: 3, total_revenue: 3297, avg_order_value: 1099 },
];

const dailyRevenueColumns = [
  { name: "date", type: "date", friendly_name: "Date" },
  { name: "revenue", type: "float", friendly_name: "Revenue" },
  { name: "orders", type: "integer", friendly_name: "Orders" },
];

const dailyRevenueRows = [
  { date: "2026-11-20", revenue: 2995, orders: 1 },
  { date: "2026-11-21", revenue: 2199, orders: 1 },
  { date: "2026-11-22", revenue: 1798, orders: 1 },
  { date: "2026-11-23", revenue: 5097, orders: 2 },
  { date: "2026-11-24", revenue: 4497, orders: 2 },
  { date: "2026-11-25", revenue: 5094, orders: 2 },
  { date: "2026-11-26", revenue: 5996, orders: 3 },
  { date: "2026-11-27", revenue: 5194, orders: 2 },
  { date: "2026-11-28", revenue: 2799, orders: 1 },
];

const returnReasonsColumns = [
  { name: "reason", type: "string", friendly_name: "Return Reason" },
  { name: "count", type: "integer", friendly_name: "Count" },
];

const returnReasonsRows = [
  { reason: "Size mismatch", count: 23 },
  { reason: "Color different from image", count: 15 },
  { reason: "Fabric quality", count: 9 },
  { reason: "Wrong item received", count: 7 },
  { reason: "Changed mind", count: 12 },
  { reason: "Late delivery", count: 5 },
];

// --- Assemble query results ---

const queryResultSets = {
  1: { columns: ordersColumns, rows: ordersRows },
  2: { columns: salesByCategoryColumns, rows: salesByCategoryRows },
  3: { columns: dailyRevenueColumns, rows: dailyRevenueRows },
  4: { columns: returnReasonsColumns, rows: returnReasonsRows },
};

function makeQueryResult(id) {
  const ds = queryResultSets[id] || queryResultSets[1];
  return {
    id,
    query_hash: "mock_hash_" + id,
    query: "mock query " + id,
    data: { columns: ds.columns, rows: ds.rows, truncated: false, log: [], metadata: {} },
    data_source_id: 1,
    runtime: 0.042,
    retrieved_at: now,
  };
}

// --- Queries ---

const queries = [
  {
    id: 1,
    name: "All Orders",
    description: "Full list of recent orders from MongoDB",
    query: '{\n  "collection": "orders",\n  "query": {},\n  "sort": [{"name": "order_date", "direction": -1}]\n}',
    query_hash: "mock_hash_q1",
    schedule: null,
    api_key: "mock_api_key_1",
    is_archived: false,
    is_draft: false,
    updated_at: now,
    created_at: lastWeek,
    data_source_id: 1,
    options: { apply_auto_limit: true, parameters: [] },
    version: 1,
    tags: ["orders", "mongodb"],
    is_safe: true,
    latest_query_data_id: 1,
    user: mockUser,
    last_modified_by: mockUser,
    can_edit: true,
    is_favorite: false,
    visualizations: [
      { id: 1, type: "TABLE", name: "Table", description: "", options: {}, updated_at: now, created_at: lastWeek },
    ],
  },
  {
    id: 2,
    name: "Sales by Category",
    description: "Aggregated sales grouped by product category",
    query: '{\n  "collection": "orders",\n  "aggregate": [\n    {"$group": {"_id": "$category", "total_revenue": {"$sum": "$total"}, "total_orders": {"$sum": 1}}}\n  ]\n}',
    query_hash: "mock_hash_q2",
    schedule: null,
    api_key: "mock_api_key_2",
    is_archived: false,
    is_draft: false,
    updated_at: now,
    created_at: lastWeek,
    data_source_id: 1,
    options: { apply_auto_limit: false, parameters: [] },
    version: 1,
    tags: ["sales", "analytics"],
    is_safe: true,
    latest_query_data_id: 2,
    user: mockUser,
    last_modified_by: mockUser,
    can_edit: true,
    is_favorite: true,
    visualizations: [
      { id: 2, type: "TABLE", name: "Table", description: "", options: {}, updated_at: now, created_at: lastWeek },
      { id: 3, type: "CHART", name: "Bar Chart", description: "", options: { globalSeriesType: "column", columnMapping: { category: "x", total_revenue: "y" } }, updated_at: now, created_at: lastWeek },
    ],
  },
  {
    id: 3,
    name: "Daily Revenue Trend",
    description: "Revenue and order count per day",
    query: '{\n  "collection": "orders",\n  "aggregate": [\n    {"$group": {"_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$order_date"}}, "revenue": {"$sum": "$total"}, "orders": {"$sum": 1}}}\n  ]\n}',
    query_hash: "mock_hash_q3",
    schedule: null,
    api_key: "mock_api_key_3",
    is_archived: false,
    is_draft: false,
    updated_at: now,
    created_at: lastWeek,
    data_source_id: 1,
    options: { apply_auto_limit: false, parameters: [] },
    version: 1,
    tags: ["revenue", "daily"],
    is_safe: true,
    latest_query_data_id: 3,
    user: mockUser,
    last_modified_by: mockUser,
    can_edit: true,
    is_favorite: false,
    visualizations: [
      { id: 4, type: "TABLE", name: "Table", description: "", options: {}, updated_at: now, created_at: lastWeek },
      { id: 5, type: "CHART", name: "Line Chart", description: "", options: { globalSeriesType: "line", columnMapping: { date: "x", revenue: "y" } }, updated_at: now, created_at: lastWeek },
    ],
  },
  {
    id: 4,
    name: "Return Reasons",
    description: "Top reasons for order returns",
    query: '{\n  "collection": "returns",\n  "aggregate": [\n    {"$group": {"_id": "$reason", "count": {"$sum": 1}}},\n    {"$sort": {"count": -1}}\n  ]\n}',
    query_hash: "mock_hash_q4",
    schedule: null,
    api_key: "mock_api_key_4",
    is_archived: false,
    is_draft: false,
    updated_at: now,
    created_at: lastWeek,
    data_source_id: 1,
    options: { apply_auto_limit: false, parameters: [] },
    version: 1,
    tags: ["returns", "analytics"],
    is_safe: true,
    latest_query_data_id: 4,
    user: mockUser,
    last_modified_by: mockUser,
    can_edit: true,
    is_favorite: false,
    visualizations: [
      { id: 6, type: "TABLE", name: "Table", description: "", options: {}, updated_at: now, created_at: lastWeek },
      { id: 7, type: "CHART", name: "Pie Chart", description: "", options: { globalSeriesType: "pie", columnMapping: { reason: "x", count: "y" } }, updated_at: now, created_at: lastWeek },
    ],
  },
];

// --- Dashboard ---

const dashboards = [
  {
    id: 1,
    slug: "ecommerce-overview",
    name: "E-Commerce Overview",
    user_id: 1,
    user: { id: 1, name: mockUser.name, email: mockUser.email, profile_image_url: mockUser.profile_image_url },
    layout: [],
    dashboard_filters_enabled: true,
    options: {},
    is_archived: false,
    is_draft: false,
    tags: ["ecommerce", "overview"],
    updated_at: now,
    created_at: lastWeek,
    version: 1,
    can_edit: true,
    is_favorite: true,
    widgets: [
      {
        id: 1, width: 1, dashboard_id: 1, text: "", updated_at: now, created_at: lastWeek,
        options: { position: { col: 0, row: 0, sizeX: 3, sizeY: 8, autoHeight: false } },
        visualization: { id: 1, type: "TABLE", name: "Table", description: "", options: {}, updated_at: now, created_at: lastWeek, query: queries[0] },
      },
      {
        id: 2, width: 1, dashboard_id: 1, text: "", updated_at: now, created_at: lastWeek,
        options: { position: { col: 3, row: 0, sizeX: 3, sizeY: 8, autoHeight: false } },
        visualization: { id: 3, type: "CHART", name: "Bar Chart", description: "", options: { globalSeriesType: "column", columnMapping: { category: "x", total_revenue: "y" } }, updated_at: now, created_at: lastWeek, query: queries[1] },
      },
      {
        id: 3, width: 1, dashboard_id: 1, text: "", updated_at: now, created_at: lastWeek,
        options: { position: { col: 0, row: 8, sizeX: 4, sizeY: 8, autoHeight: false } },
        visualization: { id: 5, type: "CHART", name: "Line Chart", description: "", options: { globalSeriesType: "line", columnMapping: { date: "x", revenue: "y" } }, updated_at: now, created_at: lastWeek, query: queries[2] },
      },
      {
        id: 4, width: 1, dashboard_id: 1, text: "", updated_at: now, created_at: lastWeek,
        options: { position: { col: 4, row: 8, sizeX: 2, sizeY: 8, autoHeight: false } },
        visualization: { id: 7, type: "CHART", name: "Pie Chart", description: "", options: { globalSeriesType: "pie", columnMapping: { reason: "x", count: "y" } }, updated_at: now, created_at: lastWeek, query: queries[3] },
      },
    ],
  },
];

module.exports = {
  session,
  mockUser,
  dataSources,
  queries,
  dashboards,
  queryResultSets,
  makeQueryResult,
};
