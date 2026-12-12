# Remote pilot plan — real proof without driving to Liwa

Committee review: **21–23 December**. Saqi runs on WhatsApp, so a pilot needs a phone call, not a trip.

## Who
- **One owner** in Liwa or Madinat Zayed, reached through family, friends, school or a farmers' group: one person who knows one farmer is enough.
- **1–3 workers** on that farm, with a phone that has WhatsApp.
- **Consent first.** Before anything starts, read the consent text below to the owner and the workers in their language. Their numbers must be added to the test number's "To" list, which they confirm themselves with a code.

> *Consent (read aloud):* "Saqi is a student project for the Tatweer hackathon. It sends WhatsApp messages about watering. It saves your phone number, your name on WhatsApp and the times you water, and only the farm owner and our team can see them. You can stop any time by sending LEAVE. We will not share your number. We may show anonymous numbers, like litres saved, in our project. Is that OK?"

## Timeline

| Day | What | Proof created |
|---|---|---|
| Dec 11–12 | Phone/video call with the owner. Fill the web form together: valves, palms, size by shade, drippers, **usual minutes** (the baseline). The worker joins with `JOIN`. Send the worker QR card as a photo (web app → People → 🖨 Print a worker card) | Screenshots: web form, owner welcome, worker join in their language |
| Dec 12–13 | **Bottle test** on each valve (worker, about 10 minutes) | Tests sheet rows; photo of the bottle under the dripper |
| Dec 13–19 | Saqi runs daily. Week 1 step-down: at most 25 % below usual | Runs sheet (planned vs actual), evening reports, Log sheet (messages delivered and read) |
| Dec 15 and 18 | Two 5-minute check-in calls: anything confusing? Voice or text? | Notes in `proof/feedback/` |
| Dec 19–20 | Short survey (below) in each person's language; export anonymised data; write the results honestly, including problems | `proof/usage/`, `proof/feedback/`, updated README |

## What we measure (from the sheet; no extra work)
- **Litres used vs usual** per day and in total: the dashboard's "Water saved" tab, or CSV download.
- **On-time STOP rate:** share of runs stopped within 10 minutes of closing time.
- **Response:** minutes from the plan message to START.
- **Problems reported** (leaks, blocked drippers) and how fast they were fixed.
- **Messages:** sent, delivered and read (Log sheet).
- **Weather vs plan:** ETo per day next to the minutes per day. Hot days should mean more minutes, cool days fewer; this shows the system reacts.

## Survey (3 questions, by voice or text, in their language)
1. Were Saqi's messages easy to understand? (yes / mostly / no)
2. Did the palms look normal this week? (yes / no — what did you see?)
3. Would you keep using Saqi? (yes / no — why?)

## Rules for honest proof
- Report what happened, including missed days and confusion. Judges trust honest pilots.
- One week is too short for any claim about yield. Claim only water, timing and usability.
- Anonymise before publishing: no phone numbers, no faces without written consent. See [proof/README.md](../proof/README.md).
- If no farm can join in time, say so. The repository still shows the working system: tests, transcripts and screenshots, plus the outreach record in `partnership/tracker.csv`.
