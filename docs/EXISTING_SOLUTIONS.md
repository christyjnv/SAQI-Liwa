# What exists already, and the gap Saqi fills

| Approach | Examples | Strength | Why it does not solve the daily problem in a Liwa date farm |
|---|---|---|---|
| Sensor-based smart irrigation | Systems promoted with ADAFSA that track soil moisture and temperature ([Gulf News](https://gulfnews.com/uae/environment/new-uae-farming-tech-cuts-energy-by-60-and-saves-water-1.500515546)); IoT valve controllers | Precise and automatic | Hardware cost per farm, installation, calibration, theft and dust, and technicians in a remote area. Many small farms will not buy it |
| Research water calculators | EAD with NZ Plant & Food Research (sap-flow studies, crop water allocations under Abu Dhabi's groundwater law) | Scientifically sound; Saqi's formula comes from this work ([RESEARCH.md](RESEARCH.md)) | Built for policy and planning, not for the worker who opens the valve at 5:30 am |
| Farm advice apps (UAE) | *My FarmWell* (groundwater, irrigation calculator, chatbot; [App Store](https://apps.apple.com/us/app/-/id6743693834)); *Fesilah* (farm advice, "Dr. Fesilah"; [Aletihad](https://en.aletihad.ae/news/culture/4590654/now--farmers-get-expert-agri-advice-at-their-fingertips)); *Smart Palm* (palm-by-palm records; Aletihad, 23 July 2026, “From scanning dates to mapping palm trees, Emirati innovators put AI to work at farms”) | Useful for owners | Need an app installed and reading in English or Arabic. The daily valve timing is not closed by the worker's own taps |
| WhatsApp advice bots for farmers (abroad) | *Kissan-Dost*, Pakistan: sensors + WhatsApp text/voice ([arXiv](https://arxiv.org/html/2602.08593v1)); *PaddyMitra*, IRRI, India ([AgTechNavigator](https://www.agtechnavigator.com/Article/2025/11/13/irris-paddymitra-show-how-inclusive-design-can-empower-farmers)); *Farmer.Chat* ([Digital Green](https://digitalgreen.org/farmer.chat/)) | Prove that WhatsApp + voice + local language works for farmers | Advice for crops elsewhere, or sensor-dependent. None times date-palm valves from UAE research, and none measures water with START/STOP |
| Fixed timers / habit | The common practice: the same minutes every day | Simple | Ignores weather and season: the same ≈ 275 L in January as in June. Research found farms applying about 3 × what palms use |

## Saqi's position

1. **Worker-level.** The message goes to the person at the valve, in Urdu, Hindi, Bengali, Arabic or English, as text or voice, with big buttons and coloured valves.
2. **Weather-driven every day,** using UAE date-palm research rather than a generic crop factor.
3. **Measures without hardware.** START/STOP taps plus a bottle test of one dripper give real litres. Late taps are double-checked; doubtful runs are excluded from savings.
4. **Zero cost and zero installation.** WhatsApp, a free Google Sheet, a free Cloudflare Worker, GitHub Pages.
5. **Complementary.** If a farm later adds a flow meter or a soil sensor, it can feed the same sheet. Saqi does not compete with EAD's allocation work; it is a way to make it happen in the field.
