import { corsHeadersFor, isAuthorized, cleanBook, json, preflight } from "../_shared.js";

export async function onRequestOptions({ request, env }) {
  return preflight(request, env);
}

export async function onRequestPut({ request, env, params }) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  if (!(await isAuthorized(request, env))) return json({ error: "Unauthorized" }, 401, cors.headers);
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return json({ error: "Book ID haikupatikana." }, 400, cors.headers);
  const size = Number(request.headers.get("Content-Length") || 0);
  if (size > 2_000_000) return json({ error: "Picha ni kubwa sana. Tumia picha ndogo au URL." }, 413, cors.headers);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON body." }, 400, cors.headers); }
  const checked = cleanBook(body || {});
  if (checked.error) return json({ error: checked.error }, 400, cors.headers);
  const b = checked.book;
  const updated = await env.DB.prepare(
    "UPDATE books SET title = ?, author = ?, section = ?, status = ?, description = ?, cover_url = ?, buy_url = ? WHERE id = ? RETURNING *"
  ).bind(b.title, b.author, b.section, b.status, b.description, b.cover_url, b.buy_url, id).first();
  if (!updated) return json({ error: "Kitabu hakikupatikana kwenye database." }, 404, cors.headers);
  return json({ message: "Taarifa za kitabu zimesasishwa!", book: updated }, 200, cors.headers);
}

export async function onRequestDelete({ request, env, params }) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  if (!(await isAuthorized(request, env))) return json({ error: "Unauthorized" }, 401, cors.headers);
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return json({ error: "Book ID haikupatikana." }, 400, cors.headers);
  const result = await env.DB.prepare("DELETE FROM books WHERE id = ?").bind(id).run();
  if (!result.meta?.changes) return json({ error: "Kitabu hakikupatikana kwenye database." }, 404, cors.headers);
  return json({ message: "Kitabu kimefutwa." }, 200, cors.headers);
}
