import { corsHeadersFor, isAuthorized, json, preflight } from "./_shared.js";

export async function onRequestOptions({ request, env }) {
  return preflight(request, env);
}

export async function onRequestGet({ request, env }) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  if (!(await isAuthorized(request, env))) return json({ error: "Unauthorized" }, 401, cors.headers);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS book_analytics (id INTEGER PRIMARY KEY AUTOINCREMENT, book_id INTEGER NOT NULL, event TEXT NOT NULL CHECK(event IN ('book_view','buy_click')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const { results } = await env.DB.prepare(
    "SELECT b.id, b.title, SUM(CASE WHEN a.event = 'book_view' THEN 1 ELSE 0 END) AS views, SUM(CASE WHEN a.event = 'buy_click' THEN 1 ELSE 0 END) AS buy_clicks FROM books b LEFT JOIN book_analytics a ON a.book_id = b.id GROUP BY b.id, b.title ORDER BY views DESC, buy_clicks DESC"
  ).all();
  const totals = await env.DB.prepare(
    "SELECT COUNT(CASE WHEN event = 'book_view' THEN 1 END) AS views, COUNT(CASE WHEN event = 'buy_click' THEN 1 END) AS buy_clicks FROM book_analytics"
  ).first();
  return json({ books: results || [], totals: totals || { views: 0, buy_clicks: 0 } }, 200, cors.headers);
}
