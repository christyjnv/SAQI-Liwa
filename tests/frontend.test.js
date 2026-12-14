/*
 * Browser tests for the web app (index.html) with Playwright + Chromium, against the REAL backend
 * running in the fake Google (tests/serve.js) — cross-origin, with Google's redirect, like production.
 * Needs Playwright:  npm i -D playwright && npx playwright install chromium        Run: npm run test:browser
 */
"use strict";
const test = require("node:test");
const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) { ({ chromium } = require(path.join(execSync("npm root -g").toString().trim(), "playwright"))); }
const { start } = require("./serve");

const SHOTS = path.join(__dirname, "..", "docs", "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
const day = (offset = 0) => new Date(Date.now() + 4 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
function weatherFixture() {
  const time = [], et0 = [], tmax = [], wind = [], rain = [];
  for (let i = 0; i < 7; i++) { time.push(day(i)); et0.push(5.2 + i * 0.1); tmax.push(31 + i); wind.push(18); rain.push(0); }
  return { current: { temperature_2m: 27.4, relative_humidity_2m: 40, wind_speed_10m: 12 }, daily: { time, et0_fao_evapotranspiration: et0, temperature_2m_max: tmax, wind_speed_10m_max: wind, precipitation_sum: rain } };
}
async function openPage(browser, url, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1200, height: 900 }, locale: opts.locale || "en-GB", timezoneId: "Asia/Dubai", permissions: [] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|ERR_NAME|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route("https://api.open-meteo.com/**", (r) => (opts.weatherDown ? r.abort() : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(weatherFixture()) })));
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(url);
  return { page, ctx, errors };
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

let browser, server;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser.close(); if (server) server.close(); });

test("home page in English and Arabic, no errors, fits a small phone", async () => {
  server = await start({ realClock: true });
  const { page, ctx, errors } = await openPage(browser, server.url, { viewport: { width: 360, height: 760 } });
  await page.getByRole("heading", { level: 1 }).waitFor();
  assert.match(await page.textContent("h1"), /right water/);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  assert.deepStrictEqual(await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src)), [], "every logo image loads");
  assert.ok(await noOverflow(page), "no sideways scrolling (en)");
  await page.click("#pvLangs [data-l=bn]");
  assert.match(await page.textContent("#pv"), /পানি দেওয়ার সময়/);
  await page.screenshot({ path: path.join(SHOTS, "home-phone-en.png"), fullPage: true });
  await page.click("[data-act=lang]");
  assert.strictEqual(await page.getAttribute("html", "dir"), "rtl");
  assert.match(await page.textContent("h1"), /الماء المناسب/);
  assert.ok(await noOverflow(page), "no sideways scrolling (ar)");
  await page.screenshot({ path: path.join(SHOTS, "home-phone-ar.png"), fullPage: true });
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});

test("demo dashboard: live-weather plan, explanation, savings chart and table", async () => {
  const { page, ctx, errors } = await openPage(browser, server.url + "#/demo");
  await page.waitForSelector(".run");
  assert.strictEqual(await page.locator(".run").count(), 3);
  assert.match(await page.textContent(".banner.blue"), /Demo/);
  await page.locator("details summary").first().click();
  const ex = await page.locator("details[open] .ex").textContent();
  assert.match(ex, /0\.95 × shade 0\.3/); assert.match(ex, /L\/min per palm/);
  const share = decodeURIComponent((await page.getAttribute("#sharePlan", "href")).split("?text=")[1]);
  assert.match(share, /^💧 Saqi – today's watering at /, "the owner can send today's plan through their own WhatsApp");
  assert.strictEqual(share.split("\n").filter((l) => / min \(\d+ L per palm\)/.test(l)).length, 3, share);
  await page.screenshot({ path: path.join(SHOTS, "dashboard-today.png"), fullPage: true });
  await page.click("[data-tab=savings]");
  await page.waitForSelector("#chartArea svg");
  assert.ok(await page.locator("#chartArea svg path").count() >= 20, "one bar per day");
  assert.match(await page.textContent("#tabBody"), /Example data/);
  await page.locator("#chartArea rect[data-i]").nth(5).hover();
  assert.match(await page.textContent(".tip"), /Used: [\d,]+ L/);
  await page.screenshot({ path: path.join(SHOTS, "dashboard-savings.png"), fullPage: true });
  await page.click("[data-act=charttoggle]");
  assert.ok(await page.locator("#chartArea table tbody tr").count() >= 20);
  await page.click("[data-tab=farm]");
  await page.waitForSelector("[data-zone]");
  assert.match(await page.locator("[data-est]").first().textContent(), /L per palm/);
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});

test("setup wizard creates a real farm on the backend, then the dashboard shows it", async () => {
  const { page, ctx, errors } = await openPage(browser, server.url + "#/new");
  await page.fill("[name=farm_name]", "Bin Saeed Farm");
  await page.fill("[name=owner_phone]", "050 765 4321");
  await page.click("[data-act=ec][data-v='12']");
  await page.click("[data-act=next]");
  await page.waitForSelector("[data-zone='0']");
  const z = page.locator("[data-zone='0']");
  await z.locator("[data-f=palms]").fill("150");
  await z.locator("[data-act=shade][data-v='0.5']").click();
  await z.locator("[data-f=usual_min]").fill("300");
  await page.waitForFunction(() => /min/.test(document.querySelector("[data-est='0']").textContent));
  assert.match(await z.locator("[data-est='0']").textContent(), /about [\d,]+ L per palm → \d+ min/);
  await page.click("[data-act=addzone]");
  const z2 = page.locator("[data-zone='1']");
  await z2.locator("[data-f=palms]").fill("40");
  assert.ok(await z2.locator("[data-f=start_time]").isDisabled(), "valve 2 follows valve 1 by default");
  await page.screenshot({ path: path.join(SHOTS, "setup-valves.png"), fullPage: true });
  await page.click("[data-act=next]");
  await page.click("[data-act=create]");
  await page.waitForSelector(".codebox");
  const code = (await page.locator(".codebox").first().textContent()).trim(), pin = (await page.locator(".codebox").nth(1).textContent()).trim();
  assert.match(code, /^[A-Z2-9]{5}$/); assert.match(pin, /^\d{6}$/);
  const f = server.world.rows("Farms").find((x) => x.farm_code === code);
  assert.strictEqual(f.owner_phone, "971507654321"); assert.strictEqual(Number(f.water_ec), 12);
  assert.strictEqual(server.world.rows("Zones").filter((x) => x.farm_code === code).length, 2);
  await page.click("a[href='#farm']");
  await page.waitForSelector(".run");
  assert.strictEqual(await page.locator(".run").count(), 2);
  await page.click("[data-tab=team]");
  await page.fill("#webW [name=name]", "Saleem");
  await page.click("#webW button");
  await page.waitForSelector("text=Saleem");
  const link = await page.locator("a", { hasText: "Open worker page" }).first().getAttribute("href");
  assert.match(link, /\?farm=[A-Z2-9]{5}&w=[A-Z2-9]{12}$/);
  const wa = await page.locator("a", { hasText: "Send on WhatsApp" }).first().getAttribute("href");
  const waText = decodeURIComponent(wa.split("?text=")[1]);
  assert.ok(wa.startsWith("https://wa.me/?text="), wa);
  assert.ok(waText.includes(link) && waText.startsWith("السلام علیکم Saleem"), "the worker link goes out in the worker's language (Urdu by default)");
  await page.click("[data-act=logout]");
  await page.goto(server.url + "#/login");
  await page.fill("[name=code]", code); await page.fill("[name=pin]", "111111"); await page.click("#loginForm button");
  await page.waitForSelector("#loginErr:not([hidden])");
  assert.match(await page.textContent("#loginErr"), /not right/);
  await page.fill("[name=pin]", pin); await page.click("#loginForm button");
  await page.waitForSelector(".run");
  assert.deepStrictEqual(errors, []);
  await ctx.close();
  server.lastLink = link;
});

test("worker page in Urdu: big START/STOP, timer, problem report, water test — and fits a phone", async () => {
  const { page, ctx, errors } = await openPage(browser, server.url + server.lastLink.replace(/^.*\?/, "?"), { viewport: { width: 360, height: 780 } });
  await page.waitForSelector(".runcard");
  assert.strictEqual(await page.getAttribute("html", "dir"), "rtl");
  assert.match(await page.textContent("h1"), /آج کا پانی/);
  assert.ok(await noOverflow(page));
  await page.screenshot({ path: path.join(SHOTS, "worker-phone-ur.png"), fullPage: true });
  await page.locator("[data-act=wdo][data-do=start]").first().click();
  await page.waitForSelector(".timer[data-wcount]");
  await page.screenshot({ path: path.join(SHOTS, "worker-phone-ur-running.png"), fullPage: true });
  await page.locator("[data-act=wdo][data-do=stop]").first().click();
  await page.waitForSelector("text=/0 منٹ ·/");
  await page.click("[data-act=wproblem]");
  await page.click("[data-act=wprob][data-k=leak]");
  await page.waitForSelector(".runcard");
  assert.ok(server.world.rows("Problems").some((p) => p.kind === "leak"));
  for (const L of ["hi", "bn", "en", "ar"]) {
    await page.selectOption("[data-act=wlang]", L);
    assert.ok(await noOverflow(page), "fits in " + L);
  }
  await page.selectOption("[data-act=wlang]", "bn");
  await page.screenshot({ path: path.join(SHOTS, "worker-phone-bn.png"), fullPage: true });
  await page.clock.install();
  await page.click("[data-act=wtest]");
  await page.locator("[data-act=tzone]").first().click();
  await page.click("[data-act=tcont][data-k=k15]");
  await page.click("[data-act=tgo]");
  await page.clock.fastForward(450000);
  await page.click("[data-act=tfull]");
  await page.waitForSelector("text=12");
  assert.ok(server.world.rows("Tests").length >= 1);
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});

test("the demo still works when the browser blocks storage", async () => {
  const block = () => { const no = () => { throw new Error("SecurityError: storage is blocked"); }; Storage.prototype.getItem = no; Storage.prototype.setItem = no; Storage.prototype.removeItem = no; };
  const { page, ctx, errors } = await openPage(browser, server.url + "#/demo", { init: block });
  await page.waitForSelector(".run");
  await page.locator("[data-act=run][data-do=start]").first().click();
  await page.waitForSelector("text=/Running · close at/");
  await page.click("[data-tab=savings]");
  await page.waitForSelector("#chartArea svg");
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});

test("works where pop-ups, printing and downloads are blocked (like a hosted viewer)", async () => {
  const sandbox = () => { const no = () => { throw new Error("blocked by the sandbox"); }; window.prompt = no; window.confirm = no; window.alert = no; window.print = no; };
  const { page, ctx, errors } = await openPage(browser, server.url + "#demo", { init: sandbox, weatherDown: true });
  await page.waitForSelector(".run");
  assert.match(await page.textContent(".banner.blue"), /monthly average/, "the demo says honestly when live weather is unreachable");
  await page.click("[data-tab=team]");
  const people = await page.locator("[data-act=rmcontact]").count();
  await page.locator("[data-act=rmcontact]").last().click();
  await page.click(".modal [data-mi='0']");
  assert.strictEqual(await page.locator("[data-act=rmcontact]").count(), people, "cancel keeps the person");
  await page.locator("[data-act=rmcontact]").last().click();
  await page.click(".modal [data-mi='1']");
  await page.waitForFunction((n) => document.querySelectorAll("[data-act=rmcontact]").length === n - 1, people);
  await page.click("[data-tab=savings]");
  await page.click("[data-act=csv]");
  assert.match(await page.inputValue(".modal textarea"), /^date,used_litres,usual_litres,saved_litres\n\d{4}-\d{2}-\d{2},/);
  await page.click(".modal [data-mi='2']");
  await page.click("[data-tab=today]");
  await page.click("a[href='#w-demo-worker-1']");
  await page.waitForSelector(".runcard");
  assert.strictEqual(await page.getAttribute("html", "dir"), "rtl");
  await page.click(".banner.blue a[href='#farm']");
  await page.waitForSelector(".run");
  assert.deepStrictEqual(errors, []);
  await ctx.close();
});

test("tester feedback: saved to the Sheet, keeps answers across languages, opens in the worker's language, WhatsApp when offline", async () => {
  const { page, ctx, errors } = await openPage(browser, server.url + "#feedback", { viewport: { width: 360, height: 800 } });
  await page.waitForSelector("#fbForm");
  await page.click("#fbForm button[type=submit]");
  assert.ok(await page.isVisible("#fbMsg"), "asks for the name and the connection to the problem");
  await page.click("[data-act=fblang][data-l=ur]");
  assert.strictEqual(await page.getAttribute(".fb", "dir"), "rtl");
  await page.fill("[name=name]", "Imran");
  await page.click("[data-act=lang]");
  assert.strictEqual(await page.getAttribute("html", "dir"), "rtl");
  assert.strictEqual(await page.getAttribute(".fb", "lang"), "ar", "the header language button switches the form too");
  assert.strictEqual(await page.inputValue("[name=name]"), "Imran", "and keeps what was typed");
  assert.ok(await noOverflow(page), "no sideways scrolling on the Arabic page");
  await page.click("[data-act=lang]");
  await page.click("[data-act=fblang][data-l=ur]");
  await page.fill("[name=name]", "Imran");
  await page.selectOption("[name=role]", "worker");
  await page.fill("[name=relation]", "I open the valves every morning on a farm in Liwa");
  await page.check("input[name=tried][value=worker]");
  await page.click("[data-act=fbease][data-v='4']");
  await page.click("[data-act=fbuse][data-v=yes]");
  await page.click("[data-act=fblang][data-l=en]");
  assert.strictEqual(await page.inputValue("[name=name]"), "Imran", "switching language keeps the answers");
  assert.strictEqual(await page.getAttribute("[data-act=fbease][data-v='4']", "aria-pressed"), "true");
  await page.fill("[name=change]", "A bigger START button");
  await page.check("[name=publish]");
  assert.ok(await noOverflow(page), "fits a small phone");
  await page.screenshot({ path: path.join(SHOTS, "feedback-phone.png"), fullPage: true });
  await page.click("#fbForm button[type=submit]");
  await page.waitForSelector("text=Your feedback is saved");
  const row = server.world.rows("Feedback").slice(-1)[0];
  assert.deepStrictEqual([row.name, row.role, row.tried, String(row.ease), row.would_use, row.publish_ok], ["Imran", "worker", "worker", "4", "yes", "yes"]);
  await page.goto(server.url + "#w-demo-worker-1");
  await page.waitForSelector("[data-act=fbworker]");
  await page.click("[data-act=fbworker]");
  await page.waitForSelector("#fbForm");
  assert.strictEqual(await page.getAttribute(".fb", "lang"), "ur", "opens in the worker's language");
  assert.strictEqual(await page.inputValue("[name=role]"), "worker");
  assert.deepStrictEqual(errors, []);
  await ctx.close();
  const off = await start({ demoOnly: true });
  const o = await openPage(browser, off.url + "#feedback");
  await o.page.fill("[name=name]", "Sara"); await o.page.fill("[name=relation]", "My family has 40 palms in Madinat Zayed");
  await o.page.click("#fbForm button[type=submit]");
  await o.page.waitForSelector(".fbtext");
  const href = await o.page.getAttribute("a[href^='https://wa.me/']", "href");
  assert.match(decodeURIComponent(href), /Name: Sara[\s\S]*Connection to the problem: My family has 40 palms/);
  await o.page.click("[data-act=fbedit]");
  assert.strictEqual(await o.page.inputValue("[name=name]"), "Sara", "Edit keeps the answers");
  assert.deepStrictEqual(o.errors, []);
  await o.ctx.close();
  off.close();
});

test("a typo in the settings never blanks the page: Saqi opens as a demo and says what to fix", async () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const cases = [
    [html.replace(/var TEAM_WHATSAPP = "[^"\n]*";/, 'var TEAM_WHATSAPP = "+971 50 967 6893;'), /typo/],             // the real mistake: a missing quote mark
    [html.replace(/var API_URL = "[^"\n]*";/, 'var API_URL = "https://script.google.com/macros/s/…/exec";'), /not a real Apps Script address/],
  ];
  for (const [bad, note] of cases) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const page = await ctx.newPage();
    await page.route((u) => u.pathname === "/" || u.pathname.endsWith("/index.html"), (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: bad }));
    await page.route("https://api.open-meteo.com/**", (r) => r.abort());
    await page.goto(server.url);
    await page.waitForSelector("h1");
    assert.match(await page.textContent("h1"), /right water/, "the app still opens");
    assert.match(await page.textContent("#cfgNote"), note);
    await page.click("text=Try the demo");
    await page.waitForSelector(".run");
    await ctx.close();
  }
});

test("clear help when Google asks for a login, and the page still works without live weather", async () => {
  const wall = await start({ loginWall: true });
  const { page, ctx } = await openPage(browser, wall.url + "#/login", { weatherDown: true });
  await page.fill("[name=code]", "ABCDE"); await page.fill("[name=pin]", "123456"); await page.click("#loginForm button");
  await page.waitForSelector("#loginErr:not([hidden])");
  assert.match(await page.textContent("#loginErr"), /Who has access: Anyone/);
  await page.goto(wall.url + "#/demo");
  await page.waitForSelector(".run");
  assert.match(await page.textContent("#tabBody"), /monthly average/);
  await ctx.close();
  wall.close();
});
