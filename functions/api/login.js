import { corsHeadersFor, json, preflight } from "./_shared.js";

const encoder = new TextEncoder();

async function signSession(secret, expiresAt) {
  const payload = btoa(JSON.stringify({ role: "admin", exp: expiresAt }));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const hex = Array.from(new Uint8Array(signature)).map(byte => byte.toString(16).padStart(2, "0")).join("");
  return `${payload}.${hex}`;
}

export async function onRequestOptions({ request, env }) {
  return preflight(request, env);
}

export async function onRequestPost({ request, env }) {
  const cors = corsHeadersFor(request, env);
  if (!cors.allowed) return json({ error: "Origin not allowed." }, 403, cors.headers);
  try {
    const body = await request.json();
    const password = typeof body.password === "string" ? body.password : "";
    if (!env.ADMIN_TOKEN) return json({ error: "ADMIN_TOKEN haijawekwa kwenye Cloudflare Pages." }, 500, cors.headers);
    if (!password || password.length > 512 || password !== env.ADMIN_TOKEN) return json({ error: "Nenosiri si sahihi. Jaribu tena." }, 401, cors.headers);
    const expiresAt = Date.now() + 6 * 60 * 60 * 1000;
    return json({ token: await signSession(env.ADMIN_TOKEN, expiresAt), expiresAt }, 200, cors.headers);
  } catch {
    return json({ error: "Ombi la login halijakamilika." }, 400, cors.headers);
  }
}
