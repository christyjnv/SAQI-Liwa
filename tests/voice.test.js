/* The voice tool turns a phone recording into a WhatsApp voice note (OGG + Opus) and lists it. Skips if ffmpeg is missing. */
"use strict";
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { run } = require("../tools/voice.js");

let ffmpeg = true;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch (e) { ffmpeg = false; }

test("recordings become WhatsApp-ready voice notes and appear in the manifest", { skip: !ffmpeg && "ffmpeg not installed" }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "saqi-voice-"));
  fs.copyFileSync(path.join(__dirname, "..", "voice", "scripts.json"), path.join(root, "scripts.json"));
  fs.mkdirSync(path.join(root, "recordings", "ur"), { recursive: true });
  // a stand-in "recording": half a second of silence, two seconds of tone, half a second of silence, as an .m4a like a phone makes
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=0.5", "-f", "lavfi", "-i", "sine=frequency=330:duration=2:sample_rate=44100", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=0.5",
    "-filter_complex", "[1]aformat=channel_layouts=stereo[s];[0][s][2]concat=n=3:v=0:a=1", "-c:a", "aac", path.join(root, "recordings", "ur", "open.m4a")]);
  fs.writeFileSync(path.join(root, "recordings", "ur", "notes.txt"), "not audio");
  const { report, manifest } = run({ root });
  assert.deepStrictEqual(report.made, ["ur/open"]);
  assert.deepStrictEqual(manifest.clips.ur, ["open"]);
  assert.strictEqual(manifest.clips.en.length, 0);
  const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,channels,sample_rate", "-of", "csv=p=0", path.join(root, "ur", "open.ogg")]).toString().trim();
  assert.strictEqual(probe, "opus,48000,1");
  const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(root, "ur", "open.ogg")]).toString());
  assert.ok(dur > 1.5 && dur < 2.4, "silence at both ends is trimmed: " + dur);
  assert.strictEqual(report.missing.length, 49);
  const written = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.deepStrictEqual(written.clips.ur, ["open"]);
  fs.writeFileSync(path.join(root, "ur", "close.ogg"), "this is not audio");
  assert.ok(run({ root, check: true }).report.bad[0].startsWith("ur/close.ogg"));
});
