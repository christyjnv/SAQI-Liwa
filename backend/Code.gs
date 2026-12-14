/*
 * Saqi 💧 – the WhatsApp watering helper for Liwa date farms.
 * Backend: Google Apps Script + one Google Sheet. No servers to pay for, no sensors.
 *
 *   Copy this WHOLE file into Extensions → Apps Script of your Saqi Google Sheet (replace everything).
 *   Step-by-step: docs/SETUP.md      How the water amount is worked out: docs/RESEARCH.md
 *
 * The block between <SHARED> and </SHARED> at the bottom is generated from src/shared.js by
 * `npm run build` – change it there, not here.
 */

/* ============================================================== 0. Settings & sheet layout */
var SQ_TZ = "Asia/Dubai";
var SQ_BUILD = "fa3ce94824";   // tools/build.js stamps a short code hash here; 📲 Connect WhatsApp compares it with the published web app
var SQ_WINDOW_MS = 24 * 3600 * 1000;           // WhatsApp customer-service window
var SQ_TERMINAL = { done: 1, reported: 1, skipped: 1, missed: 1, rain: 1, unconfirmed: 1 };
var SQ_DEFAULT_PLACE = { lat: 23.1323, lon: 53.7966, name: "Mezaira'a, Liwa" };
var SQ_SHEETS = {
  Farms: ["farm_code", "farm_name", "owner_name", "owner_phone", "owner_email", "pin_hash", "lat", "lon", "place", "water_ec", "owner_lang", "summary_time", "paused_date", "last_summary", "created_at", "active"],
  Zones: ["farm_code", "zone_id", "zone_name", "colour", "palms", "shade", "row_m", "palm_m", "drippers", "dripper_lph", "flow_source", "usual_min", "start_time", "worker_phone", "sort", "active"],
  Contacts: ["phone", "farm_code", "role", "name", "lang", "mode", "token", "joined_at", "last_in_at", "window", "state", "wake_at", "unreach_at", "active"],
  Runs: ["run_id", "date", "farm_code", "zone_id", "palms", "lpm", "et0", "tmax", "wind", "rain", "weather_src", "need_l_palm", "carry_l_palm", "plan_l_palm", "plan_min", "plan_l", "usual_min", "usual_l", "notify_at", "status", "sent_at", "snoozes", "started_at", "started_by", "due_at", "stopped_at", "actual_min", "actual_l", "source", "flags", "nudges", "last_nudge_at", "note", "updated_at"],
  Problems: ["problem_id", "created_at", "farm_code", "zone_id", "phone", "kind", "text", "media", "status", "fixed_at"],
  Tests: ["at", "farm_code", "zone_id", "phone", "litres", "seconds", "dripper_lph", "lpm_palm", "via"],
  Weather: ["date", "farm_code", "et0", "tmax", "tmin", "wind", "rain", "source", "fetched_at"],
  Log: ["at", "dir", "phone", "farm_code", "kind", "detail", "wamid", "status", "error"],
  Feedback: ["at", "feedback_id", "name", "role", "relation", "tried", "ease", "would_use", "good", "change", "publish_ok", "lang", "farm_code", "via"],
  Settings: ["key", "value", "note"]
};
var SQ_TEXT_COLS = { phone: 1, owner_phone: 1, worker_phone: 1, date: 1, start_time: 1, summary_time: 1, paused_date: 1, last_summary: 1, farm_code: 1, zone_id: 1, run_id: 1, token: 1, key: 1, value: 1 };
var SQ_DEFAULTS = {
  SAFETY: [0.25, "Safety margin on palm water use (Al-Muaini et al. 2019: 25 %)"],
  LEACH_MIN: [0.25, "Minimum extra water to wash salt down (25 %)"],
  MAX_ECE: [32, "Date palm: soil salinity in dS/m where yield reaches zero (FAO-29)"],
  RAMP: ["0.75,0.6", "Step-down: lowest share of the usual amount in week 1, week 2"],
  REMIND_MIN: [20, "Minutes after the plan message before a reminder"],
  OWNER_LATE_MIN: [45, "Minutes without START before the owner is told"],
  ASK_MISSED_MIN: [60, "Minutes without START before asking 'did you water?'"],
  GIVE_UP_MIN: [180, "Minutes after the plan message before the run counts as missed"],
  NUDGE_EVERY_MIN: [5, "Minutes between 'please close the valve' nudges"],
  NUDGE_MAX: [3, "How many nudges at most"],
  OWNER_OPEN_MIN: [15, "Minutes past closing time before the owner is told"],
  AUTO_CLOSE_MIN: [120, "Minutes past closing time before Saqi stops waiting for STOP"],
  LATE_STOP_ASK_MIN: [10, "If STOP comes this late, ask 'did you close it on time?'"],
  SUMMARY_TIME: ["19:00", "Default time of the owner's evening report"],
  HOT_C: [45, "Heat warning from this maximum temperature (°C)"],
  WIND_KMH: [40, "Wind warning from this maximum wind speed (km/h)"],
  COOL_ET0: [4.5, "'Cool day' note below this ETo (mm)"],
  PUBLIC_SIGNUP: ["yes", "Allow new farms from the web app (yes / no)"],
  MAX_NEW_FARMS_DAY: [20, "New farms allowed per day from the web app"],
  AI_PER_DAY: [30, "AI voice/text understandings per person per day"],
  LOG_KEEP: [5000, "Rows kept in the Log sheet"]
};
var SQ_BAD_PIN = "❌ PIN?\nWrong code or PIN. Check the numbers in your Saqi web page.\nالرمز أو الرقم السري غير صحيح. تأكد منه في صفحة ساقي.";

/* per-execution memory (Apps Script starts fresh for every request; tests call resetCache_) */
var SQ_SS = null, SQ_TBL = {}, SQ_SET = null, SQ_LOGS = [], SQ_RESYNCED = {};
function resetCache_() { SQ_SS = null; SQ_TBL = {}; SQ_SET = null; SQ_LOGS = []; SQ_RESYNCED = {}; }

/* ============================================================== 1. Entry points */
function doGet(e) {
  resetCache_();
  try {
    var p = (e && e.parameter) || {};
    if (p.action === "ping") return json_(apiPing_());
    return json_({ ok: true, app: "Saqi", version: SQ_VERSION, note: "The Saqi backend is running. Use the web app or WhatsApp." });
  } catch (err) {
    return json_({ ok: false, error: errText_(err) });
  } finally { flushLog_(); }
}

function doPost(e) {
  resetCache_();
  var out;
  try {
    var body = parseBody_(e);
    out = body.kind === "wa" ? relayIn_(body) : api_(body);
  } catch (err) {
    if (!err || !err.user) log_("err", "doPost: " + errText_(err));
    out = { ok: false, error: errText_(err) };
  } finally { flushLog_(); }
  return json_(out);
}

/* Runs every minute (💧 Saqi → Start the clock). Cheap when nothing is due. */
function tick() {
  resetCache_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    var t = now_();
    var due = Number(prop_("NEXT_DUE", "0")) || 0, last = Number(prop_("LAST_FULL", "0")) || 0;
    if (t < due && t - last < 10 * 60000) return;
    setProp_("LAST_FULL", t);
    tickWork_(t);
    setProp_("NEXT_DUE", nextDue_(now_()));
  } catch (err) {
    log_("err", "tick: " + errText_(err));
  } finally {
    try { flushLog_(); } catch (e) { /* logging must never break the clock */ }
    lock.releaseLock();
  }
}

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu("💧 Saqi")
      .addItem("1 · Set up the sheets", "setup")
      .addItem("2 · Save keys (web site, e-mail, AI)", "saveKeys")
      .addItem("3 · 📲 Connect WhatsApp (guided)", "connectWhatsApp")
      .addItem("4 · Start the clock (reminders)", "startClock")
      .addSeparator()
      .addItem("Check everything", "checkSetup")
      .addItem("Send a WhatsApp test (hello_world)", "sendTestTemplate")
      .addItem("Plan today again", "planTodayAgain")
      .addToUi();
  } catch (e) { /* opened without a UI */ }
}

function relayIn_(body) {
  var secret = prop_("RELAY_SECRET");
  if (!secret || !same_(body.secret, secret)) { log_("sec", "relay secret did not match"); return { ok: false, error: "forbidden" }; }
  var e0 = ((body.payload && body.payload.entry) || [])[0];
  if (e0 && e0.id === "saqi-selftest") {       // the test message of 📲 Connect WhatsApp (section 10)
    var st = (((((e0.changes || [])[0]) || {}).value || {}).statuses || [])[0], tid = st ? String(st.id || "") : "";
    if (/^t[A-Za-z0-9]{8,20}$/.test(tid)) { CacheService.getScriptCache().put("SAQI_RELAY_TEST", tid, 600); setProp_("RELAY_TEST_SEEN", tid); }
    return { ok: true };
  }
  return withLock_(function () { onWa_(body.payload || {}); refreshDue_(); return { ok: true }; });
}

/* ============================================================== 2. Small tools */
function now_() { return Date.now(); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(msg) { var e = new Error(msg); e.user = true; throw e; }
function errText_(e) { return String((e && e.message) || e).slice(0, 300); }
function parseBody_(e) {
  var raw = e && e.postData && e.postData.contents;
  if (!raw) fail_("Empty request");
  if (raw.length > 200000) fail_("Request too large");
  try { var o = JSON.parse(raw); if (o && typeof o === "object") return o; } catch (x) { /* fall through */ }
  fail_("Bad request");
}
function prop_(k, d) { var v = PropertiesService.getScriptProperties().getProperty(k); return v == null || v === "" ? (d === undefined ? "" : d) : v; }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }
function withLock_(fn, ms) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ms || 25000)) return { ok: false, error: "busy" };
  try { return fn(); } finally { try { flushLog_(); } catch (e) { /* ignore */ } lock.releaseLock(); }
}
function same_(a, b) { a = String(a == null ? "" : a); b = String(b == null ? "" : b); if (!a || a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function isYes_(v) { return v === true || /^(yes|y|true|1|نعم)$/i.test(String(v == null ? "" : v).trim()); }
function pad2_(n) { return (n < 10 ? "0" : "") + n; }
function rand_(n, abc) {
  abc = abc || "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  var out = "", hex = "", lim = 256 - (256 % abc.length);
  while (out.length < n) {
    if (hex.length < 2) hex += Utilities.getUuid().replace(/-/g, "");
    var b = parseInt(hex.slice(0, 2), 16); hex = hex.slice(2);
    if (b < lim) out += abc.charAt(b % abc.length);
  }
  return out;
}
function sha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8).map(function (b) { return ("0" + ((b + 256) % 256).toString(16)).slice(-2); }).join(""); }
function hmac_(s) {
  var key = prop_("TOKEN_SECRET");
  if (!key) { key = rand_(40); setProp_("TOKEN_SECRET", key); }
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(String(s), key)).replace(/=+$/, "");
}
function rateOk_(key, max, secs) { var c = CacheService.getScriptCache(), k = "rl:" + String(key).slice(0, 200), n = Number(c.get(k) || 0); if (n >= max) return false; c.put(k, String(n + 1), Math.min(21600, secs)); return true; }   /* the cache keeps things 6 h at most */
function seen_(id) { var c = CacheService.getScriptCache(), k = "seen:" + String(id).slice(-80); if (c.get(k)) return true; c.put(k, "1", 6 * 3600); return false; }
function hasFlag_(r, f) { return ("," + (r.flags || "") + ",").indexOf("," + f + ",") >= 0; }
function addFlag_(r, f) { if (!hasFlag_(r, f)) r.flags = r.flags ? r.flags + "," + f : f; }
function delFlag_(r, f) { r.flags = String(r.flags || "").split(",").filter(function (x) { return x && x !== f; }).join(","); }
function addNote_(note, x) { var a = String(note || "").split(",").filter(String); if (a.indexOf(x) < 0) a.push(x); return a.join(","); }

/* time: the farm's local time (Asia/Dubai) */
function tzOff_(ms) { var z = Utilities.formatDate(new Date(ms), SQ_TZ, "Z"); var s = z.charAt(0) === "-" ? -1 : 1; return s * (Number(z.substr(1, 2)) * 60 + Number(z.substr(3, 2))) * 60000; }
function day_(ms) { return Utilities.formatDate(new Date(ms == null ? now_() : ms), SQ_TZ, "yyyy-MM-dd"); }
function hm_(ms) { return Utilities.formatDate(new Date(ms), SQ_TZ, "HH:mm"); }
function at_(date, hhmm) {
  var p = String(date).split("-"), q = String(hhmm).split(":");
  var asUtc = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), Number(q[0]) || 0, Number(q[1]) || 0);
  return asUtc - tzOff_(asUtc - tzOff_(asUtc));
}
function addDays_(date, n) { var p = String(date).split("-"), t = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n)); return t.getUTCFullYear() + "-" + pad2_(t.getUTCMonth() + 1) + "-" + pad2_(t.getUTCDate()); }
function daysBetween_(a, b) { var x = String(a).split("-"), y = String(b).split("-"); return Math.round((Date.UTC(+y[0], +y[1] - 1, +y[2]) - Date.UTC(+x[0], +x[1] - 1, +x[2])) / 86400000); }
function toMs_(v) { if (v instanceof Date) return v.getTime(); if (typeof v === "number") return v > 1e11 ? v : 0; if (!v) return 0; var t = Date.parse(String(v)); return isFinite(t) ? t : 0; }
function ds_(v) { if (v == null || v === "") return ""; if (v instanceof Date) return Utilities.formatDate(v, SQ_TZ, "yyyy-MM-dd"); var m = String(v).trim().match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : String(v).trim(); }
function hhmmOf_(v) {
  if (v instanceof Date) { var tz = SQ_TZ; try { tz = ss_().getSpreadsheetTimeZone(); } catch (e) { /* keep */ } return Utilities.formatDate(v, tz, "HH:mm"); }
  if (typeof v === "number" && v >= 0 && v < 1) { var mm = Math.round(v * 1440) % 1440; return pad2_(Math.floor(mm / 60)) + ":" + pad2_(mm % 60); }
  var s = sqDigits_(String(v == null ? "" : v)).trim().toLowerCase().replace(/\s+/g, " ");
  var m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|ص|م)?$/);
  if (!m) return "";
  var h = Number(m[1]), mi = Number(m[2] || 0), ap = m[3] || "";
  if (!m[2] && !ap) return "";
  if (ap === "pm" || ap === "م") { if (h < 12) h += 12; } else if ((ap === "am" || ap === "ص") && h === 12) h = 0;
  if (h > 23 || mi > 59) return "";
  return pad2_(h) + ":" + pad2_(mi);
}
function clock_(ms, L) { var d = new Date(ms); return sqClock_(Number(Utilities.formatDate(d, SQ_TZ, "HH")), Number(Utilities.formatDate(d, SQ_TZ, "mm")), L); }

/* ============================================================== 3. Sheets */
function ss_() {
  if (SQ_SS) return SQ_SS;
  var a = null;
  try { a = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { a = null; }
  if (a) return (SQ_SS = a);
  var id = prop_("SS_ID");
  if (!id) fail_("Saqi is not set up yet: open the Google Sheet and use 💧 Saqi → Set up the sheets.");
  return (SQ_SS = SpreadsheetApp.openById(id));
}
function tbl_(name) {
  if (SQ_TBL[name]) return SQ_TBL[name];
  var sh = ss_().getSheetByName(name);
  if (!sh) fail_("The sheet '" + name + "' is missing: use 💧 Saqi → Set up the sheets.");
  var head = SQ_SHEETS[name], last = sh.getLastRow(), rows = [];
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, head.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      var o = { _r: i + 2 }, empty = true;
      for (var j = 0; j < head.length; j++) {
        var v = vals[i][j];
        if (typeof v === "string" && v.charAt(0) === "'") v = v.slice(1);
        if (SQ_TEXT_COLS[head[j]] && v !== "" && v != null && !(v instanceof Date)) v = String(v);
        if (head[j] === "date" || head[j] === "paused_date" || head[j] === "last_summary") v = ds_(v);
        o[head[j]] = v;
        if (v !== "" && v !== null && v !== false) empty = false;
      }
      if (!empty) rows.push(o);
    }
  }
  return (SQ_TBL[name] = { sh: sh, head: head, rows: rows });
}
function cell_(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v;
  if (typeof v === "number") return isFinite(v) ? v : "";
  if (typeof v === "boolean") return v ? "yes" : "no";
  var s = String(v);
  return s === "" ? "" : "'" + s;     // always plain text: no formulas, no surprise dates, no lost "+" or zeros
}
function rowVals_(name, o) { return SQ_SHEETS[name].map(function (h) { return cell_(o[h]); }); }
function save_(name, o) {
  if (!o || !o._r) return;
  if (name === "Runs") o.updated_at = new Date(now_());
  var t = tbl_(name);
  t.sh.getRange(o._r, 1, 1, t.head.length).setValues([rowVals_(name, o)]);
}
function add_(name, o) { addMany_(name, [o]); return o; }
function addMany_(name, objs) {
  if (!objs.length) return;
  var t = tbl_(name), start = Math.max(2, t.sh.getLastRow() + 1);
  t.sh.getRange(start, 1, objs.length, t.head.length).setValues(objs.map(function (o) { return rowVals_(name, o); }));
  objs.forEach(function (o, i) { o._r = start + i; t.rows.push(o); });
}
function setRaw_(k) {
  if (!SQ_SET) {
    SQ_SET = {};
    Object.keys(SQ_DEFAULTS).forEach(function (key) { SQ_SET[key] = SQ_DEFAULTS[key][0]; });
    try { tbl_("Settings").rows.forEach(function (r) { if (r.key && r.value !== "" && r.value != null) SQ_SET[String(r.key).trim()] = r.value; }); } catch (e) { /* defaults */ }
  }
  return SQ_SET[k];
}
function setNum_(k) { var v = Number(setRaw_(k)); return isFinite(v) && String(setRaw_(k)).trim() !== "" ? v : Number(SQ_DEFAULTS[k][0]); }
function model_() {
  var m = {}; Object.keys(SQ_MODEL).forEach(function (k) { m[k] = SQ_MODEL[k]; });
  m.safety = setNum_("SAFETY"); m.leachMin = setNum_("LEACH_MIN"); m.maxEce = setNum_("MAX_ECE") || SQ_MODEL.maxEce;
  var ramp = String(setRaw_("RAMP") || "").split(",").map(Number).filter(function (x) { return isFinite(x) && x > 0 && x <= 1; });
  m.ramp = String(setRaw_("RAMP")).trim() === "" || String(setRaw_("RAMP")).trim() === "0" ? [] : ramp;
  return m;
}

/* logging: rows are buffered and written once at the end */
function log_(dir, detail, phone, farm, wamid, status, error) {
  SQ_LOGS.push([new Date(now_()), dir, phone ? "'" + phone : "", farm ? "'" + farm : "", "", String(detail || "").slice(0, 300), wamid || "", status || "", error ? String(error).slice(0, 200) : ""]);
}
function flushLog_() {
  if (!SQ_LOGS.length) return;
  var rows = SQ_LOGS; SQ_LOGS = [];
  try {
    var sh = ss_().getSheetByName("Log");
    if (!sh) return;
    rows.forEach(function (r) { if (r[1] === "in" || r[1] === "out") r[4] = "whatsapp"; else { r[4] = r[1]; r[1] = "sys"; } sh.appendRow(r); });
  } catch (e) { /* never let logging break the app */ }
}

/* lookups */
function farm_(code) { code = String(code || "").toUpperCase(); var rows = tbl_("Farms").rows; for (var i = 0; i < rows.length; i++) if (rows[i].farm_code === code) return rows[i]; return null; }
function zonesOf_(code, all) { return tbl_("Zones").rows.filter(function (z) { return z.farm_code === code && (all || isYes_(z.active)); }).sort(function (a, b) { return (Number(a.sort) || 0) - (Number(b.sort) || 0); }); }
function zone_(code, id) { var rows = tbl_("Zones").rows; for (var i = 0; i < rows.length; i++) if (rows[i].farm_code === code && rows[i].zone_id === id) return rows[i]; return null; }
function run_(id) { var rows = tbl_("Runs").rows; for (var i = rows.length - 1; i >= 0; i--) if (rows[i].run_id === id) return rows[i]; return null; }
function runId_(date, code, zid) { return "R" + String(date).replace(/-/g, "").slice(2) + "-" + code + "-" + zid; }
function contactByPhone_(p) { p = String(p || ""); if (!p) return null; var rows = tbl_("Contacts").rows; for (var i = 0; i < rows.length; i++) if (String(rows[i].phone) === p) return rows[i]; return null; }
function isWeb_(c) { return String(c.phone || "").indexOf("web-") === 0; }
function lang_(c) { return c && SQ_LANGS.indexOf(c.lang) >= 0 ? c.lang : "en"; }
function ownerLang_(f) { return SQ_LANGS.indexOf(f.owner_lang) >= 0 ? f.owner_lang : "en"; }
function nameOf_(c) { return c ? (sqClean_(c.name, 40) || sqMask_(c.phone)) : "—"; }
function fname_(f) { return f ? sqClean_(f.farm_name, 60) : "Saqi"; }
function zoneLpm_(z) { return Math.max(0, Number(z.drippers) || 0) * Math.max(0, Number(z.dripper_lph) || 0) / 60; }
function zoneArea_(z) { var a = Number(z.row_m) || SQ_MODEL.defaultSpacing, b = Number(z.palm_m) || SQ_MODEL.defaultSpacing; return a * b; }
function dotOf_(z) { return sqColour_(z.colour).dot; }
function runsOn_(code, date) { return tbl_("Runs").rows.filter(function (r) { return r.farm_code === code && r.date === date; }); }
function zoneRecips_(f, z) {
  var cs = tbl_("Contacts").rows.filter(function (c) { return c.farm_code === f.farm_code && isYes_(c.active) && !isWeb_(c); });
  var who = String(z.worker_phone || "");
  if (who) { var a = cs.filter(function (c) { return String(c.phone) === who; }); if (a.length) return a; }
  var w = cs.filter(function (c) { return c.role === "worker"; });
  return w.length ? w : cs.filter(function (c) { return c.role === "owner"; });
}
function isRecip_(c, f, z) { if (c.role === "owner") return true; return zoneRecips_(f, z).some(function (x) { return x.phone === c.phone; }); }
function runsFor_(c, date) {
  var f = farm_(c.farm_code); if (!f) return [];
  return runsOn_(c.farm_code, date).filter(function (r) { var z = zone_(r.farm_code, r.zone_id); return z && (isWeb_(c) || isRecip_(c, f, z)); })
    .sort(function (a, b) { return zoneSort_(a) - zoneSort_(b); });
}
function zoneSort_(r) { var z = zone_(r.farm_code, r.zone_id); return z ? Number(z.sort) || 0 : 0; }
function zonesFor_(c) {
  var f = farm_(c.farm_code); if (!f) return [];
  return zonesOf_(c.farm_code).filter(function (z) { return c.role === "owner" || isWeb_(c) || isRecip_(c, f, z); });
}

/* ============================================================== 4. Weather (Open-Meteo, CC BY 4.0) */
function wx_(f, date) {
  var lat = Number(f.lat), lon = Number(f.lon);
  if (!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0) || f.lat === "" || f.lon === "") { lat = SQ_DEFAULT_PLACE.lat; lon = SQ_DEFAULT_PLACE.lon; }
  var key = "wx:" + lat.toFixed(2) + "," + lon.toFixed(2), cache = CacheService.getScriptCache(), data = null;
  try { data = JSON.parse(cache.get(key) || "null"); } catch (e) { data = null; }
  if (!data || !wxDay_(data, date)) {
    try {
      var url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat.toFixed(4) + "&longitude=" + lon.toFixed(4) +
        "&daily=et0_fao_evapotranspiration,temperature_2m_max,temperature_2m_min,wind_speed_10m_max,precipitation_sum" +
        "&timezone=Asia%2FDubai&past_days=1&forecast_days=4";
      var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        var j = JSON.parse(res.getContentText());
        if (j && j.daily && j.daily.time && j.daily.time.length) {
          data = { d: j.daily, at: now_() };
          cache.put(key, JSON.stringify(data), 3 * 3600);
          setProp_("WX:" + key, JSON.stringify(data));
        }
      } else log_("wx", "Open-Meteo HTTP " + res.getResponseCode());
    } catch (e) { log_("wx", "Open-Meteo failed: " + errText_(e)); }
  }
  var src = "live";
  if (!data || !wxDay_(data, date)) {
    try { data = JSON.parse(prop_("WX:" + key) || "null"); } catch (e) { data = null; }
    src = "cache";
  }
  var d = data ? wxDay_(data, date) : null;
  if (!d || !(d.et0 >= 0)) {
    var month = Number(String(date).split("-")[1]) || 1;
    d = { et0: SQ_ET0_MONTH[month - 1], tmax: "", tmin: "", wind: "", rain: 0 };
    src = "climate";
  }
  d.src = src;
  return d;
}
function wxDay_(data, date) {
  var D = data && data.d; if (!D || !D.time) return null;
  var i = D.time.indexOf(date); if (i < 0) return null;
  function n(a) { var v = a && a[i]; return v == null || !isFinite(v) ? "" : Number(v); }
  var et0 = n(D.et0_fao_evapotranspiration);
  if (et0 === "") return null;
  return { et0: sqRound_(et0, 2), tmax: n(D.temperature_2m_max), tmin: n(D.temperature_2m_min), wind: n(D.wind_speed_10m_max), rain: n(D.precipitation_sum) || 0 };
}
function saveWx_(f, date, w) {
  var t = tbl_("Weather"), row = null;
  for (var i = t.rows.length - 1; i >= 0; i--) if (t.rows[i].date === date && t.rows[i].farm_code === f.farm_code) { row = t.rows[i]; break; }
  var o = row || { date: date, farm_code: f.farm_code };
  o.et0 = w.et0; o.tmax = w.tmax; o.tmin = w.tmin; o.wind = w.wind; o.rain = w.rain; o.source = w.src; o.fetched_at = new Date(now_());
  if (row) save_("Weather", o); else add_("Weather", o);
}

/* ============================================================== 5. Planning the day */
function planDay_(date, onlyFarm) {
  var have = {}, add = [];
  tbl_("Runs").rows.forEach(function (r) { have[r.run_id] = r; });
  tbl_("Farms").rows.forEach(function (f) {
    if (!isYes_(f.active) || (onlyFarm && f.farm_code !== onlyFarm)) return;
    try {
      var zs = zonesOf_(f.farm_code);
      if (!zs.length) return;
      var w = wx_(f, date);
      saveWx_(f, date, w);
      var prev = null;
      zs.forEach(function (z, i) {
        var id = runId_(date, f.farm_code, z.zone_id);
        if (have[id]) { prev = have[id]; return; }
        var r = buildRun_(f, z, date, w, i, prev, have);
        add.push(r); have[id] = r; prev = r;
      });
    } catch (e) { log_("err", "plan " + f.farm_code + ": " + errText_(e), "", f.farm_code); }
  });
  if (add.length) addMany_("Runs", add);
  return add.length;
}
function buildRun_(f, z, date, w, index, prev, have, keep) {
  var t = now_(), lpm = zoneLpm_(z), palms = Math.max(0, Math.round(Number(z.palms) || 0));
  var usualMin = Math.max(0, Number(z.usual_min) || 0), usualPalmL = usualMin * lpm;
  var y = have[runId_(addDays_(date, -1), f.farm_code, z.zone_id)], yPlan = null, yAct = null;
  if (y && Number(y.palms) > 0) {
    if (y.status === "done" || y.status === "reported") { yPlan = Number(y.plan_l_palm) || 0; yAct = (Number(y.actual_l) || 0) / Number(y.palms); }
    else if (y.status === "missed" || (y.status === "skipped" && String(y.note).indexOf("cant_") >= 0)) { yPlan = Number(y.plan_l_palm) || 0; yAct = 0; }
  }
  var p = sqPlan_({ et0: w.et0, rain: w.rain, ec: f.water_ec, li: z.shade, area: zoneArea_(z), lpm: lpm, usualL: usualPalmL,
    yPlanL: yPlan, yActualL: yAct, rampDay: daysBetween_(ds_(f.created_at) || date, date), model: model_() });
  var start = hhmmOf_(z.start_time);
  if (!start && index === 0) start = "06:00";
  var notify = start ? at_(date, start) : 0, flags = [];
  if (p.skip) flags.push("skipday");
  if (start && date === day_(t) && t - notify > 60 * 60000) flags.push("manual");
  if (!start && prev && hasFlag_(prev, "manual")) flags.push("manual");
  var r = keep || {};
  r.run_id = runId_(date, f.farm_code, z.zone_id); r.date = date; r.farm_code = f.farm_code; r.zone_id = z.zone_id;
  r.palms = palms; r.lpm = sqRound_(lpm, 6); r.et0 = w.et0; r.tmax = w.tmax; r.wind = w.wind; r.rain = w.rain; r.weather_src = w.src;
  r.need_l_palm = p.needL; r.carry_l_palm = p.carryL; r.plan_l_palm = p.planL; r.plan_min = p.minutes == null ? 0 : p.minutes;
  r.plan_l = Math.round(p.planL * palms); r.usual_min = usualMin; r.usual_l = Math.round(usualPalmL * palms);
  r.notify_at = notify ? new Date(notify) : ""; r.status = "planned";
  if (!keep) { r.snoozes = 0; r.nudges = 0; r.sent_at = ""; r.started_at = ""; r.started_by = ""; r.due_at = ""; r.stopped_at = ""; r.actual_min = ""; r.actual_l = ""; r.source = ""; r.last_nudge_at = ""; }
  r.flags = flags.join(","); r.note = p.notes.join(",");
  return r;
}
/* Re-plan runs that have not been sent yet (after the owner edits the farm, or a water test). */
function replan_(f, date, onlyZone) {
  var w = null, have = {}, n = 0;
  tbl_("Runs").rows.forEach(function (r) { have[r.run_id] = r; });
  var zs = zonesOf_(f.farm_code, true);
  runsOn_(f.farm_code, date).forEach(function (r) {
    if (onlyZone && r.zone_id !== onlyZone) return;
    var z = zone_(f.farm_code, r.zone_id);
    if (!z || !isYes_(z.active)) { if (r.status === "planned" || r.status === "sent") { r.status = "skipped"; r.note = addNote_(r.note, "removed"); save_("Runs", r); } return; }
    if (r.status === "planned") {
      w = w || wx_(f, date);
      var act = zs.filter(function (x) { return isYes_(x.active); }), idx = act.indexOf(z), prev = idx > 0 ? have[runId_(date, f.farm_code, act[idx - 1].zone_id)] : null;
      var manual = hasFlag_(r, "manual"), snoozes = r.snoozes;
      buildRun_(f, z, date, w, idx, prev, have, r);
      if (manual) addFlag_(r, "manual");
      r.snoozes = snoozes;
      save_("Runs", r); n++;
    } else if ((r.status === "sent") && Number(z.drippers) > 0) {
      var lpm = zoneLpm_(z);
      if (lpm > 0 && Math.abs(lpm - Number(r.lpm)) > 1e-6) { r.lpm = sqRound_(lpm, 6); r.plan_min = Math.max(SQ_MODEL.minMin, Math.min(SQ_MODEL.maxMin, Math.round(Number(r.plan_l_palm) / lpm))); save_("Runs", r); n++; }
    }
  });
  if (!onlyZone) n += planDay_(date, f.farm_code);
  return n;
}
function closeDay_(date) {
  tbl_("Runs").rows.forEach(function (r) {
    if (r.date !== date) return;
    if (r.status === "planned" || r.status === "sent") {
      r.status = hasFlag_(r, "manual") && r.status === "planned" ? "skipped" : "missed";
      r.note = addNote_(r.note, "day_end");
      save_("Runs", r);
    }
  });
}

/* ============================================================== 6. The clock */
function tickWork_(t) {
  var today = day_(t), hm = hm_(t), yday = addDays_(today, -1);
  if (prop_("PLANNED_DAY") !== today && hm >= "00:05") {
    closeDay_(yday);
    planDay_(today);
    setProp_("PLANNED_DAY", today);
    try { maintenance_(); } catch (e) { log_("err", "maintenance: " + errText_(e)); }
  }
  tbl_("Runs").rows.filter(function (r) { return r.date === today || (r.date === yday && !SQ_TERMINAL[r.status]); })
    .sort(function (a, b) { return (toMs_(a.notify_at) || 9e15) - (toMs_(b.notify_at) || 9e15); })
    .forEach(function (r) { try { stepRun_(r, t); } catch (e) { log_("err", "run " + r.run_id + ": " + errText_(e), "", r.farm_code); } });
  tbl_("Farms").rows.forEach(function (f) {
    if (!isYes_(f.active) || f.last_summary === today) return;
    var st = hhmmOf_(f.summary_time) || hhmmOf_(setRaw_("SUMMARY_TIME")) || "19:00";
    if (hm < st) return;
    try { sendSummary_(f, today, null); } catch (e) { log_("err", "summary " + f.farm_code + ": " + errText_(e)); }
    f.last_summary = today; save_("Farms", f);
  });
}
function stepRun_(r, t) {
  var f = farm_(r.farm_code), z = zone_(r.farm_code, r.zone_id);
  if (!f || !z) return;
  if (f.paused_date === r.date && (r.status === "planned" || r.status === "sent")) { pauseRun_(r, f, z, t); return; }
  var S = { REMIND: setNum_("REMIND_MIN"), LATE: setNum_("OWNER_LATE_MIN"), ASK: setNum_("ASK_MISSED_MIN"), GIVE: setNum_("GIVE_UP_MIN"),
    EVERY: setNum_("NUDGE_EVERY_MIN"), NMAX: setNum_("NUDGE_MAX"), OPEN: setNum_("OWNER_OPEN_MIN"), AUTO: setNum_("AUTO_CLOSE_MIN") };
  if (r.status === "planned") {
    if (hasFlag_(r, "manual")) return;
    var nt = toMs_(r.notify_at);
    if (!nt) {
      var prev = prevRun_(r);
      var ready = !prev || SQ_TERMINAL[prev.status] ||
        (prev.status === "sent" && t - toMs_(prev.sent_at) > S.GIVE * 60000) ||
        ((prev.status === "running" || prev.status === "closing") && t > toMs_(prev.due_at) + 90 * 60000);
      if (!ready) return;
      r.notify_at = new Date(t); nt = t;
      save_("Runs", r);
    }
    if (t >= nt) notifyRun_(r, f, z, t);
    return;
  }
  if (r.status === "sent") {
    var m = (t - toMs_(r.sent_at)) / 60000;
    if (m >= S.GIVE) { r.status = "missed"; r.note = addNote_(r.note, "no_answer"); save_("Runs", r); return; }
    if (m >= S.LATE && !hasFlag_(r, "oa")) {
      addFlag_(r, "oa"); save_("Runs", r);
      ownerSay_(f, function (L) { return sqT_(L, "o_late", { farm: fname_(f), dot: dotOf_(z), zone: sqZoneLabel_(z, L), late: Math.round(m), worker: recipNames_(f, z) }); });
    }
    if (m >= S.ASK && !hasFlag_(r, "mq")) {
      addFlag_(r, "mq"); addFlag_(r, "r1"); save_("Runs", r);
      zoneRecips_(f, z).forEach(function (c) { tell_(c, missedMsg_(c, r, z)); });
    } else if (m >= S.REMIND && !hasFlag_(r, "r1")) {
      addFlag_(r, "r1"); save_("Runs", r);
      zoneRecips_(f, z).forEach(function (c) { tell_(c, remindMsg_(c, r, z)); });
    }
    return;
  }
  if (r.status === "running") {
    if (t >= toMs_(r.due_at)) {
      r.status = "closing"; r.last_nudge_at = new Date(t); r.nudges = 0; save_("Runs", r);
      closers_(r, f, z).forEach(function (c) { tell_(c, closeMsg_(c, r, z)); });
    }
    return;
  }
  if (r.status === "closing") {
    var due = toMs_(r.due_at), over = (t - due) / 60000;
    if (over >= S.AUTO) {
      r.status = "unconfirmed"; r.note = addNote_(r.note, "no_stop"); save_("Runs", r);
      if (!hasFlag_(r, "oc")) { addFlag_(r, "oc"); save_("Runs", r); ownerOpen_(f, z, r, over); }
      return;
    }
    if (over >= S.OPEN && !hasFlag_(r, "oc")) { addFlag_(r, "oc"); save_("Runs", r); ownerOpen_(f, z, r, over); }
    var n = Number(r.nudges) || 0;
    if (n < S.NMAX && t - toMs_(r.last_nudge_at) >= S.EVERY * 60000) {
      r.nudges = n + 1; r.last_nudge_at = new Date(t); save_("Runs", r);
      closers_(r, f, z).forEach(function (c) { tell_(c, nudgeMsg_(c, r, z, Math.round(over))); });
    }
  }
}
function ownerOpen_(f, z, r, over) {
  var extra = over * (Number(r.lpm) || 0) * (Number(r.palms) || 0);
  ownerSay_(f, function (L) { return sqT_(L, "o_open", { farm: fname_(f), dot: dotOf_(z), zone: sqZoneLabel_(z, L), over: Math.round(over), litres: sqNum_(extra), worker: starterName_(r) }); });
}
function prevRun_(r) {
  var zs = zonesOf_(r.farm_code), i = -1;
  for (var k = 0; k < zs.length; k++) if (zs[k].zone_id === r.zone_id) i = k;
  return i > 0 ? run_(runId_(r.date, r.farm_code, zs[i - 1].zone_id)) : null;
}
function notifyRun_(r, f, z, t) {
  var who = zoneRecips_(f, z);
  if (hasFlag_(r, "skipday")) {
    r.status = "rain"; r.sent_at = new Date(t); r.actual_min = 0; r.actual_l = 0; r.source = "plan"; save_("Runs", r);
    who.forEach(function (c) { tell_(c, skipMsg_(c, r, z, "rain")); });
    return;
  }
  r.status = "sent"; r.sent_at = new Date(t); delFlag_(r, "manual"); save_("Runs", r);
  who.forEach(function (c) { tell_(c, planMsg_(c, r, z)); });
}
function pauseRun_(r, f, z, t) {
  var wasSent = r.status === "sent";
  r.status = "skipped"; r.note = addNote_(r.note, "paused"); save_("Runs", r);
  if (wasSent) zoneRecips_(f, z).forEach(function (c) { tell_(c, skipMsg_(c, r, z, "paused")); });
}
function closers_(r, f, z) {
  var c = contactByPhone_(r.started_by);
  if (c && isYes_(c.active) && !isWeb_(c) && c.farm_code === f.farm_code) return [c];
  return isWebStarter_(r) ? [] : zoneRecips_(f, z);
}
function isWebStarter_(r) { return String(r.started_by || "").indexOf("web") === 0; }
function starterName_(r) { var c = contactByPhone_(r.started_by); return c ? nameOf_(c) : String(r.started_by || "").indexOf("web") === 0 ? "web" : "—"; }
function recipNames_(f, z) { var a = zoneRecips_(f, z).filter(function (c) { return c.role === "worker"; }).map(nameOf_); return a.length ? a.join(", ") : "—"; }
function nextDue_(t) {
  var best = t + 10 * 60000, today = day_(t), yday = addDays_(today, -1);
  function cand(x) { if (x && x < best) best = x; }
  function pend(x) { if (x) cand(Math.max(x, t + 60000)); }
  pend(at_(addDays_(today, 1), "00:05"));
  if (prop_("PLANNED_DAY") !== today) pend(at_(today, "00:05"));
  var E = setNum_("NUDGE_EVERY_MIN"), NM = setNum_("NUDGE_MAX");
  tbl_("Runs").rows.forEach(function (r) {
    if (SQ_TERMINAL[r.status] || (r.date !== today && r.date !== yday)) return;
    if (r.status === "planned") {
      if (hasFlag_(r, "manual")) return;
      var nt = toMs_(r.notify_at);
      if (nt) pend(nt);
      else { var pv = prevRun_(r); pend(!pv || SQ_TERMINAL[pv.status] ? t + 60000 : t + 5 * 60000); }
    }
    else if (r.status === "sent") {
      var s = toMs_(r.sent_at);
      if (!hasFlag_(r, "r1")) pend(s + setNum_("REMIND_MIN") * 60000);
      if (!hasFlag_(r, "oa")) pend(s + setNum_("OWNER_LATE_MIN") * 60000);
      if (!hasFlag_(r, "mq")) pend(s + setNum_("ASK_MISSED_MIN") * 60000);
      pend(s + setNum_("GIVE_UP_MIN") * 60000);
    } else if (r.status === "running") pend(toMs_(r.due_at));
    else if (r.status === "closing") {
      var d = toMs_(r.due_at);
      if ((Number(r.nudges) || 0) < NM) pend(toMs_(r.last_nudge_at) + E * 60000);
      if (!hasFlag_(r, "oc")) pend(d + setNum_("OWNER_OPEN_MIN") * 60000);
      pend(d + setNum_("AUTO_CLOSE_MIN") * 60000);
    }
  });
  tbl_("Farms").rows.forEach(function (f) {
    if (!isYes_(f.active) || f.last_summary === today) return;
    pend(at_(today, hhmmOf_(f.summary_time) || hhmmOf_(setRaw_("SUMMARY_TIME")) || "19:00"));
  });
  return Math.max(best, t + 30000);
}
function refreshDue_() { try { setProp_("NEXT_DUE", nextDue_(now_())); } catch (e) { setProp_("NEXT_DUE", "0"); } }
function maintenance_() {
  var keep = setNum_("LOG_KEEP"), sh = ss_().getSheetByName("Log");
  if (sh && keep > 100) { var extra = sh.getLastRow() - 1 - keep; if (extra > 0) sh.deleteRows(2, extra); SQ_TBL.Log = null; }
}

/* ============================================================== 7. Talking on WhatsApp */
function waCfg_() { return { token: prop_("WA_TOKEN"), phoneId: prop_("WA_PHONE_ID"), ver: prop_("WA_API_VERSION", "v25.0") }; }
function waReady_() { var c = waCfg_(); return !!(c.token && c.phoneId); }
function waPost_(path, payload, isForm) {
  var cfg = waCfg_();
  if (!cfg.token || !cfg.phoneId) return { ok: false, code: 0, msg: "WhatsApp is not configured" };
  var url = "https://graph.facebook.com/" + cfg.ver + "/" + cfg.phoneId + path;
  var o = { method: "post", muteHttpExceptions: true, headers: { Authorization: "Bearer " + cfg.token } };
  if (isForm) o.payload = payload; else { o.contentType = "application/json"; o.payload = JSON.stringify(payload); }
  var res;
  try { res = UrlFetchApp.fetch(url, o); } catch (e) { return { ok: false, code: -1, msg: errText_(e) }; }
  var http = res.getResponseCode(), j = {};
  try { j = JSON.parse(res.getContentText() || "{}"); } catch (e) { j = {}; }
  if (http >= 200 && http < 300) return { ok: true, id: (j.messages && j.messages[0] && j.messages[0].id) || j.id || "", http: http };
  var er = j.error || {};
  return { ok: false, http: http, code: Number(er.code) || http, msg: String(er.message || "HTTP " + http).slice(0, 200) };
}
function waSendRaw_(to, part) {
  var body = { messaging_product: "whatsapp", recipient_type: "individual", to: String(to) };
  Object.keys(part).forEach(function (k) { body[k] = part[k]; });
  return waPost_("/messages", body);
}
function cutU_(s, n) { s = String(s == null ? "" : s); if (s.length <= n) return s; var c = s.slice(0, n); if (/[\uD800-\uDBFF]$/.test(c)) c = c.slice(0, -1); return c; }
function mText_(text) { return { type: "text", text: { body: cutU_(text, 4096), preview_url: false } }; }
function mButtons_(text, buttons) {
  return { type: "interactive", interactive: { type: "button", body: { text: cutU_(text, 1024) }, action: { buttons: buttons.slice(0, 3).map(function (b) { return { type: "reply", reply: { id: cutU_(b[0], 256), title: cutU_(b[1], 20) } }; }) } } };
}
function mList_(text, button, rows, header) {
  return { type: "interactive", interactive: { type: "list", body: { text: cutU_(text, 4096) }, action: { button: cutU_(button, 20), sections: [{ title: cutU_(header || "Saqi", 24), rows: rows.slice(0, 10).map(function (r) {
    var o = { id: cutU_(r[0], 200), title: cutU_(r[1], 24) }; if (r[2]) o.description = cutU_(r[2], 72); return o; }) }] } } };
}
function mAudio_(link) { return { type: "audio", audio: { link: link, voice: true } }; }
function mTemplate_(name, code, params) {
  var t = { name: name, language: { code: code } };
  if (params && params.length) t.components = [{ type: "body", parameters: params.map(function (p) { return { type: "text", text: String(p) }; }) }];
  return { type: "template", template: t };
}
function partText_(p) {
  if (p.type === "text") return p.text.body;
  if (p.type === "interactive") return p.interactive.body.text;
  if (p.type === "template") return "[template " + p.template.name + "]";
  return "[" + p.type + "]";
}
function canFree_(c) { if (!c || isWeb_(c)) return false; var last = toMs_(c.last_in_at); return last > 0 && now_() - last < SQ_WINDOW_MS - 10 * 60000 && String(c.window) !== "closed"; }

/* Send to one person. Handles the 24-hour rule: outside it, Saqi sends the approved wake-up template
 * (if set up) or tells the owner, and never sends a message WhatsApp would reject. */
function say_(c, parts) {
  if (!c || isWeb_(c) || !parts.length) return { ok: false, skipped: true };
  if (!waReady_()) { log_("out", "not sent (WhatsApp keys missing): " + partText_(parts[parts.length - 1]).slice(0, 80), c.phone, c.farm_code); return { ok: false }; }
  if (!canFree_(c)) { fallback_(c, parts); return { ok: false, window: true }; }
  var okAny = false;
  for (var i = 0; i < parts.length; i++) {
    var res = waSendRaw_(c.phone, parts[i]);
    log_("out", partText_(parts[i]).slice(0, 150), c.phone, c.farm_code, res.id, res.ok ? "sent" : "failed", res.ok ? "" : res.code + " " + res.msg);
    if (res.ok) { okAny = true; if (c.role === "owner") rememberOut_(res.id, c, parts[i]); continue; }
    if (parts[i].type === "audio") continue;          // a missing voice clip must not block the text
    if (res.code === 131047) { c.window = "closed"; save_("Contacts", c); fallback_(c, parts.slice(i)); return res; }
    if (res.code === 131030) adminNote_("allow", "WhatsApp test number: +" + c.phone + " is not in your allowed list. Add it in Meta → WhatsApp → API Setup → 'To'.");
    if (res.code === 190) adminNote_("token", "The WhatsApp access token has expired or is wrong. Make a permanent System User token (docs/SETUP.md) and save it with 💧 Saqi → Save keys.");
    return res;
  }
  return { ok: okAny };
}
function rememberOut_(id, c, part) { if (id) try { CacheService.getScriptCache().put("wm:" + String(id).slice(-80), JSON.stringify({ p: c.phone, t: partText_(part).slice(0, 3000) }), 6 * 3600); } catch (e) { /* best effort */ } }
function fallback_(c, parts) {
  var t = now_(), f = farm_(c.farm_code);
  if (c.role === "owner") { if (f && parts.length) emailOwner_(f, parts.map(partText_).join("\n\n")); return; }
  var tpl = prop_("WAKE_TEMPLATE");
  if (tpl && t - toMs_(c.wake_at) > 20 * 3600000) {
    c.wake_at = new Date(t); save_("Contacts", c);
    var res = waSendRaw_(c.phone, mTemplate_(tpl, tplLang_(lang_(c)), [fname_(f)]));
    log_("out", "[wake template " + tpl + "]", c.phone, c.farm_code, res.id, res.ok ? "sent" : "failed", res.ok ? "" : res.code + " " + res.msg);
    if (res.ok) return;
  }
  if (f && t - toMs_(c.unreach_at) > 20 * 3600000) {
    c.unreach_at = new Date(t); save_("Contacts", c);
    ownerSay_(f, function (L) { return sqT_(L, "o_unreach", { worker: nameOf_(c) }); });
  }
}
function tplLang_(L) {
  var map = {}; String(prop_("WAKE_LANGS", "en=en,ar=ar,ur=ur,hi=hi,bn=bn")).split(",").forEach(function (p) { var kv = p.split("="); if (kv.length === 2) map[kv[0].trim()] = kv[1].trim(); });
  return map[L] || map.en || "en";
}
function markRead_(wamid) { if (wamid && waReady_()) try { waPost_("/messages", { messaging_product: "whatsapp", status: "read", message_id: wamid }); } catch (e) { /* not important */ } }

/* One message to a farm person, in their language and their text/voice choice. */
function tell_(c, o) {
  if (!c || isWeb_(c)) return { ok: false };
  var parts = [], mode = String(c.mode || "text");
  var clip = mode !== "text" && o.clip ? clipUrl_(lang_(c), o.clip) : "";
  if (clip) parts.push(mAudio_(clip));
  var body = mode === "voice" && clip && o.compact ? o.compact : o.text;
  if (o.list) parts.push(mList_(body, o.list.button, o.list.rows, o.list.header));
  else if (o.buttons && o.buttons.length) parts.push(mButtons_(body, o.buttons));
  else parts.push(mText_(body));
  return say_(c, parts);
}
function voiceBase_() { var b = prop_("VOICE_BASE_URL") || (prop_("SITE_URL") ? String(prop_("SITE_URL")).replace(/\/?$/, "/") + "voice/" : ""); return b ? b.replace(/\/?$/, "/") : ""; }
function voiceManifest_() {
  var base = voiceBase_(); if (!base) return null;
  var cache = CacheService.getScriptCache(), raw = cache.get("vman");
  if (raw) try { return JSON.parse(raw); } catch (e) { /* refetch */ }
  var man = { clips: {} };
  try { var res = UrlFetchApp.fetch(base + "manifest.json", { muteHttpExceptions: true }); if (res.getResponseCode() === 200) { var j = JSON.parse(res.getContentText()); if (j && j.clips) man = j; } } catch (e) { /* none */ }
  cache.put("vman", JSON.stringify(man), 6 * 3600);
  return man;
}
function clipUrl_(L, key) {
  var man = voiceManifest_(); if (!man || !man.clips || !man.clips[L] || man.clips[L].indexOf(key) < 0) return "";
  return voiceBase_() + L + "/" + key + ".ogg";
}
function ownerSay_(f, build, buttons) {
  var owners = tbl_("Contacts").rows.filter(function (c) { return c.farm_code === f.farm_code && c.role === "owner" && isYes_(c.active) && !isWeb_(c); });
  if (!owners.length) { emailOwner_(f, build(ownerLang_(f))); return false; }
  var ok = false;
  owners.forEach(function (c) {
    var L = lang_(c);
    var r = say_(c, [mButtons_(build(L), buttons ? buttons(L) : [["o:menu", sqT_(L, "b_menu")]])]);
    if (r.ok) ok = true;
  });
  return ok;
}
function emailOwner_(f, text, blobs) {
  var to = String(f.owner_email || "").trim();
  if (!to) { log_("mail", "no owner email – not sent: " + String(text).slice(0, 80), "", f.farm_code); return false; }
  var plain = String(text).replace(/\*/g, ""), first = plain.split("\n")[0].replace(/[^\p{L}\p{N} :,.()–-]/gu, "").trim().slice(0, 80);
  var key = "em:" + sha_(to + plain).slice(0, 24);
  if (CacheService.getScriptCache().get(key)) return true;
  try {
    if (MailApp.getRemainingDailyQuota() < 1) { log_("mail", "daily e-mail quota used up", "", f.farm_code); return false; }
    var o = { to: to, subject: "Saqi · " + fname_(f) + (first ? " – " + first : ""), body: plain + "\n\n— Saqi 💧 (automatic message)", name: "Saqi" };
    if (blobs && blobs.length) o.attachments = blobs;
    MailApp.sendEmail(o);
    CacheService.getScriptCache().put(key, "1", 600);
    log_("mail", "e-mailed owner: " + first, "", f.farm_code);
    return true;
  } catch (e) { log_("mail", "e-mail failed: " + errText_(e), "", f.farm_code); return false; }
}
function adminNote_(key, text) {
  log_("admin", text);
  var to = prop_("ADMIN_EMAIL");
  if (!to || !rateOk_("adm:" + key, 1, 24 * 3600)) return;
  try { MailApp.sendEmail({ to: to, subject: "Saqi needs attention", body: text, name: "Saqi" }); } catch (e) { /* logged above */ }
}

/* ---------- message builders: { text, buttons|list, clip, compact } ---------- */
function planMsg_(c, r, z) {
  if (hasFlag_(r, "skipday")) return skipMsg_(c, r, z, "rain");
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L), id = r.run_id;
  var lines = [sqT_(L, "plan", { dot: dot, zone: zl, palms: sqNum_(r.palms), min: r.plan_min, lp: sqNum_(r.plan_l_palm) })].concat(wxLines_(L, r));
  return { text: lines.join("\n"), buttons: [["st:" + id, sqT_(L, "b_start")], ["sn:" + id, sqT_(L, "b_later")], ["cn:" + id, sqT_(L, "b_cant")]],
    clip: "open", compact: "💧 " + dot + " " + zl + "\n⏱️ " + r.plan_min + "′  ▶️" };
}
function wxLines_(L, r) {
  var out = [], notes = String(r.note || "");
  if (r.weather_src === "climate") out.push(sqT_(L, "w_off"));
  else {
    var tmax = r.tmax === "" || r.tmax == null ? NaN : Number(r.tmax), wind = r.wind === "" || r.wind == null ? NaN : Number(r.wind), et0 = Number(r.et0), rain = Number(r.rain) || 0;
    if (tmax >= setNum_("HOT_C")) out.push(sqT_(L, "w_hot", { t: Math.round(tmax) }));
    else if (et0 > 0 && et0 < setNum_("COOL_ET0")) out.push(sqT_(L, "w_cool"));
    else if (isFinite(tmax)) out.push(sqT_(L, "w_temp", { t: Math.round(tmax) }));
    if (wind >= setNum_("WIND_KMH")) out.push(sqT_(L, "w_wind", { w: Math.round(wind) }));
    if (rain >= SQ_MODEL.rainMinMm) out.push(sqT_(L, "w_rain", { mm: sqDec_(rain, 1) }));
  }
  if (notes.indexOf("carry_more") >= 0) out.push(sqT_(L, "carry_more"));
  if (notes.indexOf("carry_less") >= 0) out.push(sqT_(L, "carry_less"));
  return out;
}
function skipMsg_(c, r, z, why) {
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L);
  var reason = why === "paused" ? sqT_(L, "why_paused") : sqT_(L, "why_rain", { mm: sqDec_(r.rain, 1) });
  return { text: sqT_(L, "skip", { dot: dot, zone: zl, why: reason }), buttons: [["ok:" + r.run_id, sqT_(L, "b_ok")]], clip: "skip", compact: "🌧️ " + dot + " " + zl + "  ✋" };
}
function startedMsg_(c, r, z) {
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L), due = clock_(toMs_(r.due_at), L);
  return { text: sqT_(L, "started", { time: clock_(toMs_(r.started_at), L), dot: dot, zone: zl, due: due, min: r.plan_min }),
    buttons: [["sp:" + r.run_id, sqT_(L, "b_stop")], ["m:problem", sqT_(L, "b_problem")]], compact: "✅ " + dot + "  ⏰ " + due + "  ⏹️" };
}
function closeMsg_(c, r, z) {
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L);
  return { text: sqT_(L, "close_now", { dot: dot, zone: zl }), buttons: [["sp:" + r.run_id, sqT_(L, "b_stop")], ["m:problem", sqT_(L, "b_problem")]], clip: "close", compact: "⏰ " + dot + " " + zl + "  ⏹️❗" };
}
function nudgeMsg_(c, r, z, over) {
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L);
  return { text: sqT_(L, "nudge", { dot: dot, zone: zl, over: over }), buttons: [["sp:" + r.run_id, sqT_(L, "b_stop")]], clip: "nudge", compact: "❗ " + dot + " " + zl + "  ⏹️ +" + over + "′" };
}
function remindMsg_(c, r, z) {
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L);
  return { text: sqT_(L, "remind", { dot: dot, zone: zl }), buttons: [["st:" + r.run_id, sqT_(L, "b_start")], ["cn:" + r.run_id, sqT_(L, "b_cant")]], clip: "open", compact: "⏰ " + dot + " " + zl + "  ▶️❓" };
}
function missedMsg_(c, r, z) {
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L);
  return { text: sqT_(L, "missed_q", { dot: dot, zone: zl }), buttons: [["my:" + r.run_id, sqT_(L, "b_yes")], ["mn:" + r.run_id, sqT_(L, "b_no")]], clip: "missed", compact: "❓ " + dot + " " + zl + "  💧❓" };
}
function doneMsg_(c, r, z) {
  var L = lang_(c), dot = dotOf_(z), zl = sqZoneLabel_(z, L), act = Number(r.actual_l) || 0, usual = Number(r.usual_l) || 0;
  var lines = [sqT_(L, "done", { dot: dot, zone: zl, min: r.actual_min, litres: sqNum_(act) })], saved = usual - act, band = Math.max(50, usual * 0.03);
  if (usual > 0) lines.push(saved >= band ? sqT_(L, "saved", { saved: sqNum_(saved) }) : saved <= -band ? sqT_(L, "more", { extra: sqNum_(-saved) }) : sqT_(L, "same"));
  return { text: lines.join("\n"), clip: "done", compact: "👍 " + dot + " " + zl + "\n💧 " + sqNum_(act) + " L" + (usual > 0 && saved > 0 ? "  🌱 " + sqNum_(saved) + " L" : "") };
}
function howlongMsg_(c, r, z) {
  var L = lang_(c), u = sqT_(L, "u_min");
  var rows = [15, 30, 45, 60, 90, 120, 180, 240].map(function (n) { return ["min:" + r.run_id + ":" + n, n + " " + u]; });
  rows.push(["min:" + r.run_id + ":other", sqT_(L, "row_other")]);
  return { text: dotOf_(z) + " " + sqZoneLabel_(z, L) + "\n" + sqT_(L, "howlong"), list: { button: sqT_(L, "b_choose"), rows: rows, header: "⏱️" } };
}
function cantMsg_(c, r) {
  var L = lang_(c);
  return { text: sqT_(L, "cant_q"), list: { button: sqT_(L, "b_choose"), header: "❓", rows: ["power", "pump", "leak", "rain", "busy", "other"].map(function (k) { return ["cr:" + r.run_id + ":" + k, sqT_(L, "c_" + k)]; }) } };
}
function langList_() { return mList_(SQ_LANG_PICK, SQ_LANG_BUTTON, SQ_LANGS.map(function (l) { return ["lang:" + l, SQ_T[l].name]; }), "Saqi"); }

/* ============================================================== 8. Messages coming in */
function onWa_(payload) {
  (payload.entry || []).forEach(function (e) {
    (e.changes || []).forEach(function (ch) {
      if (ch.field !== "messages") return;
      var v = ch.value || {}, pid = v.metadata && v.metadata.phone_number_id;
      if (prop_("WA_PHONE_ID") && pid && String(pid) !== String(prop_("WA_PHONE_ID"))) return;
      var names = {};
      (v.contacts || []).forEach(function (x) { names[x.wa_id] = x.profile && x.profile.name; });
      (v.statuses || []).forEach(function (st) { try { onStatus_(st); } catch (er) { log_("err", "status: " + errText_(er)); } });
      (v.messages || []).forEach(function (m) { try { onMessage_(m, names[m.from] || ""); } catch (er) { log_("err", "message: " + errText_(er), m && m.from); } });
    });
  });
}
function onStatus_(st) {
  var s = String(st.status || "");
  if (s !== "failed" && s !== "read") return;
  var phone = sqPhone_(st.recipient_id) || String(st.recipient_id || ""), c = contactByPhone_(phone), er = (st.errors && st.errors[0]) || {};
  log_("status", s + (er.code ? " " + er.code + " " + (er.title || er.message || "") : ""), phone, c ? c.farm_code : "", st.id, s, er.code || "");
  if (s !== "failed" || !c) return;
  var code = Number(er.code);
  if (code === 131047) {
    c.window = "closed"; save_("Contacts", c);
    var mem = null;
    try { mem = JSON.parse(CacheService.getScriptCache().get("wm:" + String(st.id).slice(-80)) || "null"); } catch (e) { mem = null; }
    fallback_(c, mem && mem.t ? [mText_(mem.t)] : []);
  } else if (code === 131030) adminNote_("allow", "WhatsApp test number: +" + phone + " is not in your allowed list. Add it in Meta → WhatsApp → API Setup → 'To'.");
}
function onMessage_(m, profileName) {
  var t = now_();
  if (!m || !m.id || seen_(m.id)) return;
  var from = sqPhone_(m.from) || String(m.from || "");
  var ts = Number(m.timestamp) > 0 ? Number(m.timestamp) * 1000 : t;
  if (ts > t) ts = t;
  if (t - ts > 6 * 3600000) { log_("in", "ignored: sent more than 6 hours ago", from); return; }
  var type = String(m.type || ""), text = "", act = "";
  if (type === "text") text = String((m.text && m.text.body) || "");
  else if (type === "interactive") { var i = m.interactive || {}; act = String((i.button_reply && i.button_reply.id) || (i.list_reply && i.list_reply.id) || ""); }
  else if (type === "button") act = "tpl:" + String((m.button && (m.button.payload || m.button.text)) || "");
  var c = contactByPhone_(from);
  log_("in", type + ": " + String(text || act).slice(0, 120), from, c ? c.farm_code : "", m.id);
  markRead_(m.id);
  if (!c || !isYes_(c.active)) { stranger_(from, profileName, text, act, ts, c); return; }
  var wasClosed = !canFree_(c);
  touch_(c, ts, profileName);
  if (type === "reaction" || type === "sticker" || type === "unsupported" || type === "system") { if (wasClosed) resync_(c); return; }
  if (act) onAct_(c, act, ts);
  else if (type === "text") onText_(c, text, ts);
  else if (type === "audio") onAudio_(c, m, ts);
  else if (type === "image" || type === "video" || type === "document") onMedia_(c, m);
  else if (type === "location") onLocation_(c, m);
  if (wasClosed) resync_(c);
}
function touch_(c, ts, name) {
  if (ts > toMs_(c.last_in_at)) c.last_in_at = new Date(ts);
  c.window = "open";
  if (!c.name && name) c.name = sqClean_(name, 40);
  save_("Contacts", c);
}
function stranger_(from, name, text, act, ts, old) {
  var it = sqIntent_(text);
  if (it.cmd === "join") return join_(from, name, it.code, it.lang, ts, old);
  if (it.cmd === "owner") return ownerJoin_(from, name, it.code, it.pin, ts, old);
  if (old && !isYes_(old.active) && act) return;                      // someone who left tapped an old button
  if (rateOk_("nj:" + from, 1, 6 * 3600)) { var r = waSendRaw_(from, mText_(SQ_NOT_JOINED)); log_("out", "not joined hint", from, "", r.id, r.ok ? "sent" : "failed"); }
}
function join_(from, name, code, lang, ts, old) {
  var f = farm_(code);
  if (!f || !isYes_(f.active)) { if (rateOk_("bc:" + from, 3, 600)) waSendRaw_(from, mText_(sqFill_(SQ_BAD_CODE, { code: code }))); return; }
  var c = old || contactByPhone_(from);
  if (c && isYes_(c.active) && c.farm_code === f.farm_code) { touch_(c, ts, name); tell_(c, { text: sqT_(lang_(c), "already_in", { farm: fname_(f) }) }); resync_(c); return; }
  if (c) { c.farm_code = f.farm_code; c.role = "worker"; c.active = "yes"; c.state = ""; c.joined_at = new Date(ts); if (!c.token) c.token = rand_(12); }
  else c = add_("Contacts", { phone: from, farm_code: f.farm_code, role: "worker", name: sqClean_(name, 40), lang: "", mode: "text", token: rand_(12), joined_at: new Date(ts), last_in_at: new Date(ts), window: "open", state: "", active: "yes" });
  touch_(c, ts, name);
  if (lang && SQ_LANGS.indexOf(lang) >= 0) { c.lang = lang; save_("Contacts", c); welcome_(c, f); return; }
  setState_(c, { k: "new" });
  say_(c, [langList_()]);
}
function welcome_(c, f) {
  var L = lang_(c);
  clearState_(c);
  tell_(c, { text: sqT_(L, "welcome", { farm: fname_(f) }) });
  say_(c, [mButtons_(sqT_(L, "mode_q"), [["mode:text", sqT_(L, "b_text")], ["mode:voice", sqT_(L, "b_voice")], ["mode:both", sqT_(L, "b_both")]])]);
  ownerSay_(f, function (OL) { return sqT_(OL, "o_joined", { name: nameOf_(c), farm: fname_(f), lang: SQ_T[L].name }); });
}
function ownerJoin_(from, name, code, pin, ts, old) {
  var f = farm_(code);
  if (!f || !rateOk_("op:" + from, 6, 900)) return;
  if (!pinOk_(f, pin)) { waSendRaw_(from, mText_(SQ_BAD_PIN)); log_("sec", "wrong owner PIN over WhatsApp", from, code); return; }
  var c = old || contactByPhone_(from);
  if (!c) c = add_("Contacts", { phone: from, farm_code: f.farm_code, role: "owner", name: sqClean_(name || f.owner_name, 40), lang: ownerLang_(f), mode: "text", token: rand_(12), joined_at: new Date(ts), last_in_at: new Date(ts), window: "open", state: "", active: "yes" });
  c.farm_code = f.farm_code; c.role = "owner"; c.active = "yes"; c.state = ""; if (!c.lang) c.lang = ownerLang_(f);
  touch_(c, ts, name);
  var L = lang_(c), st = hhmmOf_(f.summary_time) || "19:00", p = st.split(":");
  tell_(c, { text: sqT_(L, "o_welcome", { farm: fname_(f), time: sqClock_(Number(p[0]), Number(p[1]), L) }), buttons: [["o:menu", sqT_(L, "b_menu")]] });
}
function setLang_(c, l) {
  if (SQ_LANGS.indexOf(l) < 0) return;
  var isNew = (state_(c) || {}).k === "new";
  c.lang = l; save_("Contacts", c);
  if (isNew) { welcome_(c, farm_(c.farm_code)); return; }
  tell_(c, { text: sqT_(l, "lang_set") });
}
function setMode_(c, m) {
  if (["text", "voice", "both"].indexOf(m) < 0) return;
  c.mode = m; save_("Contacts", c);
  tell_(c, { text: sqT_(lang_(c), "mode_set_" + m), clip: "welcome" });
  resync_(c);
}

/* ---------- buttons and list choices ---------- */
function onAct_(c, act, ts) {
  var p = String(act).split(":"), k = p[0], L = lang_(c), r = null;
  if (["st", "sp", "sn", "cn", "ok", "ot", "nn", "my", "mn", "min", "cr"].indexOf(k) >= 0) {
    r = runFor_(c, p[1]);
    if (!r) { tell_(c, { text: sqT_(L, "old_btn") }); resync_(c); return; }
  }
  switch (k) {
    case "lang": setLang_(c, p[1]); return;
    case "mode": setMode_(c, p[1]); return;
    case "st": startAct_(c, r, ts); return;
    case "sp": stopAct_(c, r, ts); return;
    case "sn": snoozeAct_(c, r); return;
    case "cn": if (oldRun_(c, r)) return; if (SQ_TERMINAL[r.status]) { alreadyDone_(c, r); return; } tell_(c, cantMsg_(c, r)); return;
    case "cr": if (oldRun_(c, r)) return; cantAct_(c, r, p[2]); return;
    case "ok": return;
    case "ot": onTime_(c, r, true); return;
    case "nn": onTime_(c, r, false); return;
    case "my": if (oldRun_(c, r)) return; if (SQ_TERMINAL[r.status] && r.status !== "missed") { alreadyDone_(c, r); return; } setState_(c, { k: "min", run: r.run_id }); tell_(c, howlongMsg_(c, r, zone_(r.farm_code, r.zone_id))); return;
    case "mn": if (oldRun_(c, r)) return; if (SQ_TERMINAL[r.status] && r.status !== "missed") { alreadyDone_(c, r); return; } tell_(c, cantMsg_(c, r)); return;
    case "min":
      if (oldRun_(c, r)) return;
      if (p[2] === "other") { setState_(c, { k: "min", run: r.run_id }); tell_(c, { text: sqT_(L, "type_min") }); return; }
      reportAct_(c, r, Number(p[2])); return;
    case "pb": problemAct_(c, p[1]); return;
    case "m": menuAct_(c, p[1]); return;
    case "tz": testZone_(c, zone_(c.farm_code, p[1])); return;
    case "tc": testContainer_(c, p[1]); return;
    case "tg": testGo_(c, ts); return;
    case "tf": testFull_(c, ts); return;
    case "tx": clearState_(c); tell_(c, { text: sqT_(L, "test_cancel") }); return;
    case "wz": var wr = runFor_(c, p[2]); if (!wr) { resync_(c); return; } if (p[1] === "st") startAct_(c, wr, ts); else stopAct_(c, wr, ts); return;
    case "cf": confirm_(c, p[1] === "y", ts); return;
    case "o": ownerAct_(c, p[1]); return;
    case "tpl": resync_(c); return;
    default: resync_(c);
  }
}
function runFor_(c, id) { var r = run_(id); return r && r.farm_code === c.farm_code ? r : null; }
function oldRun_(c, r) { if (r.date === day_(now_()) || (!SQ_TERMINAL[r.status] && r.date === addDays_(day_(now_()), -1))) return false; tell_(c, { text: sqT_(lang_(c), "old_btn") }); resync_(c); return true; }
function alreadyDone_(c, r) { var z = zone_(r.farm_code, r.zone_id), L = lang_(c); tell_(c, { text: sqT_(L, "already_done", { dot: dotOf_(z), zone: sqZoneLabel_(z, L) }) }); }

/* ---------- the state changes themselves (shared by WhatsApp and the web app) ---------- */
function doStart_(r, at, by) {
  var t = now_(); at = Math.min(at || t, t);
  r.status = "running"; r.started_at = new Date(at); r.started_by = by; r.due_at = new Date(at + (Number(r.plan_min) || 0) * 60000);
  if (!r.sent_at) r.sent_at = new Date(at);
  delFlag_(r, "manual");
  save_("Runs", r);
}
function doFinish_(r, mins, source, at) {
  mins = Math.max(0, Math.min(720, Math.round(Number(mins) || 0)));
  r.actual_min = mins; r.actual_l = Math.round(mins * (Number(r.lpm) || 0) * (Number(r.palms) || 0));
  r.stopped_at = new Date(at || now_()); r.source = source;
  r.status = source === "reported" ? "reported" : "done";
  save_("Runs", r);
}
function doStop_(r, at) {
  var t = now_(), sp = Math.min(at || t, t), st = toMs_(r.started_at);
  if (sp < st) sp = st;
  doFinish_(r, (sp - st) / 60000, "timed", sp);
  return sp;
}
function doSkip_(r, note) { r.status = "skipped"; r.note = addNote_(r.note, note); save_("Runs", r); }

function startAct_(c, r, ts) {
  var z = zone_(r.farm_code, r.zone_id), L = lang_(c);
  if (oldRun_(c, r)) return;
  if (r.status === "running" || r.status === "closing") { tell_(c, { text: sqT_(L, "already_started", { dot: dotOf_(z), zone: sqZoneLabel_(z, L), name: starterName_(r), time: clock_(toMs_(r.started_at), L) }), buttons: [["sp:" + r.run_id, sqT_(L, "b_stop")]] }); return; }
  if (SQ_TERMINAL[r.status]) { alreadyDone_(c, r); return; }
  if (hasFlag_(r, "skipday")) { tell_(c, skipMsg_(c, r, z, "rain")); return; }
  clearState_(c);
  doStart_(r, ts, c.phone);
  tell_(c, startedMsg_(c, r, z));
}
function stopAct_(c, r, ts) {
  var z = zone_(r.farm_code, r.zone_id), L = lang_(c);
  if (oldRun_(c, r)) return;
  if (r.status === "running" || r.status === "closing") {
    var sp = doStop_(r, ts), late = (sp - toMs_(r.due_at)) / 60000;
    clearState_(c);
    tell_(c, doneMsg_(c, r, z));
    if (late >= setNum_("LATE_STOP_ASK_MIN")) {
      setState_(c, { k: "ontime", run: r.run_id });
      tell_(c, { text: sqT_(L, "ontime_q", { due: clock_(toMs_(r.due_at), L) }), buttons: [["ot:" + r.run_id, sqT_(L, "b_ontime")], ["nn:" + r.run_id, sqT_(L, "b_justnow")]] });
    }
    return;
  }
  if (r.status === "planned" || r.status === "sent") { setState_(c, { k: "min", run: r.run_id }); tell_(c, howlongMsg_(c, r, z)); return; }
  alreadyDone_(c, r);
}
function snoozeAct_(c, r) {
  var L = lang_(c), z = zone_(r.farm_code, r.zone_id);
  if (oldRun_(c, r)) return;
  if (r.status !== "sent" && r.status !== "planned") { resync_(c); return; }
  if ((Number(r.snoozes) || 0) >= 4) { tell_(c, planMsg_(c, r, z)); return; }
  var at = now_() + 15 * 60000;
  r.status = "planned"; r.notify_at = new Date(at); r.snoozes = (Number(r.snoozes) || 0) + 1;
  ["r1", "oa", "mq", "manual"].forEach(function (f) { delFlag_(r, f); });
  save_("Runs", r);
  tell_(c, { text: sqT_(L, "snoozed", { time: clock_(at, L) }) });
}
function cantAct_(c, r, reason) {
  var f = farm_(r.farm_code), z = zone_(r.farm_code, r.zone_id), L = lang_(c);
  if (["power", "pump", "leak", "rain", "busy", "other"].indexOf(reason) < 0) reason = "other";
  if (r.status === "running" || r.status === "closing" || (SQ_TERMINAL[r.status] && r.status !== "missed")) { alreadyDone_(c, r); return; }
  clearState_(c);
  doSkip_(r, "cant_" + reason);
  tell_(c, { text: sqT_(L, "not_watered", { dot: dotOf_(z), zone: sqZoneLabel_(z, L) }) });
  ownerSay_(f, function (OL) { return sqT_(OL, "o_skip", { farm: fname_(f), dot: dotOf_(z), zone: sqZoneLabel_(z, OL), why: sqT_(OL, "c_" + reason), worker: nameOf_(c) }); });
  var kind = { power: "power", pump: "pump", leak: "leak" }[reason];
  if (kind) addProblem_(c, kind, z.zone_id, "", false);
}
function onTime_(c, r, yes) {
  var L = lang_(c);
  clearState_(c);
  if (r.status !== "done") { resync_(c); return; }
  if (yes) doFinish_(r, r.plan_min, "confirmed", toMs_(r.due_at));
  tell_(c, { text: sqT_(L, "noted", { min: r.actual_min }) });
}
function reportAct_(c, r, mins) {
  var z = zone_(r.farm_code, r.zone_id), L = lang_(c);
  if (!(mins >= 1 && mins <= 720)) { tell_(c, { text: sqT_(L, "type_min") }); return; }
  if (r.status === "running" || r.status === "closing" || (SQ_TERMINAL[r.status] && r.status !== "missed" && r.status !== "skipped")) { alreadyDone_(c, r); clearState_(c); return; }
  clearState_(c);
  doFinish_(r, mins, "reported", now_());
  tell_(c, { text: sqT_(L, "reported", { dot: dotOf_(z), zone: sqZoneLabel_(z, L), min: mins }) });
}
function startCmd_(c, ts) {
  var L = lang_(c), runs = runsFor_(c, day_(now_())), t = now_();
  var ready = runs.filter(function (r) { return (r.status === "sent" || r.status === "planned") && !hasFlag_(r, "skipday"); });
  var soon = ready.filter(function (r) { return r.status === "sent" || hasFlag_(r, "manual") || toMs_(r.notify_at) <= t + 3 * 3600000; });
  if (soon.length === 1) { startAct_(c, soon[0], ts); return; }
  if (soon.length > 1) { whichList_(c, soon, "st"); return; }
  var run = runs.filter(function (r) { return r.status === "running" || r.status === "closing"; });
  if (run.length) { startAct_(c, run[0], ts); return; }
  resync_(c);
}
function stopCmd_(c, ts) {
  var runs = runsFor_(c, day_(now_())), active = runs.filter(function (r) { return r.status === "running" || r.status === "closing"; });
  if (active.length === 1) { stopAct_(c, active[0], ts); return; }
  if (active.length > 1) { whichList_(c, active, "sp"); return; }
  var waiting = runs.filter(function (r) { return r.status === "sent"; });
  if (waiting.length === 1) { stopAct_(c, waiting[0], ts); return; }
  resync_(c);
}
function whichList_(c, runs, act) {
  var L = lang_(c);
  tell_(c, { text: sqT_(L, "which"), list: { button: sqT_(L, "b_valves"), header: "💧", rows: runs.slice(0, 10).map(function (r) { var z = zone_(r.farm_code, r.zone_id); return ["wz:" + act + ":" + r.run_id, dotOf_(z) + " " + sqZoneLabel_(z, L)]; }) } });
}

/* ---------- what's happening now (sent when someone says hi, or comes back after 24 h) ---------- */
function resync_(c) {
  if (SQ_RESYNCED[c.phone]) return;
  SQ_RESYNCED[c.phone] = 1;
  var L = lang_(c), t = now_(), today = day_(t), f = farm_(c.farm_code);
  if (!f) return;
  if (c.role === "owner" && !zonesOf_(f.farm_code).some(function (z) { return String(z.worker_phone) === String(c.phone); }) && tbl_("Contacts").rows.some(function (x) { return x.farm_code === f.farm_code && x.role === "worker" && isYes_(x.active); })) {
    tell_(c, { text: statusText_(f, today, L), buttons: [["o:report", sqT_(L, "o_m_report")], ["o:menu", sqT_(L, "b_menu")]] });
    return;
  }
  var runs = runsFor_(c, today), n = 0;
  runs.filter(function (r) { return r.status === "running" || r.status === "closing"; }).slice(0, 2).forEach(function (r) {
    var z = zone_(r.farm_code, r.zone_id); tell_(c, r.status === "closing" ? closeMsg_(c, r, z) : startedMsg_(c, r, z)); n++;
  });
  if (n < 2) runs.filter(function (r) { return r.status === "sent" || (r.status === "planned" && (hasFlag_(r, "manual") || (toMs_(r.notify_at) && toMs_(r.notify_at) <= t))); })
    .slice(0, 2 - n).forEach(function (r) { tell_(c, planMsg_(c, r, zone_(r.farm_code, r.zone_id))); n++; });
  if (n) return;
  var next = runs.filter(function (r) { return r.status === "planned" && toMs_(r.notify_at) > t; }).sort(function (a, b) { return toMs_(a.notify_at) - toMs_(b.notify_at); })[0];
  var text = sqT_(L, "nothing");
  if (next) { var z = zone_(next.farm_code, next.zone_id); text += "\n" + sqT_(L, "next", { dot: dotOf_(z), zone: sqZoneLabel_(z, L), time: clock_(toMs_(next.notify_at), L) }); }
  else if (runs.length && runs.every(function (r) { return SQ_TERMINAL[r.status]; })) text = sqT_(L, "all_done");
  tell_(c, { text: text, buttons: [["m:menu", sqT_(L, "b_menu")]] });
}
/* language-free status board: 🔵 Blue · North: ✅ 42′ */
function statusText_(f, date, L) {
  var icons = { planned: "⏳", sent: "📨", running: "💧", closing: "⏰", done: "✅", reported: "📝", skipped: "⏸️", missed: "❌", rain: "🌧️", unconfirmed: "❔" };
  var lines = runsOn_(f.farm_code, date).sort(function (a, b) { return zoneSort_(a) - zoneSort_(b); }).map(function (r) {
    var z = zone_(r.farm_code, r.zone_id); if (!z) return "";
    var info = "";
    if (r.status === "planned") info = toMs_(r.notify_at) ? clock_(toMs_(r.notify_at), L) : "…";
    else if (r.status === "running" || r.status === "closing") info = "→ " + clock_(toMs_(r.due_at), L);
    else if (r.status === "done" || r.status === "reported") info = r.actual_min + "′ · " + sqNum_(r.actual_l) + " L";
    else if (r.status === "sent") info = r.plan_min + "′";
    return (icons[r.status] || "•") + " " + dotOf_(z) + " " + sqZoneLabel_(z, L) + (info ? ": " + info : "");
  }).filter(String);
  return "📋 *" + fname_(f) + "*\n" + (lines.length ? lines.join("\n") : "—");
}

/* ---------- menus, problems, water test, owner ---------- */
function menuAct_(c, item) {
  var L = lang_(c);
  if (item === "menu") { menu_(c); return; }
  if (item === "today") { resync_(c); return; }
  if (item === "problem") { tell_(c, { text: sqT_(L, "problem_q"), list: { button: sqT_(L, "b_choose"), header: "⚠️", rows: ["leak", "block", "pump", "power", "salt", "palm", "other"].map(function (k) { return ["pb:" + k, sqT_(L, "p_" + k)]; }) } }); return; }
  if (item === "test") { testStart_(c); return; }
  if (item === "lang") { say_(c, [langList_()]); return; }
  if (item === "mode") { say_(c, [mButtons_(sqT_(L, "mode_q"), [["mode:text", sqT_(L, "b_text")], ["mode:voice", sqT_(L, "b_voice")], ["mode:both", sqT_(L, "b_both")]])]); return; }
  if (item === "help") { tell_(c, { text: sqT_(L, "help"), buttons: [["m:menu", sqT_(L, "b_menu")]], clip: "help" }); return; }
  menu_(c);
}
function menu_(c) {
  var L = lang_(c);
  if (c.role === "owner") { ownerAct_(c, "menu"); return; }
  tell_(c, { text: sqT_(L, "menu"), list: { button: sqT_(L, "b_choose"), header: "Saqi 💧", rows: [["m:today", sqT_(L, "m_today")], ["m:problem", sqT_(L, "m_problem")], ["m:test", sqT_(L, "m_test")], ["m:lang", sqT_(L, "m_lang")], ["m:mode", sqT_(L, "m_mode")], ["m:help", sqT_(L, "m_help")]] } });
}
function problemAct_(c, kind) {
  var L = lang_(c);
  if (["leak", "block", "pump", "power", "salt", "palm", "other"].indexOf(kind) < 0) kind = "other";
  var t = now_(), act = runsFor_(c, day_(t)).filter(function (r) { return r.status === "running" || r.status === "closing" || r.status === "sent"; });
  var id = addProblem_(c, kind, act.length === 1 ? act[0].zone_id : "", "", true);
  setState_(c, { k: "media", problem: id });
  tell_(c, { text: sqT_(L, "problem_ok"), clip: "problem" });
}
function addProblem_(c, kind, zoneId, text, notify) {
  var t = now_(), f = farm_(c.farm_code), z = zoneId ? zone_(c.farm_code, zoneId) : null;
  var id = "P" + Utilities.formatDate(new Date(t), SQ_TZ, "yyMMddHHmmss") + rand_(2);
  add_("Problems", { problem_id: id, created_at: new Date(t), farm_code: c.farm_code, zone_id: zoneId || "", phone: c.phone, kind: kind, text: sqClean_(text, 400), media: "", status: "open", fixed_at: "" });
  if (notify !== false && f) ownerSay_(f, function (L) {
    return sqT_(L, "o_problem", { farm: fname_(f), what: sqT_(L, "p_" + kind) + (text ? "\n“" + sqClean_(text, 300) + "”" : ""), where: z ? dotOf_(z) + " " + sqZoneLabel_(z, L) + "\n" : "", worker: nameOf_(c), time: clock_(t, L) });
  });
  return id;
}
function ownerAct_(c, item) {
  var L = lang_(c), f = farm_(c.farm_code), today = day_(now_());
  if (!f) return;
  if (c.role !== "owner") { menu_(c); return; }
  if (item === "ok") return;
  if (item === "report") { sendSummary_(f, today, c); return; }
  if (item === "pause") { pauseFarm_(f, true); tell_(c, { text: sqT_(L, "o_paused"), buttons: [["o:resume", sqT_(L, "o_m_resume")]] }); return; }
  if (item === "resume") { pauseFarm_(f, false); tell_(c, { text: sqT_(L, "o_resumed") }); return; }
  if (item === "invite") { var ln = links_(f, ""); tell_(c, { text: sqT_(L, "o_invite", { link: ln.join || "—", code: f.farm_code }) }); return; }
  if (item === "dash") { tell_(c, { text: sqT_(L, "o_dash", { link: (prop_("SITE_URL") || "—") + (prop_("SITE_URL") ? "#farm=" + f.farm_code : "") }) }); return; }
  var paused = f.paused_date === today;
  tell_(c, { text: sqT_(L, "o_menu"), list: { button: sqT_(L, "b_choose"), header: "Saqi 💧", rows: [["o:report", sqT_(L, "o_m_report")], ["m:today", sqT_(L, "m_today")], paused ? ["o:resume", sqT_(L, "o_m_resume")] : ["o:pause", sqT_(L, "o_m_pause")], ["o:invite", sqT_(L, "o_m_invite")], ["o:dash", sqT_(L, "o_m_dash")], ["m:problem", sqT_(L, "m_problem")], ["m:lang", sqT_(L, "m_lang")], ["m:help", sqT_(L, "m_help")]] } });
}
function pauseFarm_(f, on) {
  var today = day_(now_());
  if (on) {
    f.paused_date = today; save_("Farms", f);
    runsOn_(f.farm_code, today).forEach(function (r) { if (r.status === "planned" || r.status === "sent") pauseRun_(r, f, zone_(r.farm_code, r.zone_id), now_()); });
    return;
  }
  f.paused_date = ""; save_("Farms", f);
  runsOn_(f.farm_code, today).forEach(function (r) {
    if (r.status === "skipped" && String(r.note).split(",").indexOf("paused") >= 0) {
      r.status = "planned"; r.note = String(r.note).split(",").filter(function (x) { return x !== "paused"; }).join(",");
      if (toMs_(r.notify_at) && toMs_(r.notify_at) < now_()) r.notify_at = new Date(now_());
      save_("Runs", r);
    }
  });
}
function dayStats_(runs) {
  var s = { total: 0, done: 0, used: 0, usual: 0, saved: 0, pct: 0, missed: 0 };
  runs.forEach(function (r) {
    if (r.status === "planned" && hasFlag_(r, "manual")) return;
    if (String(r.note).indexOf("removed") >= 0) return;
    s.total++;
    if (r.status === "done" || r.status === "reported" || r.status === "rain") s.done++;
    if (r.status === "missed") s.missed++;
    if ((r.status === "done" || r.status === "reported" || r.status === "rain") && Number(r.usual_l) > 0) { s.used += Number(r.actual_l) || 0; s.usual += Number(r.usual_l); }
  });
  s.saved = s.usual - s.used; s.pct = s.usual > 0 ? Math.round(100 * s.saved / s.usual) : 0;
  return s;
}
function sendSummary_(f, date, only) {
  var runs = runsOn_(f.farm_code, date);
  if (!runs.length) return false;
  var s = dayStats_(runs), tom = wx_(f, addDays_(date, 1)), open = tbl_("Problems").rows.filter(function (p) { return p.farm_code === f.farm_code && p.status === "open"; }).length;
  var label = Utilities.formatDate(new Date(at_(date, "12:00")), SQ_TZ, "dd/MM");
  var build = function (L) {
    var txt = sqT_(L, "o_summary", { farm: fname_(f), date: label, done: s.done, total: s.total, used: sqNum_(s.used), usual: sqNum_(s.usual), saved: sqNum_(Math.max(0, s.saved)), pct: Math.max(0, s.pct), problems: open,
      tmax: tom.tmax === "" || tom.tmax == null ? "–" : Math.round(tom.tmax), et0: sqDec_(tom.et0, 1) });
    if (s.saved < 0) txt += "\n" + sqT_(L, "o_summary_more", { extra: sqNum_(-s.saved) });
    return txt + "\n\n" + statusText_(f, date, L);
  };
  var btn = function (L) { return [["o:ok", sqT_(L, "b_ok")], ["o:menu", sqT_(L, "b_menu")]]; };
  if (only) { tell_(only, { text: build(lang_(only)), buttons: btn(lang_(only)) }); return true; }
  ownerSay_(f, build, btn);
  return true;
}

/* water test: one dripper, a bottle, two taps */
function testStart_(c) {
  var L = lang_(c), zs = zonesFor_(c);
  if (!zs.length) { tell_(c, { text: sqT_(L, "nothing") }); return; }
  if (zs.length === 1) { testZone_(c, zs[0]); return; }
  tell_(c, { text: sqT_(L, "which"), list: { button: sqT_(L, "b_valves"), header: "🪣", rows: zs.slice(0, 10).map(function (z) { return ["tz:" + z.zone_id, dotOf_(z) + " " + sqZoneLabel_(z, L)]; }) } });
}
function testZone_(c, z) {
  var L = lang_(c);
  if (!z || z.farm_code !== c.farm_code) { resync_(c); return; }
  setState_(c, { k: "test", zone: z.zone_id });
  tell_(c, { text: sqT_(L, "test_q", { dot: dotOf_(z), zone: sqZoneLabel_(z, L) }), buttons: [["tc:k05", sqT_(L, "k05")], ["tc:k15", sqT_(L, "k15")], ["tc:k10", sqT_(L, "k10")]] });
}
function testContainer_(c, k) {
  var L = lang_(c), st = state_(c);
  if (!st || (st.k !== "test" && st.k !== "twait") || !SQ_CONTAINERS[k]) { testStart_(c); return; }
  var z = zone_(c.farm_code, st.zone);
  setState_(c, { k: "test", zone: st.zone, cont: k });
  tell_(c, { text: sqT_(L, "test_go", { cont: sqT_(L, k), dot: dotOf_(z), zone: sqZoneLabel_(z, L) }), buttons: [["tg", sqT_(L, "b_tstart")]], clip: "test" });
}
function testGo_(c, ts) {
  var L = lang_(c), st = state_(c);
  if (!st || !st.cont) { testStart_(c); return; }
  setState_(c, { k: "twait", zone: st.zone, cont: st.cont, t0: ts });
  tell_(c, { text: sqT_(L, "test_wait"), buttons: [["tf", sqT_(L, "b_full")], ["tx", sqT_(L, "b_cancel")]] });
}
function testFull_(c, ts) {
  var L = lang_(c), st = state_(c);
  if (!st || st.k !== "twait") { tell_(c, { text: sqT_(L, "test_slow") }); return; }
  var secs = Math.round((ts - Number(st.t0)) / 1000);
  if (secs < SQ_TEST.minSec) { setState_(c, { k: "test", zone: st.zone }); tell_(c, { text: sqT_(L, "test_fast", { s: secs }) }); testZone_(c, zone_(c.farm_code, st.zone)); return; }
  if (secs > SQ_TEST.maxSec) { clearState_(c); tell_(c, { text: sqT_(L, "test_slow") }); return; }
  clearState_(c);
  var res = saveTest_(c.farm_code, st.zone, SQ_CONTAINERS[st.cont], secs, c.phone, "whatsapp"), z = zone_(c.farm_code, st.zone);
  tell_(c, { text: sqT_(L, "test_done", { lph: sqDec_(res.lph, 1), dot: dotOf_(z), zone: sqZoneLabel_(z, L), lpm: sqDec_(res.lpm, 2) }) });
}
function saveTest_(code, zoneId, litres, secs, phone, via) {
  var z = zone_(code, zoneId);
  if (!z) fail_("Unknown valve");
  var lph = sqTestLph_(litres, secs);
  add_("Tests", { at: new Date(now_()), farm_code: code, zone_id: zoneId, phone: phone || "", litres: litres, seconds: secs, dripper_lph: sqRound_(lph, 2), lpm_palm: sqRound_(lph * (Number(z.drippers) || 1) / 60, 3), via: via });
  var recent = tbl_("Tests").rows.filter(function (t) { return t.farm_code === code && t.zone_id === zoneId; }).slice(-3).map(function (t) { return Number(t.dripper_lph); });
  z.dripper_lph = sqRound_(sqMedian_(recent) || lph, 2); z.flow_source = "test"; save_("Zones", z);
  replan_(farm_(code), day_(now_()), zoneId);
  return { lph: Number(z.dripper_lph), lpm: zoneLpm_(z) };
}

/* conversation memory (expires by itself) */
function state_(c) { var s = null; try { s = JSON.parse(c.state || "null"); } catch (e) { s = null; } return s && Number(s.exp) > now_() ? s : null; }
function setState_(c, o) { o.exp = now_() + (o.k === "twait" ? 70 : 30) * 60000; c.state = JSON.stringify(o); save_("Contacts", c); }
function clearState_(c) { if (c.state) { c.state = ""; save_("Contacts", c); } }

/* ---------- typed text ---------- */
function onText_(c, text, ts) {
  var it = sqIntent_(text), st = state_(c), L = lang_(c), r;
  if (st) {
    if (st.k === "min" && it.num != null && (it.cmd === "number" || it.cmd === "")) { r = runFor_(c, st.run); if (r) { reportAct_(c, r, it.num); return; } }
    if (st.k === "twait" && (it.cmd === "full" || it.cmd === "yes" || it.cmd === "stop")) { testFull_(c, ts); return; }
    if (st.k === "twait" && it.cmd === "cancel") { clearState_(c); tell_(c, { text: sqT_(L, "test_cancel") }); return; }
    if (st.k === "cf" && (it.cmd === "yes" || it.cmd === "no")) { confirm_(c, it.cmd === "yes", ts); return; }
    if (st.k === "ontime" && (it.cmd === "yes" || it.cmd === "no")) { r = runFor_(c, st.run); if (r) { onTime_(c, r, it.cmd === "yes"); return; } }
    if (st.k === "new" && it.cmd === "") { say_(c, [langList_()]); return; }
  }
  switch (it.cmd) {
    case "join": join_(c.phone, c.name, it.code, it.lang, ts, c); return;
    case "owner": ownerJoin_(c.phone, c.name, it.code, it.pin, ts, c); return;
    case "start": startCmd_(c, ts); return;
    case "stop": stopCmd_(c, ts); return;
    case "menu": menu_(c); return;
    case "help": menuAct_(c, "help"); return;
    case "problem": menuAct_(c, "problem"); return;
    case "leave": leave_(c); return;
    case "lang": say_(c, [langList_()]); return;
    case "voice": case "text": case "both": setMode_(c, it.cmd); return;
    case "test": testStart_(c); return;
    case "cancel": clearState_(c); tell_(c, { text: sqT_(L, "cancelled") }); return;
    case "today": case "hello": case "yes": case "no": resync_(c); return;
  }
  if (aiReady_() && rateOk_("ai:" + c.phone, setNum_("AI_PER_DAY"), 24 * 3600)) {
    var a = aiUnderstand_(c, { text: text });
    if (a && aiAct_(c, a, null)) return;
  }
  tell_(c, { text: sqT_(L, "unknown"), buttons: [["m:menu", sqT_(L, "b_menu")]] });
}
function leave_(c) {
  var f = farm_(c.farm_code), L = lang_(c);
  c.active = "no"; c.state = ""; save_("Contacts", c);
  tell_(c, { text: sqT_(L, "left", { code: f ? f.farm_code : "" }) });
}
function confirm_(c, yes, ts) {
  var st = state_(c), L = lang_(c);
  clearState_(c);
  if (!st || st.k !== "cf") { resync_(c); return; }
  if (!yes) { tell_(c, { text: sqT_(L, "cancelled") }); return; }
  var r = runFor_(c, st.run); if (!r) { resync_(c); return; }
  if (st.act === "st") startAct_(c, r, now_());
  else if (st.act === "sp") stopAct_(c, r, now_());
  else if (st.act === "min") reportAct_(c, r, Number(st.min));
}

/* ---------- photos, voice notes, location ---------- */
function onMedia_(c, m) {
  var L = lang_(c), st = state_(c);
  var ok = forwardMedia_(c, m, "");
  if (st && st.k === "media" && ok) { var p = tbl_("Problems").rows.filter(function (x) { return x.problem_id === st.problem; })[0]; if (p) { p.media = addNote_(p.media, m.type); save_("Problems", p); } }
  tell_(c, { text: sqT_(L, "media_ok") });
}
function onAudio_(c, m, ts) {
  var L = lang_(c);
  if (aiReady_() && rateOk_("ai:" + c.phone, setNum_("AI_PER_DAY"), 24 * 3600)) {
    var dl = waDownload_(m.audio && m.audio.id);
    if (dl && dl.size <= 3 * 1024 * 1024) {
      var a = aiUnderstand_(c, { blob: dl.blob, mime: dl.mime });
      if (a && aiAct_(c, a, { m: m, dl: dl })) return;
      forwardMedia_(c, m, a && a.english ? a.english : "", dl);
      tell_(c, { text: sqT_(L, "voice_saved") });
      return;
    }
  }
  forwardMedia_(c, m, "");
  tell_(c, { text: sqT_(L, "voice_saved") });
}
function onLocation_(c, m) {
  var loc = m.location || {}, f = farm_(c.farm_code);
  if (c.role !== "owner" || !f || !isFinite(Number(loc.latitude)) || !isFinite(Number(loc.longitude))) return;
  f.lat = sqRound_(loc.latitude, 5); f.lon = sqRound_(loc.longitude, 5); save_("Farms", f);
  tell_(c, { text: sqT_(lang_(c), "o_location", { lat: f.lat, lon: f.lon }) });
}
function waDownload_(id) {
  var cfg = waCfg_(); if (!cfg.token || !id) return null;
  try {
    var head = { Authorization: "Bearer " + cfg.token };
    var meta = UrlFetchApp.fetch("https://graph.facebook.com/" + cfg.ver + "/" + id, { headers: head, muteHttpExceptions: true });
    if (meta.getResponseCode() !== 200) { log_("media", "media info failed: HTTP " + meta.getResponseCode()); return null; }
    var j = JSON.parse(meta.getContentText());
    if (!j.url || Number(j.file_size) > 16 * 1024 * 1024) return null;
    var bin = UrlFetchApp.fetch(j.url, { headers: head, muteHttpExceptions: true });
    if (bin.getResponseCode() !== 200) { log_("media", "media download failed: HTTP " + bin.getResponseCode()); return null; }
    var mime = String(j.mime_type || "application/octet-stream").split(";")[0].trim();
    var blob = bin.getBlob().setContentType(mime).setName("saqi-" + String(id).slice(-6) + (({ "audio/ogg": ".ogg", "image/jpeg": ".jpg", "image/png": ".png", "video/mp4": ".mp4", "audio/mpeg": ".mp3", "audio/mp4": ".m4a" })[mime] || ""));
    return { blob: blob, mime: mime, size: blob.getBytes().length };
  } catch (e) { log_("media", "media error: " + errText_(e)); return null; }
}
function forwardMedia_(c, m, extra, pre) {
  var f = farm_(c.farm_code), type = m.type, md = m[type] || {}, dl = pre || waDownload_(md.id);
  if (!f || !dl) return false;
  var sent = false;
  tbl_("Contacts").rows.filter(function (o) { return o.farm_code === f.farm_code && o.role === "owner" && isYes_(o.active) && !isWeb_(o) && o.phone !== c.phone; }).forEach(function (o) {
    if (!canFree_(o)) return;
    var up = waPost_("/media", { messaging_product: "whatsapp", type: dl.mime, file: dl.blob }, true);
    if (!up.ok || !up.id) { log_("media", "upload failed: " + up.code + " " + up.msg, o.phone, f.farm_code); return; }
    var L = lang_(o), cap = sqT_(L, "o_from", { worker: nameOf_(c), farm: fname_(f) }) + (extra ? "\n" + sqClean_(extra, 300) : "") + (md.caption ? "\n“" + sqClean_(md.caption, 300) + "”" : "");
    var part = type === "audio" ? { type: "audio", audio: dl.mime === "audio/ogg" ? { id: up.id, voice: true } : { id: up.id } } :
      type === "image" ? { type: "image", image: { id: up.id, caption: cap } } : type === "video" ? { type: "video", video: { id: up.id, caption: cap } } :
      { type: "document", document: { id: up.id, caption: cap, filename: sqClean_(md.filename || "file", 60) } };
    if (say_(o, type === "audio" ? [mText_(cap), part] : [part]).ok) sent = true;
  });
  if (!sent) emailOwner_(f, sqT_(ownerLang_(f), "o_from", { worker: nameOf_(c), farm: fname_(f) }) + (extra ? "\n" + extra : ""), [dl.blob]);
  return true;
}

/* ---------- optional AI: understand voice notes and free text in any language (Gemini) ---------- */
function aiReady_() { return !!prop_("GEMINI_API_KEY"); }
function aiUnderstand_(c, input) {
  var key = prop_("GEMINI_API_KEY"); if (!key) return null;
  var L = lang_(c), runs = runsFor_(c, day_(now_())).map(function (r) { var z = zone_(r.farm_code, r.zone_id); return { run: r.run_id, valve: z ? sqZoneLabel_(z, "en") : r.zone_id, status: r.status, minutes: r.plan_min }; });
  var sys = "You are Saqi, a WhatsApp helper for date-palm farm workers in Liwa, UAE. Workers write or speak in Urdu, Hindi, Bengali, Arabic or English, often informally. " +
    "Work out what the worker wants and answer ONLY with JSON: {\"intent\":\"start|stop|minutes|problem|question|other\",\"run\":\"<run id from the list, or empty>\",\"minutes\":<number or null>," +
    "\"problem\":\"leak|block|pump|power|salt|palm|other|\",\"transcript\":\"<their words, original language, max 200 characters>\",\"english\":\"<short English translation>\",\"reply\":\"<max 30 words, in language code " + L + ", simple and kind>\"}. " +
    "start = they opened or will open a valve; stop = they closed it; minutes = they report how long water ran; problem = leak, broken pipe, blocked dripper, pump, electricity, salt, sick palm. " +
    "Never invent water amounts: Saqi already calculated today's minutes from the weather. If unsure, use intent other.";
  var parts = [];
  if (input.blob) parts.push({ inlineData: { mimeType: input.mime === "audio/ogg" ? "audio/ogg" : input.mime, data: Utilities.base64Encode(input.blob.getBytes()) } });
  parts.push({ text: "Today's valves for this worker: " + JSON.stringify(runs) + (input.text ? "\nMessage: " + String(input.text).slice(0, 1000) : "\nThe message is the audio above.") });
  var body = { systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: "user", parts: parts }], generationConfig: { responseMimeType: "application/json", maxOutputTokens: 1024 } };
  var models = String(prop_("GEMINI_MODELS", "gemini-3.5-flash-lite,gemini-3.1-flash-lite")).split(",").map(function (s) { return s.trim(); }).filter(String);
  for (var i = 0; i < models.length; i++) {
    try {
      var res = UrlFetchApp.fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(models[i]) + ":generateContent",
        { method: "post", contentType: "application/json", headers: { "x-goog-api-key": key }, payload: JSON.stringify(body), muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) { log_("ai", models[i] + " HTTP " + res.getResponseCode()); continue; }
      var j = JSON.parse(res.getContentText()), cand = j.candidates && j.candidates[0], txt = "";
      ((cand && cand.content && cand.content.parts) || []).forEach(function (p) { if (p.text) txt += p.text; });
      var o = JSON.parse(String(txt).replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, ""));
      if (!o || typeof o !== "object") continue;
      if (["start", "stop", "minutes", "problem", "question", "other"].indexOf(o.intent) < 0) o.intent = "other";
      if (!runs.some(function (x) { return x.run === o.run; })) o.run = "";
      o.minutes = Number(o.minutes) >= 1 && Number(o.minutes) <= 720 ? Math.round(Number(o.minutes)) : null;
      if (["leak", "block", "pump", "power", "salt", "palm", "other"].indexOf(o.problem) < 0) o.problem = "other";
      log_("ai", models[i] + ": " + o.intent + " " + sqClean_(o.english, 120), c.phone, c.farm_code);
      return o;
    } catch (e) { log_("ai", models[i] + " failed: " + errText_(e)); }
  }
  return null;
}
function aiAct_(c, a, audio) {
  var L = lang_(c), heard = a.transcript ? sqT_(L, "heard", { text: sqClean_(a.transcript, 200) }) + "\n" : "";
  var runs = runsFor_(c, day_(now_())), pick = a.run ? runFor_(c, a.run) : null;
  if (!pick && (a.intent === "start" || a.intent === "stop" || a.intent === "minutes")) {
    var cand = runs.filter(function (r) { return a.intent === "start" ? (r.status === "sent" || r.status === "planned") : a.intent === "stop" ? (r.status === "running" || r.status === "closing") : true; });
    if (cand.length === 1) pick = cand[0];
  }
  if ((a.intent === "start" || a.intent === "stop" || (a.intent === "minutes" && a.minutes)) && pick) {
    var z = zone_(pick.farm_code, pick.zone_id), what = a.intent === "start" ? "what_start" : a.intent === "stop" ? "what_stop" : "what_min";
    setState_(c, { k: "cf", act: a.intent === "start" ? "st" : a.intent === "stop" ? "sp" : "min", run: pick.run_id, min: a.minutes || 0 });
    tell_(c, { text: heard + sqT_(L, "confirm_q", { what: sqT_(L, what, { dot: dotOf_(z), zone: sqZoneLabel_(z, L), min: a.minutes }) }), buttons: [["cf:y", sqT_(L, "b_yes")], ["cf:n", sqT_(L, "b_no")]] });
    return true;
  }
  if (a.intent === "problem") {
    var act = runs.filter(function (r) { return r.status === "running" || r.status === "closing" || r.status === "sent"; });
    var id = addProblem_(c, a.problem, act.length === 1 ? act[0].zone_id : "", a.english || a.transcript, true);
    if (audio) forwardMedia_(c, audio.m, a.english || "", audio.dl);
    setState_(c, { k: "media", problem: id });
    tell_(c, { text: heard + sqT_(L, "problem_ok"), clip: "problem" });
    return true;
  }
  if (a.intent === "question" && a.reply) { tell_(c, { text: heard + sqClean_(a.reply, 400), buttons: [["m:menu", sqT_(L, "b_menu")]] }); return true; }
  return false;
}

/* ============================================================== 9. Web app API */
function api_(b) {
  var a = String(b.action || ""), mut = function (fn) { return withLock_(function () { var out = fn(b); refreshDue_(); return out; }); };
  switch (a) {
    case "ping": return apiPing_();
    case "createFarm": return mut(apiCreateFarm_);
    case "login": return apiLogin_(b);
    case "dashboard": return apiDashboard_(b);
    case "saveFarm": return mut(apiSaveFarm_);
    case "runAction": return mut(apiRunAction_);
    case "fixProblem": return mut(apiFixProblem_);
    case "removeContact": return mut(apiRemoveContact_);
    case "addWebWorker": return mut(apiAddWebWorker_);
    case "resetPin": return mut(apiResetPin_);
    case "worker": return apiWorker_(b);
    case "workerAction": return mut(apiWorkerAction_);
    case "workerProblem": return mut(apiWorkerProblem_);
    case "waterTest": return mut(apiWaterTest_);
    case "feedback": return withLock_(function () { return apiFeedback_(b); });
    case "pause": return mut(function (x) { var f = auth_(x); pauseFarm_(f, !!x.on); return { ok: true, paused: !!x.on }; });
    default: fail_("Unknown action");
  }
}
/* Tester feedback from the web page (#feedback): one row per tester in the Feedback sheet. */
var SQ_FB_ROLES = ["owner", "worker", "home", "expert", "other"], SQ_FB_TRIED = ["setup", "worker", "whatsapp", "voice", "test", "dash"];
function apiFeedback_(b) {
  if (b.hp) return { ok: true, id: "F-ok" };
  if (!rateOk_("fb:all", 60, 3600)) fail_("Too much feedback at once. Please try again in a few minutes.");
  var name = sqClean_(b.name, 60), relation = sqClean_(b.relation, 300);
  if (name.length < 2) fail_("Please write your name.");
  if (relation.length < 3) fail_("Please write how you are connected to watering palms.");
  var tried = (Array.isArray(b.tried) ? b.tried : []).filter(function (k) { return SQ_FB_TRIED.indexOf(k) >= 0; });
  var ease = Math.round(Number(b.ease)), use = ["yes", "maybe", "no"].indexOf(b.would_use) >= 0 ? b.would_use : "";
  var code = sqClean_(b.farm, 12).toUpperCase(), f = code ? farm_(code) : null;
  var id = "F" + Utilities.formatDate(new Date(now_()), SQ_TZ, "yyMMddHHmmss") + rand_(2);
  ensureSheet_("Feedback");
  add_("Feedback", { at: new Date(now_()), feedback_id: id, name: name, role: SQ_FB_ROLES.indexOf(b.role) >= 0 ? b.role : "", relation: relation, tried: tried.join(", "),
    ease: ease >= 1 && ease <= 5 ? ease : "", would_use: use, good: sqClean_(b.good, 1000), change: sqClean_(b.change, 1000), publish_ok: b.publish_ok === true ? "yes" : "no",
    lang: SQ_LANGS.indexOf(b.lang) >= 0 ? b.lang : "en", farm_code: f ? f.farm_code : "", via: "web" });
  return { ok: true, id: id };
}
/* Adds a sheet that came with an update, so an older copy of the Sheet keeps working without running Set up again. */
function ensureSheet_(name) {
  var ss = ss_();
  if (ss.getSheetByName(name)) return;
  var sh = ss.insertSheet(name), head = SQ_SHEETS[name];
  sh.getRange(1, 1, 1, head.length).setValues([head]);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, head.length).setFontWeight("bold").setBackground("#e6f2ea");
}
function apiPing_() {
  return { ok: true, app: "Saqi", version: SQ_VERSION, build: SQ_BUILD, whatsapp: waReady_(), number: prop_("WA_NUMBER"), site: prop_("SITE_URL"), signup: String(setRaw_("PUBLIC_SIGNUP")).toLowerCase() === "yes", ai: aiReady_(), time: now_() };
}
function pinHash_(code, pin) { var salt = prop_("PIN_SALT"); if (!salt) { salt = rand_(24); setProp_("PIN_SALT", salt); } return sha_(salt + "|" + code + "|" + pin); }
function pinOk_(f, pin) { return /^\d{6}$/.test(String(pin || "")) && same_(pinHash_(f.farm_code, String(pin)), f.pin_hash); }
function makeToken_(f) { var exp = now_() + 30 * 86400000, data = f.farm_code + "." + exp; return data + "." + hmac_(data + "." + String(f.pin_hash).slice(0, 16)); }
function auth_(b) {
  var p = String(b.token || "").split(".");
  if (p.length === 3) { var f = farm_(p[0]); if (f && isYes_(f.active) && Number(p[1]) > now_() && same_(p[2], hmac_(p[0] + "." + p[1] + "." + String(f.pin_hash).slice(0, 16)))) return f; }
  fail_("Please log in again.");
}
function links_(f, pin) {
  var num = sqPhone_(prop_("WA_NUMBER")), site = prop_("SITE_URL"), o = { number: num, join: "", owner: "", site: site ? String(site).replace(/\/?$/, "/") + "#farm=" + f.farm_code : "", joinLang: {} };
  if (num) {
    o.join = "https://wa.me/" + num + "?text=" + encodeURIComponent("JOIN " + f.farm_code);
    SQ_LANGS.forEach(function (l) { o.joinLang[l] = "https://wa.me/" + num + "?text=" + encodeURIComponent("JOIN " + f.farm_code + " " + l); });
    if (pin) o.owner = "https://wa.me/" + num + "?text=" + encodeURIComponent("OWNER " + f.farm_code + " " + pin);
  }
  return o;
}
function cleanFarm_(o) {
  o = o || {};
  var name = sqClean_(o.farm_name, 60); if (name.length < 2) fail_("Please write the farm name.");
  var phone = sqPhone_(o.owner_phone); if (!phone) fail_("Please write the owner's WhatsApp number with the country code, e.g. +971 50 123 4567.");
  var email = String(o.owner_email || "").trim().slice(0, 120); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_("The e-mail address does not look right.");
  var lat = Number(o.lat), lon = Number(o.lon);
  if (o.lat === "" || o.lat == null || !isFinite(lat) || Math.abs(lat) > 90 || o.lon === "" || o.lon == null || !isFinite(lon) || Math.abs(lon) > 180) { lat = SQ_DEFAULT_PLACE.lat; lon = SQ_DEFAULT_PLACE.lon; }
  var ec = o.water_ec === "" || o.water_ec == null ? 5 : Number(o.water_ec); if (!isFinite(ec) || ec < 0 || ec > 60) fail_("Water salinity must be between 0 and 60 dS/m.");
  return { farm_name: name, owner_name: sqClean_(o.owner_name, 60), owner_phone: phone, owner_email: email, lat: sqRound_(lat, 5), lon: sqRound_(lon, 5), place: sqClean_(o.place, 60),
    water_ec: sqRound_(ec, 2), owner_lang: SQ_LANGS.indexOf(o.owner_lang) >= 0 ? o.owner_lang : "en", summary_time: hhmmOf_(o.summary_time) || "19:00" };
}
function cleanZones_(list) {
  if (!list || !list.length) fail_("Add at least one valve.");
  if (list.length > 12) fail_("Saqi handles up to 12 valves per farm.");
  return list.map(function (z, i) {
    var n = i + 1;
    function num(v, lo, hi, what, def) { if ((v === "" || v == null) && def != null) return def; var x = Number(v); if (!isFinite(x) || x < lo || x > hi) fail_("Valve " + n + ": " + what + " must be between " + lo + " and " + hi + "."); return x; }
    var colour = SQ_COLOURS[z.colour] ? z.colour : SQ_COLOUR_ORDER[i % SQ_COLOUR_ORDER.length];
    var start = hhmmOf_(z.start_time); if (i === 0 && !start) fail_("Valve 1 needs a start time.");
    var wp = z.worker_phone ? sqPhone_(z.worker_phone) : ""; if (z.worker_phone && !wp) fail_("Valve " + n + ": the worker's number does not look right.");
    return { zone_id: /^Z\d{1,2}$/.test(String(z.zone_id || "")) ? String(z.zone_id) : "", zone_name: sqClean_(z.zone_name, 40), colour: colour,
      palms: Math.round(num(z.palms, 1, 50000, "the number of palms")), shade: sqRound_(num(z.shade, 0.05, 0.9, "the shade share", SQ_MODEL.defaultLi), 2),
      row_m: sqRound_(num(z.row_m, 2, 30, "the row spacing", 8), 2), palm_m: sqRound_(num(z.palm_m, 2, 30, "the palm spacing", 8), 2),
      drippers: Math.round(num(z.drippers, 1, 50, "drippers per palm")), dripper_lph: sqRound_(num(z.dripper_lph, 0.5, 1000, "litres per hour of one dripper"), 2),
      usual_min: Math.round(num(z.usual_min, 0, 720, "usual minutes", 0)), start_time: start, worker_phone: wp, sort: n };
  });
}
function apiCreateFarm_(b) {
  if (String(setRaw_("PUBLIC_SIGNUP")).toLowerCase() !== "yes") fail_("New farms are closed for now. Please ask the Saqi team.");
  var t = now_(), today = day_(t);
  if (tbl_("Farms").rows.filter(function (f) { return ds_(f.created_at) === today; }).length >= setNum_("MAX_NEW_FARMS_DAY")) fail_("Today's limit for new farms is reached. Please try again tomorrow.");
  if (!rateOk_("newfarm", 10, 3600)) fail_("Too many new farms in the last hour. Please try again later.");
  var fv = cleanFarm_(b.farm), zs = cleanZones_(b.zones);
  var code; do { code = rand_(5); } while (farm_(code));
  var pin = rand_(6, "0123456789"), sum = fv.summary_time;
  var f = { farm_code: code, pin_hash: pinHash_(code, pin), paused_date: "", last_summary: hm_(t) >= sum ? today : "", created_at: new Date(t), active: "yes" };
  Object.keys(fv).forEach(function (k) { f[k] = fv[k]; });
  add_("Farms", f);
  addMany_("Zones", zs.map(function (z, i) { z.farm_code = code; z.zone_id = "Z" + (i + 1); z.flow_source = "owner"; z.active = "yes"; return z; }));
  planDay_(today, code);
  log_("web", "new farm " + code + " (" + zs.length + " valves)", "", code);
  return { ok: true, code: code, pin: pin, token: makeToken_(f), links: links_(f, pin) };
}
function apiLogin_(b) {
  var code = String(b.code || "").trim().toUpperCase(), f = farm_(code);
  if (!rateOk_("login:" + code, 8, 900)) fail_("Too many tries. Please wait 15 minutes.");
  if (!f || !isYes_(f.active) || !pinOk_(f, String(b.pin || "").trim())) fail_("Farm code or PIN is not right.");
  return { ok: true, token: makeToken_(f), code: f.farm_code };
}
function runView_(r) {
  var z = zone_(r.farm_code, r.zone_id);
  return { run_id: r.run_id, date: r.date, zone_id: r.zone_id, zone: z ? { name: z.zone_name, colour: z.colour } : null, status: r.status, palms: Number(r.palms) || 0, lpm: Number(r.lpm) || 0,
    et0: r.et0, tmax: r.tmax, wind: r.wind, rain: r.rain, weather_src: r.weather_src, need_l_palm: r.need_l_palm, carry_l_palm: r.carry_l_palm, plan_l_palm: r.plan_l_palm, plan_min: r.plan_min, plan_l: r.plan_l,
    usual_min: r.usual_min, usual_l: r.usual_l, notify_at: toMs_(r.notify_at) || null, sent_at: toMs_(r.sent_at) || null, started_at: toMs_(r.started_at) || null, due_at: toMs_(r.due_at) || null,
    stopped_at: toMs_(r.stopped_at) || null, actual_min: r.actual_min, actual_l: r.actual_l, source: r.source, started_by: r.started_by ? starterName_(r) : "", flags: r.flags, note: r.note };
}
function apiDashboard_(b) {
  var f = auth_(b), t = now_(), today = day_(t), code = f.farm_code;
  var zones = zonesOf_(code).map(function (z) { return { zone_id: z.zone_id, zone_name: z.zone_name, colour: z.colour, palms: z.palms, shade: z.shade, row_m: z.row_m, palm_m: z.palm_m, drippers: z.drippers, dripper_lph: z.dripper_lph, flow_source: z.flow_source, usual_min: z.usual_min, start_time: hhmmOf_(z.start_time), worker_phone: z.worker_phone, lpm: zoneLpm_(z) }; });
  var contacts = tbl_("Contacts").rows.filter(function (c) { return c.farm_code === code && isYes_(c.active); }).map(function (c) {
    return { phone: isWeb_(c) ? "" : c.phone, web: isWeb_(c), id: c.phone, role: c.role, name: nameOf_(c), lang: lang_(c), mode: c.mode || "text", last_in: toMs_(c.last_in_at) || null, reachable: canFree_(c), token: c.token };
  });
  var since = addDays_(today, -59), days = {};
  tbl_("Runs").rows.forEach(function (r) { if (r.farm_code === code && r.date >= since && r.date <= today) (days[r.date] = days[r.date] || []).push(r); });
  var history = Object.keys(days).sort().map(function (d) { var s = dayStats_(days[d]); return { date: d, used: s.used, usual: s.usual, saved: s.saved, done: s.done, total: s.total, missed: s.missed }; });
  var tot = history.reduce(function (a, h) { if (h.usual > 0) { a.used += h.used; a.usual += h.usual; a.days++; } return a; }, { used: 0, usual: 0, days: 0 });
  tot.saved = tot.usual - tot.used; tot.pct = tot.usual > 0 ? Math.round(100 * tot.saved / tot.usual) : 0;
  var problems = tbl_("Problems").rows.filter(function (p) { return p.farm_code === code; }).slice(-40).reverse().map(function (p) {
    var c = contactByPhone_(p.phone); return { id: p.problem_id, at: toMs_(p.created_at), zone_id: p.zone_id, kind: p.kind, text: p.text, media: p.media, status: p.status, by: c ? nameOf_(c) : "" };
  });
  var tests = tbl_("Tests").rows.filter(function (x) { return x.farm_code === code; }).slice(-10).reverse().map(function (x) { return { at: toMs_(x.at), zone_id: x.zone_id, litres: x.litres, seconds: x.seconds, dripper_lph: x.dripper_lph, via: x.via }; });
  return { ok: true, now: t, today: today,
    farm: { code: code, farm_name: f.farm_name, owner_name: f.owner_name, owner_phone: f.owner_phone, owner_email: f.owner_email, lat: f.lat, lon: f.lon, place: f.place, water_ec: f.water_ec, owner_lang: ownerLang_(f), summary_time: hhmmOf_(f.summary_time) || "19:00", paused: f.paused_date === today, created: ds_(f.created_at) },
    zones: zones, contacts: contacts, runs: runsOn_(code, today).sort(function (a, b) { return zoneSort_(a) - zoneSort_(b); }).map(runView_), history: history, totals: tot,
    problems: problems, tests: tests, links: links_(f, ""), whatsapp: waReady_(), model: model_() };
}
function apiSaveFarm_(b) {
  var f = auth_(b), fv = cleanFarm_(b.farm), zs = cleanZones_(b.zones), code = f.farm_code, today = day_(now_());
  var moved = Math.abs(Number(f.lat) - fv.lat) > 1e-6 || Math.abs(Number(f.lon) - fv.lon) > 1e-6;
  Object.keys(fv).forEach(function (k) { f[k] = fv[k]; });
  save_("Farms", f);
  var existing = zonesOf_(code, true), used = {}, maxN = 0;
  existing.forEach(function (z) { maxN = Math.max(maxN, Number(String(z.zone_id).slice(1)) || 0); });
  zs.forEach(function (nz) {
    var z = nz.zone_id ? existing.filter(function (x) { return x.zone_id === nz.zone_id; })[0] : null;
    if (!z) { nz.zone_id = "Z" + (++maxN); nz.farm_code = code; nz.flow_source = "owner"; nz.active = "yes"; add_("Zones", nz); used[nz.zone_id] = 1; return; }
    var lphChanged = Math.abs(Number(z.dripper_lph) - nz.dripper_lph) > 1e-6;
    Object.keys(nz).forEach(function (k) { if (k !== "zone_id") z[k] = nz[k]; });
    if (lphChanged) z.flow_source = "owner";
    z.active = "yes"; save_("Zones", z); used[z.zone_id] = 1;
  });
  existing.forEach(function (z) { if (!used[z.zone_id] && isYes_(z.active)) { z.active = "no"; save_("Zones", z); } });
  if (moved) CacheService.getScriptCache().remove("wx:" + Number(f.lat).toFixed(2) + "," + Number(f.lon).toFixed(2));
  replan_(f, today);
  return { ok: true };
}
function apiRunAction_(b) {
  var f = auth_(b), r = run_(String(b.run || "")), t = now_();
  if (!r || r.farm_code !== f.farm_code) fail_("This watering was not found.");
  var a = String(b.act || ""), z = zone_(r.farm_code, r.zone_id);
  if (a === "notify") { if (r.status !== "planned") fail_("Already sent."); notifyRun_(r, f, z, t); }
  else if (a === "start") { if (r.status !== "planned" && r.status !== "sent") fail_("This watering is not waiting to start."); if (hasFlag_(r, "skipday")) fail_("No watering is planned today (rain)."); doStart_(r, t, "web-owner"); }
  else if (a === "stop") { if (r.status !== "running" && r.status !== "closing") fail_("This watering is not running."); doStop_(r, t); }
  else if (a === "report") { var m = Number(b.minutes); if (!(m >= 0 && m <= 720)) fail_("Minutes must be between 0 and 720."); if (r.status === "running" || r.status === "closing") fail_("Stop it first."); doFinish_(r, m, "reported", t); }
  else if (a === "skip") { if (r.status !== "planned" && r.status !== "sent") fail_("Only waiting waterings can be skipped."); doSkip_(r, "owner"); }
  else fail_("Unknown action");
  return { ok: true, run: runView_(r) };
}
function apiFixProblem_(b) {
  var f = auth_(b), p = tbl_("Problems").rows.filter(function (x) { return x.problem_id === String(b.id || "") && x.farm_code === f.farm_code; })[0];
  if (!p) fail_("Problem not found.");
  p.status = b.reopen ? "open" : "fixed"; p.fixed_at = b.reopen ? "" : new Date(now_()); save_("Problems", p);
  return { ok: true };
}
function apiRemoveContact_(b) {
  var f = auth_(b), c = contactByPhone_(String(b.id || ""));
  if (!c || c.farm_code !== f.farm_code) fail_("Person not found.");
  c.active = "no"; c.state = ""; save_("Contacts", c);
  return { ok: true };
}
function apiAddWebWorker_(b) {
  var f = auth_(b), name = sqClean_(b.name, 40);
  if (name.length < 2) fail_("Please write the worker's name.");
  var c = add_("Contacts", { phone: "web-" + rand_(8), farm_code: f.farm_code, role: "worker", name: name, lang: SQ_LANGS.indexOf(b.lang) >= 0 ? b.lang : "en", mode: "text", token: rand_(12), joined_at: new Date(now_()), last_in_at: "", window: "", state: "", active: "yes" });
  return { ok: true, id: c.phone, token: c.token };
}
function apiResetPin_(b) {
  var f = auth_(b), pin = rand_(6, "0123456789");
  f.pin_hash = pinHash_(f.farm_code, pin); save_("Farms", f);
  return { ok: true, pin: pin, token: makeToken_(f), links: links_(f, pin) };
}
function workerAuth_(b) {
  var f = farm_(b.code), w = String(b.w || "");
  if (!f || !isYes_(f.active) || w.length < 8) fail_("This link is not valid any more. Ask the farm owner for a new one.");
  var c = tbl_("Contacts").rows.filter(function (x) { return x.farm_code === f.farm_code && isYes_(x.active) && same_(x.token, w); })[0];
  if (!c) fail_("This link is not valid any more. Ask the farm owner for a new one.");
  return { f: f, c: c };
}
function apiWorker_(b) {
  var a = workerAuth_(b), t = now_(), today = day_(t);
  return { ok: true, now: t, farm: { code: a.f.farm_code, farm_name: a.f.farm_name }, me: { name: nameOf_(a.c), lang: lang_(a.c), mode: a.c.mode || "text", role: a.c.role },
    runs: runsFor_(a.c, today).map(runView_), zones: zonesFor_(a.c).map(function (z) { return { zone_id: z.zone_id, zone_name: z.zone_name, colour: z.colour, drippers: z.drippers, dripper_lph: z.dripper_lph }; }) };
}
function apiWorkerAction_(b) {
  var a = workerAuth_(b), r = run_(String(b.run || "")), t = now_();
  if (!r || r.farm_code !== a.f.farm_code || r.date !== day_(t)) fail_("This watering was not found.");
  var act = String(b.act || ""), who = isWeb_(a.c) ? a.c.phone : a.c.phone;
  if (act === "start") { if (r.status !== "planned" && r.status !== "sent") fail_("already"); if (hasFlag_(r, "skipday")) fail_("rain"); doStart_(r, t, who); }
  else if (act === "stop") { if (r.status !== "running" && r.status !== "closing") fail_("not running"); doStop_(r, t); }
  else if (act === "report") { var m = Number(b.minutes); if (!(m >= 1 && m <= 720)) fail_("minutes"); if (r.status === "running" || r.status === "closing" || r.status === "done") fail_("already"); doFinish_(r, m, "reported", t); }
  else if (act === "skip") { if (r.status !== "planned" && r.status !== "sent") fail_("already"); var why = ["power", "pump", "leak", "rain", "busy", "other"].indexOf(b.reason) >= 0 ? b.reason : "other"; doSkip_(r, "cant_" + why);
    var z = zone_(r.farm_code, r.zone_id), f = a.f; ownerSay_(f, function (OL) { return sqT_(OL, "o_skip", { farm: fname_(f), dot: dotOf_(z), zone: sqZoneLabel_(z, OL), why: sqT_(OL, "c_" + why), worker: nameOf_(a.c) }); }); }
  else fail_("Unknown action");
  return { ok: true, run: runView_(r) };
}
function apiWorkerProblem_(b) {
  var a = workerAuth_(b), kind = ["leak", "block", "pump", "power", "salt", "palm", "other"].indexOf(b.kind) >= 0 ? b.kind : "other";
  var zid = b.zone && zone_(a.f.farm_code, String(b.zone)) ? String(b.zone) : "";
  return { ok: true, id: addProblem_(a.c, kind, zid, sqClean_(b.text, 300), true) };
}
function apiWaterTest_(b) {
  var code, phone, via;
  if (b.token) { var f = auth_(b); code = f.farm_code; phone = ""; via = "web-owner"; }
  else { var a = workerAuth_(b); code = a.f.farm_code; phone = a.c.phone; via = "web"; }
  var litres = Number(b.litres), secs = Math.round(Number(b.seconds));
  if (!(litres > 0 && litres <= 50)) fail_("Container size must be between 0.1 and 50 litres.");
  if (!(secs >= SQ_TEST.minSec && secs <= SQ_TEST.maxSec)) fail_("The time must be between " + SQ_TEST.minSec + " seconds and one hour.");
  var res = saveTest_(code, String(b.zone || ""), litres, secs, phone, via);
  return { ok: true, lph: res.lph, lpm: res.lpm };
}

/* ============================================================== 10. Connect WhatsApp (guided)
 * 💧 Saqi → 📲 Connect WhatsApp opens a small form. Paste what Meta shows you and the relay address; Saqi then
 *   1. checks the access token and Phone number ID, and saves the WhatsApp number for invite links,
 *   2. checks the App ID/secret and the token (permissions, expiry) and finds the WhatsApp Business Account,
 *   3. checks the Cloudflare relay end to end with a test message signed like Meta's,
 *   4. tells Meta to send WhatsApp messages to the relay (no clicking in Meta's webhook page) and links the account,
 *   5. submits the wake-up template in 5 languages, starts the clock and sends a test message to your phone.
 * Every step says what is wrong and how to fix it. Running it again is always safe. */
var SQ_WAKE = {
  en: ["Saqi: your watering plan for {{1}} is ready. Tap the button to see today's valves and minutes.", "Show plan"],
  ar: ["ساقي: خطة الري لمزرعة {{1}} جاهزة. اضغط الزر لترى المحابس والدقائق اليوم.", "اعرض الخطة"],
  ur: ["ساقی: {{1}} کے لیے پانی کا پلان تیار ہے۔ آج کے والو اور منٹ دیکھنے کے لیے بٹن دبائیں۔", "پلان دکھائیں"],
  hi: ["साक़ी: {{1}} के लिए पानी का प्लान तैयार है। आज के वाल्व और मिनट देखने के लिए बटन दबाएँ।", "प्लान दिखाएँ"],
  bn: ["সাকি: {{1}}-এর জন্য পানির পরিকল্পনা তৈরি। আজকের ভাল্ব আর মিনিট দেখতে বোতাম চাপুন।", "পরিকল্পনা দেখুন"]
};
function connectWhatsApp() {
  var u = ui_(); if (!u) throw new Error("Run this from the 💧 Saqi menu in the Google Sheet.");
  u.showModalDialog(HtmlService.createHtmlOutput(connectHtml_()).setWidth(620).setHeight(700), "📲 Connect Saqi to WhatsApp");
}
/* Called by the form (a form can only call function names without a trailing _). */
function connectWhatsAppRun(form) { return waConnect_(form || {}, {}); }

function graph_(method, path, payload, token, form) {
  var o = { method: String(method).toLowerCase(), muteHttpExceptions: true, headers: {} };
  if (token) o.headers.Authorization = "Bearer " + token;
  if (payload != null) { if (form) o.payload = payload; else { o.contentType = "application/json"; o.payload = JSON.stringify(payload); } }
  var res, body = {};
  try { res = UrlFetchApp.fetch("https://graph.facebook.com/" + prop_("WA_API_VERSION", "v25.0") + "/" + path, o); }
  catch (e) { return { ok: false, code: 0, body: {}, err: {}, msg: errText_(e) }; }
  try { body = JSON.parse(res.getContentText() || "{}"); } catch (e) { body = {}; }
  var err = (body && body.error) || {}, code = res.getResponseCode();
  return { ok: code >= 200 && code < 300 && !body.error, code: code, body: body || {}, err: err, msg: err.error_user_msg || err.message || ("HTTP " + code) };
}
function graphFix_(r) {
  var c = Number(r.err && r.err.code), s = Number(r.err && r.err.error_subcode);
  if (c === 190) return s === 463 ? "The access token has expired. Make a new one in WhatsApp → API Setup, or better a permanent one (docs/SETUP.md Part 3, step A5)." : "The access token is wrong or was cancelled. Copy it again, all of it.";
  if (c === 100 || c === 803) return "Check the ID: copy the Phone number ID (a long number, not the phone number itself) from WhatsApp → API Setup.";
  if (c === 10 || c === 200 || c === 3) return "The token is missing a permission. Make it with whatsapp_business_messaging and whatsapp_business_management.";
  return "Copy the values again from Meta, then press Connect again.";
}
function webAppUrl_() { var u = ""; try { u = ScriptApp.getService().getUrl() || ""; } catch (e) { u = ""; } return u; }
function execUrlOk_(u) { return /^https:\/\/script\.google\.com\/(a\/macros\/[^\/]+|macros)\/s\/[\w-]+\/exec$/.test(String(u)); }
function webGet_(url) {
  try { var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }); return { code: r.getResponseCode(), text: String(r.getContentText() || "") }; }
  catch (e) { return { code: 0, text: errText_(e) }; }
}
function whenText_(ms, withTime) {
  var p = Utilities.formatDate(new Date(ms), SQ_TZ, "dd|MM|yyyy|HH:mm").split("|");
  return Number(p[0]) + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[Number(p[1]) - 1] + (withTime ? ", " + p[3] : " " + p[2]);
}
function hex_(bytes) { return bytes.map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }

function waConnect_(inp, mode) {
  inp = inp || {};
  var check = !!(mode && mode.check), steps = [], out = { ok: false, steps: steps, cloudflare: null, number: "" };
  var add = function (s, msg, fix) { steps.push({ s: s, msg: msg, fix: fix || "" }); };
  var val = function (k, digits) { var v = String(inp[k] == null ? "" : inp[k]).trim(); return digits ? v.replace(/\D/g, "") : v; };
  var token = (val("token") || prop_("WA_TOKEN")).replace(/^Bearer\s+/i, ""), phoneId = val("phoneId", true) || prop_("WA_PHONE_ID");
  var appId = val("appId", true) || prop_("WA_APP_ID"), appSecret = val("appSecret") || prop_("WA_APP_SECRET");
  var wabaId = val("wabaId", true) || prop_("WA_WABA_ID"), relay = val("relayUrl") || prop_("RELAY_URL");

  // 1 · the access token and the number
  if (!token || !phoneId) { add("bad", "Paste the access token and the Phone number ID.", "Meta → your app → WhatsApp → API Setup."); return out; }
  var ph = graph_("GET", phoneId + "?fields=display_phone_number,verified_name,quality_rating", null, token);
  if (!ph.ok) { add("bad", "Meta did not accept the access token or the Phone number ID: " + ph.msg, graphFix_(ph)); return out; }
  out.number = String(ph.body.display_phone_number || "");
  if (!check) { setProp_("WA_TOKEN", token); setProp_("WA_PHONE_ID", phoneId); var num = sqPhone_(out.number); if (num) setProp_("WA_NUMBER", num); }
  add("ok", "WhatsApp number " + out.number + (ph.body.verified_name ? " (" + ph.body.verified_name + ")" : "") + ": the access token and the Phone number ID work.");

  // 2 · the app, the token's permissions and expiry, the WhatsApp Business Account
  if (!appId || !appSecret) { add("bad", "Paste the App ID and the App secret.", "Meta → your app → App settings → Basic (press Show next to App secret)."); return out; }
  var dbg = graph_("GET", "debug_token?input_token=" + encodeURIComponent(token) + "&access_token=" + encodeURIComponent(appId + "|" + appSecret));
  var d = (dbg.body && dbg.body.data) || {};
  if (!dbg.ok || !d.app_id) { add("bad", "Meta did not accept the App ID and App secret: " + dbg.msg, "Copy both again from App settings → Basic."); return out; }
  if (String(d.app_id) !== appId) { add("bad", "The access token belongs to another Meta app (" + d.app_id + ").", "Use the App ID and App secret of the app where you made the token."); return out; }
  if (!check) { setProp_("WA_APP_ID", appId); setProp_("WA_APP_SECRET", appSecret); }
  var scopes = d.scopes || [], lack = ["whatsapp_business_messaging", "whatsapp_business_management"].filter(function (x) { return scopes.indexOf(x) < 0; });
  if (lack.length) { add("bad", "The access token is missing the permission " + lack.join(" and ") + ".", "Make the token again and tick both whatsapp_business_messaging and whatsapp_business_management."); return out; }
  var exp = Number(d.expires_at || 0) * 1000;
  if (exp && exp - now_() < 7 * 86400000) add("warn", "This access token stops working on " + whenText_(exp, true) + " (UAE time).", "Fine for a first test. For testers and the pilot, make a permanent token (docs/SETUP.md Part 3, step A5) and press Connect again with it.");
  else add("ok", exp ? "The access token works until " + whenText_(exp, false) + "." : "The access token never expires.");
  if (wabaId && !wabaHas_(wabaId, phoneId, token)) { add("bad", "WhatsApp Business Account " + wabaId + " does not contain this phone number.", "Copy the WhatsApp Business Account ID from WhatsApp → API Setup, or leave that box empty."); return out; }
  if (!wabaId) {
    var cands = [];
    (d.granular_scopes || []).forEach(function (g) { if (/^whatsapp_business_(management|messaging)$/.test(g.scope)) (g.target_ids || []).forEach(function (id) { if (cands.indexOf(String(id)) < 0) cands.push(String(id)); }); });
    for (var i = 0; i < cands.length && !wabaId; i++) if (wabaHas_(cands[i], phoneId, token)) wabaId = cands[i];
  }
  if (!wabaId) { add("bad", "Saqi could not find the WhatsApp Business Account of this number.", "Copy the WhatsApp Business Account ID from WhatsApp → API Setup into the last box of the form."); return out; }
  if (!check) setProp_("WA_WABA_ID", wabaId);
  add("ok", "WhatsApp Business Account " + wabaId + ".");

  // 3 · the relay (Cloudflare Worker)
  var verify = prop_("WA_VERIFY_TOKEN");
  if (!verify && !check) { verify = rand_(24); setProp_("WA_VERIFY_TOKEN", verify); }
  // Google's own getUrl() sometimes returns the private /dev address or another deployment, so the owner's pasted address wins.
  var typed = val("webAppUrl"), exec = typed || prop_("WEB_APP_URL") || webAppUrl_();
  if (typed && !execUrlOk_(typed)) { add("bad", "The web app address must end in /exec, like https://script.google.com/macros/s/…/exec", "Apps Script → Deploy → Manage deployments → copy the Web app URL into the Web app address box."); return out; }
  if (typed && !check) setProp_("WEB_APP_URL", typed);
  out.cloudflare = { APPS_SCRIPT_URL: exec, RELAY_SECRET: prop_("RELAY_SECRET"), WA_VERIFY_TOKEN: verify, WA_APP_SECRET: appSecret };
  if (!exec) { add("bad", "Saqi is not published as a web app yet.", "Apps Script → Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone). Then copy its Web app URL into the Web app address box and press Connect again."); return out; }
  if (/\/dev(\?|$)/.test(exec)) { add("bad", "Google gave Saqi its private test address (ending in /dev), which only works for you.", "Apps Script → Deploy → Manage deployments → copy the Web app URL (ending in /exec) into the Web app address box → Connect again."); return out; }
  if (!out.cloudflare.RELAY_SECRET) { add("bad", "RELAY_SECRET is missing.", "Run 💧 Saqi → 1 · Set up the sheets first."); return out; }
  var live = webGet_(exec + (exec.indexOf("?") < 0 ? "?" : "&") + "action=ping"), lj = null; try { lj = JSON.parse(live.text); } catch (e) { lj = null; }
  if (!lj || lj.app !== "Saqi") { add("bad", "The web app does not answer like Saqi" + (/<html/i.test(live.text) ? ": it shows a Google login page." : " (" + (live.code || "no answer") + ")."), "Apps Script → Deploy → Manage deployments → ✏️ Edit → Who has access: Anyone → Deploy. Then copy the Web app URL shown there into the Web app address box (" + exec + " was checked) and press Connect again."); return out; }
  if (lj.build !== SQ_BUILD) { add("bad", "The web app still runs an older copy of Saqi's code, so messages would go to the old code.", "Apps Script → Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy. Then press Connect again."); return out; }
  if (!relay) { add("next", "Next: make the relay in Cloudflare with the 4 values below. Then paste its address (https://saqi-relay.….workers.dev) in box 5 and press Connect again.", "docs/SETUP.md Part 3, step B."); return out; }
  if (!/^https:\/\/[a-z0-9.-]+(\/[\w.\-\/]*)?$/i.test(relay)) { add("bad", "The relay address must look like https://saqi-relay.yourname.workers.dev", "Copy it from the Worker's page in Cloudflare."); return out; }
  relay = relay.replace(/\/*$/, "/");
  if (!check) setProp_("RELAY_URL", relay);
  var h = webGet_(relay), hj = null; try { hj = JSON.parse(h.text); } catch (e) { hj = null; }
  if (!hj || hj.app !== "Saqi relay") { add("bad", "That address does not answer like the Saqi relay (" + (h.code || "no answer") + ").", "Cloudflare → your Worker → Edit code → paste relay/worker.js → Deploy. Then copy the address shown on the Worker's page."); return out; }
  var missing = Object.keys(hj.settings || {}).filter(function (k) { return !hj.settings[k]; });
  if (missing.length) { add("bad", "The relay still needs: " + missing.join(", ") + ".", "Cloudflare → saqi-relay → Settings → Variables and Secrets → Add each one as a Secret, with the values below → Deploy."); return out; }
  var nonce = rand_(12), vr = webGet_(relay + "?hub.mode=subscribe&hub.verify_token=" + encodeURIComponent(verify) + "&hub.challenge=" + nonce);
  if (vr.code !== 200 || vr.text !== nonce) { add("bad", "The relay's WA_VERIFY_TOKEN is different from Saqi's.", "In Cloudflare, set WA_VERIFY_TOKEN to the value below → Deploy."); return out; }
  var tr = selfTest_(relay, appSecret, phoneId);
  if (tr === "secret") { add("bad", "The relay's WA_APP_SECRET is different from the App secret.", "In Cloudflare, set WA_APP_SECRET to the value below → Deploy."); return out; }
  if (tr !== "ok") { add("bad", "The relay works, but what it passes on does not reach Saqi (" + tr + ").", "In Cloudflare, set APPS_SCRIPT_URL and RELAY_SECRET to the values below → Deploy. (A new Apps Script deployment has a new address.) Cloudflare → saqi-relay → Logs shows the reason."); return out; }
  add("ok", "The relay works end to end: a signed test message went Cloudflare → Saqi.");

  // 4 · Meta → relay (webhook), and the WhatsApp account → this app
  var appTok = appId + "|" + appSecret;
  if (!check) {
    var sub = graph_("POST", appId + "/subscriptions", { object: "whatsapp_business_account", callback_url: relay, verify_token: verify, fields: "messages", include_values: "true", access_token: appTok }, null, true);
    if (!sub.ok) { add("bad", "Meta could not set the webhook: " + sub.msg, /verif|callback|validat/i.test(sub.msg) ? "Meta could not check the relay. Wait a minute after Deploy in Cloudflare, then press Connect again." : "Press Connect again in a minute. If it repeats, set it by hand: docs/SETUP.md → Troubleshooting."); return out; }
    var sa = graph_("POST", wabaId + "/subscribed_apps", {}, token);
    if (!sa.ok) { add("bad", "Could not connect the WhatsApp account to the app: " + sa.msg, graphFix_(sa)); return out; }
  }
  var subs = graph_("GET", appId + "/subscriptions?access_token=" + encodeURIComponent(appTok)), w = null;
  ((subs.body && subs.body.data) || []).forEach(function (o) { if (o.object === "whatsapp_business_account") w = o; });
  var fields = w ? (w.fields || []).map(function (f) { return typeof f === "string" ? f : f.name; }) : [];
  if (!w || w.active === false || fields.indexOf("messages") < 0 || String(w.callback_url || "").replace(/\/*$/, "/") !== relay) {
    add("bad", "Meta's webhook does not send WhatsApp messages to the relay" + (w && w.callback_url ? " (it points to " + w.callback_url + ")" : "") + ".", "Press 📲 Connect WhatsApp → Connect again."); return out;
  }
  var apps = graph_("GET", wabaId + "/subscribed_apps", null, token), linked = false;
  ((apps.body && apps.body.data) || []).forEach(function (a) { if (String((a.whatsapp_business_api_data || {}).id) === appId) linked = true; });
  if (!linked) { add("bad", "The WhatsApp account is not connected to the app.", "Press 📲 Connect WhatsApp → Connect again."); return out; }
  add("ok", "Meta sends WhatsApp messages to the relay, and the WhatsApp account is connected to the app.");

  // 5 · wake-up template, clock, test message
  var tp = wakeTemplates_(wabaId, token, check);
  add(tp.s, tp.msg, tp.fix);
  if (!check) {
    if (tp.any && !prop_("WAKE_TEMPLATE")) setProp_("WAKE_TEMPLATE", "saqi_wake");
    if (!ScriptApp.getProjectTriggers().some(function (x) { return x.getHandlerFunction() === "tick"; })) { ScriptApp.newTrigger("tick").timeBased().everyMinutes(1).create(); setProp_("NEXT_DUE", "0"); }
    add("ok", "The clock is running: Saqi checks every minute and sends messages on time.");
    var me = sqPhone_(val("testNumber"));
    if (val("testNumber") && !me) add("warn", "Your WhatsApp number does not look right, so no test message was sent.", "Write it with the country code, like +971 50 123 4567.");
    if (me) {
      var r = waSendRaw_(me, mTemplate_("hello_world", "en_US", []));
      if (r.ok) add("ok", "Test message sent to +" + me + ". Reply to it on WhatsApp, then send OWNER, your farm code and PIN (or JOIN and the farm code for a worker).");
      else add(String(r.code) === "131030" ? "bad" : "warn", "The test message to +" + me + " was not sent: " + r.code + " " + r.msg, String(r.code) === "131030" ? "Add this number in WhatsApp → API Setup → To. The test number can message up to 5 numbers." : "");
    }
    flushLog_();
  }
  out.ok = steps.every(function (x) { return x.s !== "bad" && x.s !== "next"; });
  return out;
}
function wabaHas_(wabaId, phoneId, token) {
  var r = graph_("GET", wabaId + "/phone_numbers?fields=id&limit=50", null, token);
  return r.ok && ((r.body && r.body.data) || []).some(function (p) { return String(p.id) === String(phoneId); });
}
/* A fake "read" receipt, signed with the App secret exactly like Meta signs, goes through the relay. relayIn_ notes its
 * id, so when it shows up here the whole path works: signature, APPS_SCRIPT_URL and RELAY_SECRET. */
function selfTest_(relay, appSecret, phoneId) {
  var id = "t" + rand_(12), cache = CacheService.getScriptCache();
  var payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "saqi-selftest", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: String(phoneId) }, statuses: [{ id: id, status: "read", recipient_id: "0", timestamp: String(Math.floor(now_() / 1000)) }] } }] }] });
  var sig = "sha256=" + hex_(Utilities.computeHmacSha256Signature(payload, appSecret)), res;
  try { res = UrlFetchApp.fetch(relay, { method: "post", contentType: "application/json", payload: payload, headers: { "X-Hub-Signature-256": sig }, muteHttpExceptions: true }); }
  catch (e) { return "no answer"; }
  if (res.getResponseCode() === 401) return "secret";
  if (res.getResponseCode() !== 200) return "relay answered " + res.getResponseCode();
  for (var i = 0; i < 25; i++) {
    if (cache.get("SAQI_RELAY_TEST") === id || prop_("RELAY_TEST_SEEN") === id) return "ok";
    Utilities.sleep(1000);
  }
  return "nothing arrived in 25 seconds";
}
/* The optional wake-up template in 5 languages, made in Meta through the API (same text as docs/WHATSAPP_TEMPLATES.md). */
function wakeTemplates_(wabaId, token, check) {
  var have = {}, errs = [], list = graph_("GET", wabaId + "/message_templates?name=saqi_wake&fields=name,language,status&limit=50", null, token);
  ((list.body && list.body.data) || []).forEach(function (x) { if (x.name === "saqi_wake") have[x.language] = x.status; });
  if (!check) Object.keys(SQ_WAKE).forEach(function (L) {
    if (have[L]) return;
    var r = graph_("POST", wabaId + "/message_templates", { name: "saqi_wake", language: L, category: "UTILITY", components: [
      { type: "BODY", text: SQ_WAKE[L][0], example: { body_text: [["Al Nakheel Farm"]] } },
      { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: SQ_WAKE[L][1] }] }] }, token);
    if (r.ok) have[L] = r.body.status || "PENDING"; else errs.push(L + ": " + r.msg);
  });
  var langs = Object.keys(have), approved = langs.filter(function (L) { return have[L] === "APPROVED"; }), bad = langs.filter(function (L) { return /REJECTED|DISABLED|PAUSED/.test(have[L]); });
  if (!langs.length) return { any: false, s: "warn", msg: "The wake-up template was not made" + (errs.length ? " (" + errs.join("; ") + ")" : "") + ".", fix: "Optional. Without it, Saqi tells the owner when a worker has been silent for a day. docs/WHATSAPP_TEMPLATES.md shows how to make it by hand." };
  var msg = "Wake-up template saqi_wake: " + langs.map(function (L) { return L + " " + String(have[L]).toLowerCase(); }).join(", ") + ".";
  if (bad.length) return { any: true, s: "warn", msg: msg, fix: "Meta rejected " + bad.join(", ") + ": WhatsApp Manager → Message templates shows why. Saqi uses the owner fallback meanwhile." };
  if (approved.length < langs.length) return { any: true, s: "ok", msg: msg, fix: "Meta usually approves within minutes, sometimes a day. Until then, Saqi tells the owner instead." };
  return { any: true, s: "ok", msg: msg, fix: "" };
}
function connectHtml_() {
  var saved = { token: !!prop_("WA_TOKEN"), appSecret: !!prop_("WA_APP_SECRET"), phoneId: prop_("WA_PHONE_ID"), appId: prop_("WA_APP_ID"), wabaId: prop_("WA_WABA_ID"), relayUrl: prop_("RELAY_URL"), webAppUrl: prop_("WEB_APP_URL") };
  return SQ_CONNECT_HTML.replace("__SAVED__", JSON.stringify(saved).replace(/</g, "\\u003c"));
}
var SQ_CONNECT_HTML = '<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"><style>' +
  'body{font:14px/1.45 Arial,Helvetica,sans-serif;color:#1d2b24;margin:0;padding:2px 4px 16px}p{margin:0 0 8px}' +
  'label{display:block;font-weight:700;margin:12px 0 3px}label small{display:block;color:#5b6b63;font-weight:400}' +
  'input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #c9d6cf;border-radius:8px;font:inherit}' +
  'button{background:#1f6b45;color:#fff;border:0;border-radius:8px;padding:10px 18px;font:inherit;font-weight:700;cursor:pointer;margin-top:14px}button:disabled{opacity:.6;cursor:wait}' +
  '.saved{color:#1f6b45;font-weight:400}.step{padding:8px 10px;border-radius:8px;margin:6px 0;background:#f4f7f5}' +
  '.ok{background:#eaf6ef}.warn{background:#fff6e0}.bad{background:#fdecea}.next{background:#e8f0fd}.fix{color:#4b3200;margin-top:3px;font-size:13px}' +
  '.cf{border:1px dashed #8fb0a1;border-radius:8px;padding:10px;margin-top:10px}.cf b{display:block;margin-top:8px;font-size:12px}.cf input{font:12px Consolas,monospace;background:#fbfdfc}' +
  'details{margin-top:12px}summary{cursor:pointer;color:#1f6b45}.done{font-size:16px;font-weight:700;color:#1f6b45;margin:12px 0}' +
  '</style></head><body>' +
  '<p>Paste what Meta shows you. A box you leave empty keeps what Saqi already saved. Saqi checks every step and tells you what to fix.</p>' +
  '<form id="f" autocomplete="off">' +
  '<label>1 · Access token <span class="saved" id="s_token"></span><small>WhatsApp → API Setup → Generate access token (or your permanent token)</small></label><input name="token" type="password">' +
  '<label>2 · Phone number ID <span class="saved" id="s_phoneId"></span><small>WhatsApp → API Setup, under the From number: a long number, not the phone number</small></label><input name="phoneId" inputmode="numeric">' +
  '<label>3 · App ID <span class="saved" id="s_appId"></span><small>App settings → Basic (also shown at the top of the app dashboard)</small></label><input name="appId" inputmode="numeric">' +
  '<label>4 · App secret <span class="saved" id="s_appSecret"></span><small>App settings → Basic → App secret → Show</small></label><input name="appSecret" type="password">' +
  '<label>5 · Relay address <span class="saved" id="s_relayUrl"></span><small>From Cloudflare, like https://saqi-relay.yourname.workers.dev. The first time, leave it empty: Saqi shows the 4 values the relay needs.</small></label><input name="relayUrl" placeholder="https://saqi-relay.….workers.dev">' +
  '<label>6 · Your WhatsApp number (optional)<small>Saqi sends you a test message. It must be in WhatsApp → API Setup → To.</small></label><input name="testNumber" placeholder="+971 50 123 4567">' +
  '<label>Web app address <span class="saved" id="s_webAppUrl"></span><small>Apps Script → Deploy → Manage deployments → Web app URL (ends in /exec). Empty: Saqi asks Google, which is sometimes wrong.</small></label><input name="webAppUrl" placeholder="https://script.google.com/macros/s/…/exec">' +
  '<details><summary>WhatsApp Business Account ID (only if Saqi asks for it)</summary><input name="wabaId" inputmode="numeric" style="margin-top:6px"></details>' +
  '<button id="go" type="submit">Connect and test</button></form><div id="out"></div>' +
  '<script>var SAVED=__SAVED__,F=document.getElementById("f"),B=document.getElementById("go"),O=document.getElementById("out");' +
  'Object.keys(SAVED).forEach(function(k){var v=SAVED[k],el=document.getElementById("s_"+k);if(!v||!el)return;el.textContent=v===true?"· saved ✓":"· saved: "+v;});' +
  'function row(cls,html){var d=document.createElement("div");d.className="step "+cls;d.appendChild(html);O.appendChild(d);}' +
  'function txt(t,cls){var e=document.createElement("div");if(cls)e.className=cls;e.textContent=t;return e;}' +
  'function show(r){B.disabled=false;B.textContent="Connect and test";O.textContent="";var icon={ok:"✅ ",warn:"⚠️ ",bad:"❌ ",next:"👉 "};' +
  '(r.steps||[]).forEach(function(s){var w=document.createElement("div");w.appendChild(txt(icon[s.s]+s.msg));if(s.fix)w.appendChild(txt(s.fix,"fix"));row(s.s,w);});' +
  'if(r.ok)O.appendChild(txt("🎉 Saqi is connected to WhatsApp. Save "+r.number+" in your phone and send it hi. With the test number, only phones in Meta\u2019s To list get answers.","done"));' +
  'if(r.cloudflare){var c=document.createElement(r.ok?"details":"div");c.className="cf";var h=document.createElement(r.ok?"summary":"div");h.textContent="Cloudflare → saqi-relay → Settings → Variables and Secrets (type: Secret):";c.appendChild(h);' +
  'Object.keys(r.cloudflare).forEach(function(k){var b=document.createElement("b");b.textContent=k;var i=document.createElement("input");i.readOnly=true;i.value=r.cloudflare[k]||"(missing)";i.onclick=function(){this.select();};c.appendChild(b);c.appendChild(i);});O.appendChild(c);}}' +
  'F.addEventListener("submit",function(e){e.preventDefault();var d={};Array.prototype.forEach.call(F.elements,function(el){if(el.name)d[el.name]=el.value;});B.disabled=true;B.textContent="Checking… (up to a minute)";O.textContent="";' +
  'google.script.run.withSuccessHandler(show).withFailureHandler(function(err){show({steps:[{s:"bad",msg:String((err&&err.message)||err)}]});}).connectWhatsAppRun(d);});</script></body></html>';

/* ============================================================== 11. Admin (the 💧 Saqi menu) */
function ui_() { try { return SpreadsheetApp.getUi(); } catch (e) { return null; } }
function say2_(msg) { var u = ui_(); if (u) u.alert(msg); else Logger.log(msg); }
function setup() {
  resetCache_();
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (!ss && prop_("SS_ID")) ss = SpreadsheetApp.openById(prop_("SS_ID"));
  if (!ss) throw new Error("Open the Google Sheet and run Set up from the 💧 Saqi menu.");
  SQ_SS = ss;
  ss.setSpreadsheetTimeZone(SQ_TZ);
  Object.keys(SQ_SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name), head = SQ_SHEETS[name];
    var cur = sh.getRange(1, 1, 1, head.length).getValues()[0].map(String);
    if (cur.join("|") !== head.join("|")) {
      if (sh.getLastRow() > 1 && cur.some(String)) throw new Error("The sheet '" + name + "' has different columns. Rename it (e.g. '" + name + " old') and run Set up again.");
      sh.getRange(1, 1, 1, head.length).setValues([head]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, head.length).setFontWeight("bold").setBackground("#e6f2ea");
    head.forEach(function (h, i) { if (SQ_TEXT_COLS[h]) sh.getRange(2, i + 1, Math.max(1, sh.getMaxRows() - 1), 1).setNumberFormat("@"); });
  });
  var st = ss.getSheetByName("Settings"), have = {};
  if (st.getLastRow() > 1) st.getRange(2, 1, st.getLastRow() - 1, 1).getValues().forEach(function (r) { have[String(r[0])] = 1; });
  Object.keys(SQ_DEFAULTS).forEach(function (k) { if (!have[k]) st.appendRow([k, cell_(String(SQ_DEFAULTS[k][0])), cell_(SQ_DEFAULTS[k][1])]); });
  var s1 = ss.getSheetByName("Sheet1"); if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  setProp_("SS_ID", ss.getId());
  if (!prop_("TOKEN_SECRET")) setProp_("TOKEN_SECRET", rand_(40));
  if (!prop_("PIN_SALT")) setProp_("PIN_SALT", rand_(24));
  if (!prop_("RELAY_SECRET")) setProp_("RELAY_SECRET", rand_(32));
  say2_("✅ Saqi sheets are ready.\n\nNext:\n1) Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone). Copy the web app URL.\n2) 💧 Saqi → 2 · Save keys (your web site address and e-mail).\n3) 💧 Saqi → 3 · 📲 Connect WhatsApp: it walks you through Meta and Cloudflare and starts the clock.");
}
function saveKeys() {
  var u = ui_(); if (!u) throw new Error("Run this from the 💧 Saqi menu in the Google Sheet.");
  var asks = [
    ["SITE_URL", "Your web app address, e.g. https://yourname.github.io/saqi/", false],
    ["ADMIN_EMAIL", "Your e-mail for system alerts (token expired, etc.)", false],
    ["GEMINI_API_KEY", "OPTIONAL Gemini API key (aistudio.google.com) – lets Saqi understand voice notes", true],
    ["WAKE_TEMPLATE", "OPTIONAL name of the wake-up template. 📲 Connect WhatsApp sets saqi_wake for you; change it only if you made your own.", false]
  ];
  for (var i = 0; i < asks.length; i++) {
    var k = asks[i][0], cur = prop_(k), shown = cur ? (asks[i][2] ? "•••• saved" : cur) : "empty";
    var r = u.prompt("Saqi · " + k, asks[i][1] + "\n\nNow: " + shown + "\nLeave empty to keep it. Type - to clear it.", u.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== u.Button.OK) break;
    var v = String(r.getResponseText() || "").trim();
    if (v === "-") { PropertiesService.getScriptProperties().deleteProperty(k); continue; }
    if (!v) continue;
    if (k === "WA_NUMBER") { v = sqPhone_(v); if (!v) { u.alert("That number does not look right – skipped."); continue; } }
    if (k === "SITE_URL" && !/^https:\/\//.test(v)) { u.alert("The address must start with https:// – skipped."); continue; }
    setProp_(k, v);
  }
  u.alert("Saved. WhatsApp is connected with 💧 Saqi → 3 · 📲 Connect WhatsApp. Check everything tests it all.");
}
function startClock() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "tick") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("tick").timeBased().everyMinutes(1).create();
  setProp_("NEXT_DUE", "0");
  say2_("⏱️ The clock is running: Saqi checks every minute and sends reminders on time.");
}
function planTodayAgain() {
  resetCache_();
  var today = day_(now_()), n = 0;
  tbl_("Farms").rows.forEach(function (f) { if (isYes_(f.active)) n += replan_(f, today); });
  refreshDue_(); flushLog_();
  say2_("Planned again: " + n + " waterings updated or added for " + today + ".");
}
function sendTestTemplate() {
  var u = ui_(); if (!u) throw new Error("Run this from the 💧 Saqi menu.");
  var r = u.prompt("Send a WhatsApp test", "Number with country code (it must be in your test list in Meta):", u.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== u.Button.OK) return;
  var to = sqPhone_(r.getResponseText());
  if (!to) { u.alert("That number does not look right."); return; }
  var res = waSendRaw_(to, mTemplate_("hello_world", "en_US", []));
  u.alert(res.ok ? "✅ Sent! Check WhatsApp on +" + to + ".\nNow reply to it, then send: JOIN <farm code>." : "❌ Not sent: " + res.code + " " + res.msg + "\n\nSee docs/SETUP.md → Troubleshooting.");
}
function checkSetup() {
  resetCache_();
  var out = [], ok = function (b, m) { out.push((b ? "✅ " : "❌ ") + m); };
  try { Object.keys(SQ_SHEETS).forEach(function (n) { if (!ss_().getSheetByName(n)) throw new Error(n); }); ok(true, "Sheets are ready"); } catch (e) { ok(false, "Sheets missing (" + errText_(e) + ") → run Set up"); }
  var url = prop_("WEB_APP_URL") || webAppUrl_();
  ok(!!url, url ? "Web app URL: " + url : "Not deployed as a web app yet (Deploy → New deployment → Web app)");
  ok(!!prop_("RELAY_SECRET"), "RELAY_SECRET for Cloudflare: " + (prop_("RELAY_SECRET") || "missing → run Set up"));
  if (waReady_()) {
    try {
      var cfg = waCfg_(), res = UrlFetchApp.fetch("https://graph.facebook.com/" + cfg.ver + "/" + cfg.phoneId + "?fields=display_phone_number,verified_name,quality_rating", { headers: { Authorization: "Bearer " + cfg.token }, muteHttpExceptions: true });
      var j = JSON.parse(res.getContentText() || "{}");
      ok(res.getResponseCode() === 200, res.getResponseCode() === 200 ? "WhatsApp number: " + j.display_phone_number + " (" + j.verified_name + ", quality " + (j.quality_rating || "–") + ")" : "WhatsApp key problem: " + ((j.error && j.error.message) || res.getResponseCode()));
    } catch (e) { ok(false, "WhatsApp check failed: " + errText_(e)); }
  } else ok(false, "WhatsApp keys missing → Save keys");
  ok(!!prop_("WA_NUMBER"), "WhatsApp number for invite links: " + (prop_("WA_NUMBER") || "missing"));
  if (waReady_() && prop_("WA_APP_ID") && prop_("RELAY_URL")) {
    try { waConnect_({}, { check: true }).steps.forEach(function (x) { out.push(({ ok: "✅ ", warn: "⚠️ ", bad: "❌ ", next: "👉 " })[x.s] + x.msg + (x.fix && x.s !== "ok" ? " → " + x.fix : "")); }); }
    catch (e) { ok(false, "WhatsApp path check failed: " + errText_(e)); }
  } else out.push("ℹ️ Run 💧 Saqi → 3 · 📲 Connect WhatsApp to check the whole WhatsApp path (relay, webhook, template).");
  ok(!!prop_("SITE_URL"), "Web app address: " + (prop_("SITE_URL") || "missing"));
  var trig = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === "tick"; }).length;
  ok(trig === 1, trig === 1 ? "Clock is running" : trig ? "Clock installed " + trig + " times → run Start the clock again" : "Clock not running → Start the clock");
  try { var w = wx_({ lat: SQ_DEFAULT_PLACE.lat, lon: SQ_DEFAULT_PLACE.lon }, day_(now_())); ok(w.src !== "climate", "Weather (" + w.src + "): ETo today " + w.et0 + " mm, max " + w.tmax + "°C in Liwa"); } catch (e) { ok(false, "Weather failed: " + errText_(e)); }
  if (aiReady_()) { var a = null; try { a = aiUnderstand_({ lang: "en", farm_code: "", phone: "check" }, { text: "the pipe near the gate is broken" }); } catch (e) { a = null; } ok(!!a, a ? "Gemini AI works (understood: " + a.intent + ")" : "Gemini key set but the test call failed – check the key and GEMINI_MODELS"); }
  else out.push("ℹ️ Gemini AI not set (optional: voice notes are then forwarded to the owner)");
  var man = voiceManifest_(), clips = 0; if (man && man.clips) Object.keys(man.clips).forEach(function (l) { clips += man.clips[l].length; });
  out.push((clips ? "✅ " : "ℹ️ ") + "Voice clips found: " + clips + (clips ? "" : " (optional – see voice/README.md)"));
  out.push("ℹ️ Farms: " + tbl_("Farms").rows.length + " · people: " + tbl_("Contacts").rows.length + " · waterings logged: " + tbl_("Runs").rows.length);
  flushLog_();
  say2_(out.join("\n"));
  return out;
}

/* <SHARED> -- one copy of the logic, used by BOTH the Apps Script backend and the web app.
 * Edit src/shared.js, then run `npm run build` (it copies this block into Code.gs and index.html).
 * Every number in SQ_MODEL is explained, with its source, in docs/RESEARCH.md. */
var SQ_VERSION = "1.0.0";

/* ------------------------------------------------------------------ 1. The water model */
var SQ_MODEL = {
  coef: 0.95,        // palm water use ETc = 0.95 x LI x ETo   (Al-Muaini et al. 2019, Agric. Water Manage. 223)
  safety: 0.25,      // + 25 % safety margin                    (same paper: irrigate 1.5 x ETc)
  leachMin: 0.25,    // + 25 % to wash salt down                (same paper)
  maxEce: 32,        // date palm: soil salinity where yield reaches zero, dS/m (FAO-29, Table 4)
  defaultSpacing: 8, // metres between palms (8 x 8 m = 64 m2, as in the ICBA trials)
  defaultLi: 0.30,   // "mature, well pruned": about a third of the ground shaded at midday
  rainMinMm: 2,      // smaller showers evaporate from hot sand: no credit
  rainShare: 0.5,    // half of a real shower is counted
  rainLiFull: 0.3,   // palms with this much shade or more use rain on their whole area
  carryShare: 0.5,   // half of yesterday's shortfall (or excess) is carried over ...
  carryCap: 0.25,    // ... but never more than 25 % of today's amount
  skipShare: 0.15,   // if rain leaves less than 15 % of the need: no watering today
  ramp: [0.75, 0.6], // step-down: week 1 at most 25 % below the usual amount, week 2 at most 40 %
  minMin: 3,         // shortest run Saqi will ask for, minutes
  maxMin: 720        // longest run Saqi will ask for (12 h); longer means the flow figure is wrong
};

/* Approximate long-term ETo for inland Abu Dhabi, mm/day, Jan..Dec. Used ONLY when the live
 * forecast and the cached forecast are both unavailable; messages then say so. */
var SQ_ET0_MONTH = [3.5, 4.4, 5.8, 7.5, 9.2, 10.2, 10.0, 9.4, 8.0, 6.2, 4.5, 3.6];

/* How much of the ground is shaded at midday = light interception (LI), the input the research uses. */
var SQ_SHADE = [
  { li: 0.10, icon: "🌱", en: "Young offshoots (1–3 years) – very little shade", ar: "فسائل صغيرة (1–3 سنوات) – ظل قليل جدًا" },
  { li: 0.20, icon: "🌿", en: "Small palms (4–6 years) – about 1/5 of the ground shaded", ar: "نخيل صغير (4–6 سنوات) – حوالي خُمس الأرض في الظل" },
  { li: 0.30, icon: "🌴", en: "Mature, well pruned – about 1/3 shaded", ar: "نخيل كبير مقلّم – حوالي ثلث الأرض في الظل" },
  { li: 0.50, icon: "🌴🌴", en: "Mature, big crowns – about half shaded", ar: "نخيل كبير برؤوس كبيرة – حوالي نصف الأرض في الظل" },
  { li: 0.70, icon: "🌳", en: "Very dense – most of the ground shaded", ar: "كثيف جدًا – معظم الأرض في الظل" }
];

function sqClamp_(x, lo, hi) { x = Number(x); if (!isFinite(x)) return lo; return Math.min(hi, Math.max(lo, x)); }
function sqRound_(x, d) { var p = Math.pow(10, d || 0); return Math.round((Number(x) || 0) * p) / p; }

/* Extra water to wash salt below the roots. 25 % (Al-Muaini et al.), more for very salty water:
 * FAO-29 drip formula LR = ECw / (2 x maxECe). The two agree up to 16 dS/m. */
function sqLeach_(ec, m) { m = m || SQ_MODEL; var e = Math.max(0, Number(ec) || 0); return Math.max(m.leachMin, e / (2 * m.maxEce)); }

/* Litres one palm uses on a day with reference evapotranspiration et0 (mm). */
function sqEtcL_(et0, li, area, m) { m = m || SQ_MODEL; return m.coef * li * Math.max(0, Number(et0) || 0) * area; }

/* The whole daily plan for one valve. All litres are PER PALM.
 * o = { et0, rain, ec, li, area, lpm, usualL, yPlanL, yActualL, rampDay, model } */
function sqPlan_(o) {
  var m = o.model || SQ_MODEL;
  var li = sqClamp_(o.li == null || o.li === "" ? m.defaultLi : o.li, 0.03, 0.95);
  var area = sqClamp_(o.area == null || o.area === "" ? m.defaultSpacing * m.defaultSpacing : o.area, 4, 400);
  var et0 = Math.max(0, Number(o.et0) || 0);
  var rain = Math.max(0, Number(o.rain) || 0);
  var notes = [];
  var etcL = sqEtcL_(et0, li, area, m);
  var leach = sqLeach_(o.ec, m);
  var factor = 1 + m.safety + leach;
  var needL = etcL * factor;
  var rainL = rain >= m.rainMinMm ? m.rainShare * rain * area * Math.min(1, li / m.rainLiFull) : 0;
  var base = Math.max(0, needL - rainL);
  var skip = rainL > 0 && needL > 0 && base < m.skipShare * needL;
  if (rainL > 0) notes.push(skip ? "rain_skip" : "rain");
  var carryL = 0;
  if (!skip && o.yPlanL != null && o.yActualL != null && o.yPlanL !== "" && o.yActualL !== "") {
    carryL = sqClamp_(m.carryShare * (Number(o.yPlanL) - Number(o.yActualL)), -m.carryCap * base, m.carryCap * base);
    if (carryL >= 1) notes.push("carry_more"); else if (carryL <= -1) notes.push("carry_less"); else carryL = 0;
  }
  var planL = skip ? 0 : Math.max(0, base + carryL);
  var rampL = 0, usualL = Number(o.usualL) || 0;
  if (!skip && usualL > 0 && o.rampDay != null && o.rampDay !== "" && Number(o.rampDay) >= 0) {
    var wk = Math.floor(Number(o.rampDay) / 7);
    if (wk < m.ramp.length && planL < usualL * m.ramp[wk]) { rampL = usualL * m.ramp[wk] - planL; planL += rampL; notes.push("ramp"); }
  }
  var lpm = Number(o.lpm) || 0, minutes = null;
  if (!skip) {
    if (lpm > 0) {
      minutes = Math.round(planL / lpm);
      if (minutes > m.maxMin) { minutes = m.maxMin; notes.push("cap"); }
      if (minutes < m.minMin) minutes = m.minMin;
    } else notes.push("no_flow");
  } else minutes = 0;
  if (Number(o.ec) > 10) notes.push(Number(o.ec) > 20 ? "very_salty" : "salty");
  return {
    li: li, area: area, et0: sqRound_(et0, 2), rain: sqRound_(rain, 1), etcL: sqRound_(etcL, 1), leach: sqRound_(leach, 3),
    factor: sqRound_(factor, 3), needL: sqRound_(needL, 1), rainL: sqRound_(rainL, 1), carryL: sqRound_(carryL, 1),
    rampL: sqRound_(rampL, 1), planL: sqRound_(planL, 1), minutes: minutes, skip: skip, notes: notes
  };
}

/* Water test: litres caught from ONE dripper in `seconds` -> litres per hour of that dripper. */
function sqTestLph_(litres, seconds) { var s = Number(seconds), l = Number(litres); if (!(s > 0) || !(l > 0)) return 0; return l * 3600 / s; }
function sqMedian_(a) { var b = a.filter(function (x) { return isFinite(x) && x > 0; }).sort(function (x, y) { return x - y; }); if (!b.length) return 0; var h = Math.floor(b.length / 2); return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; }
var SQ_TEST = { minSec: 20, maxSec: 3600 };   // faster than 20 s is too inaccurate; over an hour, something went wrong
var SQ_CONTAINERS = { k05: 0.5, k15: 1.5, k10: 10 };

/* ------------------------------------------------------------------ 2. Small helpers */
var SQ_LANGS = ["en", "ar", "ur", "hi", "bn"];
var SQ_RTL = { ar: true, ur: true };
var SQ_COLOURS = {
  blue:   { dot: "🔵", en: "Blue",   ar: "الأزرق",  ur: "نیلا",   hi: "नीला",   bn: "নীল" },
  red:    { dot: "🔴", en: "Red",    ar: "الأحمر",  ur: "لال",    hi: "लाल",    bn: "লাল" },
  green:  { dot: "🟢", en: "Green",  ar: "الأخضر",  ur: "ہرا",    hi: "हरा",    bn: "সবুজ" },
  yellow: { dot: "🟡", en: "Yellow", ar: "الأصفر",  ur: "پیلا",   hi: "पीला",   bn: "হলুদ" },
  purple: { dot: "🟣", en: "Purple", ar: "البنفسجي", ur: "جامنی",  hi: "बैंगनी",  bn: "বেগুনি" },
  orange: { dot: "🟠", en: "Orange", ar: "البرتقالي", ur: "نارنجی", hi: "नारंगी", bn: "কমলা" },
  white:  { dot: "⚪", en: "White",  ar: "الأبيض",  ur: "سفید",   hi: "सफ़ेद",  bn: "সাদা" },
  black:  { dot: "⚫", en: "Black",  ar: "الأسود",  ur: "کالا",   hi: "काला",   bn: "কালো" },
  brown:  { dot: "🟤", en: "Brown",  ar: "البني",   ur: "بھورا",  hi: "भूरा",   bn: "বাদামি" }
};
var SQ_COLOUR_ORDER = ["blue", "red", "green", "yellow", "purple", "orange", "white", "black", "brown"];

function sqNum_(n) { var x = Math.round(Number(n) || 0); var s = String(Math.abs(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); return (x < 0 ? "-" : "") + s; }
function sqDec_(n, d) { var x = sqRound_(n, d == null ? 1 : d); return String(x); }
function sqClean_(s, max) { return String(s == null ? "" : s).replace(/[*_~`<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 60); }
function sqColour_(c) { return SQ_COLOURS[c] || SQ_COLOURS.blue; }
/* "🔵" + "نیلا · North block": the colour word is in the reader's language, the name stays as the owner wrote it. */
function sqZoneLabel_(zone, lang) {
  var col = sqColour_(zone.colour), word = col[lang] || col.en, name = sqClean_(zone.zone_name || zone.name || "", 40);
  return name && name.toLowerCase() !== String(col.en).toLowerCase() ? word + " · " + name : word;
}
/* Clock time in the reader's style: 5:30 AM / 5:30 ص / صبح 5:30 / सुबह 5:30 / সকাল 5:30 */
function sqClock_(h, mi, lang) {
  h = Number(h); mi = Number(mi);
  var hm = (h % 12 || 12) + ":" + (mi < 10 ? "0" : "") + mi;
  if (lang === "ar") return hm + (h < 12 ? " ص" : " م");
  if (lang === "ur") return (h < 4 || h >= 20 ? "رات" : h < 12 ? "صبح" : h < 16 ? "دوپہر" : "شام") + " " + hm;
  if (lang === "hi") return (h < 4 || h >= 20 ? "रात" : h < 12 ? "सुबह" : h < 16 ? "दोपहर" : "शाम") + " " + hm;
  if (lang === "bn") return (h < 4 || h >= 20 ? "রাত" : h < 6 ? "ভোর" : h < 12 ? "সকাল" : h < 16 ? "দুপুর" : h < 18 ? "বিকেল" : "সন্ধ্যা") + " " + hm;
  return hm + (h < 12 ? " AM" : " PM");
}
/* Phone numbers -> digits with country code, as WhatsApp uses them (971501234567). UAE local formats accepted. */
function sqPhone_(raw) {
  var s = sqDigits_(String(raw == null ? "" : raw)).replace(/[^\d+]/g, "");
  if (s.indexOf("+") === 0) s = s.slice(1); else if (s.indexOf("00") === 0) s = s.slice(2);
  else if (/^05\d{8}$/.test(s)) s = "971" + s.slice(1);
  else if (/^5\d{8}$/.test(s)) s = "971" + s;
  s = s.replace(/\D/g, "");
  if (/^9710\d{8,9}$/.test(s)) s = "971" + s.slice(4);
  return /^[1-9]\d{7,14}$/.test(s) ? s : "";
}
function sqMask_(phone) { var p = String(phone || ""); return p.length > 6 ? "+" + p.slice(0, 3) + " ••• " + p.slice(-4) : p; }

/* ------------------------------------------------------------------ 3. Reading what people type */
var SQ_DIGIT_SETS = ["٠١٢٣٤٥٦٧٨٩", "۰۱۲۳۴۵۶۷۸۹", "०१२३४५६७८९", "০১২৩৪৫৬৭৮৯"];
function sqDigits_(s) {
  return String(s == null ? "" : s).replace(/[٠-٩۰-۹०-९০-৯]/g, function (ch) {
    for (var i = 0; i < SQ_DIGIT_SETS.length; i++) { var k = SQ_DIGIT_SETS[i].indexOf(ch); if (k >= 0) return String(k); }
    return ch;
  });
}
/* Fold spelling variants together: Arabic/Urdu letter forms, Hindi nukta, Bengali nukta, digits, case. */
function sqNorm_(s) {
  s = sqDigits_(String(s == null ? "" : s));
  if (s.normalize) s = s.normalize("NFC");
  s = s.toLowerCase()
    .replace(/[ً-ْٰـ]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/ک/g, "ك").replace(/[یے]/g, "ي").replace(/[ہۃھ]/g, "ه").replace(/ں/g, "ن").replace(/ۓ/g, "ي")
    .replace(/़/g, "").replace(/ँ/g, "ं")
    .replace(/[়ঁ]/g, "")
    .replace(/[\u200C\u200D\u200E\u200F\u2066-\u2069]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ").trim();
  return s;
}
var SQ_WORDS = {
  start: ["start", "go", "begin", "open", "opened", "ابدا", "بدا", "بدات", "بدء", "شغل", "شغلت", "افتح", "فتحت", "فتح", "شروع", "چالو", "کھول", "کھولا", "शुरू", "शुरु", "चालू", "खोल", "खोला", "खोल दिया", "শুরু", "চালু", "খুলেছি", "খুলুন"],
  stop: ["stop", "stopped", "done", "finish", "finished", "close", "closed", "off", "قف", "وقف", "توقف", "ايقاف", "اغلق", "اغلقت", "سكر", "سكرت", "قفلت", "اقفل", "خلاص", "انتهيت", "بند", "بند کر دیا", "بند کیا", "ختم", "बंद", "बन्द", "खत्म", "बंद कर दिया", "বন্ধ", "বন্ধ করেছি", "শেষ"],
  menu: ["menu", "options", "القائمه", "قائمه", "مينيو", "منيو", "مينو", "مینو", "मेनू", "मेन्यू", "মেনু"],
  help: ["help", "مساعده", "ساعدني", "مدد", "मदद", "সাহায্য", "হেল্প"],
  problem: ["problem", "issue", "leak", "broken", "مشكله", "عطل", "تسريب", "مسئله", "مسله", "مسئلا", "خرابي", "समस्या", "दिक्कत", "खराबी", "সমস্যা"],
  leave: ["leave", "leave saqi", "unsubscribe", "خروج", "الغاء الاشتراك", "چھوڑیں", "چھوڑ دیں", "छोड़ें", "छोड़ दें", "বাদ দিন", "ছেড়ে দিন"],
  lang: ["language", "lang", "لغه", "اللغه", "زبان", "भाषा", "ভাষা"],
  voice: ["voice", "audio", "صوت", "آواز", "आवाज़", "আওয়াজ", "ভয়েস"],
  text: ["text", "كتابه", "نص", "تحریر", "लिखकर", "লেখা", "টেক্সট"],
  both: ["both", "الاثنين", "كلاهما", "دونوں", "दोनों", "দুটোই"],
  test: ["test", "water test", "bucket", "اختبار", "فحص", "ٹیسٹ", "टेस्ट", "পরীক্ষা", "টেস্ট"],
  full: ["full", "ممتلي", "امتلا", "بھر گیا", "भर गया", "ভরে গেছে"],
  yes: ["yes", "y", "ok", "okay", "yeah", "yep", "نعم", "اي", "ايوه", "اكيد", "ہاں", "ہان", "جی", "جی ہاں", "हाँ", "हां", "जी", "জি", "হ্যাঁ", "হ্যা"],
  no: ["no", "n", "nope", "لا", "كلا", "نہیں", "نه", "नहीं", "नही", "না"],
  today: ["today", "plan", "status", "اليوم", "الخطه", "آج", "आज", "আজ", "প্ল্যান"],
  hello: ["hi", "hello", "hey", "hii", "salam", "salaam", "assalamualaikum", "السلام عليكم", "سلام", "مرحبا", "هلا", "नमस्ते", "नमस्कार", "आदाब", "আসসালামু আলাইকুম", "সালাম", "হ্যালো"],
  cancel: ["cancel", "الغاء", "منسوخ", "रद्द", "বাতিল"],
  join: ["join", "joint", "انضم", "انضمام", "اشترك", "جوائن", "جواين", "जॉइन", "जोइन", "जोईन", "জয়েন", "জইন"],
  owner: ["owner", "مالك", "المالك"]
};
var SQ_WORDS_N = null;
function sqWords_() {
  if (SQ_WORDS_N) return SQ_WORDS_N;
  SQ_WORDS_N = {};
  Object.keys(SQ_WORDS).forEach(function (k) { SQ_WORDS_N[k] = SQ_WORDS[k].map(sqNorm_).filter(function (w, i, a) { return w && a.indexOf(w) === i; }); });
  return SQ_WORDS_N;
}
/* What did they mean? -> { cmd, num, code, pin, text }
 * cmd: join | owner | start | stop | menu | help | problem | leave | lang | voice | text | both | test | full |
 *      yes | no | today | hello | cancel | number | "" */
function sqIntent_(raw) {
  var t = sqNorm_(raw), out = { cmd: "", num: null, code: "", pin: "", lang: "", text: t };
  if (!t) return out;
  var W = sqWords_(), tok = t.split(" ");
  if ((tok.length === 2 || (tok.length === 3 && SQ_LANGS.indexOf(tok[2]) >= 0)) && W.join.indexOf(tok[0]) >= 0 && /^[a-z0-9]{4,8}$/.test(tok[1])) {
    out.cmd = "join"; out.code = tok[1].toUpperCase(); out.lang = tok[2] || ""; return out;
  }
  if (tok.length === 3 && W.owner.indexOf(tok[0]) >= 0 && /^[a-z0-9]{4,8}$/.test(tok[1]) && /^\d{6}$/.test(tok[2])) { out.cmd = "owner"; out.code = tok[1].toUpperCase(); out.pin = tok[2]; return out; }
  var anyNum = t.match(/(\d{1,4})/);
  if (anyNum) out.num = Number(anyNum[1]);
  if (/^\d{1,4}(?: \S+)?$/.test(t)) { out.cmd = "number"; return out; }
  var order = ["leave", "cancel", "start", "stop", "full", "menu", "help", "problem", "lang", "voice", "text", "both", "test", "today", "hello", "yes", "no"];
  for (var i = 0; i < order.length; i++) {
    var k = order[i], list = W[k];
    for (var j = 0; j < list.length; j++) {
      var w = list[j];
      var exact = t === w, prefix = t.indexOf(w + " ") === 0 && t.split(" ").length <= 4;
      if (exact || (prefix && k !== "leave" && k !== "yes" && k !== "no" && k !== "cancel" && k !== "hello")) {
        out.cmd = k;
        return out;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ 4. Every message, in 5 languages */
var SQ_LANG_PICK = "👋 *Saqi* 💧\nChoose your language · اختر لغتك · اپنی زبان چنیں · अपनी भाषा चुनें · আপনার ভাষা বেছে নিন";
var SQ_LANG_BUTTON = "🌐 Language / لغة";
var SQ_NOT_JOINED = "👋 I am *Saqi* 💧, the watering helper for date farms. Ask your farm owner for the code, then send: *JOIN code*\n\nأنا *ساقي* 💧. اطلب الرمز من صاحب المزرعة ثم أرسل: *JOIN الرمز*\n\nمیں *ساقی* ہوں 💧۔ مالک سے کوڈ لیں اور بھیجیں: *JOIN کوڈ*\n\nमैं *साक़ी* हूँ 💧। मालिक से कोड लें और भेजें: *JOIN कोड*\n\nআমি *সাকি* 💧। মালিকের কাছ থেকে কোড নিয়ে পাঠান: *JOIN কোড*";
var SQ_BAD_CODE = "❌ {code}?\nI can't find this farm code. Please check it with the owner.\nلم أجد رمز المزرعة. تأكد منه مع صاحب المزرعة.\nیہ فارم کوڈ نہیں ملا۔ مالک سے دوبارہ پوچھیں۔\nयह फ़ार्म कोड नहीं मिला। मालिक से फिर पूछें।\nএই খামারের কোড পাওয়া যায়নি। মালিকের কাছে আবার জিজ্ঞেস করুন।";

var SQ_T = {
  en: {
    u_min: "min",
    name: "English",
    b_text: "📝 Text", b_voice: "🔊 Voice", b_both: "📝🔊 Both",
    mode_q: "How should I send my messages?\n📝 *Text* – you read\n🔊 *Voice* – you listen\n📝🔊 *Both*",
    mode_set_text: "✅ OK, I will send text messages.",
    mode_set_voice: "✅ OK, I will send voice messages, with big buttons.",
    mode_set_both: "✅ OK, I will send voice and text.",
    lang_set: "✅ Language: English",
    welcome: "✅ You joined *{farm}*.\nI am Saqi 💧. Every day I tell you when to open and close each valve. Just tap the buttons.\nType *MENU* any time.\n\n🔒 Saqi keeps your number and watering times for the farm owner. Send *LEAVE* to stop.",
    already_in: "✅ You are already in *{farm}*.",
    plan: "💧 *Time to water*\n{dot} *{zone}* · {palms} palms\n⏱️ Open for *{min} minutes*\n({lp} L for each palm)",
    b_start: "▶️ START", b_later: "⏰ 15 min later", b_cant: "❌ Can’t today",
    skip: "🌧️ *No watering today*\n{dot} *{zone}*: {why}\nKeep the valve closed. 👍",
    why_rain: "rain is expected ({mm} mm).",
    why_paused: "the owner paused watering today.",
    why_noanswer: "no reply from the worker",
    b_ok: "👍 OK",
    snoozed: "⏰ OK, I will remind you at {time}.",
    started: "✅ Started at {time}.\n⏰ Close {dot} *{zone}* at *{due}* ({min} min).\nI will remind you.",
    b_stop: "⏹️ STOP", b_problem: "⚠️ Problem",
    close_now: "⏰ *Time is up!*\nClose {dot} *{zone}* now, then tap STOP.",
    nudge: "❗ {dot} *{zone}* is still open – {over} min extra.\nPlease close it now.",
    done: "👍 *Done!* {dot} {zone}\n⏱️ {min} min · 💧 {litres} L",
    saved: "🌱 You saved *{saved} L* today. Thank you!",
    more: "🔥 Hot day: {extra} L more than usual.",
    same: "👌 About the same as usual.",
    ontime_q: "Did you close it on time ({due})?",
    b_ontime: "✅ Yes, on time", b_justnow: "⏱️ No, just now",
    noted: "👍 Thank you! Saved: {min} min.",
    remind: "⏰ Reminder: {dot} *{zone}* is waiting.\nOpen the valve and tap START.",
    missed_q: "❓ Did you water {dot} *{zone}* today?",
    b_yes: "✅ Yes", b_no: "❌ No",
    howlong: "How many minutes did it run?",
    b_choose: "Choose",
    row_other: "✏️ Other number",
    type_min: "Type the minutes as a number, for example *45*",
    reported: "📝 Saved: {dot} {zone} – {min} min. Thank you!",
    not_watered: "👍 OK. {dot} {zone} not watered today. I told the owner.",
    cant_q: "Why not today?",
    c_power: "🔌 No electricity", c_pump: "⚙️ Pump not working", c_leak: "💦 Broken pipe", c_rain: "🌧️ It rained", c_busy: "👷 Other work", c_other: "❓ Other reason",
    problem_q: "What is the problem?",
    p_leak: "💦 Leak / broken pipe", p_block: "🚫 Blocked dripper", p_pump: "⚙️ Pump problem", p_power: "🔌 No electricity", p_salt: "🧂 Salt / white crust", p_palm: "🌴 Palm looks sick", p_other: "📷 Something else",
    problem_ok: "🙏 Thank you. I told the owner.\nYou can also send a 📷 photo or a 🎤 voice note.",
    media_ok: "📩 Received. I sent it to the owner.",
    menu: "📋 *Menu* – choose:",
    b_menu: "📋 Menu",
    m_today: "💧 Today’s plan", m_problem: "⚠️ Report a problem", m_test: "🪣 Water test", m_lang: "🌐 Language", m_mode: "🔊 Text or voice", m_help: "❓ Help",
    help: "ℹ️ *How Saqi works*\n1️⃣ I send the time to water.\n2️⃣ Open the valve and tap ▶️ START.\n3️⃣ When I say, close it and tap ⏹️ STOP.\n\nYou can also type: *START*, *STOP*, *MENU*, *PROBLEM*.",
    test_q: "🪣 *Water test* – {dot} *{zone}*\nIt measures how much water one dripper gives. Which container do you have?",
    k05: "0.5 L bottle", k15: "1.5 L bottle", k10: "10 L bucket",
    test_go: "Put the *{cont}* under ONE dripper of {dot} {zone}.\nTap START when the water starts going in.",
    b_tstart: "▶️ START test",
    test_wait: "⏱️ Timing… Tap FULL when it is full.",
    b_full: "✅ FULL", b_cancel: "✖️ Cancel",
    test_done: "✅ One dripper gives *{lph} L per hour*.\n{dot} {zone}: {lpm} L per minute for each palm.\nPlans are updated. Thank you!",
    test_fast: "⚡ Too fast ({s} sec). Please try again with a bigger container.",
    test_slow: "🐢 That took too long. Please start the test again.",
    test_cancel: "✖️ Test cancelled.",
    which: "Which valve?",
    b_valves: "Valves",
    nothing: "✅ Nothing to do right now.",
    next: "Next: {dot} {zone} at {time}.",
    all_done: "🌴 All valves are finished for today. Thank you!",
    already_started: "ℹ️ {dot} {zone} was already started by {name} at {time}.",
    already_done: "ℹ️ {dot} {zone} is already finished for today.",
    old_btn: "ℹ️ That button is from an earlier day.",
    voice_saved: "🎤 Got your voice message. I sent it to the owner.",
    heard: "🎤 I heard: “{text}”",
    confirm_q: "Do you mean: {what}?",
    what_start: "▶️ START {dot} {zone}", what_stop: "⏹️ STOP {dot} {zone}", what_min: "📝 {dot} {zone} ran {min} min",
    cancelled: "👌 OK, nothing changed.",
    left: "👋 You left Saqi. To come back, send: JOIN {code}",
    unknown: "🤔 Sorry, I did not understand. Tap a button or type *MENU*.",
    w_hot: "🔥 Very hot today ({t}°C) – water early!",
    w_wind: "💨 Strong wind ({w} km/h) – check the drippers for sand afterwards.",
    w_rain: "🌧️ Some rain ({mm} mm) – less water today.",
    w_cool: "🌤️ Cool day – the palms need less water.",
    w_temp: "🌡️ Today: {t}°C",
    w_off: "📡 Live weather unavailable – using the normal amount for this month.",
    carry_more: "➕ A bit more today, because yesterday was short.",
    carry_less: "➖ A bit less today, because yesterday got extra.",
    o_welcome: "✅ You are the owner of *{farm}* on Saqi.\nEvery evening at {time} I send a short report, and I alert you if a valve is left open or not watered.\nType *MENU* for options.",
    o_joined: "👷 *{name}* joined {farm} on Saqi ({lang}).",
    o_open: "⚠️ {farm}: {dot} *{zone}* is still open {over} min after time (about {litres} L extra).\nWorker: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* has not started yet ({late} min late).\nWorker: {worker}",
    o_problem: "🛠️ *Problem* – {farm}\n{what}\n{where}By {worker} at {time}",
    o_skip: "ℹ️ {farm}: {dot} {zone} not watered today – {why}.\nWorker: {worker}",
    o_unreach: "📵 Saqi cannot reach *{worker}* on WhatsApp (no reply for 24 hours). Please ask them to send *hi* to Saqi.",
    o_summary: "📊 *{farm}* – {date}\n✅ Valves done: {done} of {total}\n💧 Water used: {used} L\n📏 Usual: {usual} L\n🌱 Saved: *{saved} L* ({pct}%)\n⚠️ Open problems: {problems}\n🌡️ Tomorrow: {tmax}°C, ETo {et0} mm",
    o_summary_more: "🔥 Used {extra} L more than usual (hot day).",
    o_menu: "📋 *Owner menu*",
    o_m_report: "📊 Today’s report", o_m_pause: "⏸️ Pause today", o_m_resume: "▶️ Resume", o_m_invite: "🔗 Invite a worker", o_m_dash: "🖥️ Dashboard",
    o_paused: "⏸️ Paused for today. No reminders until tomorrow.",
    o_resumed: "▶️ Saqi is active again.",
    o_invite: "🔗 Send this link to a worker:\n{link}\n\nOr they can send *JOIN {code}* to this number.",
    o_dash: "🖥️ Your dashboard:\n{link}",
    o_from: "📩 From {worker} ({farm}):",
    o_voice_sum: "🎤 Voice note from {worker}: “{text}”",
    o_location: "📍 Farm location saved: {lat}, {lon}. The weather will use this place."
  },
  ar: {
    u_min: "دقيقة",
    name: "العربية",
    b_text: "📝 كتابة", b_voice: "🔊 صوت", b_both: "📝🔊 الاثنين",
    mode_q: "كيف تحب أن أرسل الرسائل؟\n📝 *كتابة* – تقرأ\n🔊 *صوت* – تسمع\n📝🔊 *الاثنين*",
    mode_set_text: "✅ تمام، سأرسل رسائل مكتوبة.",
    mode_set_voice: "✅ تمام، سأرسل رسائل صوتية مع أزرار كبيرة.",
    mode_set_both: "✅ تمام، سأرسل صوتًا وكتابة.",
    lang_set: "✅ اللغة: العربية",
    welcome: "✅ انضممت إلى *{farm}*.\nأنا ساقي 💧. كل يوم أخبرك متى تفتح كل محبس ومتى تغلقه. فقط اضغط الأزرار.\nاكتب *القائمة* في أي وقت.\n\n🔒 يحفظ ساقي رقمك وأوقات الري لصاحب المزرعة. أرسل *خروج* للتوقف.",
    already_in: "✅ أنت مسجَّل في *{farm}*.",
    plan: "💧 *وقت الري*\n{dot} *{zone}* · عدد النخيل: {palms}\n⏱️ افتح المحبس *{min} دقيقة*\n({lp} لتر لكل نخلة)",
    b_start: "▶️ ابدأ", b_later: "⏰ بعد 15 دقيقة", b_cant: "❌ لا أستطيع اليوم",
    skip: "🌧️ *لا ري اليوم*\n{dot} *{zone}*: {why}\nأبقِ المحبس مغلقًا. 👍",
    why_rain: "متوقع نزول مطر ({mm} ملم).",
    why_paused: "صاحب المزرعة أوقف الري اليوم.",
    why_noanswer: "لم يرد العامل",
    b_ok: "👍 تمام",
    snoozed: "⏰ تمام، سأذكّرك الساعة {time}.",
    started: "✅ بدأ الري الساعة {time}.\n⏰ أغلق {dot} *{zone}* الساعة *{due}* ({min} دقيقة).\nسأذكّرك.",
    b_stop: "⏹️ إيقاف", b_problem: "⚠️ مشكلة",
    close_now: "⏰ *انتهى الوقت!*\nأغلق {dot} *{zone}* الآن، ثم اضغط إيقاف.",
    nudge: "❗ {dot} *{zone}* ما زال مفتوحًا – {over} دقيقة زيادة.\nأغلقه الآن من فضلك.",
    done: "👍 *تم!* {dot} {zone}\n⏱️ {min} دقيقة · 💧 {litres} لتر",
    saved: "🌱 وفّرت اليوم *{saved} لتر*. شكرًا لك!",
    more: "🔥 يوم حار: {extra} لتر أكثر من المعتاد.",
    same: "👌 تقريبًا مثل المعتاد.",
    ontime_q: "هل أغلقته في الوقت ({due})؟",
    b_ontime: "✅ نعم، في الوقت", b_justnow: "⏱️ لا، الآن فقط",
    noted: "👍 شكرًا! تم الحفظ: {min} دقيقة.",
    remind: "⏰ تذكير: {dot} *{zone}* ينتظر.\nافتح المحبس واضغط ابدأ.",
    missed_q: "❓ هل سقيت {dot} *{zone}* اليوم؟",
    b_yes: "✅ نعم", b_no: "❌ لا",
    howlong: "كم دقيقة اشتغل؟",
    b_choose: "اختر",
    row_other: "✏️ رقم آخر",
    type_min: "اكتب عدد الدقائق كرقم، مثل *45*",
    reported: "📝 تم الحفظ: {dot} {zone} – {min} دقيقة. شكرًا!",
    not_watered: "👍 تمام. {dot} {zone} بدون ري اليوم. أبلغت صاحب المزرعة.",
    cant_q: "لماذا لا تستطيع اليوم؟",
    c_power: "🔌 لا توجد كهرباء", c_pump: "⚙️ المضخة لا تعمل", c_leak: "💦 أنبوب مكسور", c_rain: "🌧️ نزل مطر", c_busy: "👷 عمل آخر", c_other: "❓ سبب آخر",
    problem_q: "ما هي المشكلة؟",
    p_leak: "💦 تسريب / أنبوب مكسور", p_block: "🚫 النقّاط مسدود", p_pump: "⚙️ مشكلة في المضخة", p_power: "🔌 لا توجد كهرباء", p_salt: "🧂 ملوحة / قشرة بيضاء", p_palm: "🌴 النخلة تبدو مريضة", p_other: "📷 شيء آخر",
    problem_ok: "🙏 شكرًا. أبلغت صاحب المزرعة.\nيمكنك أيضًا إرسال 📷 صورة أو 🎤 رسالة صوتية.",
    media_ok: "📩 وصلت. أرسلتها لصاحب المزرعة.",
    menu: "📋 *القائمة* – اختر:",
    b_menu: "📋 القائمة",
    m_today: "💧 خطة اليوم", m_problem: "⚠️ الإبلاغ عن مشكلة", m_test: "🪣 اختبار الماء", m_lang: "🌐 اللغة", m_mode: "🔊 كتابة أو صوت", m_help: "❓ مساعدة",
    help: "ℹ️ *كيف يعمل ساقي*\n1️⃣ أرسل لك وقت الري.\n2️⃣ افتح المحبس واضغط ▶️ ابدأ.\n3️⃣ عندما أقول لك، أغلقه واضغط ⏹️ إيقاف.\n\nيمكنك أيضًا كتابة: *ابدأ*، *إيقاف*، *القائمة*، *مشكلة*.",
    test_q: "🪣 *اختبار الماء* – {dot} *{zone}*\nيقيس كمية الماء التي يعطيها نقّاط واحد. ما الوعاء الذي عندك؟",
    k05: "قارورة 0.5 لتر", k15: "قارورة 1.5 لتر", k10: "سطل 10 لتر",
    test_go: "ضع *{cont}* تحت نقّاط واحد في {dot} {zone}.\nاضغط ابدأ عندما يبدأ الماء بالنزول فيه.",
    b_tstart: "▶️ ابدأ الاختبار",
    test_wait: "⏱️ أحسب الوقت… اضغط امتلأ عندما يمتلئ.",
    b_full: "✅ امتلأ", b_cancel: "✖️ إلغاء",
    test_done: "✅ النقّاط الواحد يعطي *{lph} لتر في الساعة*.\n{dot} {zone}: {lpm} لتر في الدقيقة لكل نخلة.\nتم تحديث الخطط. شكرًا!",
    test_fast: "⚡ سريع جدًا ({s} ثانية). حاول مرة أخرى بوعاء أكبر.",
    test_slow: "🐢 أخذ وقتًا طويلًا جدًا. ابدأ الاختبار من جديد.",
    test_cancel: "✖️ تم إلغاء الاختبار.",
    which: "أي محبس؟",
    b_valves: "المحابس",
    nothing: "✅ لا يوجد شيء الآن.",
    next: "التالي: {dot} {zone} الساعة {time}.",
    all_done: "🌴 انتهت كل المحابس لليوم. شكرًا!",
    already_started: "ℹ️ {dot} {zone} بدأه {name} الساعة {time}.",
    already_done: "ℹ️ {dot} {zone} انتهى اليوم.",
    old_btn: "ℹ️ هذا الزر من يوم سابق.",
    voice_saved: "🎤 وصلت رسالتك الصوتية. أرسلتها لصاحب المزرعة.",
    heard: "🎤 سمعت: «{text}»",
    confirm_q: "هل تقصد: {what}؟",
    what_start: "▶️ ابدأ {dot} {zone}", what_stop: "⏹️ إيقاف {dot} {zone}", what_min: "📝 {dot} {zone} اشتغل {min} دقيقة",
    cancelled: "👌 تمام، لم يتغير شيء.",
    left: "👋 خرجت من ساقي. للعودة أرسل: JOIN {code}",
    unknown: "🤔 عذرًا، لم أفهم. اضغط زرًا أو اكتب *القائمة*.",
    w_hot: "🔥 حار جدًا اليوم ({t}°م) – اسقِ مبكرًا!",
    w_wind: "💨 رياح قوية ({w} كم/س) – افحص النقّاطات من الرمل بعد الري.",
    w_rain: "🌧️ مطر ({mm} ملم) – ماء أقل اليوم.",
    w_cool: "🌤️ يوم معتدل – النخيل يحتاج ماء أقل.",
    w_temp: "🌡️ اليوم: {t}°م",
    w_off: "📡 الطقس المباشر غير متاح – أستخدم الكمية المعتادة لهذا الشهر.",
    carry_more: "➕ أكثر قليلًا اليوم لأن ري أمس كان ناقصًا.",
    carry_less: "➖ أقل قليلًا اليوم لأن أمس أخذ زيادة.",
    o_welcome: "✅ أنت صاحب *{farm}* في ساقي.\nكل مساء الساعة {time} أرسل لك تقريرًا قصيرًا، وأنبّهك إذا بقي محبس مفتوحًا أو لم يُسقَ.\nاكتب *القائمة* للخيارات.",
    o_joined: "👷 *{name}* انضم إلى {farm} في ساقي ({lang}).",
    o_open: "⚠️ {farm}: {dot} *{zone}* ما زال مفتوحًا بعد الوقت بـ {over} دقيقة (حوالي {litres} لتر زيادة).\nالعامل: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* لم يبدأ بعد (تأخير {late} دقيقة).\nالعامل: {worker}",
    o_problem: "🛠️ *مشكلة* – {farm}\n{what}\n{where}من {worker} الساعة {time}",
    o_skip: "ℹ️ {farm}: {dot} {zone} بدون ري اليوم – {why}.\nالعامل: {worker}",
    o_unreach: "📵 لا يستطيع ساقي الوصول إلى *{worker}* في واتساب (لا رد منذ 24 ساعة). اطلب منه أن يرسل *مرحبا* إلى ساقي.",
    o_summary: "📊 *{farm}* – {date}\n✅ المحابس المنجزة: {done} من {total}\n💧 الماء المستخدم: {used} لتر\n📏 المعتاد: {usual} لتر\n🌱 التوفير: *{saved} لتر* ({pct}%)\n⚠️ مشاكل مفتوحة: {problems}\n🌡️ غدًا: {tmax}°م، ETo {et0} ملم",
    o_summary_more: "🔥 استُخدم {extra} لتر أكثر من المعتاد (يوم حار).",
    o_menu: "📋 *قائمة المالك*",
    o_m_report: "📊 تقرير اليوم", o_m_pause: "⏸️ إيقاف اليوم", o_m_resume: "▶️ استئناف", o_m_invite: "🔗 دعوة عامل", o_m_dash: "🖥️ لوحة التحكم",
    o_paused: "⏸️ تم الإيقاف لليوم. لا تذكيرات حتى الغد.",
    o_resumed: "▶️ ساقي يعمل من جديد.",
    o_invite: "🔗 أرسل هذا الرابط للعامل:\n{link}\n\nأو يرسل *JOIN {code}* إلى هذا الرقم.",
    o_dash: "🖥️ لوحة التحكم الخاصة بك:\n{link}",
    o_from: "📩 من {worker} ({farm}):",
    o_voice_sum: "🎤 رسالة صوتية من {worker}: «{text}»",
    o_location: "📍 تم حفظ موقع المزرعة: {lat}، {lon}. سيستخدم الطقس هذا المكان."
  },
  ur: {
    u_min: "منٹ",
    name: "اردو",
    b_text: "📝 تحریر", b_voice: "🔊 آواز", b_both: "📝🔊 دونوں",
    mode_q: "پیغام کیسے بھیجوں؟\n📝 *تحریر* – آپ پڑھیں\n🔊 *آواز* – آپ سنیں\n📝🔊 *دونوں*",
    mode_set_text: "✅ ٹھیک ہے، میں لکھے ہوئے پیغام بھیجوں گا۔",
    mode_set_voice: "✅ ٹھیک ہے، میں آواز والے پیغام بڑے بٹنوں کے ساتھ بھیجوں گا۔",
    mode_set_both: "✅ ٹھیک ہے، میں آواز اور تحریر دونوں بھیجوں گا۔",
    lang_set: "✅ زبان: اردو",
    welcome: "✅ آپ *{farm}* میں شامل ہو گئے۔\nمیں ساقی ہوں 💧۔ ہر روز بتاؤں گا کہ ہر والو کب کھولنا ہے اور کب بند کرنا ہے۔ بس بٹن دبائیں۔\nکسی بھی وقت *مینو* لکھیں۔\n\n🔒 ساقی آپ کا نمبر اور پانی کے اوقات فارم کے مالک کے لیے محفوظ رکھتا ہے۔ بند کرنے کے لیے *LEAVE* بھیجیں۔",
    already_in: "✅ آپ پہلے سے *{farm}* میں ہیں۔",
    plan: "💧 *پانی کا وقت*\n{dot} *{zone}* · {palms} درخت\n⏱️ *{min} منٹ* کے لیے کھولیں\n(ہر درخت کو {lp} لیٹر)",
    b_start: "▶️ شروع", b_later: "⏰ 15 منٹ بعد", b_cant: "❌ آج نہیں ہو سکتا",
    skip: "🌧️ *آج پانی نہیں دینا*\n{dot} *{zone}*: {why}\nوالو بند رکھیں۔ 👍",
    why_rain: "بارش کا امکان ہے ({mm} ملی میٹر)۔",
    why_paused: "مالک نے آج پانی روک دیا ہے۔",
    why_noanswer: "کارکن نے جواب نہیں دیا",
    b_ok: "👍 ٹھیک ہے",
    snoozed: "⏰ ٹھیک ہے، میں {time} پر یاد دلاؤں گا۔",
    started: "✅ {time} پر شروع ہوا۔\n⏰ {dot} *{zone}* کو *{due}* پر بند کریں ({min} منٹ)۔\nمیں یاد دلاؤں گا۔",
    b_stop: "⏹️ بند", b_problem: "⚠️ مسئلہ",
    close_now: "⏰ *وقت پورا!*\n{dot} *{zone}* ابھی بند کریں، پھر \"بند\" دبائیں۔",
    nudge: "❗ {dot} *{zone}* ابھی بھی کھلا ہے – {over} منٹ زیادہ۔\nبراہ کرم ابھی بند کریں۔",
    done: "👍 *ہو گیا!* {dot} {zone}\n⏱️ {min} منٹ · 💧 {litres} لیٹر",
    saved: "🌱 آج آپ نے *{saved} لیٹر* پانی بچایا۔ شکریہ!",
    more: "🔥 گرم دن: معمول سے {extra} لیٹر زیادہ۔",
    same: "👌 تقریباً معمول جتنا۔",
    ontime_q: "کیا آپ نے وقت پر ({due}) بند کیا تھا؟",
    b_ontime: "✅ ہاں، وقت پر", b_justnow: "⏱️ نہیں، ابھی",
    noted: "👍 شکریہ! محفوظ: {min} منٹ۔",
    remind: "⏰ یاد دہانی: {dot} *{zone}* انتظار میں ہے۔\nوالو کھولیں اور \"شروع\" دبائیں۔",
    missed_q: "❓ کیا آج آپ نے {dot} *{zone}* کو پانی دیا؟",
    b_yes: "✅ ہاں", b_no: "❌ نہیں",
    howlong: "کتنے منٹ چلا؟",
    b_choose: "چنیں",
    row_other: "✏️ کوئی اور نمبر",
    type_min: "منٹ نمبر میں لکھیں، جیسے *45*",
    reported: "📝 محفوظ: {dot} {zone} – {min} منٹ۔ شکریہ!",
    not_watered: "👍 ٹھیک ہے۔ {dot} {zone} کو آج پانی نہیں ملا۔ میں نے مالک کو بتا دیا۔",
    cant_q: "آج کیوں نہیں؟",
    c_power: "🔌 بجلی نہیں", c_pump: "⚙️ پمپ خراب ہے", c_leak: "💦 پائپ ٹوٹا ہے", c_rain: "🌧️ بارش ہوئی", c_busy: "👷 دوسرا کام", c_other: "❓ کوئی اور وجہ",
    problem_q: "کیا مسئلہ ہے؟",
    p_leak: "💦 لیک / پائپ ٹوٹا", p_block: "🚫 ڈرپر بند ہے", p_pump: "⚙️ پمپ کا مسئلہ", p_power: "🔌 بجلی نہیں", p_salt: "🧂 نمک / سفید تہہ", p_palm: "🌴 درخت بیمار لگتا ہے", p_other: "📷 کچھ اور",
    problem_ok: "🙏 شکریہ۔ میں نے مالک کو بتا دیا۔\nآپ 📷 تصویر یا 🎤 آواز والا پیغام بھی بھیج سکتے ہیں۔",
    media_ok: "📩 مل گیا۔ میں نے مالک کو بھیج دیا۔",
    menu: "📋 *مینو* – چنیں:",
    b_menu: "📋 مینو",
    m_today: "💧 آج کا پلان", m_problem: "⚠️ مسئلہ بتائیں", m_test: "🪣 پانی کا ٹیسٹ", m_lang: "🌐 زبان", m_mode: "🔊 تحریر یا آواز", m_help: "❓ مدد",
    help: "ℹ️ *ساقی کیسے کام کرتا ہے*\n1️⃣ میں پانی کا وقت بھیجتا ہوں۔\n2️⃣ والو کھولیں اور ▶️ شروع دبائیں۔\n3️⃣ جب میں کہوں، بند کریں اور ⏹️ بند دبائیں۔\n\nآپ یہ بھی لکھ سکتے ہیں: *شروع*، *بند*، *مینو*، *مسئلہ*۔",
    test_q: "🪣 *پانی کا ٹیسٹ* – {dot} *{zone}*\nاس سے پتا چلتا ہے کہ ایک ڈرپر کتنا پانی دیتا ہے۔ آپ کے پاس کون سا برتن ہے؟",
    k05: "0.5 لیٹر بوتل", k15: "1.5 لیٹر بوتل", k10: "10 لیٹر بالٹی",
    test_go: "*{cont}* کو {dot} {zone} کے ایک ڈرپر کے نیچے رکھیں۔\nجب پانی گرنا شروع ہو تو \"شروع\" دبائیں۔",
    b_tstart: "▶️ ٹیسٹ شروع",
    test_wait: "⏱️ وقت گن رہا ہوں… بھر جائے تو \"بھر گیا\" دبائیں۔",
    b_full: "✅ بھر گیا", b_cancel: "✖️ منسوخ",
    test_done: "✅ ایک ڈرپر *{lph} لیٹر فی گھنٹہ* دیتا ہے۔\n{dot} {zone}: ہر درخت کو {lpm} لیٹر فی منٹ۔\nپلان اپ ڈیٹ ہو گئے۔ شکریہ!",
    test_fast: "⚡ بہت جلدی ({s} سیکنڈ)۔ بڑے برتن سے دوبارہ کریں۔",
    test_slow: "🐢 بہت دیر لگی۔ ٹیسٹ دوبارہ شروع کریں۔",
    test_cancel: "✖️ ٹیسٹ منسوخ۔",
    which: "کون سا والو؟",
    b_valves: "والو",
    nothing: "✅ ابھی کچھ نہیں کرنا۔",
    next: "اگلا: {dot} {zone} – {time}۔",
    all_done: "🌴 آج کے سب والو مکمل۔ شکریہ!",
    already_started: "ℹ️ {dot} {zone} کو {name} نے {time} پر شروع کر دیا تھا۔",
    already_done: "ℹ️ {dot} {zone} آج مکمل ہو چکا ہے۔",
    old_btn: "ℹ️ یہ بٹن پچھلے دن کا ہے۔",
    voice_saved: "🎤 آپ کا آواز والا پیغام مل گیا۔ میں نے مالک کو بھیج دیا۔",
    heard: "🎤 میں نے سنا: \"{text}\"",
    confirm_q: "کیا آپ کا مطلب ہے: {what}؟",
    what_start: "▶️ شروع {dot} {zone}", what_stop: "⏹️ بند {dot} {zone}", what_min: "📝 {dot} {zone} – {min} منٹ چلا",
    cancelled: "👌 ٹھیک ہے، کچھ نہیں بدلا۔",
    left: "👋 آپ نے ساقی چھوڑ دیا۔ واپس آنے کے لیے بھیجیں: JOIN {code}",
    unknown: "🤔 معاف کریں، سمجھ نہیں آیا۔ بٹن دبائیں یا *مینو* لکھیں۔",
    w_hot: "🔥 آج بہت گرمی ہے ({t}°C) – جلدی پانی دیں!",
    w_wind: "💨 تیز ہوا ({w} کلومیٹر فی گھنٹہ) – بعد میں ڈرپر میں ریت دیکھیں۔",
    w_rain: "🌧️ بارش ({mm} ملی میٹر) – آج کم پانی۔",
    w_cool: "🌤️ ٹھنڈا دن – درختوں کو کم پانی چاہیے۔",
    w_temp: "🌡️ آج: {t}°C",
    w_off: "📡 موسم کی تازہ معلومات نہیں ملیں – اس مہینے کی عام مقدار استعمال کر رہا ہوں۔",
    carry_more: "➕ آج تھوڑا زیادہ، کیونکہ کل پانی کم ملا۔",
    carry_less: "➖ آج تھوڑا کم، کیونکہ کل زیادہ ملا۔",
    o_welcome: "✅ آپ ساقی پر *{farm}* کے مالک ہیں۔\nہر شام {time} پر مختصر رپورٹ بھیجوں گا، اور اگر کوئی والو کھلا رہ جائے یا پانی نہ دیا جائے تو بتاؤں گا۔\nآپشنز کے لیے *مینو* لکھیں۔",
    o_joined: "👷 *{name}* ساقی پر {farm} میں شامل ہوئے ({lang})۔",
    o_open: "⚠️ {farm}: {dot} *{zone}* وقت کے {over} منٹ بعد بھی کھلا ہے (تقریباً {litres} لیٹر زیادہ)۔\nکارکن: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* ابھی شروع نہیں ہوا ({late} منٹ دیر)۔\nکارکن: {worker}",
    o_problem: "🛠️ *مسئلہ* – {farm}\n{what}\n{where}{worker} نے {time} پر بتایا",
    o_skip: "ℹ️ {farm}: {dot} {zone} کو آج پانی نہیں ملا – {why}۔\nکارکن: {worker}",
    o_unreach: "📵 ساقی واٹس ایپ پر *{worker}* سے رابطہ نہیں کر پا رہا (24 گھنٹے سے جواب نہیں)۔ ان سے کہیں کہ ساقی کو *hi* بھیجیں۔",
    o_summary: "📊 *{farm}* – {date}\n✅ مکمل والو: {total} میں سے {done}\n💧 استعمال شدہ پانی: {used} لیٹر\n📏 معمول: {usual} لیٹر\n🌱 بچت: *{saved} لیٹر* ({pct}%)\n⚠️ کھلے مسائل: {problems}\n🌡️ کل: {tmax}°C، ETo {et0} ملی میٹر",
    o_summary_more: "🔥 معمول سے {extra} لیٹر زیادہ استعمال ہوا (گرم دن)۔",
    o_menu: "📋 *مالک کا مینو*",
    o_m_report: "📊 آج کی رپورٹ", o_m_pause: "⏸️ آج روک دیں", o_m_resume: "▶️ دوبارہ شروع", o_m_invite: "🔗 کارکن کو بلائیں", o_m_dash: "🖥️ ڈیش بورڈ",
    o_paused: "⏸️ آج کے لیے روک دیا گیا۔ کل تک کوئی یاد دہانی نہیں۔",
    o_resumed: "▶️ ساقی دوبارہ فعال ہے۔",
    o_invite: "🔗 یہ لنک کارکن کو بھیجیں:\n{link}\n\nیا وہ اس نمبر پر *JOIN {code}* بھیجیں۔",
    o_dash: "🖥️ آپ کا ڈیش بورڈ:\n{link}",
    o_from: "📩 {worker} کی طرف سے ({farm}):",
    o_voice_sum: "🎤 {worker} کا آواز والا پیغام: \"{text}\"",
    o_location: "📍 فارم کی جگہ محفوظ ہو گئی: {lat}، {lon}۔ موسم اسی جگہ کا ہوگا۔"
  },
  hi: {
    u_min: "मिनट",
    name: "हिन्दी",
    b_text: "📝 लिखकर", b_voice: "🔊 आवाज़", b_both: "📝🔊 दोनों",
    mode_q: "मैसेज कैसे भेजूँ?\n📝 *लिखकर* – आप पढ़ें\n🔊 *आवाज़* – आप सुनें\n📝🔊 *दोनों*",
    mode_set_text: "✅ ठीक है, मैं लिखे हुए मैसेज भेजूँगा।",
    mode_set_voice: "✅ ठीक है, मैं आवाज़ वाले मैसेज बड़े बटनों के साथ भेजूँगा।",
    mode_set_both: "✅ ठीक है, मैं आवाज़ और लिखा हुआ दोनों भेजूँगा।",
    lang_set: "✅ भाषा: हिन्दी",
    welcome: "✅ आप *{farm}* से जुड़ गए।\nमैं साक़ी हूँ 💧। हर दिन बताऊँगा कि हर वाल्व कब खोलना है और कब बंद करना है। बस बटन दबाएँ।\nकभी भी *मेनू* लिखें।\n\n🔒 साक़ी आपका नंबर और पानी देने का समय फ़ार्म मालिक के लिए रखता है। बंद करने के लिए *LEAVE* भेजें।",
    already_in: "✅ आप पहले से *{farm}* में हैं।",
    plan: "💧 *पानी देने का समय*\n{dot} *{zone}* · {palms} पेड़\n⏱️ *{min} मिनट* के लिए खोलें\n(हर पेड़ को {lp} लीटर)",
    b_start: "▶️ शुरू", b_later: "⏰ 15 मिनट बाद", b_cant: "❌ आज नहीं हो पाएगा",
    skip: "🌧️ *आज पानी नहीं देना*\n{dot} *{zone}*: {why}\nवाल्व बंद रखें। 👍",
    why_rain: "बारिश की उम्मीद है ({mm} मिमी)।",
    why_paused: "मालिक ने आज पानी रोक दिया है।",
    why_noanswer: "कर्मचारी ने जवाब नहीं दिया",
    b_ok: "👍 ठीक है",
    snoozed: "⏰ ठीक है, मैं {time} पर याद दिलाऊँगा।",
    started: "✅ {time} पर शुरू हुआ।\n⏰ {dot} *{zone}* को *{due}* पर बंद करें ({min} मिनट)।\nमैं याद दिलाऊँगा।",
    b_stop: "⏹️ बंद", b_problem: "⚠️ समस्या",
    close_now: "⏰ *समय पूरा!*\n{dot} *{zone}* अभी बंद करें, फिर \"बंद\" दबाएँ।",
    nudge: "❗ {dot} *{zone}* अभी भी खुला है – {over} मिनट ज़्यादा।\nकृपया अभी बंद करें।",
    done: "👍 *हो गया!* {dot} {zone}\n⏱️ {min} मिनट · 💧 {litres} लीटर",
    saved: "🌱 आज आपने *{saved} लीटर* पानी बचाया। धन्यवाद!",
    more: "🔥 गर्म दिन: सामान्य से {extra} लीटर ज़्यादा।",
    same: "👌 लगभग सामान्य जितना।",
    ontime_q: "क्या आपने समय पर ({due}) बंद किया था?",
    b_ontime: "✅ हाँ, समय पर", b_justnow: "⏱️ नहीं, अभी",
    noted: "👍 धन्यवाद! सेव किया: {min} मिनट।",
    remind: "⏰ याद दिलाना: {dot} *{zone}* इंतज़ार में है।\nवाल्व खोलें और \"शुरू\" दबाएँ।",
    missed_q: "❓ क्या आज आपने {dot} *{zone}* को पानी दिया?",
    b_yes: "✅ हाँ", b_no: "❌ नहीं",
    howlong: "कितने मिनट चला?",
    b_choose: "चुनें",
    row_other: "✏️ कोई और नंबर",
    type_min: "मिनट नंबर में लिखें, जैसे *45*",
    reported: "📝 सेव किया: {dot} {zone} – {min} मिनट। धन्यवाद!",
    not_watered: "👍 ठीक है। {dot} {zone} को आज पानी नहीं मिला। मैंने मालिक को बता दिया।",
    cant_q: "आज क्यों नहीं?",
    c_power: "🔌 बिजली नहीं", c_pump: "⚙️ पंप ख़राब है", c_leak: "💦 पाइप टूटा है", c_rain: "🌧️ बारिश हुई", c_busy: "👷 दूसरा काम", c_other: "❓ कोई और वजह",
    problem_q: "क्या समस्या है?",
    p_leak: "💦 लीक / पाइप टूटा", p_block: "🚫 ड्रिपर बंद है", p_pump: "⚙️ पंप की समस्या", p_power: "🔌 बिजली नहीं", p_salt: "🧂 नमक / सफ़ेद परत", p_palm: "🌴 पेड़ बीमार लगता है", p_other: "📷 कुछ और",
    problem_ok: "🙏 धन्यवाद। मैंने मालिक को बता दिया।\nआप 📷 फ़ोटो या 🎤 आवाज़ वाला मैसेज भी भेज सकते हैं।",
    media_ok: "📩 मिल गया। मैंने मालिक को भेज दिया।",
    menu: "📋 *मेनू* – चुनें:",
    b_menu: "📋 मेनू",
    m_today: "💧 आज का प्लान", m_problem: "⚠️ समस्या बताएँ", m_test: "🪣 पानी का टेस्ट", m_lang: "🌐 भाषा", m_mode: "🔊 लिखकर या आवाज़", m_help: "❓ मदद",
    help: "ℹ️ *साक़ी कैसे काम करता है*\n1️⃣ मैं पानी देने का समय भेजता हूँ।\n2️⃣ वाल्व खोलें और ▶️ शुरू दबाएँ।\n3️⃣ जब मैं कहूँ, बंद करें और ⏹️ बंद दबाएँ।\n\nआप यह भी लिख सकते हैं: *शुरू*, *बंद*, *मेनू*, *समस्या*।",
    test_q: "🪣 *पानी का टेस्ट* – {dot} *{zone}*\nइससे पता चलता है कि एक ड्रिपर कितना पानी देता है। आपके पास कौन सा बर्तन है?",
    k05: "0.5 लीटर बोतल", k15: "1.5 लीटर बोतल", k10: "10 लीटर बाल्टी",
    test_go: "*{cont}* को {dot} {zone} के एक ड्रिपर के नीचे रखें।\nजब पानी गिरना शुरू हो तो \"शुरू\" दबाएँ।",
    b_tstart: "▶️ टेस्ट शुरू",
    test_wait: "⏱️ समय गिन रहा हूँ… भर जाए तो \"भर गया\" दबाएँ।",
    b_full: "✅ भर गया", b_cancel: "✖️ रद्द करें",
    test_done: "✅ एक ड्रिपर *{lph} लीटर प्रति घंटा* देता है।\n{dot} {zone}: हर पेड़ को {lpm} लीटर प्रति मिनट।\nप्लान अपडेट हो गए। धन्यवाद!",
    test_fast: "⚡ बहुत जल्दी ({s} सेकंड)। बड़े बर्तन से फिर करें।",
    test_slow: "🐢 बहुत देर लगी। टेस्ट फिर से शुरू करें।",
    test_cancel: "✖️ टेस्ट रद्द।",
    which: "कौन सा वाल्व?",
    b_valves: "वाल्व",
    nothing: "✅ अभी कुछ नहीं करना।",
    next: "अगला: {dot} {zone} – {time}।",
    all_done: "🌴 आज के सब वाल्व पूरे हो गए। धन्यवाद!",
    already_started: "ℹ️ {dot} {zone} को {name} ने {time} पर शुरू कर दिया था।",
    already_done: "ℹ️ {dot} {zone} आज पूरा हो चुका है।",
    old_btn: "ℹ️ यह बटन पिछले दिन का है।",
    voice_saved: "🎤 आपका आवाज़ वाला मैसेज मिल गया। मैंने मालिक को भेज दिया।",
    heard: "🎤 मैंने सुना: \"{text}\"",
    confirm_q: "क्या आपका मतलब है: {what}?",
    what_start: "▶️ शुरू {dot} {zone}", what_stop: "⏹️ बंद {dot} {zone}", what_min: "📝 {dot} {zone} – {min} मिनट चला",
    cancelled: "👌 ठीक है, कुछ नहीं बदला।",
    left: "👋 आपने साक़ी छोड़ दिया। वापस आने के लिए भेजें: JOIN {code}",
    unknown: "🤔 माफ़ कीजिए, समझ नहीं आया। बटन दबाएँ या *मेनू* लिखें।",
    w_hot: "🔥 आज बहुत गर्मी है ({t}°C) – जल्दी पानी दें!",
    w_wind: "💨 तेज़ हवा ({w} किमी/घंटा) – बाद में ड्रिपर में रेत देखें।",
    w_rain: "🌧️ बारिश ({mm} मिमी) – आज कम पानी।",
    w_cool: "🌤️ ठंडा दिन – पेड़ों को कम पानी चाहिए।",
    w_temp: "🌡️ आज: {t}°C",
    w_off: "📡 मौसम की ताज़ा जानकारी नहीं मिली – इस महीने की सामान्य मात्रा इस्तेमाल कर रहा हूँ।",
    carry_more: "➕ आज थोड़ा ज़्यादा, क्योंकि कल पानी कम मिला।",
    carry_less: "➖ आज थोड़ा कम, क्योंकि कल ज़्यादा मिला।",
    o_welcome: "✅ आप साक़ी पर *{farm}* के मालिक हैं।\nहर शाम {time} पर छोटी रिपोर्ट भेजूँगा, और अगर कोई वाल्व खुला रह जाए या पानी न दिया जाए तो बताऊँगा।\nविकल्पों के लिए *मेनू* लिखें।",
    o_joined: "👷 *{name}* साक़ी पर {farm} से जुड़े ({lang})।",
    o_open: "⚠️ {farm}: {dot} *{zone}* समय के {over} मिनट बाद भी खुला है (लगभग {litres} लीटर ज़्यादा)।\nकर्मचारी: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* अभी शुरू नहीं हुआ ({late} मिनट देर)।\nकर्मचारी: {worker}",
    o_problem: "🛠️ *समस्या* – {farm}\n{what}\n{where}{worker} ने {time} पर बताया",
    o_skip: "ℹ️ {farm}: {dot} {zone} को आज पानी नहीं मिला – {why}।\nकर्मचारी: {worker}",
    o_unreach: "📵 साक़ी व्हाट्सऐप पर *{worker}* तक नहीं पहुँच पा रहा (24 घंटे से जवाब नहीं)। उनसे कहें कि साक़ी को *hi* भेजें।",
    o_summary: "📊 *{farm}* – {date}\n✅ पूरे वाल्व: {total} में से {done}\n💧 इस्तेमाल हुआ पानी: {used} लीटर\n📏 सामान्य: {usual} लीटर\n🌱 बचत: *{saved} लीटर* ({pct}%)\n⚠️ खुली समस्याएँ: {problems}\n🌡️ कल: {tmax}°C, ETo {et0} मिमी",
    o_summary_more: "🔥 सामान्य से {extra} लीटर ज़्यादा इस्तेमाल हुआ (गर्म दिन)।",
    o_menu: "📋 *मालिक का मेनू*",
    o_m_report: "📊 आज की रिपोर्ट", o_m_pause: "⏸️ आज रोकें", o_m_resume: "▶️ फिर से चालू", o_m_invite: "🔗 कर्मचारी जोड़ें", o_m_dash: "🖥️ डैशबोर्ड",
    o_paused: "⏸️ आज के लिए रोक दिया। कल तक कोई याद नहीं दिलाऊँगा।",
    o_resumed: "▶️ साक़ी फिर से चालू है।",
    o_invite: "🔗 यह लिंक कर्मचारी को भेजें:\n{link}\n\nया वे इस नंबर पर *JOIN {code}* भेजें।",
    o_dash: "🖥️ आपका डैशबोर्ड:\n{link}",
    o_from: "📩 {worker} की ओर से ({farm}):",
    o_voice_sum: "🎤 {worker} का आवाज़ वाला मैसेज: \"{text}\"",
    o_location: "📍 फ़ार्म की जगह सेव हो गई: {lat}, {lon}। मौसम इसी जगह का होगा।"
  },
  bn: {
    u_min: "মিনিট",
    name: "বাংলা",
    b_text: "📝 লেখা", b_voice: "🔊 ভয়েস", b_both: "📝🔊 দুটোই",
    mode_q: "কীভাবে মেসেজ পাঠাব?\n📝 *লেখা* – আপনি পড়বেন\n🔊 *ভয়েস* – আপনি শুনবেন\n📝🔊 *দুটোই*",
    mode_set_text: "✅ ঠিক আছে, আমি লেখা মেসেজ পাঠাব।",
    mode_set_voice: "✅ ঠিক আছে, আমি বড় বোতামসহ ভয়েস মেসেজ পাঠাব।",
    mode_set_both: "✅ ঠিক আছে, আমি ভয়েস আর লেখা দুটোই পাঠাব।",
    lang_set: "✅ ভাষা: বাংলা",
    welcome: "✅ আপনি *{farm}*-এ যোগ দিয়েছেন।\nআমি সাকি 💧। প্রতিদিন বলব কোন ভাল্ব কখন খুলতে আর কখন বন্ধ করতে হবে। শুধু বোতাম চাপুন।\nযেকোনো সময় *মেনু* লিখুন।\n\n🔒 সাকি আপনার নম্বর আর পানি দেওয়ার সময় খামার মালিকের জন্য রাখে। বন্ধ করতে *LEAVE* পাঠান।",
    already_in: "✅ আপনি আগে থেকেই *{farm}*-এ আছেন।",
    plan: "💧 *পানি দেওয়ার সময়*\n{dot} *{zone}* · {palms}টি গাছ\n⏱️ *{min} মিনিট* খুলে রাখুন\n(প্রতিটি গাছে {lp} লিটার)",
    b_start: "▶️ শুরু", b_later: "⏰ 15 মিনিট পরে", b_cant: "❌ আজ পারব না",
    skip: "🌧️ *আজ পানি দিতে হবে না*\n{dot} *{zone}*: {why}\nভাল্ব বন্ধ রাখুন। 👍",
    why_rain: "বৃষ্টির সম্ভাবনা আছে ({mm} মিমি)।",
    why_paused: "মালিক আজ পানি দেওয়া বন্ধ রেখেছেন।",
    why_noanswer: "কর্মী উত্তর দেননি",
    b_ok: "👍 ঠিক আছে",
    snoozed: "⏰ ঠিক আছে, আমি {time}-এ মনে করিয়ে দেব।",
    started: "✅ {time}-এ শুরু হয়েছে।\n⏰ {dot} *{zone}* বন্ধ করুন *{due}*-এ ({min} মিনিট)।\nআমি মনে করিয়ে দেব।",
    b_stop: "⏹️ বন্ধ", b_problem: "⚠️ সমস্যা",
    close_now: "⏰ *সময় শেষ!*\n{dot} *{zone}* এখনই বন্ধ করুন, তারপর \"বন্ধ\" চাপুন।",
    nudge: "❗ {dot} *{zone}* এখনও খোলা – {over} মিনিট বেশি।\nদয়া করে এখনই বন্ধ করুন।",
    done: "👍 *হয়ে গেছে!* {dot} {zone}\n⏱️ {min} মিনিট · 💧 {litres} লিটার",
    saved: "🌱 আজ আপনি *{saved} লিটার* পানি বাঁচিয়েছেন। ধন্যবাদ!",
    more: "🔥 গরম দিন: সাধারণের চেয়ে {extra} লিটার বেশি।",
    same: "👌 প্রায় সাধারণের মতো।",
    ontime_q: "আপনি কি সময়মতো ({due}) বন্ধ করেছিলেন?",
    b_ontime: "✅ হ্যাঁ, সময়মতো", b_justnow: "⏱️ না, এইমাত্র",
    noted: "👍 ধন্যবাদ! রাখা হলো: {min} মিনিট।",
    remind: "⏰ মনে করিয়ে দিচ্ছি: {dot} *{zone}* অপেক্ষা করছে।\nভাল্ব খুলুন আর \"শুরু\" চাপুন।",
    missed_q: "❓ আজ কি {dot} *{zone}*-এ পানি দিয়েছেন?",
    b_yes: "✅ হ্যাঁ", b_no: "❌ না",
    howlong: "কত মিনিট চলেছে?",
    b_choose: "বেছে নিন",
    row_other: "✏️ অন্য সংখ্যা",
    type_min: "মিনিট সংখ্যায় লিখুন, যেমন *45*",
    reported: "📝 রাখা হলো: {dot} {zone} – {min} মিনিট। ধন্যবাদ!",
    not_watered: "👍 ঠিক আছে। {dot} {zone}-এ আজ পানি দেওয়া হয়নি। আমি মালিককে জানিয়েছি।",
    cant_q: "আজ কেন পারবেন না?",
    c_power: "🔌 বিদ্যুৎ নেই", c_pump: "⚙️ পাম্প চলছে না", c_leak: "💦 পাইপ ভাঙা", c_rain: "🌧️ বৃষ্টি হয়েছে", c_busy: "👷 অন্য কাজ", c_other: "❓ অন্য কারণ",
    problem_q: "কী সমস্যা?",
    p_leak: "💦 লিক / পাইপ ভাঙা", p_block: "🚫 ড্রিপার বন্ধ", p_pump: "⚙️ পাম্পের সমস্যা", p_power: "🔌 বিদ্যুৎ নেই", p_salt: "🧂 লবণ / সাদা স্তর", p_palm: "🌴 গাছ অসুস্থ মনে হচ্ছে", p_other: "📷 অন্য কিছু",
    problem_ok: "🙏 ধন্যবাদ। আমি মালিককে জানিয়েছি।\nআপনি 📷 ছবি বা 🎤 ভয়েস মেসেজও পাঠাতে পারেন।",
    media_ok: "📩 পেয়েছি। মালিককে পাঠিয়ে দিয়েছি।",
    menu: "📋 *মেনু* – বেছে নিন:",
    b_menu: "📋 মেনু",
    m_today: "💧 আজকের পরিকল্পনা", m_problem: "⚠️ সমস্যা জানান", m_test: "🪣 পানির পরীক্ষা", m_lang: "🌐 ভাষা", m_mode: "🔊 লেখা না ভয়েস", m_help: "❓ সাহায্য",
    help: "ℹ️ *সাকি কীভাবে কাজ করে*\n1️⃣ আমি পানি দেওয়ার সময় পাঠাই।\n2️⃣ ভাল্ব খুলুন আর ▶️ শুরু চাপুন।\n3️⃣ আমি বললে, বন্ধ করুন আর ⏹️ বন্ধ চাপুন।\n\nআপনি লিখতেও পারেন: *শুরু*, *বন্ধ*, *মেনু*, *সমস্যা*।",
    test_q: "🪣 *পানির পরীক্ষা* – {dot} *{zone}*\nএতে বোঝা যায় একটি ড্রিপার কত পানি দেয়। আপনার কাছে কোন পাত্র আছে?",
    k05: "0.5 লিটার বোতল", k15: "1.5 লিটার বোতল", k10: "10 লিটার বালতি",
    test_go: "*{cont}* {dot} {zone}-এর একটি ড্রিপারের নিচে রাখুন।\nপানি পড়া শুরু হলে \"শুরু\" চাপুন।",
    b_tstart: "▶️ পরীক্ষা শুরু",
    test_wait: "⏱️ সময় গুনছি… ভরে গেলে \"ভরে গেছে\" চাপুন।",
    b_full: "✅ ভরে গেছে", b_cancel: "✖️ বাতিল",
    test_done: "✅ একটি ড্রিপার *ঘণ্টায় {lph} লিটার* দেয়।\n{dot} {zone}: প্রতিটি গাছে মিনিটে {lpm} লিটার।\nপরিকল্পনা আপডেট হয়েছে। ধন্যবাদ!",
    test_fast: "⚡ খুব তাড়াতাড়ি ({s} সেকেন্ড)। বড় পাত্র দিয়ে আবার করুন।",
    test_slow: "🐢 অনেক সময় লেগেছে। আবার পরীক্ষা শুরু করুন।",
    test_cancel: "✖️ পরীক্ষা বাতিল।",
    which: "কোন ভাল্ব?",
    b_valves: "ভাল্ব",
    nothing: "✅ এখন কিছু করার নেই।",
    next: "পরেরটি: {dot} {zone} – {time}।",
    all_done: "🌴 আজকের সব ভাল্ব শেষ। ধন্যবাদ!",
    already_started: "ℹ️ {dot} {zone} {name} {time}-এ শুরু করেছেন।",
    already_done: "ℹ️ {dot} {zone} আজ শেষ হয়ে গেছে।",
    old_btn: "ℹ️ এই বোতামটি আগের দিনের।",
    voice_saved: "🎤 আপনার ভয়েস মেসেজ পেয়েছি। মালিককে পাঠিয়ে দিয়েছি।",
    heard: "🎤 আমি শুনেছি: \"{text}\"",
    confirm_q: "আপনি কি বলতে চান: {what}?",
    what_start: "▶️ শুরু {dot} {zone}", what_stop: "⏹️ বন্ধ {dot} {zone}", what_min: "📝 {dot} {zone} – {min} মিনিট চলেছে",
    cancelled: "👌 ঠিক আছে, কিছু বদলায়নি।",
    left: "👋 আপনি সাকি ছেড়ে দিয়েছেন। ফিরে আসতে পাঠান: JOIN {code}",
    unknown: "🤔 দুঃখিত, বুঝতে পারিনি। বোতাম চাপুন বা *মেনু* লিখুন।",
    w_hot: "🔥 আজ খুব গরম ({t}°C) – তাড়াতাড়ি পানি দিন!",
    w_wind: "💨 জোরে বাতাস ({w} কিমি/ঘণ্টা) – পরে ড্রিপারে বালি আছে কিনা দেখুন।",
    w_rain: "🌧️ বৃষ্টি ({mm} মিমি) – আজ কম পানি।",
    w_cool: "🌤️ ঠান্ডা দিন – গাছের কম পানি লাগবে।",
    w_temp: "🌡️ আজ: {t}°C",
    w_off: "📡 আবহাওয়ার সর্বশেষ তথ্য পাওয়া যায়নি – এই মাসের সাধারণ পরিমাণ ব্যবহার করছি।",
    carry_more: "➕ আজ একটু বেশি, কারণ গতকাল পানি কম পেয়েছে।",
    carry_less: "➖ আজ একটু কম, কারণ গতকাল বেশি পেয়েছে।",
    o_welcome: "✅ আপনি সাকিতে *{farm}*-এর মালিক।\nপ্রতি সন্ধ্যা {time}-এ ছোট রিপোর্ট পাঠাব, আর কোনো ভাল্ব খোলা থাকলে বা পানি না দিলে জানাব।\nবিকল্পের জন্য *মেনু* লিখুন।",
    o_joined: "👷 *{name}* সাকিতে {farm}-এ যোগ দিয়েছেন ({lang})।",
    o_open: "⚠️ {farm}: {dot} *{zone}* সময়ের {over} মিনিট পরেও খোলা (প্রায় {litres} লিটার বেশি)।\nকর্মী: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* এখনও শুরু হয়নি ({late} মিনিট দেরি)।\nকর্মী: {worker}",
    o_problem: "🛠️ *সমস্যা* – {farm}\n{what}\n{where}{worker} জানিয়েছেন {time}-এ",
    o_skip: "ℹ️ {farm}: {dot} {zone}-এ আজ পানি দেওয়া হয়নি – {why}।\nকর্মী: {worker}",
    o_unreach: "📵 সাকি হোয়াটসঅ্যাপে *{worker}*-এর কাছে পৌঁছাতে পারছে না (24 ঘণ্টা কোনো উত্তর নেই)। তাঁকে সাকিতে *hi* পাঠাতে বলুন।",
    o_summary: "📊 *{farm}* – {date}\n✅ শেষ হওয়া ভাল্ব: {total}টির মধ্যে {done}টি\n💧 ব্যবহৃত পানি: {used} লিটার\n📏 সাধারণ: {usual} লিটার\n🌱 সাশ্রয়: *{saved} লিটার* ({pct}%)\n⚠️ খোলা সমস্যা: {problems}\n🌡️ আগামীকাল: {tmax}°C, ETo {et0} মিমি",
    o_summary_more: "🔥 সাধারণের চেয়ে {extra} লিটার বেশি ব্যবহার হয়েছে (গরম দিন)।",
    o_menu: "📋 *মালিকের মেনু*",
    o_m_report: "📊 আজকের রিপোর্ট", o_m_pause: "⏸️ আজ বন্ধ রাখুন", o_m_resume: "▶️ আবার চালু", o_m_invite: "🔗 কর্মী যোগ করুন", o_m_dash: "🖥️ ড্যাশবোর্ড",
    o_paused: "⏸️ আজকের জন্য বন্ধ। আগামীকাল পর্যন্ত কোনো রিমাইন্ডার নেই।",
    o_resumed: "▶️ সাকি আবার চালু।",
    o_invite: "🔗 এই লিংকটি কর্মীকে পাঠান:\n{link}\n\nঅথবা তাঁরা এই নম্বরে *JOIN {code}* পাঠাবেন।",
    o_dash: "🖥️ আপনার ড্যাশবোর্ড:\n{link}",
    o_from: "📩 {worker}-এর কাছ থেকে ({farm}):",
    o_voice_sum: "🎤 {worker}-এর ভয়েস মেসেজ: \"{text}\"",
    o_location: "📍 খামারের অবস্থান রাখা হলো: {lat}, {lon}। আবহাওয়া এই জায়গার হবে।"
  }
};

function sqFill_(s, v) { return String(s).replace(/\{(\w+)\}/g, function (all, k) { return v && v[k] != null ? String(v[k]) : ""; }); }
function sqT_(lang, key, vars) {
  var table = SQ_T[lang] || SQ_T.en;
  var s = table[key] != null ? table[key] : SQ_T.en[key];
  if (s == null) return key;
  return sqFill_(s, vars);
}
/* </SHARED> */
