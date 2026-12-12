/*
 * A small fake world for Saqi's tests: a fake clock, a fake WhatsApp Cloud API that enforces
 * WhatsApp's real rules (24-hour window, test-number allow-list, button and list limits, templates),
 * fake Open-Meteo weather, a fake Gemini, and farm people who send messages and tap buttons.
 */
"use strict";
const assert = require("assert");
const crypto = require("crypto");
const { createEnv } = require("./apps-script-mock");

const GRAPH = "https://graph.facebook.com/v25.0/";
const len = (s) => String(s).length;   // UTF-16 units: the strictest way to count

function validatePayload(b) {
  assert.strictEqual(b.messaging_product, "whatsapp", "messaging_product");
  assert.match(String(b.to), /^\d{8,15}$/, "recipient must be digits with country code");
  switch (b.type) {
    case "text":
      assert.ok(len(b.text.body) >= 1 && len(b.text.body) <= 4096, "text length"); break;
    case "interactive": {
      const i = b.interactive;
      assert.ok(i && i.body && len(i.body.text) >= 1, "interactive body");
      if (i.type === "button") {
        assert.ok(len(i.body.text) <= 1024, "button body ≤ 1024");
        const bs = i.action.buttons;
        assert.ok(bs.length >= 1 && bs.length <= 3, "1–3 buttons");
        const titles = new Set(), ids = new Set();
        bs.forEach((x) => {
          assert.strictEqual(x.type, "reply");
          assert.ok(len(x.reply.title) >= 1 && len(x.reply.title) <= 20, `button title ≤ 20: "${x.reply.title}"`);
          assert.ok(len(x.reply.id) >= 1 && len(x.reply.id) <= 256, "button id ≤ 256");
          assert.ok(!titles.has(x.reply.title), `button titles must be unique: "${x.reply.title}"`); titles.add(x.reply.title);
          assert.ok(!ids.has(x.reply.id), "button ids must be unique"); ids.add(x.reply.id);
        });
      } else if (i.type === "list") {
        assert.ok(len(i.body.text) <= 4096, "list body ≤ 4096");
        assert.ok(len(i.action.button) >= 1 && len(i.action.button) <= 20, `list button ≤ 20: "${i.action.button}"`);
        const secs = i.action.sections;
        assert.ok(secs.length >= 1 && secs.length <= 10, "1–10 sections");
        const rows = [].concat(...secs.map((s) => { assert.ok(!s.title || len(s.title) <= 24, "section title ≤ 24"); return s.rows; }));
        assert.ok(rows.length >= 1 && rows.length <= 10, "1–10 rows in total");
        const titles = new Set(), ids = new Set();
        rows.forEach((r) => {
          assert.ok(len(r.title) >= 1 && len(r.title) <= 24, `row title ≤ 24: "${r.title}"`);
          assert.ok(len(r.id) >= 1 && len(r.id) <= 200, "row id ≤ 200");
          assert.ok(!r.description || len(r.description) <= 72, "row description ≤ 72");
          assert.ok(!titles.has(r.title), `row titles must be unique: "${r.title}"`); titles.add(r.title);
          assert.ok(!ids.has(r.id), "row ids must be unique"); ids.add(r.id);
        });
      } else assert.fail("unknown interactive type " + i.type);
      break;
    }
    case "audio": assert.ok(b.audio.id || /^https:\/\/.+\.ogg$/.test(b.audio.link), "audio needs an id or an https .ogg link"); break;
    case "image": case "video": case "document": assert.ok(b[b.type].id || b[b.type].link, "media needs id or link"); if (b[b.type].caption) assert.ok(len(b[b.type].caption) <= 1024); break;
    case "template": assert.ok(b.template.name && b.template.language && b.template.language.code, "template name + language"); break;
    default: assert.fail("unknown message type " + b.type);
  }
}

class World {
  constructor(opts = {}) {
    this.env = createEnv({ start: opts.start || "2026-12-10T04:00:00+04:00", webAppUrl: "https://script.google.com/macros/s/TEST/exec" });
    this.sent = []; this.statusQueue = []; this.lastIn = {}; this.uploads = []; this.media = {}; this.readMarks = 0; this.invalid = [];
    World.all.push(this);
    this.allow = opts.allow || null;
    this.templates = new Set(["hello_world", "saqi_wake"]);
    this.weather = {}; this.weatherDown = false; this.weatherCalls = 0;
    this.manifest = { clips: {} };
    this.gemini = null; this.geminiCalls = [];
    this.n = 0;
    this.env.fetchHandler = (url, o, body) => this.route(url, o || {}, body);
    this.env.ctx.setup();
    if (opts.wa !== false) Object.assign(this.env.props, { WA_TOKEN: "TEST_TOKEN", WA_PHONE_ID: "1111", WA_NUMBER: "15550001111" });
    Object.assign(this.env.props, { SITE_URL: "https://team.github.io/saqi/", ADMIN_EMAIL: "team@example.com" });
  }
  get ctx() { return this.env.ctx; }
  now() { return this.env.clock.get(); }
  local() { return this.env.ctx.Utilities ? new Date(this.now()) : null; }
  today(offset = 0) { const d = new Date(this.now() + 4 * 3600000 + offset * 86400000); return d.toISOString().slice(0, 10); }
  setTime(local) { this.env.clock.set(Date.parse(local.replace(" ", "T") + ":00+04:00")); }

  route(url, o, body) {
    if (url.startsWith(GRAPH + "1111/messages")) return this.onSend(o, body);
    if (url.startsWith(GRAPH + "1111/media")) { this.uploads.push(body); return { code: 200, body: { id: "UP" + (++this.n) } }; }
    if (url.startsWith(GRAPH + "1111?")) return { code: 200, body: { display_phone_number: "+1 555-000-1111", verified_name: "Saqi Test", quality_rating: "GREEN" } };
    if (url.startsWith(GRAPH)) {
      const id = url.slice(GRAPH.length).split("?")[0], m = this.media[id];
      return m ? { code: 200, body: { url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=" + id, mime_type: m.mime, file_size: m.bytes.length, id } } : { code: 404, body: { error: { code: 100, message: "media not found" } } };
    }
    if (url.startsWith("https://lookaside.fbsbx.com/")) { const id = url.split("mid=")[1], m = this.media[id]; return m ? { code: 200, body: m.bytes, type: m.mime } : { code: 404, body: "" }; }
    if (url.startsWith("https://api.open-meteo.com/v1/forecast")) return this.onWeather(url);
    if (url === "https://team.github.io/saqi/voice/manifest.json") return { code: 200, body: this.manifest };
    if (url.startsWith("https://generativelanguage.googleapis.com/")) {
      this.geminiCalls.push({ url, body, key: o.headers && o.headers["x-goog-api-key"] });
      if (!this.gemini) return { code: 500, body: { error: { message: "no fake" } } };
      const out = this.gemini(body, url);
      return { code: 200, body: { candidates: [{ content: { parts: [{ text: typeof out === "string" ? out : JSON.stringify(out) }], role: "model" }, finishReason: "STOP" }] } };
    }
    return { code: 404, body: { error: { message: "no route " + url } } };
  }
  onSend(o, b) {
    if (!o.headers || o.headers.Authorization !== "Bearer TEST_TOKEN") return { code: 401, body: { error: { code: 190, message: "Invalid OAuth access token" } } };
    if (b.status === "read") { this.readMarks++; return { code: 200, body: { success: true } }; }
    try { validatePayload(b); } catch (e) { this.invalid.push(e.message + " :: " + JSON.stringify(b).slice(0, 300)); return { code: 400, body: { error: { code: 100, message: "(#100) Invalid parameter" } } }; }
    if (this.allow && !this.allow.includes(b.to)) return { code: 400, body: { error: { code: 131030, message: "Recipient phone number not in allowed list" } } };
    if (b.type === "template" && !this.templates.has(b.template.name)) return { code: 404, body: { error: { code: 132001, message: "Template name does not exist in the translation" } } };
    const id = "wamid.OUT" + (++this.n);
    const open = this.lastIn[b.to] && this.now() - this.lastIn[b.to] <= 24 * 3600000;
    const delivered = b.type === "template" || open;
    this.sent.push(Object.assign({ id, at: this.now(), delivered }, b));
    if (!delivered) this.statusQueue.push({ id, recipient_id: b.to, status: "failed", timestamp: String(Math.floor(this.now() / 1000)), errors: [{ code: 131047, title: "Re-engagement message", message: "Re-engagement message" }] });
    return { code: 200, body: { messaging_product: "whatsapp", contacts: [{ input: b.to, wa_id: b.to }], messages: [{ id }] } };
  }
  onWeather(url) {
    this.weatherCalls++;
    if (this.weatherDown) return { code: 503, body: "Service unavailable" };
    const q = new URL(url).searchParams;
    const past = Number(q.get("past_days") || 0), days = Number(q.get("forecast_days") || 7);
    const time = [], et0 = [], tmax = [], tmin = [], wind = [], rain = [];
    for (let i = -past; i < days; i++) {
      const d = this.today(i), w = Object.assign({ et0: 5.0, tmax: 30, tmin: 18, wind: 15, rain: 0 }, this.weather[d] || {});
      time.push(d); et0.push(w.et0); tmax.push(w.tmax); tmin.push(w.tmin); wind.push(w.wind); rain.push(w.rain);
    }
    return { code: 200, body: { latitude: Number(q.get("latitude")), longitude: Number(q.get("longitude")), timezone: "Asia/Dubai",
      daily_units: { et0_fao_evapotranspiration: "mm", temperature_2m_max: "°C", wind_speed_10m_max: "km/h", precipitation_sum: "mm" },
      daily: { time, et0_fao_evapotranspiration: et0, temperature_2m_max: tmax, temperature_2m_min: tmin, wind_speed_10m_max: wind, precipitation_sum: rain } } };
  }

  /* ---- people ---- */
  relay(payload, secret) { return this.env.post({ kind: "wa", secret: secret === undefined ? this.env.props.RELAY_SECRET : secret, payload }); }
  inbound(phone, name, msg, opts = {}) {
    const ts = Math.floor(this.now() / 1000) - (opts.ageSec || 0);
    this.lastIn[phone] = ts * 1000;
    const id = opts.id || "wamid.IN" + crypto.randomUUID();
    const payload = { object: "whatsapp_business_account", entry: [{ id: "WABA1", changes: [{ field: "messages", value: {
      messaging_product: "whatsapp", metadata: { display_phone_number: "15550001111", phone_number_id: "1111" },
      contacts: [{ profile: { name }, wa_id: phone }], messages: [Object.assign({ from: phone, id, timestamp: String(ts) }, msg)] } }] }] };
    const res = this.relay(payload);
    this.deliverStatuses();
    return res;
  }
  deliverStatuses() {
    while (this.statusQueue.length) {
      const st = this.statusQueue.shift();
      this.relay({ object: "whatsapp_business_account", entry: [{ id: "WABA1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "1111" }, statuses: [st] } }] }] });
    }
  }
  person(phone, name) {
    const w = this;
    return {
      phone, name,
      send: (text, opts) => w.inbound(phone, name, { type: "text", text: { body: text } }, opts),
      tap: (id, opts) => w.inbound(phone, name, { type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: id } } }, opts),
      pick: (id) => w.inbound(phone, name, { type: "interactive", interactive: { type: "list_reply", list_reply: { id, title: id } } }),
      tapTemplate: (text) => w.inbound(phone, name, { type: "button", button: { payload: text, text } }),
      voice: (mediaId) => w.inbound(phone, name, { type: "audio", audio: { id: mediaId, mime_type: "audio/ogg; codecs=opus", voice: true } }),
      photo: (mediaId, caption) => w.inbound(phone, name, { type: "image", image: { id: mediaId, mime_type: "image/jpeg", caption } }),
      location: (lat, lon) => w.inbound(phone, name, { type: "location", location: { latitude: lat, longitude: lon } }),
      react: () => w.inbound(phone, name, { type: "reaction", reaction: { message_id: "x", emoji: "👍" } }),
      inbox: () => w.sent.filter((m) => m.to === phone),
      delivered: () => w.sent.filter((m) => m.to === phone && m.delivered),
      last: () => { const a = w.sent.filter((m) => m.to === phone); return a[a.length - 1]; },
      texts: () => w.sent.filter((m) => m.to === phone).map(World.textOf),
      button: (re) => {
        const a = w.sent.filter((m) => m.to === phone && m.type === "interactive");
        for (let i = a.length - 1; i >= 0; i--) {
          const it = a[i].interactive, opts2 = it.type === "button" ? it.action.buttons.map((b) => b.reply.id) : [].concat(...it.action.sections.map((s) => s.rows.map((r) => r.id)));
          const hit = opts2.find((id) => re.test(id));
          if (hit) return hit;
        }
        throw new Error("no button matching " + re + " for " + phone);
      }
    };
  }
  static textOf(m) {
    if (!m) return "";
    if (m.type === "text") return m.text.body;
    if (m.type === "interactive") return m.interactive.body.text + " [" + (m.interactive.type === "button" ? m.interactive.action.buttons.map((b) => b.reply.title).join(" | ") : [].concat(...m.interactive.action.sections.map((s) => s.rows.map((r) => r.title))).join(" | ")) + "]";
    if (m.type === "audio") return "[voice " + (m.audio.link || m.audio.id) + "]";
    if (m.type === "template") return "[template " + m.template.name + "]";
    return "[" + m.type + "]";
  }

  /* ---- clock ---- */
  tick() { this.env.ctx.tick(); this.deliverStatuses(); }
  advance(minutes) { for (let i = 0; i < minutes; i++) { this.env.clock.add(60000); this.tick(); } }
  advanceTo(local) { const target = Date.parse(local.replace(" ", "T") + ":00+04:00"); while (this.now() + 60000 <= target) { this.env.clock.add(60000); this.tick(); } }

  /* ---- web app ---- */
  api(action, body = {}) { return this.env.post(Object.assign({ action }, body)); }
  createFarm(farm = {}, zones) {
    const res = this.api("createFarm", {
      farm: Object.assign({ farm_name: "Al Nakheel Farm", owner_name: "Hamad", owner_phone: "050 123 4567", owner_email: "owner@example.com", lat: 23.13, lon: 53.79, water_ec: 5, owner_lang: "ar", summary_time: "19:00" }, farm),
      zones: zones || [
        { colour: "blue", zone_name: "North", palms: 120, shade: 0.3, row_m: 8, palm_m: 8, drippers: 4, dripper_lph: 8, usual_min: 480, start_time: "05:30" }
      ]
    });
    assert.ok(res.ok, "createFarm failed: " + res.error);
    this.farm = res;
    return res;
  }
  rows(name) { return this.env.table(name); }
  setSetting(key, value) {
    const sh = this.env.sheet("Settings"), last = sh.getLastRow();
    for (let r = 2; r <= last; r++) if (sh._get(r, 1) === key) { sh._set(r, 2, "'" + value); return; }
    sh.appendRow([key, "'" + value, ""]);
  }
  contact(phone) { return this.rows("Contacts").find((c) => String(c.phone) === phone); }
  run(zone = "Z1", date) { const id = "R" + (date || this.today()).replace(/-/g, "").slice(2) + "-" + this.farm.code + "-" + zone; return this.rows("Runs").find((r) => r.run_id === id); }
}

World.all = [];
module.exports = { World, validatePayload };
