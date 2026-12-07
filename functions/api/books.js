import { corsHeadersFor, isAuthorized, cleanBook, json, preflight } from "./_shared.js";

export async function onRequestOptions({ request, env }) {
  return preflight(request, env);
}

export async function onRequestGet({ request, env }) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  const section = new URL(request.url).searchParams.get("section");
  const query = section
    ? env.DB.prepare("SELECT * FROM books WHERE section = ? ORDER BY id DESC").bind(section)
    : env.DB.prepare("SELECT * FROM books ORDER BY id DESC");
  const { results } = await query.all();
  return json({ books: results || [] }, 200, cors.headers);
}

export async function onRequestPost({ request, env }) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  if (!(await isAuthorized(request, env))) return json({ error: "Tafadhali log in kwanza au hakiki session yako." }, 401, cors.headers);
  const size = Number(request.headers.get("Content-Length") || 0);
  if (size > 2_000_000) return json({ error: "Picha ni kubwa sana. Tumia picha ndogo au URL." }, 413, cors.headers);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON body." }, 400, cors.headers); }
  const checked = cleanBook(body || {});
  if (checked.error) return json({ error: checked.error }, 400, cors.headers);
  const b = checked.book;
  const inserted = await env.DB.prepare(
    "INSERT INTO books (title, author, section, status, description, cover_url, buy_url) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *"
  ).bind(b.title, b.author, b.section, b.status, b.description, b.cover_url, b.buy_url).first();
  return json({ message: "Kitabu kimehifadhiwa!", book: inserted }, 201, cors.headers);
}
