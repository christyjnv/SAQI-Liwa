# Real conversations

These are produced by the real `backend/Code.gs`, running in the test world (`tests/world.js`) with a fake clock and a fake WhatsApp that enforces WhatsApp's rules. Nothing is typed by hand. Regenerate with `node tools/transcript.js`.

Buttons are shown in [square brackets]. Phone numbers and the PIN are examples.

## 1 · A normal day — Urdu-speaking worker, Arabic-speaking owner

Farm created on the web app at 04:00: one valve 🔵, 120 mature palms, 4 drippers × 8 L/h each, usually watered 480 min. Weather that day: ETo 5.0 mm, 30 °C.

**04:00 · Owner sends** `OWNER 3G67Q ••••••` (link from the web app)

> **Saqi → Hamad (owner):** ✅ أنت صاحب *Al Nakheel Farm* في ساقي.  
> كل مساء الساعة 7:00 م أرسل لك تقريرًا قصيرًا، وأنبّهك إذا بقي محبس مفتوحًا أو لم يُسقَ.  
> اكتب *القائمة* للخيارات. [📋 القائمة]

**04:00 · Worker scans the QR code and sends** `JOIN 3G67Q`

> **Saqi → Raju (worker):** 👋 *Saqi* 💧  
> Choose your language · اختر لغتك · اپنی زبان چنیں · अपनी भाषा चुनें · আপনার ভাষা বেছে নিন [English | العربية | اردو | हिन्दी | বাংলা]

**Worker taps** اردو

> **Saqi → Raju (worker):** ✅ آپ *Al Nakheel Farm* میں شامل ہو گئے۔  
> میں ساقی ہوں 💧۔ ہر روز بتاؤں گا کہ ہر والو کب کھولنا ہے اور کب بند کرنا ہے۔ بس بٹن دبائیں۔  
> کسی بھی وقت *مینو* لکھیں۔  
>   
> 🔒 ساقی آپ کا نمبر اور پانی کے اوقات فارم کے مالک کے لیے محفوظ رکھتا ہے۔ بند کرنے کے لیے *LEAVE* بھیجیں۔

> **Saqi → Raju (worker):** پیغام کیسے بھیجوں؟  
> 📝 *تحریر* – آپ پڑھیں  
> 🔊 *آواز* – آپ سنیں  
> 📝🔊 *دونوں* [📝 تحریر | 🔊 آواز | 📝🔊 دونوں]

> **Saqi → Hamad (owner):** 👷 *Raju (worker)* انضم إلى Al Nakheel Farm في ساقي (اردو). [📋 القائمة]

**Worker taps** 📝 تحریر

> **Saqi → Raju (worker):** ✅ ٹھیک ہے، میں لکھے ہوئے پیغام بھیجوں گا۔

> **Saqi → Raju (worker):** ✅ ابھی کچھ نہیں کرنا۔  
> اگلا: 🔵 نیلا · North – صبح 5:30۔ [📋 مینو]

**05:30 · Saqi's clock sends the plan**

> **Saqi → Raju (worker):** 💧 *پانی کا وقت*  
> 🔵 *نیلا · North* · 120 درخت  
> ⏱️ *257 منٹ* کے لیے کھولیں  
> (ہر درخت کو 137 لیٹر)  
> 🌡️ آج: 30°C [▶️ شروع | ⏰ 15 منٹ بعد | ❌ آج نہیں ہو سکتا]

**05:32 · Worker opens the valve and taps** ▶️ شروع

> **Saqi → Raju (worker):** ✅ صبح 5:32 پر شروع ہوا۔  
> ⏰ 🔵 *نیلا · North* کو *صبح 9:49* پر بند کریں (257 منٹ)۔  
> میں یاد دلاؤں گا۔ [⏹️ بند | ⚠️ مسئلہ]

**…Saqi waits. At closing time:**

> **Saqi → Raju (worker):** ⏰ *وقت پورا!*  
> 🔵 *نیلا · North* ابھی بند کریں، پھر "بند" دبائیں۔ [⏹️ بند | ⚠️ مسئلہ]

**09:50 · Worker closes the valve and taps** ⏹️ بند

> **Saqi → Raju (worker):** 👍 *ہو گیا!* 🔵 نیلا · North  
> ⏱️ 258 منٹ · 💧 16,512 لیٹر  
> 🌱 آج آپ نے *14,208 لیٹر* پانی بچایا۔ شکریہ!

**19:00 · Owner's evening report**

> **Saqi → Hamad (owner):** 📊 *Al Nakheel Farm* – 10/12  
> ✅ المحابس المنجزة: 1 من 1  
> 💧 الماء المستخدم: 16,512 لتر  
> 📏 المعتاد: 30,720 لتر  
> 🌱 التوفير: *14,208 لتر* (46%)  
> ⚠️ مشاكل مفتوحة: 0  
> 🌡️ غدًا: 30°م، ETo 5 ملم  
>   
> 📋 *Al Nakheel Farm*  
> ✅ 🔵 الأزرق · North: 258′ · 16,512 L [👍 تمام | 📋 القائمة]


## 2 · Valve left open — Bengali-speaking worker, English-speaking owner

**05:30 · Plan**

> **Saqi → Rahim (worker):** 💧 *পানি দেওয়ার সময়*  
> 🔵 *নীল · North* · 60টি গাছ  
> ⏱️ *257 মিনিট* খুলে রাখুন  
> (প্রতিটি গাছে 137 লিটার)  
> 🌡️ আজ: 30°C [▶️ শুরু | ⏰ 15 মিনিট পরে | ❌ আজ পারব না]

**05:30 · Worker taps** ▶️ শুরু

> **Saqi → Rahim (worker):** ✅ ভোর 5:30-এ শুরু হয়েছে।  
> ⏰ 🔵 *নীল · North* বন্ধ করুন *সকাল 9:47*-এ (257 মিনিট)।  
> আমি মনে করিয়ে দেব। [⏹️ বন্ধ | ⚠️ সমস্যা]

**Closing time passes; nobody taps STOP. Saqi nudges three times and tells the owner after 15 minutes:**

> **Saqi → Rahim (worker):** ⏰ *সময় শেষ!*  
> 🔵 *নীল · North* এখনই বন্ধ করুন, তারপর "বন্ধ" চাপুন। [⏹️ বন্ধ | ⚠️ সমস্যা]

> **Saqi → Rahim (worker):** ❗ 🔵 *নীল · North* এখনও খোলা – 5 মিনিট বেশি।  
> দয়া করে এখনই বন্ধ করুন। [⏹️ বন্ধ]

> **Saqi → Rahim (worker):** ❗ 🔵 *নীল · North* এখনও খোলা – 10 মিনিট বেশি।  
> দয়া করে এখনই বন্ধ করুন। [⏹️ বন্ধ]

> **Saqi → Hamad (owner):** ⚠️ Al Nakheel Farm: 🔵 *Blue · North* is still open 15 min after time (about 480 L extra).  
> Worker: Rahim (worker) [📋 Menu]

> **Saqi → Rahim (worker):** ❗ 🔵 *নীল · North* এখনও খোলা – 15 মিনিট বেশি।  
> দয়া করে এখনই বন্ধ করুন। [⏹️ বন্ধ]

**10:12 · Worker finally types** বন্ধ

> **Saqi → Rahim (worker):** 👍 *হয়ে গেছে!* 🔵 নীল · North  
> ⏱️ 282 মিনিট · 💧 9,024 লিটার  
> 🌱 আজ আপনি *576 লিটার* পানি বাঁচিয়েছেন। ধন্যবাদ!

> **Saqi → Rahim (worker):** আপনি কি সময়মতো (সকাল 9:47) বন্ধ করেছিলেন? [✅ হ্যাঁ, সময়মতো | ⏱️ না, এইমাত্র]

**Worker taps** ✅ হ্যাঁ, সময়মতো *(Saqi then records the planned minutes, not the late tap)*

> **Saqi → Rahim (worker):** 👍 ধন্যবাদ! রাখা হলো: 257 মিনিট।

