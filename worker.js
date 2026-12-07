const encoder = new TextEncoder();

async function signSession(secret, expMs) {
  const payload = btoa(JSON.stringify({ role: "admin", exp: expMs }));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const hex = Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${payload}.${hex}`;
}

async function verifySession(secret, token) {
  if (!secret || !token || !token.includes(".")) return false;
  const [payload, signatureHex, ...extra] = token.split(".");
  if (!payload || !signatureHex || extra.length) return false;
  if (!/^[a-f0-9]{64}$/i.test(signatureHex)) return false;
  try {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signature = new Uint8Array(signatureHex.match(/.{2}/g).map((part) => parseInt(part, 16)));
    const valid = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(payload));
    if (!valid) return false;
    const session = JSON.parse(atob(payload));
    return session.role === "admin" && Number.isFinite(session.exp) && Date.now() < session.exp;
  } catch {
    return false;
  }
}

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

function validUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  if (value.startsWith("data:image/")) return /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value) && value.length <= 5_500_000;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function cleanBook(body) {
  const book = {
    title: typeof body.title === "string" ? body.title.trim() : "",
    author: typeof body.author === "string" ? body.author.trim() : "",
    section: body.section === "other_authors" ? "other_authors" : "my_books",
    status: typeof body.status === "string" ? body.status.trim() : "",
    description: typeof body.description === "string" ? body.description.trim() : "",
    cover_url: typeof body.cover_url === "string" ? body.cover_url.trim() : "",
    buy_url: typeof body.buy_url === "string" ? body.buy_url.trim() : ""
  };
  if (!book.title || book.title.length > 180) return { error: "Title is required and must be under 180 characters." };
  if (!book.author || book.author.length > 140) return { error: "Author is required and must be under 140 characters." };
  if (!book.description || book.description.length > 5000) return { error: "Description is required and must be under 5,000 characters." };
  if (book.status.length > 120) return { error: "Status must be under 120 characters." };
  if (!validUrl(book.cover_url)) return { error: "Cover must be a valid HTTP(S) image URL or supported image upload." };
  if (!validUrl(book.buy_url)) return { error: "Buy link must be a valid HTTP(S) URL." };
  return { book };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowedOrigins = (env.ADMIN_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean);
    const allowed = !origin || origin === url.origin || allowedOrigins.includes(origin);
    const corsHeaders = {
      "Vary": "Origin",
      ...(origin && allowed ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400"
    };
    if (!allowed) return json({ error: "Origin not allowed." }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

    async function authorized() {
      const header = request.headers.get("Authorization") || "";
      const token = header.replace(/^Bearer\s+/i, "").trim();
      return !!token && await verifySession(env.ADMIN_TOKEN, token);
    }

    if (url.pathname === "/api/login" && request.method === "POST") {
      try {
        const body = await request.json();
        const password = typeof body.password === "string" ? body.password : "";
        if (!env.ADMIN_TOKEN) return json({ error: "ADMIN_TOKEN haijawekwa kwenye Worker." }, 500, corsHeaders);
        if (!password || password.length > 512 || password !== env.ADMIN_TOKEN) return json({ error: "Nenosiri si sahihi. Jaribu tena." }, 401, corsHeaders);
        const expiresAt = Date.now() + 6 * 60 * 60 * 1000;
        return json({ token: await signSession(env.ADMIN_TOKEN, expiresAt), expiresAt }, 200, corsHeaders);
      } catch {
        return json({ error: "Ombi la login halijakamilika." }, 400, corsHeaders);
      }
    }

    if (url.pathname === "/api/books" && request.method === "GET") {
      const section = url.searchParams.get("section");
      const query = section ? env.DB.prepare("SELECT * FROM books WHERE section = ? ORDER BY id DESC").bind(section) : env.DB.prepare("SELECT * FROM books ORDER BY id DESC");
      const { results } = await query.all();
      return json({ books: results || [] }, 200, corsHeaders);
    }

    if (url.pathname === "/api/books" && (request.method === "POST" || request.method === "PUT")) {
      if (!(await authorized())) return json({ error: "Tafadhali log in kwanza au hakiki session yako." }, 401, corsHeaders);
      const length = Number(request.headers.get("Content-Length") || 0);
      if (length > 6_000_000) return json({ error: "Picha ni kubwa sana. Tumia picha ndogo au URL." }, 413, corsHeaders);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON body." }, 400, corsHeaders); }
      const checked = cleanBook(body || {});
      if (checked.error) return json({ error: checked.error }, 400, corsHeaders);
      const b = checked.book;
      if (request.method === "POST") {
        const saved = await env.DB.prepare("INSERT INTO books (title, author, section, status, description, cover_url, buy_url) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *")
          .bind(b.title, b.author, b.section, b.status, b.description, b.cover_url, b.buy_url).first();
        return json({ message: "Kitabu kimehifadhiwa!", book: saved }, 201, corsHeaders);
      }
      return json({ error: "Use /api/books/:id to update a book." }, 400, corsHeaders);
    }

    const bookRoute = url.pathname.match(/^\/api\/books\/(\d+)$/);
    if (bookRoute && request.method === "PUT") {
      if (!(await authorized())) return json({ error: "Unauthorized" }, 401, corsHeaders);
      const length = Number(request.headers.get("Content-Length") || 0);
      if (length > 6_000_000) return json({ error: "Picha ni kubwa sana. Tumia picha ndogo au URL." }, 413, corsHeaders);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON body." }, 400, corsHeaders); }
      const checked = cleanBook(body || {});
      if (checked.error) return json({ error: checked.error }, 400, corsHeaders);
      const b = checked.book;
      const saved = await env.DB.prepare("UPDATE books SET title = ?, author = ?, section = ?, status = ?, description = ?, cover_url = ?, buy_url = ? WHERE id = ? RETURNING *")
        .bind(b.title, b.author, b.section, b.status, b.description, b.cover_url, b.buy_url, Number(bookRoute[1])).first();
      if (!saved) return json({ error: "Kitabu hakijapatikana." }, 404, corsHeaders);
      return json({ message: "Kitabu kimesasishwa.", book: saved }, 200, corsHeaders);
    }

    if (bookRoute && request.method === "DELETE") {
      if (!(await authorized())) return json({ error: "Unauthorized" }, 401, corsHeaders);
      const result = await env.DB.prepare("DELETE FROM books WHERE id = ?").bind(Number(bookRoute[1])).run();
      if (!result.meta?.changes) return json({ error: "Kitabu hakijapatikana." }, 404, corsHeaders);
      return json({ message: "Kitabu kimefutwa." }, 200, corsHeaders);
    }

    if (url.pathname === "/api/analytics/event" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid event." }, 400, corsHeaders); }
      const event = ["book_view", "buy_click"].includes(body.event) ? body.event : null;
      const bookId = Number.isInteger(Number(body.book_id)) && Number(body.book_id) > 0 ? Number(body.book_id) : null;
      if (!event || !bookId) return json({ error: "Invalid analytics event." }, 400, corsHeaders);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS book_analytics (id INTEGER PRIMARY KEY AUTOINCREMENT, book_id INTEGER NOT NULL, event TEXT NOT NULL CHECK(event IN ('book_view','buy_click')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
      await env.DB.prepare("INSERT INTO book_analytics (book_id, event) SELECT id, ? FROM books WHERE id = ?").bind(event, bookId).run();
      return json({ ok: true }, 202, corsHeaders);
    }

    if (url.pathname === "/api/analytics" && request.method === "GET") {
      if (!(await authorized())) return json({ error: "Unauthorized" }, 401, corsHeaders);
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS book_analytics (id INTEGER PRIMARY KEY AUTOINCREMENT, book_id INTEGER NOT NULL, event TEXT NOT NULL CHECK(event IN ('book_view','buy_click')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
      const { results } = await env.DB.prepare("SELECT b.id, b.title, SUM(CASE WHEN a.event = 'book_view' THEN 1 ELSE 0 END) AS views, SUM(CASE WHEN a.event = 'buy_click' THEN 1 ELSE 0 END) AS buy_clicks FROM books b LEFT JOIN book_analytics a ON a.book_id = b.id GROUP BY b.id, b.title ORDER BY views DESC, buy_clicks DESC").all();
      const totals = await env.DB.prepare("SELECT COUNT(CASE WHEN event = 'book_view' THEN 1 END) AS views, COUNT(CASE WHEN event = 'buy_click' THEN 1 END) AS buy_clicks FROM book_analytics").first();
      return json({ books: results || [], totals: totals || { views: 0, buy_clicks: 0 } }, 200, corsHeaders);
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404, headers: corsHeaders });
  }
};
