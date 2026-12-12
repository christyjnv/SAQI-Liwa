/**
 * Saqi WhatsApp relay — a free Cloudflare Worker between Meta (WhatsApp Cloud API) and Google Apps Script.
 *
 * Why it exists: Meta's webhook must (a) answer the verification request with the exact challenge
 * text and (b) get "200 OK" quickly. Apps Script answers every request with a redirect and cannot read
 * request headers, so it cannot check that a message really came from Meta. This Worker:
 *   1. answers Meta's verification (GET with hub.mode / hub.verify_token / hub.challenge),
 *   2. checks every POST is signed by Meta (X-Hub-Signature-256 = HMAC-SHA256 of the body with your App Secret),
 *   3. replies 200 at once, then passes the event to Apps Script with RELAY_SECRET (retrying once if busy),
 *   4. skips "sent/delivered" receipts that Saqi does not need, so Apps Script stays fast and free.
 *
 * Settings (Cloudflare → Workers & Pages → saqi-relay → Settings → Variables and Secrets):
 *   APPS_SCRIPT_URL   your Apps Script web app address, ending in /exec
 *   RELAY_SECRET      the same text Apps Script shows in 💧 Saqi → Set up the sheets
 *   WA_VERIFY_TOKEN   any long random text; type the same text in Meta → WhatsApp → Configuration → Verify token
 *   WA_APP_SECRET     Meta → App settings → Basic → App secret
 * Step by step: docs/SETUP.md, part 4.
 */
const MAX_BODY = 512 * 1024;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      if (mode !== null) {
        const token = url.searchParams.get("hub.verify_token") || "";
        const challenge = url.searchParams.get("hub.challenge") || "";
        if (mode === "subscribe" && env.WA_VERIFY_TOKEN && safeEqual(token, env.WA_VERIFY_TOKEN)) {
          return new Response(challenge, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
        }
        return new Response("Verification failed: the verify token does not match WA_VERIFY_TOKEN.", { status: 403 });
      }
      const ready = { APPS_SCRIPT_URL: !!env.APPS_SCRIPT_URL, RELAY_SECRET: !!env.RELAY_SECRET, WA_VERIFY_TOKEN: !!env.WA_VERIFY_TOKEN, WA_APP_SECRET: !!env.WA_APP_SECRET };
      return Response.json({ ok: Object.values(ready).every(Boolean), app: "Saqi relay", settings: ready });
    }

    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST" } });

    const missing = ["APPS_SCRIPT_URL", "RELAY_SECRET", "WA_APP_SECRET"].filter((k) => !env[k]);
    if (missing.length) return new Response("Relay is not configured yet: " + missing.join(", "), { status: 500 });

    if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return new Response("Too large", { status: 413 });
    const raw = await request.arrayBuffer();
    if (raw.byteLength > MAX_BODY) return new Response("Too large", { status: 413 });

    const signature = request.headers.get("x-hub-signature-256") || "";
    if (!(await validSignature(raw, signature, env.WA_APP_SECRET))) return new Response("Bad signature", { status: 401 });

    let body;
    try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response("Bad JSON", { status: 400 }); }
    if (!body || body.object !== "whatsapp_business_account") return new Response("Ignored", { status: 200 });

    if (worthForwarding(body)) ctx.waitUntil(forward(env, body));
    return new Response("EVENT_RECEIVED", { status: 200 });
  }
};

/* Saqi needs messages, and only the "read" and "failed" receipts. */
export function worthForwarding(body) {
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      if ((v.messages || []).length) return true;
      if ((v.statuses || []).some((s) => s.status === "failed" || s.status === "read")) return true;
    }
  }
  return false;
}

export async function validSignature(raw, header, secret) {
  if (!secret || typeof header !== "string" || !header.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, raw));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  return safeEqual(hex, header.slice(7).toLowerCase());
}

export function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* Apps Script answers with a redirect; fetch follows it and the JSON says whether Saqi accepted the event.
 * Saqi ignores a message it has already seen, so one retry is always safe. */
export async function forward(env, payload) {
  const body = JSON.stringify({ kind: "wa", secret: env.RELAY_SECRET, payload });
  const wait = Number(env.RETRY_DELAY_MS || 2000);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(env.APPS_SCRIPT_URL, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body, redirect: "follow" });
      const text = await res.text();
      let out = null;
      try { out = JSON.parse(text); } catch { out = null; }
      if (out && out.ok) return true;
      if (out && out.error === "forbidden") { console.error("Apps Script refused RELAY_SECRET: make it the same in Cloudflare and Apps Script."); return false; }
      console.warn(`Saqi attempt ${attempt}: Apps Script answered ${res.status} ${text.slice(0, 160)}`);
    } catch (err) {
      console.warn(`Saqi attempt ${attempt}: ${err}`);
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, wait));
  }
  return false;
}
