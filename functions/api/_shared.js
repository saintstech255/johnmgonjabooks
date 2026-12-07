const encoder = new TextEncoder();

export function corsHeadersFor(request, env) {
  const origin = request.headers.get("Origin") || "";
  const requestOrigin = new URL(request.url).origin;
  const allowedOrigins = (env.ADMIN_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
  const allowed = !origin || origin === requestOrigin || allowedOrigins.includes(origin);
  return {
    allowed,
    headers: {
      Vary: "Origin",
      ...(origin && allowed ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400"
    }
  };
}

export async function verifySession(secret, token) {
  if (!secret || !token || !token.includes(".")) return false;
  const [payload, signatureHex, ...extra] = token.split(".");
  if (!payload || !signatureHex || extra.length || !/^[a-f0-9]{64}$/i.test(signatureHex)) return false;
  try {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signature = new Uint8Array(signatureHex.match(/.{2}/g).map(part => parseInt(part, 16)));
    const valid = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(payload));
    if (!valid) return false;
    const session = JSON.parse(atob(payload));
    return session.role === "admin" && Number.isFinite(session.exp) && Date.now() < session.exp;
  } catch {
    return false;
  }
}

export async function isAuthorized(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.replace(/^Bearer\\s+/i, "").trim();
  return !!token && await verifySession(env.ADMIN_TOKEN, token);
}

function validUrl(value, allowDataImage = false) {
  if (typeof value !== "string" || value.length > 2048) return false;
  if (allowDataImage && /^data:image\\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)) return value.length <= 1_500_000;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function cleanBook(body) {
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
  if (!validUrl(book.cover_url, true)) return { error: "Cover must be a valid HTTP(S) image URL or supported image upload." };
  if (!validUrl(book.buy_url)) return { error: "Buy link must be a valid HTTP(S) URL." };
  return { book };
}

export function json(data, status, headers) {
  return Response.json(data, { status: status || 200, headers: headers || {} });
}

export function preflight(request, env) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  return new Response(null, { status: 204, headers: cors.headers });
}
