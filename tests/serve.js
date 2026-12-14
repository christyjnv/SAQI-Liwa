/*
 * Runs Saqi on your laptop with no Google, Meta or Cloudflare account:
 *   - the web app (index.html) on one port,
 *   - the REAL backend/Code.gs on another port, inside the fake Google of tests/apps-script-mock.js,
 *     answering like Google does (a 302 redirect, then JSON, with CORS headers on both),
 *   - a fake WhatsApp that records what Saqi would send.
 *   npm run local      → open the printed address. Messages Saqi "sends" are printed in this terminal.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { World } = require("./world");

function start(opts = {}) {
  const world = opts.world || new World({ start: new Date(opts.now || Date.now()).toISOString() });
  const echo = new Map();
  const api = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x"), cors = { "Access-Control-Allow-Origin": "*" };
    if (req.method === "OPTIONS") { res.writeHead(405, cors); res.end("Google does not answer preflight requests"); return; }
    if (u.pathname === "/macros/s/TEST/exec" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        if (opts.loginWall) { res.writeHead(200, Object.assign({ "Content-Type": "text/html" }, cors)); res.end("<html><title>Sign in - Google Accounts</title><a href='https://accounts.google.com/ServiceLogin'>x</a></html>"); return; }
        if (opts.realClock) world.env.clock.set(Date.now());
        let out;
        try { out = world.env.post(body); } catch (e) { out = { ok: false, error: String(e.message) }; }
        const id = crypto.randomUUID();
        echo.set(id, JSON.stringify(out));
        res.writeHead(302, Object.assign({ Location: "/macros/echo?id=" + id }, cors));
        res.end();
      });
      return;
    }
    if (u.pathname === "/macros/echo" && req.method === "GET") {
      const out = echo.get(u.searchParams.get("id"));
      echo.delete(u.searchParams.get("id"));
      res.writeHead(out ? 200 : 404, Object.assign({ "Content-Type": "application/json" }, cors));
      res.end(out || "{}");
      return;
    }
    res.writeHead(404, cors); res.end();
  });
  const site = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/" || u.pathname === "/index.html") {
      let html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
      html = html.replace(/var API_URL = "[^"\n]*";/, opts.demoOnly ? 'var API_URL = "";' : `var API_URL = "http://127.0.0.1:${api.address().port}/macros/s/TEST/exec";`);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(html); return;
    }
    const file = path.join(__dirname, "..", path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ""));
    if (u.pathname.startsWith("/voice/") && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { "Content-Type": file.endsWith(".json") ? "application/json" : "audio/ogg" }); fs.createReadStream(file).pipe(res); return;
    }
    if (u.pathname.startsWith("/assets/") && /\.(png|jpe?g)$/.test(u.pathname) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { "Content-Type": file.endsWith(".png") ? "image/png" : "image/jpeg" }); fs.createReadStream(file).pipe(res); return;
    }
    res.writeHead(404); res.end("not found");
  });
  return new Promise((resolve) => {
    api.listen(opts.apiPort || 0, "127.0.0.1", () => site.listen(opts.port || 0, "127.0.0.1", () => {
      resolve({ world, url: `http://127.0.0.1:${site.address().port}/`, apiUrl: `http://127.0.0.1:${api.address().port}/macros/s/TEST/exec`, close: () => { api.close(); site.close(); } });
    }));
  });
}

if (require.main === module) {
  start({ port: Number(process.env.PORT || 8080), realClock: true }).then((s) => {
    const seen = new Set();
    setInterval(() => { s.world.env.clock.set(Date.now()); s.world.tick(); }, 30000);
    setInterval(() => s.world.sent.forEach((m) => { if (!seen.has(m.id)) { seen.add(m.id); console.log("WhatsApp → +" + m.to + ": " + World.textOf(m).replace(/\n/g, " ⏎ ")); } }), 1000);
    console.log("Saqi is running locally:\n  web app  " + s.url + "\n  backend  " + s.apiUrl + "\n(fake WhatsApp: messages appear below; Ctrl+C to stop)");
  });
}
module.exports = { start };
