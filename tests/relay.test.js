/* Tests for the Cloudflare relay (relay/worker.js), run in Node with Node's own fetch/crypto. */
"use strict";
const test = require("node:test");
const assert = require("assert");
const crypto = require("crypto");
const path = require("path");
const { pathToFileURL } = require("url");

const ENV = { APPS_SCRIPT_URL: "https://script.google.com/macros/s/TEST/exec", RELAY_SECRET: "RELAY123", WA_VERIFY_TOKEN: "verify-me-please", WA_APP_SECRET: "app-secret-xyz", RETRY_DELAY_MS: "1" };
const load = () => import(pathToFileURL(path.join(__dirname, "..", "relay", "worker.js")).href);
const sign = (raw, secret = ENV.WA_APP_SECRET) => "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
const message = { object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { metadata: { phone_number_id: "1111" }, messages: [{ from: "923001234567", id: "wamid.A", timestamp: "1765338000", type: "text", text: { body: "شروع" } }] } }] }] };

function harness(answers) {
  const calls = [], waits = [];
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    const a = answers.shift() || { ok: true };
    if (a instanceof Error) throw a;
    return new Response(JSON.stringify(a), { status: 200 });
  };
  return { calls, ctx: { waitUntil: (p) => waits.push(p) }, settle: () => Promise.all(waits), restore: () => { global.fetch = realFetch; } };
}
const post = (raw, headers = {}) => new Request("https://saqi-relay.example.workers.dev/", { method: "POST", body: raw, headers: Object.assign({ "content-type": "application/json" }, headers) });

test("Meta's webhook verification gets the exact challenge back", async () => {
  const w = (await load()).default, h = harness([]);
  try {
    const ok = await w.fetch(new Request("https://x.dev/?hub.mode=subscribe&hub.verify_token=verify-me-please&hub.challenge=1158201444"), ENV, h.ctx);
    assert.strictEqual(ok.status, 200); assert.strictEqual(await ok.text(), "1158201444");
    const bad = await w.fetch(new Request("https://x.dev/?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1"), ENV, h.ctx);
    assert.strictEqual(bad.status, 403);
    const health = await (await w.fetch(new Request("https://x.dev/"), ENV, h.ctx)).json();
    assert.deepStrictEqual(health, { ok: true, app: "Saqi relay", settings: { APPS_SCRIPT_URL: true, RELAY_SECRET: true, WA_VERIFY_TOKEN: true, WA_APP_SECRET: true } });
    const partial = await (await w.fetch(new Request("https://x.dev/"), { WA_VERIFY_TOKEN: "x" }, h.ctx)).json();
    assert.strictEqual(partial.ok, false);
  } finally { h.restore(); }
});

test("only messages signed by Meta are passed on, with the relay secret", async () => {
  const w = (await load()).default, h = harness([{ ok: true }]);
  try {
    const raw = JSON.stringify(message);
    assert.strictEqual((await w.fetch(post(raw), ENV, h.ctx)).status, 401, "no signature");
    assert.strictEqual((await w.fetch(post(raw, { "x-hub-signature-256": sign(raw, "wrong") }), ENV, h.ctx)).status, 401, "wrong secret");
    assert.strictEqual((await w.fetch(post(raw, { "x-hub-signature-256": sign(raw + " ") }), ENV, h.ctx)).status, 401, "body changed");
    assert.strictEqual(h.calls.length, 0);
    const res = await w.fetch(post(raw, { "x-hub-signature-256": sign(raw) }), ENV, h.ctx);
    assert.strictEqual(res.status, 200); assert.strictEqual(await res.text(), "EVENT_RECEIVED");
    await h.settle();
    assert.strictEqual(h.calls.length, 1);
    assert.strictEqual(h.calls[0].url, ENV.APPS_SCRIPT_URL);
    assert.deepStrictEqual(h.calls[0].body, { kind: "wa", secret: "RELAY123", payload: message });
    assert.strictEqual(h.calls[0].opts.headers["content-type"], "text/plain;charset=utf-8", "text/plain avoids a CORS preflight");
  } finally { h.restore(); }
});

test("receipts Saqi does not need are dropped; read and failed ones are kept", async () => {
  const mod = await load();
  const st = (s) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { statuses: [{ id: "w", status: s, recipient_id: "1" }] } }] }] });
  assert.strictEqual(mod.worthForwarding(st("sent")), false);
  assert.strictEqual(mod.worthForwarding(st("delivered")), false);
  assert.strictEqual(mod.worthForwarding(st("read")), true);
  assert.strictEqual(mod.worthForwarding(st("failed")), true);
  const h = harness([]);
  try {
    const raw = JSON.stringify(st("delivered"));
    assert.strictEqual((await mod.default.fetch(post(raw, { "x-hub-signature-256": sign(raw) }), ENV, h.ctx)).status, 200);
    await h.settle();
    assert.strictEqual(h.calls.length, 0);
  } finally { h.restore(); }
});

test("a busy Apps Script is retried once; a wrong secret is not retried", async () => {
  const mod = await load();
  let h = harness([{ ok: false, error: "busy" }, { ok: true }]);
  try { assert.strictEqual(await mod.forward(ENV, message), true); assert.strictEqual(h.calls.length, 2); } finally { h.restore(); }
  h = harness([new Error("network down"), { ok: true }]);
  try { assert.strictEqual(await mod.forward(ENV, message), true); assert.strictEqual(h.calls.length, 2); } finally { h.restore(); }
  h = harness([{ ok: false, error: "forbidden" }]);
  try { assert.strictEqual(await mod.forward(ENV, message), false); assert.strictEqual(h.calls.length, 1); } finally { h.restore(); }
});

test("bad requests are refused politely", async () => {
  const w = (await load()).default, h = harness([]);
  try {
    assert.strictEqual((await w.fetch(new Request("https://x.dev/", { method: "PUT", body: "x" }), ENV, h.ctx)).status, 405);
    assert.strictEqual((await w.fetch(post("{}"), { WA_VERIFY_TOKEN: "x" }, h.ctx)).status, 500);
    const big = "x".repeat(600 * 1024);
    assert.strictEqual((await w.fetch(post(big, { "x-hub-signature-256": sign(big) }), ENV, h.ctx)).status, 413);
    const notJson = "{oops";
    assert.strictEqual((await w.fetch(post(notJson, { "x-hub-signature-256": sign(notJson) }), ENV, h.ctx)).status, 400);
    const other = JSON.stringify({ object: "page", entry: [] });
    assert.strictEqual((await w.fetch(post(other, { "x-hub-signature-256": sign(other) }), ENV, h.ctx)).status, 200);
    await h.settle();
    assert.strictEqual(h.calls.length, 0);
  } finally { h.restore(); }
});
