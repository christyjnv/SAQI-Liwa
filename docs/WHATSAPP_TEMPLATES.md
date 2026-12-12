# The optional wake-up template

WhatsApp lets a business send normal messages only within **24 hours of the person's last message**. Saqi keeps that window open by design, because every reminder has buttons and any tap reopens it. If a worker goes silent for a day (for example, a day off), the next morning's plan cannot be sent as a normal message. Saqi then:

1. sends the **approved template** below, if you set one up, and
2. when the worker taps its button, sends the real plan with ▶️ START,
3. or, without a template, tells the owner on WhatsApp or by e-mail: *"Saqi cannot reach Raju… ask him to send hi."*

Saqi never sends a normal message outside the window: the backend checks first, and if WhatsApp still rejects one later (error 131047), Saqi switches to the same fallback.

## Create it

**The easy way:** 💧 Saqi → 📲 Connect WhatsApp submits it to Meta for you in all 5 languages and saves the name. Check everything shows when Meta approves it.

**By hand** (WhatsApp Manager → Message templates → Create template):

- **Category:** Utility
- **Name:** `saqi_wake`. Save this name in 💧 Saqi → Save keys → `WAKE_TEMPLATE` (Connect WhatsApp does this for you).
- **Languages:** add all five to the same template: English, Arabic, Urdu, Hindi, Bengali.
- **Body:** one variable, `{{1}}` = the farm's name. Sample value for review: `Al Nakheel Farm`.
- **Button:** *Quick reply*, one button.

| Language (code) | Body | Quick-reply button |
|---|---|---|
| English (`en`) | Saqi: your watering plan for {{1}} is ready. Tap the button to see today's valves and minutes. | Show plan |
| Arabic (`ar`) | ساقي: خطة الري لمزرعة {{1}} جاهزة. اضغط الزر لترى المحابس والدقائق اليوم. | اعرض الخطة |
| Urdu (`ur`) | ساقی: {{1}} کے لیے پانی کا پلان تیار ہے۔ آج کے والو اور منٹ دیکھنے کے لیے بٹن دبائیں۔ | پلان دکھائیں |
| Hindi (`hi`) | साक़ी: {{1}} के लिए पानी का प्लान तैयार है। आज के वाल्व और मिनट देखने के लिए बटन दबाएँ। | प्लान दिखाएँ |
| Bengali (`bn`) | সাকি: {{1}}-এর জন্য পানির পরিকল্পনা তৈরি। আজকের ভাল্ব আর মিনিট দেখতে বোতাম চাপুন। | পরিকল্পনা দেখুন |

If you created English as **English (US)** (`en_US`), also set the Script Property `WAKE_LANGS` to
`en=en_US,ar=ar,ur=ur,hi=hi,bn=bn`. Each pair is Saqi's language = the template's language code.

Approval usually takes minutes to a day. Until it is approved, Saqi uses the owner fallback automatically.

## Cost

- With the test number during the hackathon, nothing is charged.
- On a real number (Meta's prices since 1 October 2026): replies inside the 24-hour window are free up to 1,000 a month per number, then charged per message.
- Utility templates such as this one are charged per message on a real number, inside or outside the window.
- With normal daily use (a tap every day), the template is rarely needed.
