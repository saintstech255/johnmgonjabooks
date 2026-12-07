import { corsHeadersFor, json, preflight } from "../_shared.js";

export async function onRequestOptions({ request, env }) {
  return preflight(request, env);
}

export async function onRequestPost({ request, env }) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid event." }, 400, cors.headers); }
  const event = ["book_view", "buy_click"].includes(body.event) ? body.event : null;
  const bookId = Number(body.book_id);
  if (!event || !Number.isSafeInteger(bookId) || bookId <= 0) return json({ error: "Invalid analytics event." }, 400, cors.headers);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS book_analytics (id INTEGER PRIMARY KEY AUTOINCREMENT, book_id INTEGER NOT NULL, event TEXT NOT NULL CHECK(event IN ('book_view','buy_click')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await env.DB.prepare("INSERT INTO book_analytics (book_id, event) SELECT id, ? FROM books WHERE id = ?").bind(event, bookId).run();
  return json({ ok: true }, 202, cors.headers);
}
