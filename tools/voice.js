#!/usr/bin/env node
/*
 * Turns your recordings into WhatsApp voice notes and tells Saqi which ones exist.
 *   1. Record each line of voice/scripts.json on a phone (any app). Save as
 *        voice/recordings/<language>/<clip>.m4a        e.g. voice/recordings/ur/open.m4a
 *      (.mp3, .wav, .ogg, .opus, .aac, .webm, .amr also work)
 *   2. npm run voice
 *      -> voice/<language>/<clip>.ogg   (OGG + Opus, mono: the only format WhatsApp plays as a voice note)
 *      -> voice/manifest.json           (Saqi only sends clips listed here; others fall back to text)
 *   3. Commit and push. GitHub Pages serves them; Saqi finds them through SITE_URL.
 * Needs ffmpeg (https://ffmpeg.org/download.html).    Check only: npm run voice -- --check
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const LANGS = ["en", "ar", "ur", "hi", "bn"];
const AUDIO = /\.(m4a|mp3|wav|ogg|opus|aac|webm|amr|3gp)$/i;

function run(opts = {}) {
  const root = opts.root || path.join(__dirname, "..", "voice");
  const scripts = JSON.parse(fs.readFileSync(path.join(root, "scripts.json"), "utf8"));
  const clips = Object.keys(scripts.en);
  const ffmpeg = opts.ffmpeg || "ffmpeg";
  const report = { made: [], kept: [], missing: [], bad: [] };
  const manifest = { generated: new Date().toISOString(), format: "audio/ogg; codecs=opus", clips: {} };
  for (const L of LANGS) {
    manifest.clips[L] = [];
    const recDir = path.join(root, "recordings", L), outDir = path.join(root, L);
    for (const clip of clips) {
      const out = path.join(outDir, clip + ".ogg");
      const rec = fs.existsSync(recDir) ? fs.readdirSync(recDir).find((f) => AUDIO.test(f) && path.parse(f).name === clip) : null;
      if (rec && !opts.check) {
        fs.mkdirSync(outDir, { recursive: true });
        execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-i", path.join(recDir, rec), "-vn", "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "32k", "-application", "voip", "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5", out]);
        report.made.push(`${L}/${clip}`);
      }
      if (fs.existsSync(out)) {
        const head = fs.readFileSync(out).subarray(0, 64);
        if (head.subarray(0, 4).toString() === "OggS" && head.includes(Buffer.from("OpusHead"))) { manifest.clips[L].push(clip); if (!report.made.includes(`${L}/${clip}`)) report.kept.push(`${L}/${clip}`); }
        else report.bad.push(`${L}/${clip}.ogg is not OGG/Opus – record it again or convert it with this tool`);
      } else report.missing.push(`${L}/${clip}`);
    }
  }
  if (!opts.check) fs.writeFileSync(path.join(root, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return { report, manifest };
}

if (require.main === module) {
  const check = process.argv.includes("--check");
  try {
    const { report, manifest } = run({ check });
    const total = Object.values(manifest.clips).reduce((a, x) => a + x.length, 0);
    console.log(`Voice clips ready: ${total} of ${LANGS.length * 10}` + (check ? " (check only)" : " – voice/manifest.json updated"));
    if (report.made.length) console.log("  converted: " + report.made.join(", "));
    if (report.bad.length) console.log("  ✖ " + report.bad.join("\n  ✖ "));
    if (report.missing.length) console.log(`  still to record (${report.missing.length}): ` + report.missing.join(", "));
  } catch (e) {
    console.error(/ENOENT/.test(String(e)) ? "ffmpeg was not found. Install it from https://ffmpeg.org/download.html and try again." : String(e.message || e));
    process.exit(1);
  }
}
module.exports = { run, LANGS };
