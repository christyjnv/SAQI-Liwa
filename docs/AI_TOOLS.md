# AI tools — what was used, and how

## While building
- **Claude (Anthropic)** helped write the code, the automated tests, the documentation and the first drafts of the Urdu, Hindi, Bengali and Arabic messages.
- Everything is checked by automated tests (`npm test`, `npm run test:browser`), which run the real backend against simulated farm days and enforce WhatsApp's limits.
- **Translations still need native speakers.** Machine-drafted text can be grammatical and still sound unnatural to a farm worker. Before the pilot, have each language checked, ideally by a worker who speaks it, and record who checked it here:

| Language | Checked by (name, relation) | Date | Changes made |
|---|---|---|---|
| العربية | | | |
| اردو | | | |
| हिन्दी | | | |
| বাংলা | | | |

## Inside Saqi (optional, off by default)
- With a `GEMINI_API_KEY`, Saqi sends a worker's **voice note** or **free text** to Google's Gemini API, together with today's valve names and statuses for that worker. It sends no phone numbers and no other people's data.
- Gemini returns a structured guess: start / stop / minutes / problem / question.
- **Saqi never acts on the AI alone.** START, STOP and reported minutes are confirmed by the worker with a ✅ / ❌ button first.
- Problem reports go to the owner with an English summary and the original voice note.
- If the AI fails or answers nonsense, Saqi falls back to its menu. This is tested.
- All irrigation amounts come from the formula in [RESEARCH.md](RESEARCH.md), never from the AI. The AI is told not to invent water amounts.
