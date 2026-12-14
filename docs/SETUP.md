# Setting up Saqi — step by step

About 60 minutes the first time. Free for the pilot (see **Costs** at the end). You need:
- a Google account,
- a Facebook account (to create a Meta developer account),
- a free Cloudflare account,
- a GitHub account,
- a phone with WhatsApp.

Do the parts in order. Saqi's **📲 Connect WhatsApp** form (Part 3) does the fiddly WhatsApp steps for you: it fills in Meta's webhook, tests every link in the chain and says exactly what to fix.

| Value | Where you get it | Where it goes |
|---|---|---|
| Apps Script web app URL (ends in `/exec`) | Part 1 | `index.html` (API_URL). Connect WhatsApp gives it to Cloudflare too |
| Web app address `https://<you>.github.io/<repo>/` | Part 2 | 💧 Saqi → Save keys (SITE_URL) |
| Access token, Phone number ID, App ID, App secret | Part 3 · A | 💧 Saqi → 📲 Connect WhatsApp |
| The 4 relay values | Connect WhatsApp shows them | Cloudflare (Part 3 · B) |
| Relay address `https://saqi-relay.<you>.workers.dev` | Part 3 · B | 💧 Saqi → 📲 Connect WhatsApp |

---

## Part 1 · The brain: Google Sheet + Apps Script (15 min)

1. Create a new Google Sheet and name it **Saqi**.
2. **Extensions → Apps Script.** Delete everything in `Code.gs`. Paste the whole of [`backend/Code.gs`](../backend/Code.gs) and press Save (💾).
3. In Apps Script, open **Project Settings** (⚙️) and tick **"Show 'appsscript.json' manifest file in editor"**. Back in the editor, open `appsscript.json`, replace its contents with [`backend/appsscript.json`](../backend/appsscript.json), and save. This sets the time zone to Asia/Dubai.
4. Reload the Google Sheet. A **💧 Saqi** menu appears; it can take about 10 seconds.
5. **💧 Saqi → 1 · Set up the sheets.** Google asks for permission:
   - Choose your account → *Advanced* → *Go to Saqi (unsafe)* → *Allow*. "Unsafe" only means Google has not reviewed your own script.
   - Saqi creates 10 sheets. Tester feedback from the website lands in the **Feedback** sheet.
6. **Deploy → New deployment → ⚙️ Select type → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**. Without this, the web app and the relay are blocked by a Google login page.
   - Press **Deploy** and copy the **Web app URL** (ends in `/exec`).

> **Changed the code later?** Use **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. The URL stays the same. A *new* deployment gets a new URL, and then the relay needs the new one (run Connect WhatsApp again: it tells you).

## Part 2 · The web app on GitHub Pages (10 min)

1. Create a GitHub repository, for example `saqi-liwa`, and upload every file of this project, keeping the folders.
2. Edit `index.html` at the top of the repository (not the copy in `src/`). Near the top of the script, set:
   ```js
   var API_URL = "https://script.google.com/macros/s/…/exec";   // your web app URL from Part 1
   var REPO_URL = "https://github.com/<you>/saqi-liwa";          // optional
   var TEAM_WHATSAPP = "9715XXXXXXXX";                            // optional: where tester feedback goes if the backend is not connected
   ```
   If you work on a computer instead: change `src/index.html`, run `npm run build`, and commit both files.
3. **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save.** After about a minute your site is at `https://<you>.github.io/saqi-liwa/`. The empty file `.nojekyll` makes GitHub serve every file exactly as it is.
4. Open the site: you should see the home page. *Try the demo* works even before WhatsApp is connected.
5. In the Sheet: **💧 Saqi → 2 · Save keys** → `SITE_URL` (the site address above) and `ADMIN_EMAIL` (where Saqi e-mails system alerts). `GEMINI_API_KEY` is optional (Part 5).

## Part 3 · Connect WhatsApp (about 30 min, once)

### A · Meta: the free test number (15 min)

1. Go to **developers.facebook.com**, log in with Facebook and accept the developer terms.
2. **My Apps → Create app.** Choose the use case **Connect with customers through WhatsApp**. Name it `Saqi`, and create or pick a business portfolio when asked.
3. Open **WhatsApp → API Setup**. In newer dashboards it is under **Use cases → Connect with customers through WhatsApp → Customize**. Meta has made a **free test number** (`+1 555 …`) for you.
4. **To:** add every phone that will use Saqi while you test: you, the owner and the workers. Each phone gets a code on WhatsApp to confirm. The test number can message **up to 5** numbers.
5. Copy two things from this page into a note:
   - the **Phone number ID**: the long number under the *From* number, not the phone number itself;
   - the **access token**: press *Generate access token*.

   That token stops after about a day. That is fine for a first try, but before testers use Saqi, make one that never expires:
   1. **business.facebook.com → Settings → Users → System users → Add.** Any name, role **Admin**.
   2. **Assign assets:** your app `Saqi` (full control) and your WhatsApp account (full control).
   3. **Generate new token:** app `Saqi`, expiry **Never**, permissions `whatsapp_business_messaging` and `whatsapp_business_management`. Copy it.
6. **App settings → Basic:** copy the **App ID** and the **App secret** (press *Show*).

### B · The relay: a free Cloudflare Worker (10 min)

Meta needs an address that answers at once and proves messages are really from Meta. Apps Script can't do either, so a tiny free Cloudflare Worker does it and passes messages on to Saqi.

1. In the Sheet: **💧 Saqi → 3 · 📲 Connect WhatsApp.** Paste boxes 1–4 (access token, Phone number ID, App ID, App secret) and the **Web app address** (your Web app URL from Part 1, ending in `/exec`), then press **Connect and test**. Saqi checks them, finds your WhatsApp account and number by itself, and shows **4 values for Cloudflare**. Keep that window open.
2. **dash.cloudflare.com** → sign up (free) → **Workers & Pages → Create → Start with Hello World** → name it `saqi-relay` → **Deploy**.
3. **Edit code:** delete everything, paste [`relay/worker.js`](../relay/worker.js), and **Deploy**.
4. **Settings → Variables and Secrets → Add:** add the 4 values from step 1 (`APPS_SCRIPT_URL`, `RELAY_SECRET`, `WA_VERIFY_TOKEN`, `WA_APP_SECRET`), each as type **Secret**, then **Deploy**.
5. Copy the Worker's address from its page: `https://saqi-relay.<you>.workers.dev`.

*With the command line instead:* `cd relay && npx wrangler deploy`, then `npx wrangler secret put NAME` for each of the four.

### C · Connect (2 min)

1. Back in **📲 Connect WhatsApp:** put the relay address in **box 5** and your own WhatsApp number in **box 6** (it must be in the *To* list). Press **Connect and test**.
2. Saqi now:
   - tests the relay with a message signed like Meta's, all the way to the Sheet;
   - tells Meta to send WhatsApp messages to the relay and connects your WhatsApp account to the app, so you don't fill in Meta's webhook page;
   - submits the wake-up template in 5 languages ([WHATSAPP_TEMPLATES.md](WHATSAPP_TEMPLATES.md));
   - starts the clock and sends you a *hello_world* message.
3. Every line ✅ means you're done. A ❌ line says exactly what to change: usually one Cloudflare value. Fix it and press Connect again; it is always safe to repeat.

Run it again whenever something changes: a permanent token, a new Apps Script deployment, or a new relay. **💧 Saqi → Check everything** re-tests the whole path at any time.

## Part 4 · First real conversation (10 min)

1. On your phone, **reply** to the *hello_world* message with anything. This opens WhatsApp's 24-hour window.
2. Open your web app → **Set up my farm.** Enter your own number as the owner, add one valve, and set a start time 3 minutes from now.
3. On the result screen:
   - Press **Open WhatsApp as the owner** and send the prefilled `OWNER CODE PIN`. You get the owner welcome.
   - On a second phone (also in the *To* list), scan the worker QR code and send `JOIN CODE`. Pick a language, then text, voice or both.
4. At the start time the worker gets the plan with **▶️ START**. Tap it and the minutes count down. To finish quickly, tap **⏹️ STOP** early.
5. Look at the **Runs** and **Log** sheets and at the dashboard: every step is recorded.

## Part 5 · Optional extras

- **Voice notes.**
  - Record the 10 short lines in [voice/scripts.json](../voice/scripts.json) for each language. Real voices of people the workers trust work best.
  - Then run `npm run voice` (needs ffmpeg) and push. Saqi finds the clips through `SITE_URL` + `voice/manifest.json`.
  - A missing clip simply falls back to text. Details: [voice/README.md](../voice/README.md).
- **AI that understands voice notes and free text** (any of the 5 languages):
  - Get a free API key at aistudio.google.com and save it as `GEMINI_API_KEY` (💧 Saqi → Save keys).
  - Saqi then turns *"the pipe near the gate is broken"* into a problem report with an English summary for the owner.
  - It turns *"I closed the valve"* into STOP, but **always asks the worker to confirm first**.
  - Models are set in the Script Property `GEMINI_MODELS` (default `gemini-3.5-flash-lite,gemini-3.1-flash-lite`). Without a key, voice notes are forwarded to the owner.
- **Settings sheet.** Reminder times, nudges, summary time, the step-down and the formula's safety margins can all be changed there without touching code. The note in each row explains it.
- **Your own WhatsApp number** instead of the test number, so more than 5 people can use Saqi:
  1. In WhatsApp Manager, add a number that is not on the normal WhatsApp app and verify it by SMS or call.
  2. Add a payment method, because Meta charges for messages on real numbers (see Costs).
  3. Run Connect WhatsApp again with the new Phone number ID.

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| Connect WhatsApp: ❌ on one line | It stops at the first problem | Do what the line says, then press Connect again |
| "The relay's WA_VERIFY_TOKEN / WA_APP_SECRET is different" | A value was typed or pasted wrong in Cloudflare | Paste the value shown in the form again, then **Deploy** in Cloudflare |
| "The web app still runs an older copy of Saqi's code" | You pasted new code but the web app still runs the old version | Deploy → Manage deployments → ✏️ Edit → Version: **New version** → Deploy. Do this every time you paste new code |
| "…does not reach Saqi" | `APPS_SCRIPT_URL` or `RELAY_SECRET` is wrong in Cloudflare, or the web app access is not *Anyone* | Paste both again. Check Deploy → Manage deployments → Who has access: **Anyone**. Cloudflare → saqi-relay → *Logs* shows the reason |
| "Meta could not set the webhook" | Meta could not reach the relay yet | Wait a minute after **Deploy** in Cloudflare and press Connect again. By hand: App dashboard → WhatsApp → Configuration → Callback URL = relay address, Verify token = `WA_VERIFY_TOKEN`, then subscribe the `messages` field |
| E-mail "not in your allowed list" (131030) | Test number, recipient not added | Meta → API Setup → To → add the number |
| E-mail "token has expired" (190) | The 24-hour token | Make the permanent token (Part 3 · A, step 5) and run Connect WhatsApp with it |
| Web app: "asks for a Google login" | Deployment access is not *Anyone*, or Google gave Saqi the private `/dev` address | Deploy → Manage deployments → Edit → Who has access: **Anyone**. Copy the **Web app URL** (ends in `/exec`) into Connect WhatsApp's **Web app address** box |
| Worker gets nothing in the morning | Clock not running, or the 24-hour window closed | Check everything → "Clock is running"; ask the worker to send *hi*. The wake-up template helps once Meta approves it |
| Times are off by hours | Manifest not pasted | Paste `appsscript.json` (Part 1, step 3). The sheet's time zone must be Asia/Dubai |
| Weather "monthly average" in messages | Open-Meteo unreachable | Nothing to do: Saqi recovers by itself and says so |

## Costs and free limits

- **Google:** triggers 90 min/day on a personal account (Saqi's idle minute uses a fraction of a second), 20,000 URL fetches/day, 100 e-mails/day.
- **Cloudflare:** 100,000 requests/day on the free plan.
- **Open-Meteo:** 10,000 calls/day, non-commercial use.
- **WhatsApp, test number:** free. It needs no payment method, and it can message up to 5 numbers. That is enough for the hackathon, testers and a first pilot farm.
- **WhatsApp, your own number:** Meta's prices changed on 1 October 2026.
  - Replies inside the 24-hour window are free for the first **1,000 a month per WhatsApp number**. After that, Meta charges per message at the UAE rate.
  - Template messages, like the wake-up template, are charged per message.
  - A normal day is roughly 4–6 Saqi messages per valve, plus the owner's evening report. Voice users also get a voice clip.
  - Our 3-day stress test, which deliberately piles on problems, voice notes and reminders, averaged about 40 messages per farm per day.
  - So one number's free allowance covers one busy farm or a few quiet ones. Check Meta's current rate card before scaling up.
