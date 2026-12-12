# Voice notes — record once, used every day

Workers who chose **🔊 Voice** or **📝🔊 Both** get a short voice note before the message with the big buttons. The numbers (minutes, time) stay on screen. The voice says *what to do*: "open the valve and press Start", "close it now", and so on.

There are 10 clips per language, about 5 seconds each, 50 clips in all:

| Clip | When Saqi plays it |
|---|---|
| `welcome` | After the worker chooses voice |
| `open` | The morning plan, and the reminder |
| `close` | At closing time |
| `nudge` | The valve is still open after closing time |
| `done` | After STOP |
| `skip` | No watering today (rain, or the owner paused) |
| `problem` | After a problem report |
| `missed` | "Did you water today?" |
| `test` | Bottle test instructions |
| `help` | Help |

The exact words for each language are in [scripts.json](scripts.json).

## How to record (about 20 minutes per language)
1. Ask someone who speaks the language naturally. **A worker's own voice is best**: people trust a familiar accent, and it is good proof of real involvement. Get their permission to use the recording.
2. In a quiet room, open any voice-recorder app and read one line per file, calmly. Leave half a second of silence at both ends; the tool trims it.
3. Name the files exactly as the clips and put them here: `voice/recordings/<language>/<clip>.m4a`, for example `voice/recordings/ur/open.m4a`. The languages are `en`, `ar`, `ur`, `hi`, `bn`. `.mp3`, `.wav` and `.ogg` also work.
4. Install ffmpeg once, then run `npm run voice`. It creates `voice/ur/open.ogg` and the others. These are OGG with Opus, mono: the only format WhatsApp plays as a voice note. It also updates `manifest.json`.
5. Commit and push. The raw recordings stay on your computer (`.gitignore`); only the `.ogg` files are published.

Saqi reads `manifest.json` from your site and sends only the clips listed there. A missing clip means text only, never an error. `npm run voice -- --check` shows what is still missing.

**No recorder?** A natural text-to-speech voice (for example Google AI Studio's speech generation) is acceptable for a first version. Download the audio and run the same tool. Real voices are still better for trust.
