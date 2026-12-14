#!/usr/bin/env node
/*
 * Builds the files you deploy, from the files you edit:
 *   src/backend/Code.gs + src/shared.js          ->  backend/Code.gs   (paste into Apps Script)
 *   src/backend/appsscript.json                  ->  backend/appsscript.json
 *   src/index.html + src/shared.js + src/qr.js   ->  index.html        (GitHub Pages)
 * It also checks every WhatsApp message in all 5 languages against WhatsApp's limits,
 * so a too-long button can never reach a farmer's phone.     Run: npm run build
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const write = (p, s) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), s); };

function sharedBlock() {
  const s = read("src/shared.js");
  const a = s.indexOf("/* <SHARED>"), endMark = "/* </SHARED> */", b = s.indexOf(endMark);
  if (a < 0 || b < 0) throw new Error("src/shared.js must contain the <SHARED> and </SHARED> markers");
  return s.slice(a, b + endMark.length);
}

/* WhatsApp limits (counted in UTF-16 units, the strictest way of counting) */
const BUTTON_KEYS = ["b_text", "b_voice", "b_both", "b_start", "b_later", "b_cant", "b_ok", "b_stop", "b_problem", "b_ontime", "b_justnow",
  "b_yes", "b_no", "b_menu", "b_tstart", "b_full", "b_cancel", "k05", "k15", "k10", "b_choose", "b_valves", "o_m_resume", "o_m_report"];
const ROW_RE = /^(row_other|c_\w+|p_\w+|m_\w+|o_m_\w+|name)$/;
function placeholders(s) { return (String(s).match(/\{(\w+)\}/g) || []).sort().join(","); }

function checkCatalog(ctx) {
  const T = ctx.SQ_T, langs = ctx.SQ_LANGS, en = T.en, errors = [];
  langs.forEach((L) => {
    const t = T[L];
    if (!t) { errors.push(`missing language ${L}`); return; }
    Object.keys(en).forEach((k) => {
      if (t[k] == null) errors.push(`${L}.${k} is missing`);
      else if (placeholders(t[k]) !== placeholders(en[k])) errors.push(`${L}.${k} has {placeholders} ${placeholders(t[k])} but English has ${placeholders(en[k])}`);
    });
    Object.keys(t).forEach((k) => { if (en[k] == null) errors.push(`${L}.${k} is not in English`); });
    BUTTON_KEYS.forEach((k) => { if (t[k] && t[k].length > 20) errors.push(`${L}.${k} is ${t[k].length} long – buttons allow 20: "${t[k]}"`); });
    Object.keys(t).filter((k) => ROW_RE.test(k)).forEach((k) => { if (t[k].length > 24) errors.push(`${L}.${k} is ${t[k].length} long – list rows allow 24: "${t[k]}"`); });
    const longest = `240 ${t.u_min}`;
    if (longest.length > 24) errors.push(`${L}: "${longest}" is longer than 24`);
    Object.keys(t).forEach((k) => { if (String(t[k]).length > 1024) errors.push(`${L}.${k} is longer than 1024`); });
  });
  if (ctx.SQ_LANG_BUTTON.length > 20) errors.push("SQ_LANG_BUTTON is longer than 20");
  return errors;
}

function build() {
  const block = sharedBlock();
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(block, ctx);
  const errors = checkCatalog(ctx);
  if (errors.length) { console.error("✖ Message check failed:\n  " + errors.join("\n  ")); process.exit(1); }

  let gs = read("src/backend/Code.gs").trimEnd() + "\n\n" + block + "\n";
  const stamp = require("crypto").createHash("sha256").update(gs).digest("hex").slice(0, 10);
  if (!gs.includes('var SQ_BUILD = "dev";')) throw new Error('src/backend/Code.gs needs the line: var SQ_BUILD = "dev";');
  gs = gs.replace('var SQ_BUILD = "dev";', 'var SQ_BUILD = "' + stamp + '";');
  try { new Function(gs); } catch (e) { throw new Error("backend/Code.gs has a JavaScript error: " + e.message); }
  write("backend/Code.gs", gs);
  write("backend/appsscript.json", read("src/backend/appsscript.json"));
  const out = ["backend/Code.gs", "backend/appsscript.json"];

  if (fs.existsSync(path.join(root, "src/index.html"))) {
    let html = read("src/index.html");
    if (!html.includes("/*@@SHARED@@*/") || !html.includes("/*@@QR@@*/")) throw new Error("src/index.html needs the /*@@SHARED@@*/ and /*@@QR@@*/ markers");
    html = html.replace("/*@@SHARED@@*/", () => block).replace("/*@@QR@@*/", () => read("src/qr.js"));
    [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => {
      try { new Function(m[1]); } catch (e) { throw new Error("index.html script block " + (i + 1) + " has a JavaScript error: " + e.message); }
    });
    write("index.html", html);
    out.push("index.html");
  }
  console.log(`✔ Built ${out.join(", ")} (Saqi ${ctx.SQ_VERSION}; ${ctx.SQ_LANGS.length} languages × ${Object.keys(ctx.SQ_T.en).length} messages checked)`);
}

if (require.main === module) build();
module.exports = { build, checkCatalog, sharedBlock };
