# Sustainability — cost, scale, ownership, handover

## Running cost: free for the pilot

| Piece | Service | Free allowance (Dec 2026) | Saqi's use |
|---|---|---|---|
| Brain | Google Apps Script + Sheets (personal account) | Triggers 90 min/day, 20,000 URL fetches/day, 100 e-mails/day | An idle minute does not even open the sheet; a WhatsApp event takes a few seconds |
| Relay | Cloudflare Workers Free | 100,000 requests/day, 10 ms CPU per request | One signature check per webhook; "sent/delivered" receipts are dropped |
| Web app | GitHub Pages | Free for public repositories | One static `index.html` plus voice clips |
| Weather | Open-Meteo | Non-commercial: under 10,000 calls/day, CC BY 4.0 | About 1 call per farm per 3 hours (cached) |
| Messaging | WhatsApp Cloud API | Test number: free, up to 5 phones. Real number (prices since 1 Oct 2026): 1,000 free replies a month per number, then a per-message charge; templates are always charged | A normal day is about 4–6 messages per valve plus the evening report. Daily taps keep the 24-hour window open, so the paid template is rarely needed |
| AI (optional) | Gemini API free tier | Hundreds of requests/day on Flash-Lite | Only for voice notes and free text; capped at 30 per person per day |

**What it costs beyond the pilot.** Everything except WhatsApp stays free. A real WhatsApp number covers one busy farm or a few quiet ones within Meta's 1,000 free replies a month. Our 3-day stress test, which deliberately piles on problems and voice notes, averaged about 40 messages per farm per day. Above that, Meta charges per message at the UAE rate: check Meta's current rate card before quoting a figure.

**Rough capacity of one free Google account:** about 30–50 farms, or 200–300 valves. This is an estimate from the trigger-time quota: each valve-day causes about 6 events of 1–3 seconds. Beyond that, move the same code to a Google Workspace account (6 hours of triggers a day) or give each cooperative its own copy. No code changes are needed either way.

## Who owns what
- **The farm owner's data lives in one Google Sheet,** readable and exportable: farms, valves, every watering, problems, tests, weather and the message log. Nothing is locked in.
- **No hardware** means nothing to break, steal, calibrate or replace in the sand.
- **The code is MIT-licensed.** EAD, ICBA, ADAFSA or a farmers' cooperative could host it for many farms without permission or fees.

## Keeping it alive

| Task | How often | Who |
|---|---|---|
| WhatsApp token | Never expires if it is a System User token | Set once |
| Check the Log sheet and the "Saqi needs attention" e-mails | Weekly | Whoever runs the Saqi Google account |
| Re-run the bottle test | Each season, or after cleaning drippers | Worker, from the WhatsApp menu |
| Update valves (palms, size, start times) | When the farm changes | Owner, on the web app |
| Update the code | Rarely | `npm test` → paste `backend/Code.gs` → *Manage deployments → New version* |

## Going from pilot to production
1. **A real WhatsApp number.** Verify the business in Meta Business Manager and register the number. This lifts the 5-recipient limit of the test number.
2. **Commercial use.** If Saqi is ever sold, Open-Meteo's free API is no longer allowed: take their paid plan, or use official UAE weather data (NCM).
3. **Partners.** EAD and ICBA already hold the research and the farmer relationships, and ADAFSA runs extension services. Saqi is a delivery channel for their guidance (see [partnership/](../partnership/README.md)).

## Environmental effect
- **Water.** In the worked example (see [RESEARCH.md](RESEARCH.md)), ≈ 32 m³ is saved per mature palm per year compared with a fixed 275 L/day, mostly outside summer.
- **Energy.** Every cubic metre not pumped from a deep well is diesel or electricity not used. Shorter runs also mean less pump wear.
- **Groundwater quality.** Over-irrigation with saline water raises salt in the soil and drains to the aquifer. Matching water to need, with a measured leaching fraction, is the recommended practice.
