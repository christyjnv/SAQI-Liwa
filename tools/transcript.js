#!/usr/bin/env node
/*
 * Writes docs/CONVERSATIONS.md: real WhatsApp conversations produced by the real backend/Code.gs
 * in the test world (fake clock, fake WhatsApp, fixed weather). Re-run after changing messages:
 *   node tools/transcript.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { World } = require("../tests/world.js");

const BLUE = { colour: "blue", zone_name: "North", palms: 120, shade: 0.3, row_m: 8, palm_m: 8, drippers: 4, dripper_lph: 8, usual_min: 480, start_time: "05:30" };
const out = [];
const md = (s) => out.push(s);
function log(w, people, fn) {
  const from = w.sent.length, names = new Map(people.map((p) => [p.phone, p.name]));
  fn();
  w.sent.slice(from).forEach((m) => {
    if (!names.has(m.to)) return;
    md(`> **Saqi → ${names.get(m.to)}:** ${World.textOf(m).replace(/\n/g, "  \n> ")}\n`);
  });
}
const clock = (w) => new Date(w.now() + 4 * 3600000).toISOString().slice(11, 16);

function dayOne() {
  const w = new World(); w.setSetting("RAMP", "0");
  w.weather[w.today()] = { et0: 5.0, tmax: 30, wind: 15 };
  const res = w.createFarm({}, [BLUE]);
  const owner = w.person("971501234567", "Hamad (owner)"), raju = w.person("923001234567", "Raju (worker)"), all = [owner, raju];
  md("## 1 · A normal day — Urdu-speaking worker, Arabic-speaking owner\n");
  md(`Farm created on the web app at ${clock(w)}: one valve 🔵, 120 mature palms, 4 drippers × 8 L/h each, usually watered 480 min. Weather that day: ETo 5.0 mm, 30 °C.\n`);
  md(`**${clock(w)} · Owner sends** \`OWNER ${res.code} ••••••\` (link from the web app)\n`); log(w, all, () => owner.send(`OWNER ${res.code} ${res.pin}`));
  md(`**${clock(w)} · Worker scans the QR code and sends** \`JOIN ${res.code}\`\n`); log(w, all, () => raju.send(`JOIN ${res.code}`));
  md("**Worker taps** اردو\n"); log(w, all, () => raju.pick("lang:ur"));
  md("**Worker taps** 📝 تحریر\n"); log(w, all, () => raju.tap("mode:text"));
  md(`**05:30 · Saqi's clock sends the plan**\n`); log(w, all, () => w.advanceTo(w.today() + " 05:30"));
  w.advance(2); md(`**${clock(w)} · Worker opens the valve and taps** ▶️ شروع\n`); log(w, all, () => raju.tap(raju.button(/^st:/)));
  md(`**…Saqi waits. At closing time:**\n`); log(w, all, () => w.advance(257));
  w.advance(1); md(`**${clock(w)} · Worker closes the valve and taps** ⏹️ بند\n`); log(w, all, () => raju.tap(raju.button(/^sp:/)));
  md(`**19:00 · Owner's evening report**\n`); log(w, all, () => w.advanceTo(w.today() + " 19:00"));
}
function leftOpen() {
  const w = new World(); w.setSetting("RAMP", "0");
  const res = w.createFarm({ owner_lang: "en" }, [Object.assign({}, BLUE, { palms: 60, usual_min: 300 })]);
  const owner = w.person("971501234567", "Hamad (owner)"), rahim = w.person("8801712345678", "Rahim (worker)"), all = [owner, rahim];
  owner.send(`OWNER ${res.code} ${res.pin}`);
  rahim.send(`JOIN ${res.code} bn`); rahim.tap("mode:text");
  md("\n## 2 · Valve left open — Bengali-speaking worker, English-speaking owner\n");
  md(`**05:30 · Plan**\n`); log(w, all, () => w.advanceTo(w.today() + " 05:30"));
  md(`**05:30 · Worker taps** ▶️ শুরু\n`); log(w, all, () => rahim.tap(rahim.button(/^st:/)));
  md(`**Closing time passes; nobody taps STOP. Saqi nudges three times and tells the owner after 15 minutes:**\n`); log(w, all, () => w.advance(257 + 16));
  w.advance(9); md(`**${clock(w)} · Worker finally types** বন্ধ\n`); log(w, all, () => rahim.send("বন্ধ"));
  md(`**Worker taps** ✅ হ্যাঁ, সময়মতো *(Saqi then records the planned minutes, not the late tap)*\n`); log(w, all, () => rahim.tap(rahim.button(/^ot:/)));
}

md("# Real conversations\n");
md("These are produced by the real `backend/Code.gs`, running in the test world (`tests/world.js`) with a fake clock and a fake WhatsApp that enforces WhatsApp's rules. Nothing is typed by hand. Regenerate with `node tools/transcript.js`.\n");
md("Buttons are shown in [square brackets]. Phone numbers and the PIN are examples.\n");
dayOne();
leftOpen();
fs.writeFileSync(path.join(__dirname, "..", "docs", "CONVERSATIONS.md"), out.join("\n") + "\n");
console.log("✔ docs/CONVERSATIONS.md written (" + out.length + " blocks)");
