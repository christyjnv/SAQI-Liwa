/*
 * A strict imitation of the Google Apps Script services Saqi uses, so the whole backend can be
 * tested on a laptop with a fake clock: `npm test`.
 * It copies Google Sheets' surprising habits on purpose (text that turns into numbers, dates or
 * formulas; lost leading zeros; time cells stored as 1899 dates) so those bugs show up here first.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

function makeClock(startMs) {
  let now = startMs;
  const Real = Date;
  class FakeDate extends Real {
    constructor(...a) { if (a.length === 0) super(now); else super(...a); }
    static now() { return now; }
  }
  FakeDate.UTC = Real.UTC;
  FakeDate.parse = Real.parse;
  return { Date: FakeDate, get: () => now, set: (ms) => { now = ms; }, add: (ms) => { now += ms; } };
}

function tzParts(date, tz) {
  const parts = {};
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "long", hourCycle: "h23" })
    .formatToParts(date).forEach((p) => { parts[p.type] = p.value; });
  return parts;
}
function tzOffsetMin(date, tz) {
  const p = tzParts(date, tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}
function formatDate(date, tz, pattern) {
  const p = tzParts(date, tz);
  const off = tzOffsetMin(date, tz), sign = off < 0 ? "-" : "+", a = Math.abs(off);
  const Z = sign + String(Math.floor(a / 60)).padStart(2, "0") + String(a % 60).padStart(2, "0");
  const monthLong = new Intl.DateTimeFormat("en-GB", { timeZone: tz, month: "long" }).format(date);
  return pattern.replace(/yyyy|yy|MMMM|MM|dd|HH|mm|ss|EEEE|Z|d/g, (t) => ({
    yyyy: p.year, yy: p.year.slice(2), MMMM: monthLong, MM: p.month, dd: p.day, HH: p.hour, mm: p.minute, ss: p.second, EEEE: p.weekday, Z, d: String(Number(p.day))
  }[t]));
}
/* the instant whose wall-clock time in `tz` is y-m-d h:mi (like Sheets does for typed dates and times) */
function zoned(clockDate, y, m, d, h, mi, tz) {
  let guess = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 3; i++) guess = Date.UTC(y, m - 1, d, h, mi) - tzOffsetMin(new Date(guess), tz) * 60000;
  return new clockDate(guess);
}

function makeSheets(clock) {
  function cellFromInput(v, format, tz) {
    if (v === null || v === undefined) return "";
    if (typeof v !== "string") return v;
    if (v.startsWith("'")) return v.slice(1);                    // apostrophe = text, and it is hidden
    if (format === "@") return v;                                 // plain-text cells keep strings
    const s = v.trim();
    if (s.startsWith("=")) return { formula: v };                 // would run as a formula!
    if (/^[+-]?\d+(\.\d+)?$/.test(s)) return Number(s);           // "0501234567" -> 501234567, "+971…" -> number
    if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{1,2}):(\d{2}))?$/);
    if (m) return zoned(clock.Date, +m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), tz);
    m = s.match(/^(\d{1,2}):(\d{2})$/);
    if (m) return zoned(clock.Date, 1899, 12, 30, +m[1], +m[2], tz);   // a "time" cell: really a date in 1899
    return v;
  }
  function readCell(v) { if (v && typeof v === "object" && v.formula) return "#FORMULA:" + v.formula; return v === undefined ? "" : v; }

  class Range {
    constructor(sheet, row, col, nr, nc) { Object.assign(this, { sheet, row, col, nr, nc }); }
    getValues() {
      const out = [];
      for (let r = 0; r < this.nr; r++) { const row = []; for (let c = 0; c < this.nc; c++) row.push(readCell(this.sheet._get(this.row + r, this.col + c))); out.push(row); }
      return out;
    }
    getValue() { return this.getValues()[0][0]; }
    setValues(vals) {
      if (vals.length !== this.nr) throw new Error(`setValues: ${vals.length} rows given, range has ${this.nr}`);
      vals.forEach((row, r) => {
        if (row.length !== this.nc) throw new Error(`setValues: ${row.length} columns given, range has ${this.nc}`);
        row.forEach((v, c) => this.sheet._set(this.row + r, this.col + c, v));
      });
      return this;
    }
    setValue(v) { for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet._set(this.row + r, this.col + c, v); return this; }
    setNumberFormat(f) { for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet._formats[`${this.row + r}:${this.col + c}`] = f; return this; }
    setFontWeight() { return this; } setBackground() { return this; }
  }
  class Sheet {
    constructor(ss, name) { this._ss = ss; this._name = name; this._cells = new Map(); this._formats = {}; this._maxRows = 1000; this.calls = 0; }
    getName() { return this._name; }
    _get(r, c) { return this._cells.has(`${r}:${c}`) ? this._cells.get(`${r}:${c}`) : ""; }
    _set(r, c, v) {
      if (r < 1 || c < 1) throw new Error("bad cell " + r + "," + c);
      if (v && typeof v === "object" && !(v instanceof Date) && !v.formula) throw new Error(`Cannot store an object in a cell (${this._name} ${r},${c}): ` + JSON.stringify(v));
      if (r > this._maxRows) this._maxRows = r;
      const stored = cellFromInput(v, this._formats[`${r}:${c}`], this._ss._tz);
      if (stored === "") this._cells.delete(`${r}:${c}`); else this._cells.set(`${r}:${c}`, stored);
    }
    getLastRow() { let m = 0; for (const k of this._cells.keys()) m = Math.max(m, Number(k.split(":")[0])); return m; }
    getLastColumn() { let m = 0; for (const k of this._cells.keys()) m = Math.max(m, Number(k.split(":")[1])); return m; }
    getMaxRows() { return this._maxRows; }
    getRange(row, col, nr, nc) { this.calls++; if (typeof row === "string") throw new Error("A1 notation not supported in mock"); if (nr === 0 || nc === 0) throw new Error("The number of rows in the range must be at least 1."); return new Range(this, row, col, nr || 1, nc || 1); }
    getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    appendRow(vals) { this.calls++; const r = this.getLastRow() + 1; vals.forEach((v, i) => this._set(r, i + 1, v)); return this; }
    deleteRows(start, n) {
      const moved = new Map();
      for (const [k, v] of this._cells) { const [r, c] = k.split(":").map(Number); if (r < start) moved.set(k, v); else if (r >= start + n) moved.set(`${r - n}:${c}`, v); }
      this._cells = moved; return this;
    }
    setFrozenRows() { return this; }
    rows() { return this.getDataRange().getValues(); }
  }
  class Spreadsheet {
    constructor() { this._sheets = [new Sheet(this, "Sheet1")]; this._tz = "America/New_York"; this._id = "sheet-" + crypto.randomUUID(); }
    getId() { return this._id; }
    getSheetByName(n) { return this._sheets.find((s) => s._name === n) || null; }
    insertSheet(n) { if (this.getSheetByName(n)) throw new Error("Sheet exists: " + n); const s = new Sheet(this, n); this._sheets.push(s); return s; }
    getSheets() { return this._sheets.slice(); }
    deleteSheet(s) { this._sheets = this._sheets.filter((x) => x !== s); }
    getSpreadsheetTimeZone() { return this._tz; }
    setSpreadsheetTimeZone(tz) { this._tz = tz; }
  }
  return { Spreadsheet };
}

function makeBlob(bytes, type, name) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  const b = {
    _buf: buf, _type: type || "application/octet-stream", _name: name || "blob",
    getBytes: () => Array.from(buf).map((x) => (x > 127 ? x - 256 : x)),
    getContentType: () => b._type, setContentType: (t) => { b._type = t; return b; },
    getName: () => b._name, setName: (n) => { b._name = n; return b; },
    getDataAsString: () => buf.toString("utf8")
  };
  return b;
}

function createEnv(opts = {}) {
  const clock = makeClock(opts.start ? Date.parse(opts.start) : Date.parse("2026-12-10T04:00:00+04:00"));
  const { Spreadsheet } = makeSheets(clock);
  const ss = new Spreadsheet();
  const props = {}, cache = new Map(), mails = [], fetches = [], triggers = [], logs = [];
  let uiMode = opts.uiMode || "none";
  const prompts = [], alerts = [];
  const ui = {
    alert: (m) => { alerts.push(String(m)); },
    prompt: () => { const v = prompts.shift(); return { getSelectedButton: () => (v === null ? "CANCEL" : "OK"), getResponseText: () => v || "" }; },
    ButtonSet: { OK_CANCEL: "OK_CANCEL" }, Button: { OK: "OK", CANCEL: "CANCEL" },
    createMenu: () => { const m = { addItem: () => m, addSeparator: () => m, addToUi: () => m }; return m; }
  };
  const bytes = (b) => Buffer.from(Array.isArray(b) ? b.map((x) => (x + 256) % 256) : b);
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    Logger: { log: (m) => logs.push(String(m)) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => (env.webContext ? null : ss),
      openById: (id) => { if (id !== ss._id) throw new Error("not found"); return ss; },
      getUi: () => { if (uiMode === "none") throw new Error("Cannot call SpreadsheetApp.getUi() from this context."); return ui; }
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null),
      setProperty: (k, v) => { if (String(v).length > 9000) throw new Error("Argument too large: value"); props[k] = String(v); },
      deleteProperty: (k) => { delete props[k]; }
    }) },
    CacheService: { getScriptCache: () => ({
      get: (k) => { if (String(k).length > 250) throw new Error("key too long"); const e = cache.get(k); if (!e || e.exp < clock.get()) return null; return e.v; },
      put: (k, v, s) => { if (String(k).length > 250) throw new Error("key too long"); if (String(v).length > 100000) throw new Error("Argument too large: value"); if (s > 21600) throw new Error("expirationInSeconds must be at most 21600 (6 hours)"); cache.set(k, { v: String(v), exp: clock.get() + (s || 600) * 1000 }); },
      remove: (k) => cache.delete(k)
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    UrlFetchApp: {
      fetch: (url, o) => {
        o = o || {};
        let body = null;
        if (o.payload != null) { if (typeof o.payload === "string") { try { body = JSON.parse(o.payload); } catch (e) { body = o.payload; } } else body = o.payload; }
        fetches.push({ url, opts: o, body, at: clock.get() });
        if (!env.fetchHandler) throw new Error("No fetch handler in test");
        const r = env.fetchHandler(url, o, body) || { code: 404, body: { error: { message: "no route " + url } } };
        const text = Buffer.isBuffer(r.body) ? r.body.toString("latin1") : typeof r.body === "string" ? r.body : JSON.stringify(r.body);
        return { getResponseCode: () => r.code, getContentText: () => text, getBlob: () => makeBlob(Buffer.isBuffer(r.body) ? r.body : Buffer.from(text), r.type) };
      }
    },
    ContentService: { MimeType: { JSON: "JSON" }, createTextOutput: (s) => { const o = { content: s, mime: null, setMimeType(m) { o.mime = m; return o; }, getContent: () => s }; return o; } },
    MailApp: { sendEmail: (o) => { mails.push(o); }, getRemainingDailyQuota: () => 100 - mails.length },
    Utilities: {
      formatDate,
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: "sha256" }, Charset: { UTF_8: "utf8" },
      computeDigest: (alg, str) => Array.from(crypto.createHash(alg).update(String(str), "utf8").digest()).map((b) => (b > 127 ? b - 256 : b)),
      computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac("sha256", String(key)).update(String(value), "utf8").digest()).map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (b) => bytes(b).toString("base64"),
      base64EncodeWebSafe: (b) => bytes(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"),
      newBlob: (data, type, name) => makeBlob(Buffer.from(data || ""), type, name),
      sleep: () => {}
    },
    ScriptApp: {
      getService: () => ({ getUrl: () => opts.webAppUrl || null }),
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
      newTrigger: (fn) => { const b = { timeBased: () => b, everyMinutes: (n) => { b.n = n; return b; }, create: () => { const t = { getHandlerFunction: () => fn, every: b.n }; triggers.push(t); return t; } }; return b; }
    },
    Date: clock.Date, Math, JSON, Intl
  };
  const env = {
    ss, props, cache, mails, fetches, triggers, logs, alerts, prompts, ctx, clock, fetchHandler: null, webContext: false,
    setUiMode: (m) => { uiMode = m; },
    sheet: (n) => ss.getSheetByName(n),
    table: (n) => {
      const v = ss.getSheetByName(n).rows(), head = v[0];
      return v.slice(1).filter((r) => r.some((x) => x !== "" && x !== false)).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
    },
    get: (params) => JSON.parse(ctx.doGet({ parameter: params || {} }).getContent()),
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body), type: "text/plain" } }).getContent())
  };
  vm.createContext(ctx);
  const code = fs.readFileSync(path.join(__dirname, "..", "backend", "Code.gs"), "utf8");
  vm.runInContext(code, ctx, { filename: "Code.gs" });
  return env;
}

module.exports = { createEnv, makeBlob, formatDate };
