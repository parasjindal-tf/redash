const path = require("path");
const fs = require("fs");
const seedData = require("./data");

const STORE_PATH = path.join(__dirname, "store.json");

// --- In-memory state, seeded from data.js, persisted to store.json ---

let state;

function loadState() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      state = JSON.parse(fs.readFileSync(STORE_PATH, "utf-8"));
      console.log(`  Loaded ${state.queries.length} queries, ${state.dashboards.length} dashboards from store.json`);
      return;
    }
  } catch (e) {
    console.log("  Could not load store.json, starting from seed data:", e.message);
  }
  state = {
    queries: JSON.parse(JSON.stringify(seedData.queries)),
    dashboards: JSON.parse(JSON.stringify(seedData.dashboards)),
    queryResults: JSON.parse(JSON.stringify(seedData.queryResultSets)),
    visualizations: [],
    nextId: { query: 100, dashboard: 100, visualization: 100, queryResult: 100, widget: 100 },
  };
  // Index all existing visualizations
  state.queries.forEach(q => {
    if (q.visualizations) q.visualizations.forEach(v => state.visualizations.push({ ...v, query_id: q.id }));
  });
}

function persist() {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2));
  } catch (e) {
    console.log("[MOCK] persist error:", e.message);
  }
}

function nextId(type) {
  return state.nextId[type]++;
}

function now() {
  return new Date().toISOString();
}

function paginate(items, req) {
  const page = parseInt(req.query.page, 10) || 1;
  const pageSize = parseInt(req.query.page_size, 10) || 25;
  const start = (page - 1) * pageSize;
  return {
    count: items.length,
    page,
    page_size: pageSize,
    results: items.slice(start, start + pageSize),
  };
}

function makeQueryResult(id) {
  const ds = state.queryResults[id] || state.queryResults[1] || { columns: [], rows: [] };
  return {
    id,
    query_hash: "mock_hash_" + id,
    query: "mock query " + id,
    data: { columns: ds.columns, rows: ds.rows, truncated: false, log: [], metadata: {} },
    data_source_id: 1,
    runtime: 0.042,
    retrieved_at: now(),
  };
}

function setupMockApi(app) {
  loadState();
  console.log("\n🔶 MOCK_API mode is ON — serving mock data, no backend needed\n");

  // Parse JSON bodies
  const express = require("express");
  app.use(express.json());

  app.use((req, res, next) => {
    if (req.path.startsWith("/api") || req.path === "/status.json" || req.path === "/ping") {
      res.set("Content-Type", "application/json");
    }
    res.cookie("csrf_token", "mock-csrf-token", { httpOnly: false, sameSite: "lax" });
    next();
  });

  // Session / Auth
  app.get("/api/session", (req, res) => res.json(seedData.session));
  app.post("/api/session", (req, res) => res.json(seedData.session));
  app.get("/login", (req, res) => { res.set("Content-Type", "text/html"); res.redirect("/"); });
  app.get("/setup", (req, res) => { res.set("Content-Type", "text/html"); res.redirect("/"); });
  app.get("/logout", (req, res) => { res.set("Content-Type", "text/html"); res.redirect("/"); });
  app.get("/status.json", (req, res) => res.json({
    version: "26.10.0-dev", database_metrics: { metrics: [] },
    manager: { outdated_queries_count: 0, query_ids: [], queues: {} },
    redis_used_memory: "1M", redis_used_memory_human: "1M",
  }));

  // Organization
  app.get("/api/organization/status", (req, res) => res.json({
    object_counters: { alerts: 0, dashboards: state.dashboards.length, queries: state.queries.length, users: 1 },
  }));
  app.get("/api/config", (req, res) => res.json({ client_config: seedData.session.client_config, org_slug: "default" }));
  app.get("/ping", (req, res) => res.json({ status: "PONG" }));

  // Data Sources
  app.get("/api/data_sources", (req, res) => res.json(seedData.dataSources));
  app.get("/api/data_sources/:id", (req, res) => {
    const ds = seedData.dataSources.find(d => d.id === parseInt(req.params.id, 10));
    res.json(ds || seedData.dataSources[0]);
  });
  app.get("/api/data_sources/:id/schema", (req, res) => res.json({ schema: [
    { name: "orders", columns: ["_id", "order_id", "customer_name", "product", "category", "quantity", "unit_price", "total", "status", "order_date", "city"] },
    { name: "products", columns: ["_id", "name", "category", "price", "stock", "sku"] },
    { name: "customers", columns: ["_id", "name", "email", "city", "phone", "created_at"] },
    { name: "returns", columns: ["_id", "order_id", "reason", "status", "created_at"] },
  ] }));

  // ========== QUERIES (CRUD) ==========

  app.get("/api/queries", (req, res) => {
    const q = (req.query.q || "").toLowerCase();
    let items = state.queries.filter(query => !query.is_archived);
    if (q) items = items.filter(query => query.name.toLowerCase().includes(q));
    res.json(paginate(items, req));
  });
  app.get("/api/queries/favorites", (req, res) => res.json(paginate(state.queries.filter(q => q.is_favorite && !q.is_archived), req)));
  app.get("/api/queries/my", (req, res) => res.json(paginate(state.queries.filter(q => !q.is_archived), req)));
  app.get("/api/queries/archive", (req, res) => res.json(paginate(state.queries.filter(q => q.is_archived), req)));
  app.get("/api/queries/recent", (req, res) => res.json(paginate(state.queries.slice(0, 5), req)));
  app.get("/api/queries/search", (req, res) => {
    const q = (req.query.q || "").toLowerCase();
    const filtered = state.queries.filter(query => !query.is_archived && query.name.toLowerCase().includes(q));
    res.json(paginate(filtered, req));
  });
  app.get("/api/queries/tags", (req, res) => {
    const tags = {};
    state.queries.forEach(q => (q.tags || []).forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
    res.json({ tags });
  });

  app.get("/api/queries/:id", (req, res) => {
    const q = state.queries.find(query => query.id === parseInt(req.params.id, 10));
    if (!q) return res.status(404).json({ message: "Query not found" });
    res.json(q);
  });

  // Create query
  app.post("/api/queries", (req, res) => {
    const id = nextId("query");
    const tableVizId = nextId("visualization");
    const resultId = nextId("queryResult");
    const q = {
      id,
      name: req.body.name || "New Query",
      description: req.body.description || "",
      query: req.body.query || "",
      query_hash: "mock_hash_q" + id,
      schedule: req.body.schedule || null,
      api_key: "mock_api_key_" + id,
      is_archived: false,
      is_draft: req.body.is_draft !== undefined ? req.body.is_draft : true,
      updated_at: now(),
      created_at: now(),
      data_source_id: req.body.data_source_id || 1,
      options: req.body.options || { apply_auto_limit: true, parameters: [] },
      version: 1,
      tags: req.body.tags || [],
      is_safe: true,
      latest_query_data_id: resultId,
      user: seedData.mockUser,
      last_modified_by: seedData.mockUser,
      can_edit: true,
      is_favorite: false,
      visualizations: [
        { id: tableVizId, type: "TABLE", name: "Table", description: "", options: {}, updated_at: now(), created_at: now() },
      ],
    };
    state.queryResults[resultId] = { columns: [], rows: [] };
    state.visualizations.push({ id: tableVizId, type: "TABLE", name: "Table", description: "", options: {}, query_id: id, updated_at: now(), created_at: now() });
    state.queries.push(q);
    persist();
    console.log(`[MOCK] Created query #${id}: "${q.name}"`);
    res.json(q);
  });

  // Update query
  app.post("/api/queries/:id", (req, res) => {
    const q = state.queries.find(query => query.id === parseInt(req.params.id, 10));
    if (!q) return res.status(404).json({ message: "Query not found" });
    const updatable = ["name", "description", "query", "schedule", "data_source_id", "options", "tags", "is_archived", "is_draft", "version"];
    updatable.forEach(key => { if (req.body[key] !== undefined) q[key] = req.body[key]; });
    q.updated_at = now();
    q.last_modified_by = seedData.mockUser;
    q.version = (q.version || 0) + 1;
    persist();
    res.json(q);
  });

  // Delete (archive) query
  app.delete("/api/queries/:id", (req, res) => {
    const q = state.queries.find(query => query.id === parseInt(req.params.id, 10));
    if (q) { q.is_archived = true; persist(); }
    res.json({ message: "Archived" });
  });

  // ========== QUERY EXECUTION ==========

  app.post("/api/queries/:id/results", (req, res) => {
    const qid = parseInt(req.params.id, 10);
    const q = state.queries.find(query => query.id === qid);
    const resultId = q ? q.latest_query_data_id : 1;
    res.json({ query_result: makeQueryResult(resultId) });
  });

  // File downloads (registered before /api/query_results/:id, which would otherwise swallow "1.csv")
  app.get(["/api/queries/:qid/results/:id.:ext(csv|tsv|xlsx)", "/api/query_results/:id.:ext(csv|tsv|xlsx)"], (req, res) => {
    const { data } = makeQueryResult(parseInt(req.params.id, 10));
    // Same as the backend: ?columns=a&columns=b keeps only those columns, in that order
    const requested = [].concat(req.query.columns || []);
    const columns = requested.length > 0
      ? requested.map(name => data.columns.find(col => col.name === name)).filter(Boolean)
      : data.columns;
    // No xlsx writer in the mock: Excel downloads get CSV content
    const delimiter = req.params.ext === "tsv" ? "\t" : ",";
    const escape = value => {
      if (value === null || value === undefined) return "";
      const str = String(value);
      return str.includes(delimiter) || str.includes('"') || str.includes("\n") ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const lines = [columns.map(col => escape(col.name)).join(delimiter)];
    data.rows.forEach(row => lines.push(columns.map(col => escape(row[col.name])).join(delimiter)));
    res.set("Content-Type", req.params.ext === "tsv" ? "text/tab-separated-values; charset=UTF-8" : "text/csv; charset=UTF-8");
    res.send(lines.join("\n"));
  });

  app.get("/api/query_results/:id", (req, res) => {
    res.json({ query_result: makeQueryResult(parseInt(req.params.id, 10)) });
  });

  app.get("/api/queries/:qid/results/:id.json", (req, res) => {
    res.json({ query_result: makeQueryResult(parseInt(req.params.id, 10)) });
  });

  app.post("/api/query_results", (req, res) => {
    res.json({ query_result: makeQueryResult(1) });
  });

  app.get("/api/jobs/:id", (req, res) => {
    res.json({ job: { id: req.params.id, status: 3, error: "", query_result_id: 1, updated_at: Date.now() / 1000 } });
  });

  // ========== VISUALIZATIONS (CRUD) ==========

  app.post("/api/visualizations", (req, res) => {
    const id = nextId("visualization");
    const viz = {
      id,
      type: req.body.type || "CHART",
      name: req.body.name || "Visualization",
      description: req.body.description || "",
      options: req.body.options || {},
      query_id: req.body.query_id,
      updated_at: now(),
      created_at: now(),
    };
    state.visualizations.push(viz);
    // Also add to the parent query's visualizations array
    const q = state.queries.find(query => query.id === viz.query_id);
    if (q) {
      q.visualizations = q.visualizations || [];
      q.visualizations.push({ id: viz.id, type: viz.type, name: viz.name, description: viz.description, options: viz.options, updated_at: viz.updated_at, created_at: viz.created_at });
    }
    persist();
    console.log(`[MOCK] Created visualization #${id}: "${viz.name}" (${viz.type}) on query #${viz.query_id}`);
    res.json(viz);
  });

  app.post("/api/visualizations/:id", (req, res) => {
    const id = parseInt(req.params.id, 10);
    const viz = state.visualizations.find(v => v.id === id);
    if (!viz) return res.status(404).json({ message: "Visualization not found" });
    const updatable = ["name", "description", "options", "type"];
    updatable.forEach(key => { if (req.body[key] !== undefined) viz[key] = req.body[key]; });
    viz.updated_at = now();
    // Update in parent query too
    const q = state.queries.find(query => query.id === viz.query_id);
    if (q && q.visualizations) {
      const qv = q.visualizations.find(v => v.id === id);
      if (qv) Object.assign(qv, { name: viz.name, description: viz.description, options: viz.options, type: viz.type, updated_at: viz.updated_at });
    }
    persist();
    res.json(viz);
  });

  app.delete("/api/visualizations/:id", (req, res) => {
    const id = parseInt(req.params.id, 10);
    const idx = state.visualizations.findIndex(v => v.id === id);
    if (idx !== -1) {
      const viz = state.visualizations[idx];
      state.visualizations.splice(idx, 1);
      const q = state.queries.find(query => query.id === viz.query_id);
      if (q && q.visualizations) q.visualizations = q.visualizations.filter(v => v.id !== id);
      persist();
    }
    res.json({ message: "Deleted" });
  });

  app.get("/api/visualizations/:id", (req, res) => {
    const viz = state.visualizations.find(v => v.id === parseInt(req.params.id, 10));
    if (!viz) return res.status(404).json({ message: "Not found" });
    res.json(viz);
  });

  // ========== DASHBOARDS (CRUD) ==========

  app.get("/api/dashboards", (req, res) => res.json(paginate(state.dashboards.filter(d => !d.is_archived).map(d => ({ ...d, widgets: undefined })), req)));
  app.get("/api/dashboards/favorites", (req, res) => res.json(paginate(state.dashboards.filter(d => d.is_favorite && !d.is_archived), req)));
  app.get("/api/dashboards/my", (req, res) => res.json(paginate(state.dashboards.filter(d => !d.is_archived), req)));
  app.get("/api/dashboards/tags", (req, res) => {
    const tags = {};
    state.dashboards.forEach(d => (d.tags || []).forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
    res.json({ tags });
  });

  // Like the real API, widgets carry the visualization's current state (options, pre-processor)
  // rather than the copy taken when the widget was added.
  const withCurrentVisualizations = d => ({
    ...d,
    widgets: (d.widgets || []).map(w => {
      const viz = w.visualization && state.visualizations.find(v => v.id === w.visualization.id);
      if (!viz) return w;
      const query = state.queries.find(q => q.id === viz.query_id) || w.visualization.query;
      return { ...w, visualization: { ...w.visualization, ...viz, query } };
    }),
  });

  app.get("/api/dashboards/:id", (req, res) => {
    const id = parseInt(req.params.id, 10);
    const d = state.dashboards.find(dash => dash.id === id);
    if (!d) return res.status(404).json({ message: "Dashboard not found" });
    res.json(withCurrentVisualizations(d));
  });

  app.get("/dashboard/:slug", (req, res) => {
    const d = state.dashboards.find(dash => dash.slug === req.params.slug);
    if (!d) return res.status(404).json({ message: "Dashboard not found" });
    res.json(withCurrentVisualizations(d));
  });

  // Create dashboard
  app.post("/api/dashboards", (req, res) => {
    const id = nextId("dashboard");
    const d = {
      id,
      slug: (req.body.name || "dashboard").toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name: req.body.name || "New Dashboard",
      user_id: 1,
      user: { id: 1, name: seedData.mockUser.name, email: seedData.mockUser.email, profile_image_url: seedData.mockUser.profile_image_url },
      layout: [],
      dashboard_filters_enabled: req.body.dashboard_filters_enabled || false,
      options: req.body.options || {},
      is_archived: false,
      is_draft: true,
      tags: req.body.tags || [],
      updated_at: now(),
      created_at: now(),
      version: 1,
      can_edit: true,
      is_favorite: false,
      widgets: [],
    };
    state.dashboards.push(d);
    persist();
    console.log(`[MOCK] Created dashboard #${id}: "${d.name}"`);
    res.json(d);
  });

  // Update dashboard
  app.post("/api/dashboards/:id", (req, res) => {
    const d = state.dashboards.find(dash => dash.id === parseInt(req.params.id, 10));
    if (!d) return res.status(404).json({ message: "Dashboard not found" });
    const updatable = ["name", "layout", "dashboard_filters_enabled", "options", "tags", "is_archived", "is_draft", "version"];
    updatable.forEach(key => { if (req.body[key] !== undefined) d[key] = req.body[key]; });
    d.updated_at = now();
    d.version = (d.version || 0) + 1;
    if (req.body.name) d.slug = req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    persist();
    res.json(d);
  });

  app.delete("/api/dashboards/:id", (req, res) => {
    const d = state.dashboards.find(dash => dash.id === parseInt(req.params.id, 10));
    if (d) { d.is_archived = true; persist(); }
    res.json({ message: "Archived" });
  });

  // ========== WIDGETS (CRUD) ==========

  app.post("/api/widgets", (req, res) => {
    const id = nextId("widget");
    const dashId = req.body.dashboard_id;
    const d = state.dashboards.find(dash => dash.id === dashId);
    if (!d) return res.status(404).json({ message: "Dashboard not found" });

    const widget = {
      id,
      width: req.body.width || 1,
      options: req.body.options || { position: { col: 0, row: 0, sizeX: 3, sizeY: 6, autoHeight: false } },
      dashboard_id: dashId,
      text: req.body.text || "",
      updated_at: now(),
      created_at: now(),
    };

    if (req.body.visualization_id) {
      const viz = state.visualizations.find(v => v.id === req.body.visualization_id);
      if (viz) {
        const q = state.queries.find(query => query.id === viz.query_id);
        widget.visualization = { ...viz, query: q || {} };
      }
    }

    d.widgets = d.widgets || [];
    d.widgets.push(widget);
    persist();
    console.log(`[MOCK] Added widget #${id} to dashboard #${dashId}`);
    res.json(widget);
  });

  app.post("/api/widgets/:id", (req, res) => {
    const id = parseInt(req.params.id, 10);
    for (const d of state.dashboards) {
      const w = (d.widgets || []).find(w => w.id === id);
      if (w) {
        if (req.body.options) w.options = req.body.options;
        if (req.body.text !== undefined) w.text = req.body.text;
        if (req.body.width !== undefined) w.width = req.body.width;
        w.updated_at = now();
        persist();
        return res.json(w);
      }
    }
    res.status(404).json({ message: "Widget not found" });
  });

  app.delete("/api/widgets/:id", (req, res) => {
    const id = parseInt(req.params.id, 10);
    for (const d of state.dashboards) {
      const idx = (d.widgets || []).findIndex(w => w.id === id);
      if (idx !== -1) {
        d.widgets.splice(idx, 1);
        persist();
        return res.json({ message: "Deleted" });
      }
    }
    res.json({ message: "Deleted" });
  });

  // ========== OTHER ==========

  app.get("/api/alerts", (req, res) => res.json([]));
  app.get("/api/users", (req, res) => res.json(paginate([seedData.session.user], req)));
  app.get("/api/users/:id", (req, res) => res.json(seedData.session.user));
  app.get("/api/groups", (req, res) => res.json([
    { id: 1, name: "admin", permissions: seedData.session.user.permissions, type: "builtin" },
    { id: 2, name: "default", permissions: ["create_query", "create_dashboard", "edit_dashboard", "edit_query", "view_query", "view_source", "execute_query", "list_alerts", "schedule_query", "list_dashboards", "list_data_sources"], type: "builtin" },
  ]));
  app.get("/api/query_snippets", (req, res) => res.json([]));
  app.get("/api/destinations", (req, res) => res.json([]));

  app.post("/api/queries/:id/favorite", (req, res) => {
    const q = state.queries.find(query => query.id === parseInt(req.params.id, 10));
    if (q) q.is_favorite = true;
    persist();
    res.json(q || {});
  });
  app.delete("/api/queries/:id/favorite", (req, res) => {
    const q = state.queries.find(query => query.id === parseInt(req.params.id, 10));
    if (q) q.is_favorite = false;
    persist();
    res.json(q || {});
  });
  app.post("/api/dashboards/:id/favorite", (req, res) => {
    const d = state.dashboards.find(dash => dash.id === parseInt(req.params.id, 10));
    if (d) d.is_favorite = true;
    persist();
    res.json(d || {});
  });
  app.delete("/api/dashboards/:id/favorite", (req, res) => {
    const d = state.dashboards.find(dash => dash.id === parseInt(req.params.id, 10));
    if (d) d.is_favorite = false;
    persist();
    res.json(d || {});
  });

  app.post("/api/events", (req, res) => res.json({ ok: true }));

  // Catch-all
  app.all("/api/*", (req, res) => {
    console.log(`[MOCK] Unhandled: ${req.method} ${req.path}`, req.body || "");
    res.status(200).json({});
  });
}

module.exports = setupMockApi;
