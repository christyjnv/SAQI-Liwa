/*
 * Soak test: 3 farms, 7 valves, 6 people in 5 languages, 3 simulated days of random behaviour
 * (random buttons, typed words in 5 scripts, photos, voice notes, silence, weather outages, a rain day).
 * Whatever people do, Saqi must never send an invalid WhatsApp message, never crash, and end every day tidy.
 */
"use strict";
const test = require("node:test");
const assert = require("assert");
const { World } = require("./world");

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const WORDS = ["start", "شروع", "शुरू", "শুরু", "ابدأ", "stop", "بند", "बंद", "বন্ধ", "خلاص", "menu", "مینو", "मेनू", "مسئلہ", "समस्या", "সমস্যা", "45", "٤٥", "۳۰", "hi", "ok", "help", "test", "full", "yes", "no", "????", "🙂", "voice", "text", "LEAVE", "language"];
const Z = (o) => Object.assign({ colour: "blue", zone_name: "", palms: 100, shade: 0.3, row_m: 8, palm_m: 8, drippers: 4, dripper_lph: 8, usual_min: 300, start_time: "" }, o);

for (const seed of [1, 7, 42]) {
  test(`soak run (seed ${seed}): random farm life for 3 days stays valid`, () => {
    const r = rng(seed), w = new World();
    w.env.props.WAKE_TEMPLATE = "saqi_wake";
    w.env.props.GEMINI_API_KEY = "AIza-test";
    w.manifest = { clips: { ur: ["open", "close", "done"], bn: ["open"], ar: ["open", "skip"] } };
    w.gemini = () => (r() < 0.5 ? { intent: pick(r, ["start", "stop", "problem", "question", "other", "minutes"]), problem: pick(r, ["leak", "pump", "weird"]), minutes: pick(r, [null, 20, 9999]), transcript: "…", english: "something", reply: "ok" } : "garbage");
    w.weather[w.today(1)] = { et0: 1.8, rain: 9, tmax: 21 };     // day 2 is a rain day
    w.weather[w.today(2)] = { et0: 7.5, tmax: 46, wind: 48 };     // day 3 is hot and windy
    const farms = [
      w.createFarm({ farm_name: "Farm A", owner_phone: "0501111111", owner_lang: "ar" }, [Z({ colour: "blue", start_time: "05:30" }), Z({ colour: "red" }), Z({ colour: "green", start_time: "17:00", shade: 0.1 })]),
      w.createFarm({ farm_name: "Farm B", owner_phone: "0502222222", owner_lang: "en", water_ec: 18 }, [Z({ colour: "yellow", start_time: "06:00", drippers: 2, dripper_lph: 60 }), Z({ colour: "purple" })]),
      w.createFarm({ farm_name: "Farm C", owner_phone: "0503333333", owner_lang: "ur" }, [Z({ colour: "orange", start_time: "05:45", palms: 2000 }), Z({ colour: "brown", start_time: "07:00", usual_min: 0 })])
    ];
    const people = [
      ["971501111111", "Owner A", farms[0], "OWNER", null], ["923001111111", "Worker A1", farms[0], "JOIN", "ur"], ["8801711111111", "Worker A2", farms[0], "JOIN", "bn"],
      ["971502222222", "Owner B", farms[1], "OWNER", null], ["919811111111", "Worker B1", farms[1], "JOIN", "hi"], ["923002222222", "Worker C1", farms[2], "JOIN", "ar"]
    ].map(([phone, name, f, kind, lang]) => {
      const p = w.person(phone, name);
      p.send(kind === "OWNER" ? `OWNER ${f.code} ${f.pin}` : `JOIN ${f.code}`);
      if (lang) { p.pick("lang:" + lang); p.tap("mode:" + pick(r, ["text", "voice", "both"])); }
      return p;
    });
    let media = 0;
    for (let minute = 0; minute < 3 * 24 * 60; minute += 5) {
      w.advance(5);
      if (minute === 24 * 60 + 300) w.weatherDown = true;           // the weather service fails for a few hours
      if (minute === 24 * 60 + 600) w.weatherDown = false;
      for (const p of people) {
        if (r() > 0.06) continue;                                   // most of the time people do nothing
        const roll = r();
        try {
          if (roll < 0.55) { const ids = []; p.inbox().slice(-4).forEach((m) => { if (m.type === "interactive") { const it = m.interactive; (it.type === "button" ? it.action.buttons.map((b) => b.reply.id) : [].concat(...it.action.sections.map((s) => s.rows.map((x) => x.id)))).forEach((id) => ids.push(id)); } }); if (ids.length) { const id = pick(r, ids); (id.startsWith("lang:") || id.startsWith("min:") || id.startsWith("cr:") || id.startsWith("pb:") || id.startsWith("m:") || id.startsWith("o:") || id.startsWith("tz:") || id.startsWith("wz:") ? p.pick(id) : p.tap(id)); } }
          else if (roll < 0.85) p.send(pick(r, WORDS));
          else if (roll < 0.93) { const id = "M" + (++media); w.media[id] = { mime: "image/jpeg", bytes: Buffer.from([255, 216, media % 256]) }; p.photo(id, r() < 0.5 ? "look" : undefined); }
          else { const id = "V" + (++media); w.media[id] = { mime: "audio/ogg", bytes: Buffer.from("OggS" + media) }; p.voice(id); }
        } catch (e) { assert.fail(`${p.name} → ${e.stack}`); }
      }
    }
    assert.deepStrictEqual(w.invalid, [], "every message obeyed WhatsApp's limits");
    assert.deepStrictEqual(w.rows("Log").filter((l) => l.kind === "err").map((l) => l.detail), [], "no internal errors");
    const runs = w.rows("Runs"), today = w.today();
    assert.ok(runs.length >= 21, "7 valves × 3 days planned (+1 morning)");
    runs.filter((x) => x.date < today).forEach((x) => assert.ok(["done", "reported", "skipped", "missed", "rain", "unconfirmed"].includes(x.status), `${x.run_id} ended as ${x.status}`));
    assert.ok(runs.some((x) => x.status === "rain"), "the rain day was recognised");
    assert.ok(runs.some((x) => x.weather_src === "live"));
    runs.forEach((x) => { if (x.status === "done" || x.status === "reported") assert.ok(Number(x.actual_l) >= 0 && Number(x.actual_min) <= 720); });
    farms.forEach((f) => { const d = w.api("dashboard", { token: f.token }); assert.ok(d.ok, d.error); assert.ok(d.totals.usual >= 0); });
    const undelivered = w.sent.filter((m) => !m.delivered).length;
    if (process.env.SAQI_SOAK_STATS) {
      const st = {}, ty = {}; runs.forEach((x) => (st[x.status] = (st[x.status] || 0) + 1)); w.sent.forEach((m) => (ty[m.type] = (ty[m.type] || 0) + 1));
      console.log(`seed ${seed}: sent ${w.sent.length} ${JSON.stringify(ty)} undelivered ${undelivered} gemini ${w.geminiCalls.length} uploads ${w.uploads.length} problems ${w.rows("Problems").length} tests ${w.rows("Tests").length} runs ${JSON.stringify(st)}`);
    }
    assert.ok(undelivered <= w.sent.length * 0.02, `almost nothing sent outside the 24-hour window (${undelivered} of ${w.sent.length})`);
  });
}
