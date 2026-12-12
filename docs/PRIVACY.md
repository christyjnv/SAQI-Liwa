# Privacy — what Saqi keeps, and who can see it

| Data | Why | Where | Who sees it |
|---|---|---|---|
| Owner: name, WhatsApp number, e-mail, farm location and setup | To plan watering and send reports | The farm's Google Sheet (owner's account) | The owner and whoever runs the Saqi account |
| Worker: WhatsApp number, WhatsApp profile name, language, text/voice choice | To send the plan in the right way | Same sheet, *Contacts* tab | Same |
| Watering times, minutes, litres, problems, bottle tests | The core record; savings | *Runs*, *Problems*, *Tests* tabs | Same |
| Message log: short previews of messages, kept for the last 5,000 rows | To fix problems and to prove the system works | *Log* tab (trimmed every night) | Same |
| Photos and voice notes from workers | Forwarded to the owner, not stored by Saqi | WhatsApp (and the owner's e-mail if WhatsApp cannot reach them) | The owner |

- **Joining is the worker's own action** (sending `JOIN`), and the welcome message explains what is kept. **`LEAVE`** stops all messages at once. The owner can also remove a person on the web app.
- **Passwords:** the owner's PIN is stored only as a salted hash. Web sessions are signed and end after 30 days, or at once when the PIN changes.
- **Third parties:**
  - WhatsApp messages travel through Meta (WhatsApp Cloud API).
  - The relay passes webhooks through Cloudflare without storing them.
  - Weather requests send only the farm's coordinates to Open-Meteo.
  - Only if the optional AI is on, voice notes and free text go to Google's Gemini API (see [AI_TOOLS.md](AI_TOOLS.md)).
- **Saqi sells nothing and shows no ads.** It sends only messages about watering.
- **Deleting a farm:** remove its rows from the sheet (Farms, Zones, Contacts, Runs, Problems, Tests), or delete the whole spreadsheet.
