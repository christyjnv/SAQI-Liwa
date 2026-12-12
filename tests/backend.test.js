/*
 * Saqi backend tests: the real backend/Code.gs runs against fake Google services, a fake WhatsApp
 * that enforces WhatsApp's rules, fake weather and a fake clock.     Run: npm test
 */
"use strict";
const test = require("node:test");
const assert = require("assert");
const { World } = require("./world");

const BLUE = { colour: "blue", zone_name: "North", palms: 120, shade: 0.3, row_m: 8, palm_m: 8, drippers: 4, dripper_lph: 8, usual_min: 480, start_time: "05:30" };
const RED = { colour: "red", zone_name: "South", palms: 80, shade: 0.5, row_m: 8, palm_m: 8, drippers: 2, dripper_lph: 60, usual_min: 90, start_time: "" };
const OWNER = "971501234567", RAJU = "923001234567", AMIT = "919812345678", RAHIM = "8801712345678";

/* after every test file run: no message ever broke WhatsApp's rules, and the backend never logged an internal error */
test.after(() => {
  assert.deepStrictEqual(World.all.flatMap((w) => w.invalid), [], "invalid WhatsApp payloads");
  assert.deepStrictEqual(World.all.flatMap((w) => w.rows("Log").filter((l) => l.kind === "err").map((l) => l.detail)), [], "internal errors in the Log sheet");
});

/* a farm with an owner (Arabic) and one worker (Urdu, text) — the common starting point */
function farmWithPeople(opts = {}) {
  const w = new World(opts.world || {});
  if (opts.ramp === false) w.setSetting("RAMP", "0");
  if (opts.before) opts.before(w);
  const res = w.createFarm(opts.farm || {}, opts.zones || [BLUE]);
  const owner = w.person(OWNER, "Hamad"), raju = w.person(RAJU, "Raju");
  owner.send(`OWNER ${res.code} ${res.pin}`);
  raju.send(`JOIN ${res.code}`);
  raju.pick("lang:" + (opts.lang || "ur"));
  raju.tap("mode:" + (opts.mode || "text"));
  return { w, res, owner, raju, T: (L, k, v) => w.ctx.sqT_(L, k, v) };
}

test("water model reproduces the published numbers", () => {
  const w = new World(), c = w.ctx;
  // mature, well-pruned palm (a third of the ground shaded), 8 x 8 m, water 5 dS/m, hot June day (ETo 10 mm)
  let p = c.sqPlan_({ et0: 10, ec: 5, li: 0.3, area: 64, lpm: 0.5 });
  assert.strictEqual(p.etcL, 182.4);                       // 0.95 x 0.3 x 10 x 64
  assert.strictEqual(p.factor, 1.5);                       // 1.5 x ETc, as Al-Muaini et al. recommend
  assert.strictEqual(p.needL, 273.6);                      // ≈ the 275 L farmers already give in summer…
  p = c.sqPlan_({ et0: 3.6, ec: 5, li: 0.3, area: 64, lpm: 0.5 });
  assert.strictEqual(p.needL, 98.5);                       // …but in December a palm needs about 100 L, not 275
  // the ICBA trees: LI 0.26 at 64 m2 in June (ETo ~10) -> ~158 L/day, close to the ~190 L measured by sap flow
  assert.ok(Math.abs(c.sqEtcL_(10, 0.26, 64) - 158) < 1);
  // very salty water (20 dS/m) needs more washing: FAO-29 drip leaching 20 / (2 x 32)
  assert.strictEqual(c.sqPlan_({ et0: 5, ec: 20, li: 0.3, area: 64 }).factor, 1.563);
  // a real rain day: no watering
  p = c.sqPlan_({ et0: 2, rain: 12, ec: 5, li: 0.3, area: 64, lpm: 0.5 });
  assert.ok(p.skip && p.minutes === 0 && p.notes.includes("rain_skip"));
  // a drizzle (1 mm) evaporates: no credit
  assert.strictEqual(c.sqPlan_({ et0: 5, rain: 1, li: 0.3, area: 64 }).rainL, 0);
  // yesterday was missed (planned 100 L, got 0): half is carried, but at most 25 %
  p = c.sqPlan_({ et0: 5, ec: 5, li: 0.3, area: 64, lpm: 1, yPlanL: 100, yActualL: 0 });
  assert.strictEqual(p.carryL, 34.2); assert.ok(p.notes.includes("carry_more"));
  // step-down: week 1 never more than 25 % below what the farm usually gives
  p = c.sqPlan_({ et0: 3.6, ec: 5, li: 0.3, area: 64, lpm: 0.5, usualL: 256, rampDay: 2 });
  assert.strictEqual(p.planL, 192); assert.strictEqual(p.minutes, 384); assert.ok(p.notes.includes("ramp"));
  assert.strictEqual(c.sqPlan_({ et0: 3.6, ec: 5, li: 0.3, area: 64, lpm: 0.5, usualL: 256, rampDay: 20 }).planL, 98.5);
  // water test: a 1.5 L bottle under one dripper filled in 11 min 15 s -> 8 L per hour
  assert.strictEqual(c.sqTestLph_(1.5, 675), 8);
  // nonsense inputs never produce nonsense plans
  p = c.sqPlan_({ et0: "x", ec: -3, li: 7, area: 0, lpm: 0 });
  assert.strictEqual(p.minutes, null); assert.ok(p.notes.includes("no_flow")); assert.ok(p.li <= 0.95 && p.area >= 4);
});

test("parser understands commands typed in five languages and scripts", () => {
  const c = new World().ctx, cmd = (s) => c.sqIntent_(s).cmd;
  [["START", "start"], ["شروع", "start"], ["शुरू", "start"], ["শুরু", "start"], ["ابدأ", "start"],
    ["stop", "stop"], ["بند", "stop"], ["बंद", "stop"], ["বন্ধ", "stop"], ["خلاص", "stop"], ["سكرت", "stop"],
    ["مینو", "menu"], ["मेनू", "menu"], ["مسئلہ", "problem"], ["समस्या", "problem"], ["ہاں", "yes"], ["না", "no"],
    ["٤٥", "number"], ["४५ मिनट", "number"], ["LEAVE", "leave"], ["on time", ""], ["hello there friend", ""]].forEach(([s, want]) => assert.strictEqual(cmd(s), want, s));
  assert.deepStrictEqual([c.sqIntent_("join k7m2q ur").code, c.sqIntent_("join k7m2q ur").lang], ["K7M2Q", "ur"]);
  assert.strictEqual(c.sqIntent_("۴۵").num, 45);
  assert.strictEqual(c.sqPhone_("050 123 4567"), "971501234567");
  assert.strictEqual(c.sqPhone_("+971 (0)50-123-4567"), "971501234567");
  assert.strictEqual(c.sqPhone_("00923001234567"), "923001234567");
  assert.strictEqual(c.sqPhone_("12"), "");
});

test("every message in every language fills all its blanks", () => {
  const c = new World().ctx, vars = { farm: "F", dot: "🔵", zone: "Z", palms: 1, min: 2, lp: 3, why: "w", mm: 4, time: "5:00", due: "6:00", over: 7, litres: 8, saved: 9, extra: 10,
    name: "N", s: 11, lph: 12, lpm: 13, cont: "c", text: "t", what: "x", code: "C", t: 30, w: 40, lang: "L", late: 5, worker: "W", where: "", date: "d", done: 1, total: 2, used: 3, usual: 4, pct: 5, problems: 0, tmax: 30, et0: 5, link: "l", lat: 1, lon: 2 };
  c.SQ_LANGS.forEach((L) => Object.keys(c.SQ_T.en).forEach((k) => {
    const s = c.sqT_(L, k, vars);
    assert.ok(!/\{\w+\}/.test(s), `${L}.${k} leaves a blank: ${s}`);
    assert.ok(s.trim().length > 0, `${L}.${k} is empty`);
  }));
  assert.deepStrictEqual(require("../tools/build.js").checkCatalog(c), []);
});

test("setup builds every sheet, secret and default setting", () => {
  const w = new World();
  ["Farms", "Zones", "Contacts", "Runs", "Problems", "Tests", "Weather", "Log", "Feedback", "Settings"].forEach((n) => assert.ok(w.env.sheet(n), n));
  assert.ok(!w.env.sheet("Sheet1"), "empty Sheet1 removed");
  assert.match(w.env.props.RELAY_SECRET, /^[A-Z2-9]{32}$/);
  assert.strictEqual(w.env.ss.getSpreadsheetTimeZone(), "Asia/Dubai");
  assert.ok(w.rows("Settings").some((r) => r.key === "SAFETY" && Number(r.value) === 0.25));
  w.ctx.setup();                                              // running it twice is safe
  assert.strictEqual(w.rows("Settings").filter((r) => r.key === "SAFETY").length, 1);
  assert.deepStrictEqual(w.env.get({ action: "ping" }).ok, true);
});

test("tester feedback is saved as plain text, checked, and works on an older sheet", () => {
  const w = new World();
  w.createFarm();
  const bad = (body, re) => { const r = w.api("feedback", body); assert.ok(!r.ok && re.test(r.error), JSON.stringify(r)); };
  bad({ name: "A", relation: "I own a farm" }, /name/);
  bad({ name: "Mariam", relation: "" }, /connected to watering/);
  const ok = w.api("feedback", { name: "  Mariam ", role: "owner", relation: "=HYPERLINK(\"x\") I manage 200 palms in Liwa", tried: ["setup", "worker", "hack"], ease: 4, would_use: "yes",
    good: "Clear minutes", change: "Bigger buttons", publish_ok: true, lang: "ar", farm: w.farm.code });
  assert.ok(ok.ok && /^F\d{12}[A-Z2-9]{2}$/.test(ok.id), JSON.stringify(ok));
  const row = w.rows("Feedback")[0];
  assert.strictEqual(row.name, "Mariam");
  assert.strictEqual(row.tried, "setup, worker", "unknown choices are dropped");
  assert.strictEqual(String(row.ease), "4");
  assert.strictEqual(row.publish_ok, "yes");
  assert.strictEqual(row.farm_code, w.farm.code);
  const raw = w.env.sheet("Feedback").getRange(2, 5, 1, 1).getValues()[0][0];
  assert.strictEqual(raw, '=HYPERLINK("x") I manage 200 palms in Liwa', "kept as plain text, never run as a formula");
  assert.deepStrictEqual(w.api("feedback", { name: "Bot", relation: "spam", hp: "x" }), { ok: true, id: "F-ok" });
  assert.strictEqual(w.rows("Feedback").length, 1, "the honeypot drops bots silently");
  w.env.ss.deleteSheet(w.env.sheet("Feedback"));               // a Sheet set up before this feature existed
  assert.ok(w.api("feedback", { name: "Ravi", role: "worker", relation: "I water 3 valves every morning" }).ok);
  assert.strictEqual(w.rows("Feedback")[0].name, "Ravi");
});

test("web app creates a farm, and explains every bad input", () => {
  const w = new World();
  const bad = (farm, zones, re) => { const r = w.api("createFarm", { farm, zones }); assert.ok(!r.ok && re.test(r.error), r.error); };
  const good = { farm_name: "Liwa Palms", owner_phone: "050 123 4567" };
  bad({ farm_name: "", owner_phone: "0501234567" }, [BLUE], /farm name/);
  bad({ farm_name: "Liwa", owner_phone: "123" }, [BLUE], /WhatsApp number/);
  bad(good, [], /at least one valve/);
  bad(good, Array(13).fill(BLUE), /up to 12/);
  bad(good, [Object.assign({}, BLUE, { palms: 0 })], /Valve 1: the number of palms/);
  bad(good, [Object.assign({}, BLUE, { start_time: "" })], /Valve 1 needs a start time/);
  bad(good, [Object.assign({}, BLUE, { dripper_lph: "" })], /litres per hour/);
  bad(Object.assign({ owner_email: "not-an-email" }, good), [BLUE], /e-mail/);
  const res = w.createFarm({ farm_name: "=IMPORTXML(\"x\")" }, [BLUE, RED]);
  assert.match(res.code, /^[A-Z2-9]{5}$/); assert.match(res.pin, /^\d{6}$/);
  assert.strictEqual(res.links.join, "https://wa.me/15550001111?text=JOIN%20" + res.code);
  assert.strictEqual(res.links.owner, "https://wa.me/15550001111?text=OWNER%20" + res.code + "%20" + res.pin);
  const f = w.rows("Farms")[0];
  assert.strictEqual(f.owner_phone, "971501234567");             // kept as text with the country code
  assert.strictEqual(f.farm_name, "=IMPORTXML(\"x\")");          // stored as text, never run as a formula
  assert.notStrictEqual(f.pin_hash, res.pin);                     // only a hash of the PIN is stored
  assert.deepStrictEqual(w.rows("Zones").map((z) => z.zone_id), ["Z1", "Z2"]);
  assert.deepStrictEqual(w.rows("Runs").map((r) => r.status), ["planned", "planned"]);
  assert.ok(w.rows("Weather").length === 1 && Number(w.rows("Weather")[0].et0) === 5);
});

test("owner and worker join on WhatsApp; the owner hears about it in Arabic", () => {
  const { w, res, owner, raju, T } = farmWithPeople();
  assert.ok(owner.texts()[0].includes(T("ar", "o_welcome", { farm: "Al Nakheel Farm", time: "7:00 م" }).split("\n")[0]));
  const langList = raju.inbox()[0];
  assert.strictEqual(langList.interactive.type, "list");
  assert.deepStrictEqual(langList.interactive.action.sections[0].rows.map((r) => r.id), ["lang:en", "lang:ar", "lang:ur", "lang:hi", "lang:bn"]);
  assert.ok(raju.texts().some((t) => t.startsWith(T("ur", "welcome", { farm: "Al Nakheel Farm" }).slice(0, 30))));
  assert.ok(owner.texts().some((t) => t.includes("Raju") && t.includes("اردو")));
  const c = w.contact(RAJU);
  assert.strictEqual(c.lang, "ur"); assert.strictEqual(c.mode, "text"); assert.strictEqual(c.role, "worker");
  const stranger = w.person("971559999999", "X");
  stranger.send("hello");
  assert.ok(stranger.last().text.body.includes("JOIN"));
  stranger.send("hello again");
  assert.strictEqual(stranger.inbox().length, 1, "the hint is sent once, not on every message");
  const intruder = w.person("971558888888", "Y");
  intruder.send(`OWNER ${res.code} 000000`);
  assert.ok(intruder.last().text.body.startsWith("❌"));
  assert.ok(!w.contact("971558888888"), "a wrong PIN creates nobody");
  w.person("971557777777", "Z").send("JOIN NOPE9");
  assert.ok(w.sent[w.sent.length - 1].text.body.includes("NOPE9"));
});

test("a whole day: plan at 05:30, START, close reminder, STOP, savings, evening report", () => {
  const { w, res, owner, raju, T } = farmWithPeople({ ramp: false });
  const r0 = w.run();
  assert.strictEqual(Number(r0.plan_l_palm), 136.8);           // 0.95 x 0.3 x 5 mm x 64 m2 x 1.5
  assert.strictEqual(Number(r0.plan_min), 257);                // 136.8 L ÷ (4 drippers x 8 L/h ÷ 60)
  w.advanceTo("2026-12-10 05:29");
  assert.ok(!raju.texts().some((t) => t.includes("257")), "nothing before 05:30");
  w.advance(1);
  const plan = raju.last();
  assert.strictEqual(plan.interactive.type, "button");
  assert.ok(plan.interactive.body.text.includes("*257 منٹ*") && plan.interactive.body.text.includes("137 لیٹر"), plan.interactive.body.text);
  assert.deepStrictEqual(plan.interactive.action.buttons.map((b) => b.reply.title), [T("ur", "b_start"), T("ur", "b_later"), T("ur", "b_cant")]);
  w.advance(2);
  raju.tap(raju.button(/^st:/));
  let r = w.run();
  assert.strictEqual(r.status, "running");
  assert.ok(raju.last().interactive.body.text.includes("صبح 9:49"), raju.last().interactive.body.text);
  w.advance(256);
  assert.strictEqual(w.run().status, "running");
  w.advance(1);
  assert.strictEqual(w.run().status, "closing");
  assert.ok(raju.last().interactive.body.text.startsWith("⏰"));
  w.advance(1);
  raju.tap(raju.button(/^sp:/));
  r = w.run();
  assert.strictEqual(r.status, "done"); assert.strictEqual(Number(r.actual_min), 258);
  assert.strictEqual(Number(r.actual_l), 16512); assert.strictEqual(Number(r.usual_l), 30720);
  const done = raju.last().text.body;
  assert.ok(done.includes("16,512") && done.includes("14,208"), done);
  assert.ok(raju.inbox().every((m) => m.delivered), "every message went through WhatsApp's rules");
  w.advanceTo("2026-12-10 19:00");
  const report = owner.texts().find((t) => t.startsWith("📊"));
  assert.ok(report && report.includes("14,208") && report.includes("46%") && report.includes("1 من 1"), report);
  const dash = w.api("dashboard", { token: res.token });
  assert.ok(dash.ok); assert.strictEqual(dash.totals.saved, 14208); assert.strictEqual(dash.totals.pct, 46);
  assert.strictEqual(dash.runs[0].status, "done"); assert.strictEqual(dash.contacts.length, 2);
  w.advanceTo("2026-12-11 00:06");
  const r2 = w.run("Z1", "2026-12-11");
  assert.ok(r2 && r2.status === "planned", "tomorrow is planned after midnight");
  assert.ok(w.rows("Log").some((l) => l.dir === "in") && w.rows("Log").some((l) => l.dir === "out"));
});

test("valve left open: nudges, owner alert, and an honest 'did you close it on time?'", () => {
  const { w, owner, raju } = farmWithPeople({ ramp: false });
  w.advanceTo("2026-12-10 05:30");
  raju.tap(raju.button(/^st:/));
  w.advance(257);                                              // due at 09:47
  w.advance(16);
  const nudges = raju.texts().filter((t) => t.startsWith("❗"));
  assert.strictEqual(nudges.length, 3);
  assert.ok(nudges[0].includes("5 منٹ"));
  const alert = owner.texts().find((t) => t.startsWith("⚠️"));
  assert.ok(alert && alert.includes("15") && alert.includes("Raju"), alert);
  w.advance(20);
  assert.strictEqual(raju.texts().filter((t) => t.startsWith("❗")).length, 3, "never more than 3 nudges");
  raju.send("بند");                                              // typed in Urdu
  assert.strictEqual(w.run().status, "done");
  assert.strictEqual(Number(w.run().actual_min), 293);
  assert.ok(raju.last().interactive.body.text.includes("9:47"));  // "did you close it on time (9:47)?"
  raju.tap(raju.button(/^ot:/));
  const r = w.run();
  assert.strictEqual(Number(r.actual_min), 257); assert.strictEqual(r.source, "confirmed");
});

test("nobody starts: reminder, owner alert, 'did you water?', and minutes reported afterwards", () => {
  const { w, owner, raju } = farmWithPeople({ ramp: false });
  w.advanceTo("2026-12-10 05:30");
  w.advance(20);
  assert.ok(raju.last().interactive.body.text.startsWith("⏰"));
  w.advance(25);
  assert.ok(owner.texts().some((t) => t.startsWith("⚠️") && t.includes("45")));
  w.advance(15);
  assert.ok(raju.last().interactive.body.text.startsWith("❓"));
  raju.tap(raju.button(/^my:/));
  assert.strictEqual(raju.last().interactive.type, "list");
  raju.pick(raju.button(/:other$/));
  raju.send("٤٥");                                                // Arabic-Indic digits
  const r = w.run();
  assert.strictEqual(r.status, "reported"); assert.strictEqual(Number(r.actual_min), 45);
  // a second farm day where nobody answers at all ends as "missed"
  const x = farmWithPeople({ ramp: false });
  x.w.advanceTo("2026-12-10 08:31");
  assert.strictEqual(x.w.run().status, "missed");
});

test("15 minutes later, and 'can't today' with a reason that reaches the owner", () => {
  const { w, owner, raju } = farmWithPeople({ ramp: false });
  w.advanceTo("2026-12-10 05:30");
  raju.tap(raju.button(/^sn:/));
  assert.ok(raju.last().text.body.includes("5:45"));
  assert.strictEqual(w.run().status, "planned");
  w.advance(15);
  assert.ok(raju.last().interactive.body.text.startsWith("💧"), "plan sent again");
  raju.tap(raju.button(/^cn:/));
  raju.pick(raju.button(/^cr:.*:pump$/));
  assert.strictEqual(w.run().status, "skipped");
  assert.ok(owner.texts().some((t) => t.includes("المضخة لا تعمل")), "owner told in Arabic");
  const p = w.rows("Problems");
  assert.strictEqual(p.length, 1); assert.strictEqual(p[0].kind, "pump");
  assert.strictEqual(owner.texts().filter((t) => t.includes("🛠")).length, 0, "no second alert for the same thing");
});

test("rain day: Saqi says no watering, and it counts as water saved", () => {
  const { w, res, raju } = farmWithPeople({ ramp: false, before: (x) => { x.weather["2026-12-10"] = { et0: 2.0, rain: 12, tmax: 22 }; } });
  assert.ok(w.run().flags.includes("skipday"));
  w.advanceTo("2026-12-10 05:30");
  assert.ok(raju.last().interactive.body.text.startsWith("🌧") && raju.last().interactive.body.text.includes("12"));
  assert.strictEqual(w.run().status, "rain");
  raju.send("شروع");
  assert.strictEqual(w.run().status, "rain", "START on a rain day does not start watering");
  assert.strictEqual(w.api("dashboard", { token: res.token }).totals.saved, 30720);
});

test("weather service down: Saqi uses the monthly average and says so", () => {
  const { w, raju, T } = farmWithPeople({ ramp: false, before: (x) => { x.weatherDown = true; } });
  const r = w.run();
  assert.strictEqual(r.weather_src, "climate"); assert.strictEqual(Number(r.et0), 3.6);
  w.advanceTo("2026-12-10 05:30");
  assert.ok(raju.last().interactive.body.text.includes(T("ur", "w_off")));
});

test("24-hour rule: silent worker gets the approved wake-up template, then the plan", () => {
  const { w, owner, raju } = farmWithPeople({ ramp: false });
  w.env.props.WAKE_TEMPLATE = "saqi_wake";
  w.advanceTo("2026-12-11 05:30");                                 // raju has said nothing for 25 hours
  const notDelivered = raju.inbox().filter((m) => !m.delivered);
  assert.strictEqual(notDelivered.length, 0, "Saqi never sends a message WhatsApp would reject");
  assert.strictEqual(raju.last().type, "template");
  assert.strictEqual(raju.last().template.language.code, "ur");
  raju.tapTemplate("Show plan");
  assert.ok(raju.last().interactive.body.text.startsWith("💧"), "the real plan arrives once the window is open");
  assert.ok(raju.last().delivered);
  // without a template the owner is told instead (once)
  const x = farmWithPeople({ ramp: false });
  x.w.advanceTo("2026-12-11 07:00");
  assert.strictEqual(x.owner.texts().filter((t) => t.startsWith("📵")).length + x.w.env.mails.filter((m) => m.body.startsWith("📵")).length, 1);
});

test("a message WhatsApp rejects later (status 131047) is handled, not lost", () => {
  const { w, raju } = farmWithPeople({ ramp: false });
  w.env.props.WAKE_TEMPLATE = "saqi_wake";
  w.lastIn[RAJU] = w.now() - 30 * 3600000;                         // WhatsApp's own clock says the window is closed
  w.advanceTo("2026-12-10 05:30");                                 // Saqi still thinks it is open, sends, gets "failed"
  assert.strictEqual(w.contact(RAJU).window, "closed");
  assert.strictEqual(raju.last().type, "template");
});

test("duplicates, old buttons and other farms' buttons are all safe", () => {
  const { w, raju } = farmWithPeople({ ramp: false });
  w.advanceTo("2026-12-10 05:30");
  const st = raju.button(/^st:/);
  raju.tap(st, { id: "wamid.SAME" });
  const before = raju.inbox().length;
  raju.tap(st, { id: "wamid.SAME" });                              // Meta retries the same webhook
  assert.strictEqual(raju.inbox().length, before);
  raju.tap(st);                                                    // pressing START twice
  assert.ok(raju.last().interactive.body.text.startsWith("ℹ️"));
  const other = w.createFarm({ farm_name: "Other farm", owner_phone: "0509999999" }, [BLUE]);
  const otherRun = "R" + w.today().replace(/-/g, "").slice(2) + "-" + other.code + "-Z1";
  raju.tap("sp:" + otherRun);
  assert.strictEqual(w.rows("Runs").find((r) => r.run_id === otherRun).status, "planned", "cannot touch another farm");
  w.advanceTo("2026-12-11 06:00");
  raju.tap(st);                                                    // yesterday's button
  assert.ok(raju.texts().some((t) => t.startsWith("ℹ️") && t.includes("پچھلے دن")));
});

test("problems with a photo reach the owner; Hindi and Bengali workers work too", () => {
  const { w, res, owner, raju } = farmWithPeople({ ramp: false });
  w.media.IMG1 = { mime: "image/jpeg", bytes: Buffer.from([255, 216, 255, 0, 1, 2]) };
  raju.send("مسئلہ");
  raju.pick("pb:leak");
  assert.ok(owner.texts().some((t) => t.startsWith("🛠") && t.includes("تسريب")));
  raju.photo("IMG1", "near the gate");
  const img = owner.inbox().find((m) => m.type === "image");
  assert.ok(img && img.image.id.startsWith("UP") && img.image.caption.includes("Raju"));
  assert.ok(w.uploads.length === 1 && w.uploads[0].messaging_product === "whatsapp");
  assert.strictEqual(w.rows("Problems")[0].media, "image");
  const amit = w.person(AMIT, "Amit"), rahim = w.person(RAHIM, "Rahim");
  amit.send(`JOIN ${res.code} hi`);
  rahim.send(`JOIN ${res.code} bn`);
  assert.ok(amit.texts().some((t) => t.includes("जुड़ गए")) && rahim.texts().some((t) => t.includes("যোগ দিয়েছেন")));
  w.advanceTo("2026-12-10 05:30");
  assert.ok(amit.last().interactive.body.text.includes("मिनट") && rahim.last().interactive.body.text.includes("মিনিট"));
  amit.send("शुरू");
  assert.strictEqual(w.run().status, "running");
  rahim.send("বন্ধ");
  assert.strictEqual(w.run().status, "done");
});

test("water test on WhatsApp measures the dripper and updates today's minutes", () => {
  const { w, raju } = farmWithPeople({ ramp: false });
  raju.send("menu");
  raju.pick("m:test");
  raju.tap("tc:k15");
  raju.tap("tg");
  w.env.clock.add(449000); raju.tap("tf");                         // 449 seconds later
  assert.ok(raju.last().text.body.includes("12"), raju.last().text.body);   // 1.5 L in 449 s ≈ 12 L/h
  const z = w.rows("Zones")[0];
  assert.strictEqual(Number(z.dripper_lph), 12.03); assert.strictEqual(z.flow_source, "test");
  assert.strictEqual(Number(w.run().plan_min), Math.round(136.8 / (4 * 12.03 / 60)));
  raju.send("test"); raju.tap("tc:k05"); raju.tap("tg"); w.env.clock.add(5000); raju.tap("tf");
  assert.ok(raju.texts().some((t) => t.startsWith("⚡")), "5 seconds is too fast to be trusted");
  assert.strictEqual(w.rows("Tests").length, 1);
});

test("valves can follow each other: the second starts when the first is finished", () => {
  const { w, raju } = farmWithPeople({ ramp: false, zones: [BLUE, RED] });
  w.advanceTo("2026-12-10 05:30");
  raju.tap(raju.button(/^st:.*Z1$/));
  w.advance(100);
  assert.strictEqual(w.run("Z2").status, "planned");
  raju.tap(raju.button(/^sp:.*Z1$/));
  w.advance(1);
  assert.strictEqual(w.run("Z2").status, "sent");
  assert.ok(raju.last().interactive.body.text.includes("🔴"));
});

test("voice mode sends a recorded voice note with big buttons", () => {
  const { w, raju } = farmWithPeople({ ramp: false, mode: "voice", before: (x) => { x.manifest = { clips: { ur: ["open", "close", "done", "welcome"] } }; } });
  w.advanceTo("2026-12-10 05:30");
  const inbox = raju.inbox(), n = inbox.length;
  assert.strictEqual(inbox[n - 2].type, "audio");
  assert.deepStrictEqual(inbox[n - 2].audio, { link: "https://team.github.io/saqi/voice/ur/open.ogg", voice: true });
  assert.ok(inbox[n - 1].interactive.body.text.startsWith("💧 🔵"));
  w.contact(RAJU);
  raju.tap("m:help");                                               // no "help" clip recorded: text only, no error
  assert.strictEqual(raju.last().type, "interactive");
});

test("optional AI understands a voice note in Urdu, and always asks before acting", () => {
  const { w, owner, raju } = farmWithPeople({ ramp: false });
  w.env.props.GEMINI_API_KEY = "AIza-test";
  w.media.AUD1 = { mime: "audio/ogg", bytes: Buffer.from("OggS fake voice") };
  w.gemini = () => ({ intent: "problem", problem: "leak", run: "", minutes: null, transcript: "گیٹ کے پاس پائپ ٹوٹ گیا ہے", english: "The pipe near the gate is broken", reply: "" });
  raju.voice("AUD1");
  assert.strictEqual(w.geminiCalls[0].key, "AIza-test");
  assert.ok(w.geminiCalls[0].body.contents[0].parts[0].inlineData.mimeType === "audio/ogg");
  assert.strictEqual(w.rows("Problems")[0].kind, "leak");
  assert.ok(owner.texts().some((t) => t.includes("The pipe near the gate is broken")));
  assert.ok(owner.inbox().some((m) => m.type === "audio" && m.audio.voice === true));
  w.advanceTo("2026-12-10 05:30");
  raju.tap(raju.button(/^st:/));
  w.gemini = () => ({ intent: "stop", run: "", transcript: "والو بند کر دیا", english: "I closed the valve" });
  w.media.AUD2 = { mime: "audio/ogg", bytes: Buffer.from("OggS 2") };
  raju.voice("AUD2");
  assert.strictEqual(w.run().status, "running", "AI never acts alone");
  raju.tap("cf:y");
  assert.strictEqual(w.run().status, "done");
  w.gemini = () => "not json at all";
  raju.send("blah blah");
  assert.ok(raju.last().interactive.body.text.startsWith("🤔"), "bad AI answers fall back to the menu");
});

test("security: relay secret, tokens, PIN tries, worker links", () => {
  const { w, res } = farmWithPeople();
  const n = w.rows("Contacts").length;
  const bad = w.relay({ entry: [{ changes: [{ field: "messages", value: { messages: [{ from: "971500000000", id: "x1", timestamp: "1", type: "text", text: { body: "JOIN " + res.code } }] } }] }] }, "wrong");
  assert.deepStrictEqual(bad, { ok: false, error: "forbidden" });
  assert.strictEqual(w.rows("Contacts").length, n);
  assert.match(w.api("dashboard", { token: res.token.slice(0, -2) + "xx" }).error, /log in/);
  assert.match(w.api("dashboard", { token: "" }).error, /log in/);
  for (let i = 0; i < 8; i++) assert.match(w.api("login", { code: res.code, pin: "000000" }).error, /not right/);
  assert.match(w.api("login", { code: res.code, pin: res.pin }).error, /Too many tries/);
  w.env.clock.add(16 * 60000);
  assert.ok(w.api("login", { code: res.code, pin: res.pin }).ok);
  assert.match(w.api("worker", { code: res.code, w: "nope-nope-nope" }).error, /not valid/);
  const reset = w.api("resetPin", { token: res.token });
  assert.ok(reset.ok);
  assert.match(w.api("dashboard", { token: res.token }).error, /log in/, "old sessions end when the PIN changes");
  assert.ok(w.api("dashboard", { token: reset.token }).ok);
  assert.match(w.env.post("{not json").error, /Bad request/);
  assert.match(w.api("nope").error, /Unknown action/);
});

test("owner controls on WhatsApp: today, pause, resume, invite, location", () => {
  const { w, res, owner, raju } = farmWithPeople({ ramp: false });
  owner.send("القائمة");
  assert.strictEqual(owner.last().interactive.type, "list");
  owner.pick("o:pause");
  assert.strictEqual(w.run().status, "skipped");
  w.advanceTo("2026-12-10 05:31");
  assert.ok(!raju.texts().some((t) => t.startsWith("💧")), "paused: no plan sent");
  owner.pick("o:resume");
  assert.strictEqual(w.run().status, "planned");
  w.advance(1);
  assert.ok(raju.last().interactive.body.text.startsWith("💧"));
  owner.pick("o:invite");
  assert.ok(owner.last().text.body.includes("https://wa.me/15550001111?text=JOIN%20" + res.code));
  owner.location(23.05, 53.71);
  assert.strictEqual(Number(w.rows("Farms")[0].lat), 23.05);
  owner.pick("m:today");
  assert.ok(owner.last().interactive.body.text.includes("📨 🔵"));
  raju.send("LEAVE");
  assert.strictEqual(w.contact(RAJU).active, "no");
  raju.send(`JOIN ${res.code}`);
  assert.strictEqual(w.contact(RAJU).active, "yes");
});

test("web worker page and owner dashboard work without WhatsApp", () => {
  const w = new World({ wa: false });
  w.setSetting("RAMP", "0");
  const res = w.createFarm({}, [BLUE, RED]);
  const ww = w.api("addWebWorker", { token: res.token, name: "Saleem", lang: "ur" });
  assert.ok(ww.ok);
  let view = w.api("worker", { code: res.code, w: ww.token });
  assert.strictEqual(view.me.lang, "ur"); assert.strictEqual(view.runs.length, 2);
  w.advanceTo("2026-12-10 05:30");
  const id = view.runs[0].run_id;
  assert.ok(w.api("workerAction", { code: res.code, w: ww.token, run: id, act: "start" }).ok);
  w.advance(30);
  const stop = w.api("workerAction", { code: res.code, w: ww.token, run: id, act: "stop" });
  assert.strictEqual(stop.run.status, "done"); assert.strictEqual(stop.run.actual_min, 30);
  assert.ok(w.api("workerProblem", { code: res.code, w: ww.token, kind: "block", zone: "Z1" }).ok);
  assert.ok(w.env.mails.some((m) => m.to === "owner@example.com" && m.body.includes("Saleem")), "owner e-mailed when not on WhatsApp");
  const t = w.api("waterTest", { code: res.code, w: ww.token, zone: "Z2", litres: 10, seconds: 600 });
  assert.strictEqual(t.lph, 60);
  const dash = w.api("dashboard", { token: res.token });
  assert.strictEqual(dash.problems[0].kind, "block"); assert.strictEqual(dash.tests[0].dripper_lph, 60);
  const save = w.api("saveFarm", { token: res.token, farm: Object.assign({}, dash.farm, { farm_name: "New name" }), zones: [Object.assign({}, dash.zones[0], { palms: 150 })] });
  assert.ok(save.ok, save.error);
  assert.deepStrictEqual(w.rows("Zones").map((z) => z.active), ["yes", "no"]);
  assert.strictEqual(w.run("Z2").status, "skipped", "a removed valve's waiting run is skipped");
  assert.strictEqual(w.api("runAction", { token: res.token, run: w.run("Z2").run_id, act: "skip" }).ok, false);
});

test("the clock is cheap when nothing is due, and sheets stay tidy", () => {
  const { w } = farmWithPeople({ ramp: false });
  w.advanceTo("2026-12-10 05:00");
  w.env.clock.add(1000); w.tick();
  const runs = w.env.sheet("Runs");
  const before = runs.calls;
  w.env.clock.add(1000); w.tick();
  assert.strictEqual(runs.calls, before, "a quiet minute does not even open the sheet");
  w.setSetting("LOG_KEEP", "150");
  const log = w.env.sheet("Log");
  for (let i = 0; i < 400; i++) log.appendRow([new Date(), "sys", "", "", "test", "filler " + i, "", "", ""]);
  w.advanceTo("2026-12-11 00:06");
  assert.ok(log.getLastRow() - 1 <= 160, "log trimmed to LOG_KEEP");
});

test("a start time typed straight into the sheet still works (Google turns it into a 1899 date)", () => {
  const { w, raju } = farmWithPeople({ ramp: false });
  const z = w.env.sheet("Zones");
  delete z._formats["2:13"];
  z._set(2, 13, "06:15");
  assert.ok(z._get(2, 13) instanceof Date, "the mock behaves like Google Sheets");
  w.ctx.planTodayAgain();
  w.advanceTo("2026-12-10 06:14");
  assert.ok(!raju.texts().some((t) => t.startsWith("💧")));
  w.advance(1);
  assert.ok(raju.last().interactive.body.text.startsWith("💧"));
});

test("admin menu actions run without a screen and report clearly", () => {
  const w = new World();
  w.createFarm();
  const out = w.ctx.checkSetup();
  assert.ok(out.some((l) => l.startsWith("✅ WhatsApp number: +1 555-000-1111")));
  assert.ok(out.some((l) => l.startsWith("❌ Clock not running")));
  w.ctx.startClock(); w.ctx.startClock();
  assert.strictEqual(w.env.triggers.length, 1, "starting the clock twice keeps one trigger");
  assert.ok(w.ctx.checkSetup().some((l) => l === "✅ Clock is running"));
});
