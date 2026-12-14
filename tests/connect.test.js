/* 📲 Connect WhatsApp: the guided setup in the Google Sheet (backend section 10).
 * A fake Meta (Graph API) and a fake Cloudflare relay behave like the real ones: Meta checks the webhook address
 * with the verify token, the relay checks Meta's signature and passes events to Apps Script with RELAY_SECRET.
 * The story below is a real first setup, including the usual mistakes, one at a time. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { World } = require("./world");

const GRAPH = "https://graph.facebook.com/v25.0/";
const RELAY = "https://saqi-relay.team.workers.dev/";
const EXEC = "https://script.google.com/macros/s/TEST/exec";

function connectWorld() {
  const w = new World({ wa: false });
  const meta = { appId: "777", appSecret: "APPSECRET", token: "EAAtoken", wabaId: "999", phoneId: "1111", expires: 0,
    scopes: ["whatsapp_business_messaging", "whatsapp_business_management"], sub: null, linked: false, templates: {}, templatePosts: 0 };
  const cf = { APPS_SCRIPT_URL: EXEC, RELAY_SECRET: "", WA_VERIFY_TOKEN: "", WA_APP_SECRET: "" };
  const bad190 = () => ({ code: 401, body: { error: { code: 190, message: "Invalid OAuth access token - Cannot parse access token" } } });
  function relay(url, method, o) {
    const u = new URL(url);
    if (method === "get") {
      if (u.searchParams.get("hub.mode") !== null) {
        return cf.WA_VERIFY_TOKEN && u.searchParams.get("hub.verify_token") === cf.WA_VERIFY_TOKEN ? { code: 200, body: u.searchParams.get("hub.challenge") } : { code: 403, body: "Verification failed" };
      }
      const settings = { APPS_SCRIPT_URL: !!cf.APPS_SCRIPT_URL, RELAY_SECRET: !!cf.RELAY_SECRET, WA_VERIFY_TOKEN: !!cf.WA_VERIFY_TOKEN, WA_APP_SECRET: !!cf.WA_APP_SECRET };
      return { code: 200, body: { ok: Object.values(settings).every(Boolean), app: "Saqi relay", settings } };
    }
    const raw = String(o.payload);
    const sig = "sha256=" + crypto.createHmac("sha256", cf.WA_APP_SECRET || "-").update(raw, "utf8").digest("hex");
    if ((o.headers || {})["X-Hub-Signature-256"] !== sig) return { code: 401, body: "Bad signature" };
    if (cf.APPS_SCRIPT_URL === EXEC) w.env.post({ kind: "wa", secret: cf.RELAY_SECRET, payload: JSON.parse(raw) });
    return { code: 200, body: "EVENT_RECEIVED" };
  }
  const orig = w.env.fetchHandler;
  w.env.fetchHandler = (url, o, body) => {
    const method = String(o.method || "get").toLowerCase();
    if (url.startsWith(RELAY)) return relay(url, method, o);
    if (url.startsWith(EXEC + "?")) {                          // the published web app (its own copy of the code)
      if (meta.oldDeployment) return { code: 200, body: { ok: true, app: "Saqi", version: "1.0.0", build: "0ld0ld0ld0" } };
      return { code: 200, body: w.ctx.doGet({ parameter: Object.fromEntries(new URL(url).searchParams) }).getContent() };
    }
    if (url.startsWith(GRAPH) && !url.startsWith(GRAPH + "1111/messages")) {
      const path = url.slice(GRAPH.length).split("?")[0], q = new URL(url).searchParams;
      const userOk = (o.headers || {}).Authorization === "Bearer " + meta.token;
      const appOk = (q.get("access_token") || (body && body.access_token)) === meta.appId + "|" + meta.appSecret;
      if (path === meta.phoneId && method === "get") return userOk ? { code: 200, body: { display_phone_number: "+1 555-000-1111", verified_name: "Saqi Test", quality_rating: "GREEN", id: meta.phoneId } } : bad190();
      if (path === "debug_token") {
        if (!appOk) return { code: 400, body: { error: { code: 190, message: "Invalid OAuth access token signature." } } };
        return { code: 200, body: { data: { app_id: meta.appId, type: "SYSTEM_USER", is_valid: true, expires_at: meta.expires, scopes: meta.scopes,
          granular_scopes: [{ scope: "whatsapp_business_management", target_ids: ["555", meta.wabaId] }, { scope: "whatsapp_business_messaging", target_ids: [meta.wabaId] }] } } };
      }
      if (/^\d+\/phone_numbers$/.test(path)) return userOk ? { code: 200, body: { data: path.startsWith(meta.wabaId + "/") ? [{ id: meta.phoneId }] : [{ id: "4242" }] } } : bad190();
      if (path === meta.appId + "/subscriptions" && method === "post") {
        if (!appOk) return bad190();
        const ch = "c" + Math.random().toString(36).slice(2);      // Meta checks the address at once
        const v = relay(body.callback_url + "?hub.mode=subscribe&hub.verify_token=" + encodeURIComponent(body.verify_token) + "&hub.challenge=" + ch, "get", {});
        if (v.code !== 200 || v.body !== ch) return { code: 400, body: { error: { code: 2200, message: "(#2200) Callback verification failed with the following errors: HTTP Status Code = 403" } } };
        meta.sub = { object: body.object, callback_url: body.callback_url, active: true, fields: [{ name: body.fields, version: "v25.0" }] };
        return { code: 200, body: { success: true } };
      }
      if (path === meta.appId + "/subscriptions") return appOk ? { code: 200, body: { data: meta.sub ? [meta.sub] : [] } } : bad190();
      if (path === meta.wabaId + "/subscribed_apps" && method === "post") { if (!userOk) return bad190(); meta.linked = true; return { code: 200, body: { success: true } }; }
      if (path === meta.wabaId + "/subscribed_apps") return { code: 200, body: { data: meta.linked ? [{ whatsapp_business_api_data: { id: meta.appId, name: "Saqi" } }] : [] } };
      if (path === meta.wabaId + "/message_templates" && method === "post") {
        assert.strictEqual(body.category, "UTILITY"); assert.strictEqual(body.components[0].example.body_text[0].length, 1);
        meta.templatePosts++; meta.templates[body.language] = { body, status: "PENDING" };
        return { code: 200, body: { id: "T" + meta.templatePosts, status: "PENDING", category: "UTILITY" } };
      }
      if (path === meta.wabaId + "/message_templates") return { code: 200, body: { data: Object.keys(meta.templates).map((L) => ({ name: "saqi_wake", language: L, status: meta.templates[L].status })) } };
    }
    if (url.startsWith(GRAPH + "1111/messages")) {             // sending needs the token Saqi saved
      if ((o.headers || {}).Authorization !== "Bearer " + meta.token) return bad190();
      o = Object.assign({}, o, { headers: Object.assign({}, o.headers, { Authorization: "Bearer TEST_TOKEN" }) });
    }
    return orig(url, o, body);
  };
  return { w, meta, cf, run: (inp, mode) => w.ctx.waConnect_(inp || {}, mode || {}) };
}
const last = (r) => r.steps[r.steps.length - 1];
const ticks = (w) => w.ctx.ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "tick").length;

test("📲 Connect WhatsApp: a first setup with the usual mistakes, explained one at a time, ends connected", () => {
  const { w, meta, cf, run } = connectWorld();

  let r = run({ token: "EAAwrong", phoneId: "1111" });
  assert.strictEqual(last(r).s, "bad");
  assert.match(last(r).fix, /access token is wrong/);

  r = run({ token: meta.token, phoneId: "1111", appId: "777", appSecret: "typo" });
  assert.match(last(r).msg, /did not accept the App ID and App secret/);

  r = run({ token: meta.token, phoneId: "1111", appId: "777", appSecret: "APPSECRET" });
  assert.strictEqual(last(r).s, "next", "without a relay address it shows what Cloudflare needs");
  assert.strictEqual(w.env.props.WA_NUMBER, "15550001111", "the number for invite links is filled in by itself");
  assert.strictEqual(w.env.props.WA_WABA_ID, "999", "the right WhatsApp Business Account is found by itself");
  assert.deepStrictEqual(Object.keys(r.cloudflare), ["APPS_SCRIPT_URL", "RELAY_SECRET", "WA_VERIFY_TOKEN", "WA_APP_SECRET"]);
  assert.strictEqual(r.cloudflare.APPS_SCRIPT_URL, EXEC);
  assert.ok(r.cloudflare.WA_VERIFY_TOKEN.length >= 20 && r.cloudflare.RELAY_SECRET.length >= 20);
  assert.strictEqual(r.cloudflare.WA_APP_SECRET, "APPSECRET");

  r = run({ relayUrl: "saqi-relay.team.workers.dev" });
  assert.match(last(r).msg, /must look like https:/);
  r = run({ relayUrl: "https://saqi-relay.team.workers.dev" });
  assert.match(last(r).msg, /still needs: RELAY_SECRET, WA_VERIFY_TOKEN, WA_APP_SECRET/);

  Object.assign(cf, { RELAY_SECRET: r.cloudflare.RELAY_SECRET, WA_VERIFY_TOKEN: "typed-it-wrong", WA_APP_SECRET: "OLDSECRET" });
  meta.oldDeployment = true;
  r = run({});
  assert.match(last(r).msg, /older copy of Saqi's code/, "forgetting 'New version' after pasting new code is caught");
  assert.match(last(r).fix, /Version: New version/);
  meta.oldDeployment = false;
  r = run({});
  assert.match(last(r).msg, /WA_VERIFY_TOKEN is different/);
  cf.WA_VERIFY_TOKEN = r.cloudflare.WA_VERIFY_TOKEN;
  r = run({});
  assert.match(last(r).msg, /WA_APP_SECRET is different/);
  Object.assign(cf, { WA_APP_SECRET: "APPSECRET", RELAY_SECRET: "an-old-secret" });
  r = run({});
  assert.match(last(r).msg, /does not reach Saqi/);
  assert.match(last(r).fix, /APPS_SCRIPT_URL and RELAY_SECRET/);
  assert.strictEqual(meta.sub, null, "Meta's webhook is only set once the relay passes its test");

  cf.RELAY_SECRET = r.cloudflare.RELAY_SECRET;
  w.allow = ["971501234567"];
  r = run({ testNumber: "050 123 4567" });
  assert.strictEqual(r.ok, true, JSON.stringify(r.steps, null, 1));
  assert.ok(r.steps.some((s) => /relay works end to end/.test(s.msg)));
  assert.deepStrictEqual([meta.sub.object, meta.sub.callback_url, meta.sub.fields[0].name], ["whatsapp_business_account", RELAY, "messages"], "Meta now sends messages to the relay");
  assert.strictEqual(meta.linked, true, "the WhatsApp account is linked to the app");
  assert.deepStrictEqual(Object.keys(meta.templates).sort(), ["ar", "bn", "en", "hi", "ur"], "wake-up template submitted in 5 languages");
  assert.strictEqual(meta.templates.ur.body.components[1].buttons[0].text, "پلان دکھائیں");
  assert.strictEqual(w.env.props.WAKE_TEMPLATE, "saqi_wake");
  assert.strictEqual(ticks(w), 1, "the clock is started");
  const hello = w.sent.filter((m) => m.type === "template" && m.template.name === "hello_world");
  assert.deepStrictEqual(hello.map((m) => m.to), ["971501234567"], "the test message goes to your phone");

  r = run({});
  assert.strictEqual(r.ok, true, "running it again is safe");
  assert.strictEqual(meta.templatePosts, 5, "no duplicate templates");
  assert.strictEqual(ticks(w), 1, "no second clock");

  meta.templates.en.status = "APPROVED";
  const lines = w.ctx.checkSetup();
  assert.ok(lines.some((l) => /✅ The relay works end to end/.test(l)), lines.join("\n"));
  assert.ok(lines.some((l) => /saqi_wake: .*en approved/.test(l)));
  assert.ok(lines.some((l) => /✅ Meta sends WhatsApp messages to the relay/.test(l)));
});

test("📲 Connect WhatsApp: real WhatsApp messages flow in through the relay once connected", () => {
  const { w, meta, cf, run } = connectWorld();
  run({ token: meta.token, phoneId: "1111", appId: "777", appSecret: "APPSECRET" });
  Object.assign(cf, { RELAY_SECRET: w.env.props.RELAY_SECRET, WA_VERIFY_TOKEN: w.env.props.WA_VERIFY_TOKEN, WA_APP_SECRET: "APPSECRET" });
  assert.strictEqual(run({ relayUrl: RELAY }).ok, true);
  w.createFarm();
  const before = w.sent.length;
  const event = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "999", changes: [{ field: "messages", value: { messaging_product: "whatsapp",
    metadata: { display_phone_number: "15550001111", phone_number_id: "1111" }, contacts: [{ profile: { name: "Ravi" }, wa_id: "971509998877" }],
    messages: [{ from: "971509998877", id: "wamid.IN1", timestamp: String(Math.floor(w.now() / 1000)), type: "text", text: { body: "JOIN " + w.farm.code } }] } }] }] });
  const sig = "sha256=" + crypto.createHmac("sha256", "APPSECRET").update(event, "utf8").digest("hex");
  w.lastIn["971509998877"] = w.now();
  const res = w.env.fetchHandler(RELAY, { method: "post", payload: event, headers: { "X-Hub-Signature-256": sig } });
  assert.strictEqual(res.code, 200);
  const replies = w.sent.slice(before).filter((m) => m.to === "971509998877");
  assert.ok(replies.length >= 1, "the worker who sent JOIN gets an answer");
});

test("📲 Connect WhatsApp: warns about a token that expires soon and stops on a missing permission", () => {
  const { meta, run } = connectWorld();
  meta.expires = Math.floor(Date.parse("2026-12-11T04:00:00+04:00") / 1000);
  let r = run({ token: meta.token, phoneId: "1111", appId: "777", appSecret: "APPSECRET" });
  const warn = r.steps.find((s) => s.s === "warn");
  assert.ok(warn && /stops working on 11 Dec/.test(warn.msg) && /permanent token/.test(warn.fix), JSON.stringify(r.steps));
  meta.scopes = ["whatsapp_business_messaging"];
  r = run({});
  assert.match(last(r).msg, /missing the permission whatsapp_business_management/);
});

test("📲 Connect WhatsApp: when Google hands Saqi the private /dev address, the owner pastes the real /exec one", () => {
  const { w, meta, cf, run } = connectWorld();
  const DEV = "https://script.google.com/macros/s/HEADDEPLOY/dev";
  w.ctx.ScriptApp.getService = () => ({ getUrl: () => DEV });
  let r = run({ token: meta.token, phoneId: "1111", appId: "777", appSecret: "APPSECRET" });
  assert.match(last(r).msg, /private test address \(ending in \/dev\)/);
  assert.match(last(r).fix, /Web app address box/);
  r = run({ webAppUrl: "https://script.google.com/macros/s/TEST/dev" });
  assert.match(last(r).msg, /must end in \/exec/);
  assert.strictEqual(w.env.props.WEB_APP_URL, undefined, "a wrong address is not saved");
  r = run({ webAppUrl: " " + EXEC + " " });
  assert.strictEqual(last(r).s, "next", JSON.stringify(r.steps));
  assert.strictEqual(r.cloudflare.APPS_SCRIPT_URL, EXEC, "Cloudflare gets the pasted /exec address");
  assert.strictEqual(w.env.props.WEB_APP_URL, EXEC);
  r = run({});
  assert.strictEqual(r.cloudflare.APPS_SCRIPT_URL, EXEC, "the saved address is kept for the next run");
  assert.ok(w.ctx.connectHtml_().includes('"webAppUrl":"' + EXEC + '"'), "the form shows the saved address");
  Object.assign(cf, { RELAY_SECRET: r.cloudflare.RELAY_SECRET, WA_VERIFY_TOKEN: r.cloudflare.WA_VERIFY_TOKEN, WA_APP_SECRET: "APPSECRET" });
  w.allow = ["971501234567"];
  r = run({ relayUrl: RELAY, testNumber: "050 123 4567" });
  assert.strictEqual(r.ok, true, JSON.stringify(r.steps, null, 1));
});
