/* <SHARED> -- one copy of the logic, used by BOTH the Apps Script backend and the web app.
 * Edit src/shared.js, then run `npm run build` (it copies this block into Code.gs and index.html).
 * Every number in SQ_MODEL is explained, with its source, in docs/RESEARCH.md. */
var SQ_VERSION = "1.0.0";

/* ------------------------------------------------------------------ 1. The water model */
var SQ_MODEL = {
  coef: 0.95,        // palm water use ETc = 0.95 x LI x ETo   (Al-Muaini et al. 2019, Agric. Water Manage. 223)
  safety: 0.25,      // + 25 % safety margin                    (same paper: irrigate 1.5 x ETc)
  leachMin: 0.25,    // + 25 % to wash salt down                (same paper)
  maxEce: 32,        // date palm: soil salinity where yield reaches zero, dS/m (FAO-29, Table 4)
  defaultSpacing: 8, // metres between palms (8 x 8 m = 64 m2, as in the ICBA trials)
  defaultLi: 0.30,   // "mature, well pruned": about a third of the ground shaded at midday
  rainMinMm: 2,      // smaller showers evaporate from hot sand: no credit
  rainShare: 0.5,    // half of a real shower is counted
  rainLiFull: 0.3,   // palms with this much shade or more use rain on their whole area
  carryShare: 0.5,   // half of yesterday's shortfall (or excess) is carried over ...
  carryCap: 0.25,    // ... but never more than 25 % of today's amount
  skipShare: 0.15,   // if rain leaves less than 15 % of the need: no watering today
  ramp: [0.75, 0.6], // step-down: week 1 at most 25 % below the usual amount, week 2 at most 40 %
  minMin: 3,         // shortest run Saqi will ask for, minutes
  maxMin: 720        // longest run Saqi will ask for (12 h); longer means the flow figure is wrong
};

/* Approximate long-term ETo for inland Abu Dhabi, mm/day, Jan..Dec. Used ONLY when the live
 * forecast and the cached forecast are both unavailable; messages then say so. */
var SQ_ET0_MONTH = [3.5, 4.4, 5.8, 7.5, 9.2, 10.2, 10.0, 9.4, 8.0, 6.2, 4.5, 3.6];

/* How much of the ground is shaded at midday = light interception (LI), the input the research uses. */
var SQ_SHADE = [
  { li: 0.10, icon: "🌱", en: "Young offshoots (1–3 years) – very little shade", ar: "فسائل صغيرة (1–3 سنوات) – ظل قليل جدًا" },
  { li: 0.20, icon: "🌿", en: "Small palms (4–6 years) – about 1/5 of the ground shaded", ar: "نخيل صغير (4–6 سنوات) – حوالي خُمس الأرض في الظل" },
  { li: 0.30, icon: "🌴", en: "Mature, well pruned – about 1/3 shaded", ar: "نخيل كبير مقلّم – حوالي ثلث الأرض في الظل" },
  { li: 0.50, icon: "🌴🌴", en: "Mature, big crowns – about half shaded", ar: "نخيل كبير برؤوس كبيرة – حوالي نصف الأرض في الظل" },
  { li: 0.70, icon: "🌳", en: "Very dense – most of the ground shaded", ar: "كثيف جدًا – معظم الأرض في الظل" }
];

function sqClamp_(x, lo, hi) { x = Number(x); if (!isFinite(x)) return lo; return Math.min(hi, Math.max(lo, x)); }
function sqRound_(x, d) { var p = Math.pow(10, d || 0); return Math.round((Number(x) || 0) * p) / p; }

/* Extra water to wash salt below the roots. 25 % (Al-Muaini et al.), more for very salty water:
 * FAO-29 drip formula LR = ECw / (2 x maxECe). The two agree up to 16 dS/m. */
function sqLeach_(ec, m) { m = m || SQ_MODEL; var e = Math.max(0, Number(ec) || 0); return Math.max(m.leachMin, e / (2 * m.maxEce)); }

/* Litres one palm uses on a day with reference evapotranspiration et0 (mm). */
function sqEtcL_(et0, li, area, m) { m = m || SQ_MODEL; return m.coef * li * Math.max(0, Number(et0) || 0) * area; }

/* The whole daily plan for one valve. All litres are PER PALM.
 * o = { et0, rain, ec, li, area, lpm, usualL, yPlanL, yActualL, rampDay, model } */
function sqPlan_(o) {
  var m = o.model || SQ_MODEL;
  var li = sqClamp_(o.li == null || o.li === "" ? m.defaultLi : o.li, 0.03, 0.95);
  var area = sqClamp_(o.area == null || o.area === "" ? m.defaultSpacing * m.defaultSpacing : o.area, 4, 400);
  var et0 = Math.max(0, Number(o.et0) || 0);
  var rain = Math.max(0, Number(o.rain) || 0);
  var notes = [];
  var etcL = sqEtcL_(et0, li, area, m);
  var leach = sqLeach_(o.ec, m);
  var factor = 1 + m.safety + leach;
  var needL = etcL * factor;
  var rainL = rain >= m.rainMinMm ? m.rainShare * rain * area * Math.min(1, li / m.rainLiFull) : 0;
  var base = Math.max(0, needL - rainL);
  var skip = rainL > 0 && needL > 0 && base < m.skipShare * needL;
  if (rainL > 0) notes.push(skip ? "rain_skip" : "rain");
  var carryL = 0;
  if (!skip && o.yPlanL != null && o.yActualL != null && o.yPlanL !== "" && o.yActualL !== "") {
    carryL = sqClamp_(m.carryShare * (Number(o.yPlanL) - Number(o.yActualL)), -m.carryCap * base, m.carryCap * base);
    if (carryL >= 1) notes.push("carry_more"); else if (carryL <= -1) notes.push("carry_less"); else carryL = 0;
  }
  var planL = skip ? 0 : Math.max(0, base + carryL);
  var rampL = 0, usualL = Number(o.usualL) || 0;
  if (!skip && usualL > 0 && o.rampDay != null && o.rampDay !== "" && Number(o.rampDay) >= 0) {
    var wk = Math.floor(Number(o.rampDay) / 7);
    if (wk < m.ramp.length && planL < usualL * m.ramp[wk]) { rampL = usualL * m.ramp[wk] - planL; planL += rampL; notes.push("ramp"); }
  }
  var lpm = Number(o.lpm) || 0, minutes = null;
  if (!skip) {
    if (lpm > 0) {
      minutes = Math.round(planL / lpm);
      if (minutes > m.maxMin) { minutes = m.maxMin; notes.push("cap"); }
      if (minutes < m.minMin) minutes = m.minMin;
    } else notes.push("no_flow");
  } else minutes = 0;
  if (Number(o.ec) > 10) notes.push(Number(o.ec) > 20 ? "very_salty" : "salty");
  return {
    li: li, area: area, et0: sqRound_(et0, 2), rain: sqRound_(rain, 1), etcL: sqRound_(etcL, 1), leach: sqRound_(leach, 3),
    factor: sqRound_(factor, 3), needL: sqRound_(needL, 1), rainL: sqRound_(rainL, 1), carryL: sqRound_(carryL, 1),
    rampL: sqRound_(rampL, 1), planL: sqRound_(planL, 1), minutes: minutes, skip: skip, notes: notes
  };
}

/* Water test: litres caught from ONE dripper in `seconds` -> litres per hour of that dripper. */
function sqTestLph_(litres, seconds) { var s = Number(seconds), l = Number(litres); if (!(s > 0) || !(l > 0)) return 0; return l * 3600 / s; }
function sqMedian_(a) { var b = a.filter(function (x) { return isFinite(x) && x > 0; }).sort(function (x, y) { return x - y; }); if (!b.length) return 0; var h = Math.floor(b.length / 2); return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; }
var SQ_TEST = { minSec: 20, maxSec: 3600 };   // faster than 20 s is too inaccurate; over an hour, something went wrong
var SQ_CONTAINERS = { k05: 0.5, k15: 1.5, k10: 10 };

/* ------------------------------------------------------------------ 2. Small helpers */
var SQ_LANGS = ["en", "ar", "ur", "hi", "bn"];
var SQ_RTL = { ar: true, ur: true };
var SQ_COLOURS = {
  blue:   { dot: "🔵", en: "Blue",   ar: "الأزرق",  ur: "نیلا",   hi: "नीला",   bn: "নীল" },
  red:    { dot: "🔴", en: "Red",    ar: "الأحمر",  ur: "لال",    hi: "लाल",    bn: "লাল" },
  green:  { dot: "🟢", en: "Green",  ar: "الأخضر",  ur: "ہرا",    hi: "हरा",    bn: "সবুজ" },
  yellow: { dot: "🟡", en: "Yellow", ar: "الأصفر",  ur: "پیلا",   hi: "पीला",   bn: "হলুদ" },
  purple: { dot: "🟣", en: "Purple", ar: "البنفسجي", ur: "جامنی",  hi: "बैंगनी",  bn: "বেগুনি" },
  orange: { dot: "🟠", en: "Orange", ar: "البرتقالي", ur: "نارنجی", hi: "नारंगी", bn: "কমলা" },
  white:  { dot: "⚪", en: "White",  ar: "الأبيض",  ur: "سفید",   hi: "सफ़ेद",  bn: "সাদা" },
  black:  { dot: "⚫", en: "Black",  ar: "الأسود",  ur: "کالا",   hi: "काला",   bn: "কালো" },
  brown:  { dot: "🟤", en: "Brown",  ar: "البني",   ur: "بھورا",  hi: "भूरा",   bn: "বাদামি" }
};
var SQ_COLOUR_ORDER = ["blue", "red", "green", "yellow", "purple", "orange", "white", "black", "brown"];

function sqNum_(n) { var x = Math.round(Number(n) || 0); var s = String(Math.abs(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); return (x < 0 ? "-" : "") + s; }
function sqDec_(n, d) { var x = sqRound_(n, d == null ? 1 : d); return String(x); }
function sqClean_(s, max) { return String(s == null ? "" : s).replace(/[*_~`<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 60); }
function sqColour_(c) { return SQ_COLOURS[c] || SQ_COLOURS.blue; }
/* "🔵" + "نیلا · North block": the colour word is in the reader's language, the name stays as the owner wrote it. */
function sqZoneLabel_(zone, lang) {
  var col = sqColour_(zone.colour), word = col[lang] || col.en, name = sqClean_(zone.zone_name || zone.name || "", 40);
  return name && name.toLowerCase() !== String(col.en).toLowerCase() ? word + " · " + name : word;
}
/* Clock time in the reader's style: 5:30 AM / 5:30 ص / صبح 5:30 / सुबह 5:30 / সকাল 5:30 */
function sqClock_(h, mi, lang) {
  h = Number(h); mi = Number(mi);
  var hm = (h % 12 || 12) + ":" + (mi < 10 ? "0" : "") + mi;
  if (lang === "ar") return hm + (h < 12 ? " ص" : " م");
  if (lang === "ur") return (h < 4 || h >= 20 ? "رات" : h < 12 ? "صبح" : h < 16 ? "دوپہر" : "شام") + " " + hm;
  if (lang === "hi") return (h < 4 || h >= 20 ? "रात" : h < 12 ? "सुबह" : h < 16 ? "दोपहर" : "शाम") + " " + hm;
  if (lang === "bn") return (h < 4 || h >= 20 ? "রাত" : h < 6 ? "ভোর" : h < 12 ? "সকাল" : h < 16 ? "দুপুর" : h < 18 ? "বিকেল" : "সন্ধ্যা") + " " + hm;
  return hm + (h < 12 ? " AM" : " PM");
}
/* Phone numbers -> digits with country code, as WhatsApp uses them (971501234567). UAE local formats accepted. */
function sqPhone_(raw) {
  var s = sqDigits_(String(raw == null ? "" : raw)).replace(/[^\d+]/g, "");
  if (s.indexOf("+") === 0) s = s.slice(1); else if (s.indexOf("00") === 0) s = s.slice(2);
  else if (/^05\d{8}$/.test(s)) s = "971" + s.slice(1);
  else if (/^5\d{8}$/.test(s)) s = "971" + s;
  s = s.replace(/\D/g, "");
  if (/^9710\d{8,9}$/.test(s)) s = "971" + s.slice(4);
  return /^[1-9]\d{7,14}$/.test(s) ? s : "";
}
function sqMask_(phone) { var p = String(phone || ""); return p.length > 6 ? "+" + p.slice(0, 3) + " ••• " + p.slice(-4) : p; }

/* ------------------------------------------------------------------ 3. Reading what people type */
var SQ_DIGIT_SETS = ["٠١٢٣٤٥٦٧٨٩", "۰۱۲۳۴۵۶۷۸۹", "०१२३४५६७८९", "০১২৩৪৫৬৭৮৯"];
function sqDigits_(s) {
  return String(s == null ? "" : s).replace(/[٠-٩۰-۹०-९০-৯]/g, function (ch) {
    for (var i = 0; i < SQ_DIGIT_SETS.length; i++) { var k = SQ_DIGIT_SETS[i].indexOf(ch); if (k >= 0) return String(k); }
    return ch;
  });
}
/* Fold spelling variants together: Arabic/Urdu letter forms, Hindi nukta, Bengali nukta, digits, case. */
function sqNorm_(s) {
  s = sqDigits_(String(s == null ? "" : s));
  if (s.normalize) s = s.normalize("NFC");
  s = s.toLowerCase()
    .replace(/[ً-ْٰـ]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/ک/g, "ك").replace(/[یے]/g, "ي").replace(/[ہۃھ]/g, "ه").replace(/ں/g, "ن").replace(/ۓ/g, "ي")
    .replace(/़/g, "").replace(/ँ/g, "ं")
    .replace(/[়ঁ]/g, "")
    .replace(/[\u200C\u200D\u200E\u200F\u2066-\u2069]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ").trim();
  return s;
}
var SQ_WORDS = {
  start: ["start", "go", "begin", "open", "opened", "ابدا", "بدا", "بدات", "بدء", "شغل", "شغلت", "افتح", "فتحت", "فتح", "شروع", "چالو", "کھول", "کھولا", "शुरू", "शुरु", "चालू", "खोल", "खोला", "खोल दिया", "শুরু", "চালু", "খুলেছি", "খুলুন"],
  stop: ["stop", "stopped", "done", "finish", "finished", "close", "closed", "off", "قف", "وقف", "توقف", "ايقاف", "اغلق", "اغلقت", "سكر", "سكرت", "قفلت", "اقفل", "خلاص", "انتهيت", "بند", "بند کر دیا", "بند کیا", "ختم", "बंद", "बन्द", "खत्म", "बंद कर दिया", "বন্ধ", "বন্ধ করেছি", "শেষ"],
  menu: ["menu", "options", "القائمه", "قائمه", "مينيو", "منيو", "مينو", "مینو", "मेनू", "मेन्यू", "মেনু"],
  help: ["help", "مساعده", "ساعدني", "مدد", "मदद", "সাহায্য", "হেল্প"],
  problem: ["problem", "issue", "leak", "broken", "مشكله", "عطل", "تسريب", "مسئله", "مسله", "مسئلا", "خرابي", "समस्या", "दिक्कत", "खराबी", "সমস্যা"],
  leave: ["leave", "leave saqi", "unsubscribe", "خروج", "الغاء الاشتراك", "چھوڑیں", "چھوڑ دیں", "छोड़ें", "छोड़ दें", "বাদ দিন", "ছেড়ে দিন"],
  lang: ["language", "lang", "لغه", "اللغه", "زبان", "भाषा", "ভাষা"],
  voice: ["voice", "audio", "صوت", "آواز", "आवाज़", "আওয়াজ", "ভয়েস"],
  text: ["text", "كتابه", "نص", "تحریر", "लिखकर", "লেখা", "টেক্সট"],
  both: ["both", "الاثنين", "كلاهما", "دونوں", "दोनों", "দুটোই"],
  test: ["test", "water test", "bucket", "اختبار", "فحص", "ٹیسٹ", "टेस्ट", "পরীক্ষা", "টেস্ট"],
  full: ["full", "ممتلي", "امتلا", "بھر گیا", "भर गया", "ভরে গেছে"],
  yes: ["yes", "y", "ok", "okay", "yeah", "yep", "نعم", "اي", "ايوه", "اكيد", "ہاں", "ہان", "جی", "جی ہاں", "हाँ", "हां", "जी", "জি", "হ্যাঁ", "হ্যা"],
  no: ["no", "n", "nope", "لا", "كلا", "نہیں", "نه", "नहीं", "नही", "না"],
  today: ["today", "plan", "status", "اليوم", "الخطه", "آج", "आज", "আজ", "প্ল্যান"],
  hello: ["hi", "hello", "hey", "hii", "salam", "salaam", "assalamualaikum", "السلام عليكم", "سلام", "مرحبا", "هلا", "नमस्ते", "नमस्कार", "आदाब", "আসসালামু আলাইকুম", "সালাম", "হ্যালো"],
  cancel: ["cancel", "الغاء", "منسوخ", "रद्द", "বাতিল"],
  join: ["join", "joint", "انضم", "انضمام", "اشترك", "جوائن", "جواين", "जॉइन", "जोइन", "जोईन", "জয়েন", "জইন"],
  owner: ["owner", "مالك", "المالك"]
};
var SQ_WORDS_N = null;
function sqWords_() {
  if (SQ_WORDS_N) return SQ_WORDS_N;
  SQ_WORDS_N = {};
  Object.keys(SQ_WORDS).forEach(function (k) { SQ_WORDS_N[k] = SQ_WORDS[k].map(sqNorm_).filter(function (w, i, a) { return w && a.indexOf(w) === i; }); });
  return SQ_WORDS_N;
}
/* What did they mean? -> { cmd, num, code, pin, text }
 * cmd: join | owner | start | stop | menu | help | problem | leave | lang | voice | text | both | test | full |
 *      yes | no | today | hello | cancel | number | "" */
function sqIntent_(raw) {
  var t = sqNorm_(raw), out = { cmd: "", num: null, code: "", pin: "", lang: "", text: t };
  if (!t) return out;
  var W = sqWords_(), tok = t.split(" ");
  if ((tok.length === 2 || (tok.length === 3 && SQ_LANGS.indexOf(tok[2]) >= 0)) && W.join.indexOf(tok[0]) >= 0 && /^[a-z0-9]{4,8}$/.test(tok[1])) {
    out.cmd = "join"; out.code = tok[1].toUpperCase(); out.lang = tok[2] || ""; return out;
  }
  if (tok.length === 3 && W.owner.indexOf(tok[0]) >= 0 && /^[a-z0-9]{4,8}$/.test(tok[1]) && /^\d{6}$/.test(tok[2])) { out.cmd = "owner"; out.code = tok[1].toUpperCase(); out.pin = tok[2]; return out; }
  var anyNum = t.match(/(\d{1,4})/);
  if (anyNum) out.num = Number(anyNum[1]);
  if (/^\d{1,4}(?: \S+)?$/.test(t)) { out.cmd = "number"; return out; }
  var order = ["leave", "cancel", "start", "stop", "full", "menu", "help", "problem", "lang", "voice", "text", "both", "test", "today", "hello", "yes", "no"];
  for (var i = 0; i < order.length; i++) {
    var k = order[i], list = W[k];
    for (var j = 0; j < list.length; j++) {
      var w = list[j];
      var exact = t === w, prefix = t.indexOf(w + " ") === 0 && t.split(" ").length <= 4;
      if (exact || (prefix && k !== "leave" && k !== "yes" && k !== "no" && k !== "cancel" && k !== "hello")) {
        out.cmd = k;
        return out;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ 4. Every message, in 5 languages */
var SQ_LANG_PICK = "👋 *Saqi* 💧\nChoose your language · اختر لغتك · اپنی زبان چنیں · अपनी भाषा चुनें · আপনার ভাষা বেছে নিন";
var SQ_LANG_BUTTON = "🌐 Language / لغة";
var SQ_NOT_JOINED = "👋 I am *Saqi* 💧, the watering helper for date farms. Ask your farm owner for the code, then send: *JOIN code*\n\nأنا *ساقي* 💧. اطلب الرمز من صاحب المزرعة ثم أرسل: *JOIN الرمز*\n\nمیں *ساقی* ہوں 💧۔ مالک سے کوڈ لیں اور بھیجیں: *JOIN کوڈ*\n\nमैं *साक़ी* हूँ 💧। मालिक से कोड लें और भेजें: *JOIN कोड*\n\nআমি *সাকি* 💧। মালিকের কাছ থেকে কোড নিয়ে পাঠান: *JOIN কোড*";
var SQ_BAD_CODE = "❌ {code}?\nI can't find this farm code. Please check it with the owner.\nلم أجد رمز المزرعة. تأكد منه مع صاحب المزرعة.\nیہ فارم کوڈ نہیں ملا۔ مالک سے دوبارہ پوچھیں۔\nयह फ़ार्म कोड नहीं मिला। मालिक से फिर पूछें।\nএই খামারের কোড পাওয়া যায়নি। মালিকের কাছে আবার জিজ্ঞেস করুন।";

var SQ_T = {
  en: {
    u_min: "min",
    name: "English",
    b_text: "📝 Text", b_voice: "🔊 Voice", b_both: "📝🔊 Both",
    mode_q: "How should I send my messages?\n📝 *Text* – you read\n🔊 *Voice* – you listen\n📝🔊 *Both*",
    mode_set_text: "✅ OK, I will send text messages.",
    mode_set_voice: "✅ OK, I will send voice messages, with big buttons.",
    mode_set_both: "✅ OK, I will send voice and text.",
    lang_set: "✅ Language: English",
    welcome: "✅ You joined *{farm}*.\nI am Saqi 💧. Every day I tell you when to open and close each valve. Just tap the buttons.\nType *MENU* any time.\n\n🔒 Saqi keeps your number and watering times for the farm owner. Send *LEAVE* to stop.",
    already_in: "✅ You are already in *{farm}*.",
    plan: "💧 *Time to water*\n{dot} *{zone}* · {palms} palms\n⏱️ Open for *{min} minutes*\n({lp} L for each palm)",
    b_start: "▶️ START", b_later: "⏰ 15 min later", b_cant: "❌ Can’t today",
    skip: "🌧️ *No watering today*\n{dot} *{zone}*: {why}\nKeep the valve closed. 👍",
    why_rain: "rain is expected ({mm} mm).",
    why_paused: "the owner paused watering today.",
    why_noanswer: "no reply from the worker",
    b_ok: "👍 OK",
    snoozed: "⏰ OK, I will remind you at {time}.",
    started: "✅ Started at {time}.\n⏰ Close {dot} *{zone}* at *{due}* ({min} min).\nI will remind you.",
    b_stop: "⏹️ STOP", b_problem: "⚠️ Problem",
    close_now: "⏰ *Time is up!*\nClose {dot} *{zone}* now, then tap STOP.",
    nudge: "❗ {dot} *{zone}* is still open – {over} min extra.\nPlease close it now.",
    done: "👍 *Done!* {dot} {zone}\n⏱️ {min} min · 💧 {litres} L",
    saved: "🌱 You saved *{saved} L* today. Thank you!",
    more: "🔥 Hot day: {extra} L more than usual.",
    same: "👌 About the same as usual.",
    ontime_q: "Did you close it on time ({due})?",
    b_ontime: "✅ Yes, on time", b_justnow: "⏱️ No, just now",
    noted: "👍 Thank you! Saved: {min} min.",
    remind: "⏰ Reminder: {dot} *{zone}* is waiting.\nOpen the valve and tap START.",
    missed_q: "❓ Did you water {dot} *{zone}* today?",
    b_yes: "✅ Yes", b_no: "❌ No",
    howlong: "How many minutes did it run?",
    b_choose: "Choose",
    row_other: "✏️ Other number",
    type_min: "Type the minutes as a number, for example *45*",
    reported: "📝 Saved: {dot} {zone} – {min} min. Thank you!",
    not_watered: "👍 OK. {dot} {zone} not watered today. I told the owner.",
    cant_q: "Why not today?",
    c_power: "🔌 No electricity", c_pump: "⚙️ Pump not working", c_leak: "💦 Broken pipe", c_rain: "🌧️ It rained", c_busy: "👷 Other work", c_other: "❓ Other reason",
    problem_q: "What is the problem?",
    p_leak: "💦 Leak / broken pipe", p_block: "🚫 Blocked dripper", p_pump: "⚙️ Pump problem", p_power: "🔌 No electricity", p_salt: "🧂 Salt / white crust", p_palm: "🌴 Palm looks sick", p_other: "📷 Something else",
    problem_ok: "🙏 Thank you. I told the owner.\nYou can also send a 📷 photo or a 🎤 voice note.",
    media_ok: "📩 Received. I sent it to the owner.",
    menu: "📋 *Menu* – choose:",
    b_menu: "📋 Menu",
    m_today: "💧 Today’s plan", m_problem: "⚠️ Report a problem", m_test: "🪣 Water test", m_lang: "🌐 Language", m_mode: "🔊 Text or voice", m_help: "❓ Help",
    help: "ℹ️ *How Saqi works*\n1️⃣ I send the time to water.\n2️⃣ Open the valve and tap ▶️ START.\n3️⃣ When I say, close it and tap ⏹️ STOP.\n\nYou can also type: *START*, *STOP*, *MENU*, *PROBLEM*.",
    test_q: "🪣 *Water test* – {dot} *{zone}*\nIt measures how much water one dripper gives. Which container do you have?",
    k05: "0.5 L bottle", k15: "1.5 L bottle", k10: "10 L bucket",
    test_go: "Put the *{cont}* under ONE dripper of {dot} {zone}.\nTap START when the water starts going in.",
    b_tstart: "▶️ START test",
    test_wait: "⏱️ Timing… Tap FULL when it is full.",
    b_full: "✅ FULL", b_cancel: "✖️ Cancel",
    test_done: "✅ One dripper gives *{lph} L per hour*.\n{dot} {zone}: {lpm} L per minute for each palm.\nPlans are updated. Thank you!",
    test_fast: "⚡ Too fast ({s} sec). Please try again with a bigger container.",
    test_slow: "🐢 That took too long. Please start the test again.",
    test_cancel: "✖️ Test cancelled.",
    which: "Which valve?",
    b_valves: "Valves",
    nothing: "✅ Nothing to do right now.",
    next: "Next: {dot} {zone} at {time}.",
    all_done: "🌴 All valves are finished for today. Thank you!",
    already_started: "ℹ️ {dot} {zone} was already started by {name} at {time}.",
    already_done: "ℹ️ {dot} {zone} is already finished for today.",
    old_btn: "ℹ️ That button is from an earlier day.",
    voice_saved: "🎤 Got your voice message. I sent it to the owner.",
    heard: "🎤 I heard: “{text}”",
    confirm_q: "Do you mean: {what}?",
    what_start: "▶️ START {dot} {zone}", what_stop: "⏹️ STOP {dot} {zone}", what_min: "📝 {dot} {zone} ran {min} min",
    cancelled: "👌 OK, nothing changed.",
    left: "👋 You left Saqi. To come back, send: JOIN {code}",
    unknown: "🤔 Sorry, I did not understand. Tap a button or type *MENU*.",
    w_hot: "🔥 Very hot today ({t}°C) – water early!",
    w_wind: "💨 Strong wind ({w} km/h) – check the drippers for sand afterwards.",
    w_rain: "🌧️ Some rain ({mm} mm) – less water today.",
    w_cool: "🌤️ Cool day – the palms need less water.",
    w_temp: "🌡️ Today: {t}°C",
    w_off: "📡 Live weather unavailable – using the normal amount for this month.",
    carry_more: "➕ A bit more today, because yesterday was short.",
    carry_less: "➖ A bit less today, because yesterday got extra.",
    o_welcome: "✅ You are the owner of *{farm}* on Saqi.\nEvery evening at {time} I send a short report, and I alert you if a valve is left open or not watered.\nType *MENU* for options.",
    o_joined: "👷 *{name}* joined {farm} on Saqi ({lang}).",
    o_open: "⚠️ {farm}: {dot} *{zone}* is still open {over} min after time (about {litres} L extra).\nWorker: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* has not started yet ({late} min late).\nWorker: {worker}",
    o_problem: "🛠️ *Problem* – {farm}\n{what}\n{where}By {worker} at {time}",
    o_skip: "ℹ️ {farm}: {dot} {zone} not watered today – {why}.\nWorker: {worker}",
    o_unreach: "📵 Saqi cannot reach *{worker}* on WhatsApp (no reply for 24 hours). Please ask them to send *hi* to Saqi.",
    o_summary: "📊 *{farm}* – {date}\n✅ Valves done: {done} of {total}\n💧 Water used: {used} L\n📏 Usual: {usual} L\n🌱 Saved: *{saved} L* ({pct}%)\n⚠️ Open problems: {problems}\n🌡️ Tomorrow: {tmax}°C, ETo {et0} mm",
    o_summary_more: "🔥 Used {extra} L more than usual (hot day).",
    o_menu: "📋 *Owner menu*",
    o_m_report: "📊 Today’s report", o_m_pause: "⏸️ Pause today", o_m_resume: "▶️ Resume", o_m_invite: "🔗 Invite a worker", o_m_dash: "🖥️ Dashboard",
    o_paused: "⏸️ Paused for today. No reminders until tomorrow.",
    o_resumed: "▶️ Saqi is active again.",
    o_invite: "🔗 Send this link to a worker:\n{link}\n\nOr they can send *JOIN {code}* to this number.",
    o_dash: "🖥️ Your dashboard:\n{link}",
    o_from: "📩 From {worker} ({farm}):",
    o_voice_sum: "🎤 Voice note from {worker}: “{text}”",
    o_location: "📍 Farm location saved: {lat}, {lon}. The weather will use this place."
  },
  ar: {
    u_min: "دقيقة",
    name: "العربية",
    b_text: "📝 كتابة", b_voice: "🔊 صوت", b_both: "📝🔊 الاثنين",
    mode_q: "كيف تحب أن أرسل الرسائل؟\n📝 *كتابة* – تقرأ\n🔊 *صوت* – تسمع\n📝🔊 *الاثنين*",
    mode_set_text: "✅ تمام، سأرسل رسائل مكتوبة.",
    mode_set_voice: "✅ تمام، سأرسل رسائل صوتية مع أزرار كبيرة.",
    mode_set_both: "✅ تمام، سأرسل صوتًا وكتابة.",
    lang_set: "✅ اللغة: العربية",
    welcome: "✅ انضممت إلى *{farm}*.\nأنا ساقي 💧. كل يوم أخبرك متى تفتح كل محبس ومتى تغلقه. فقط اضغط الأزرار.\nاكتب *القائمة* في أي وقت.\n\n🔒 يحفظ ساقي رقمك وأوقات الري لصاحب المزرعة. أرسل *خروج* للتوقف.",
    already_in: "✅ أنت مسجَّل في *{farm}*.",
    plan: "💧 *وقت الري*\n{dot} *{zone}* · عدد النخيل: {palms}\n⏱️ افتح المحبس *{min} دقيقة*\n({lp} لتر لكل نخلة)",
    b_start: "▶️ ابدأ", b_later: "⏰ بعد 15 دقيقة", b_cant: "❌ لا أستطيع اليوم",
    skip: "🌧️ *لا ري اليوم*\n{dot} *{zone}*: {why}\nأبقِ المحبس مغلقًا. 👍",
    why_rain: "متوقع نزول مطر ({mm} ملم).",
    why_paused: "صاحب المزرعة أوقف الري اليوم.",
    why_noanswer: "لم يرد العامل",
    b_ok: "👍 تمام",
    snoozed: "⏰ تمام، سأذكّرك الساعة {time}.",
    started: "✅ بدأ الري الساعة {time}.\n⏰ أغلق {dot} *{zone}* الساعة *{due}* ({min} دقيقة).\nسأذكّرك.",
    b_stop: "⏹️ إيقاف", b_problem: "⚠️ مشكلة",
    close_now: "⏰ *انتهى الوقت!*\nأغلق {dot} *{zone}* الآن، ثم اضغط إيقاف.",
    nudge: "❗ {dot} *{zone}* ما زال مفتوحًا – {over} دقيقة زيادة.\nأغلقه الآن من فضلك.",
    done: "👍 *تم!* {dot} {zone}\n⏱️ {min} دقيقة · 💧 {litres} لتر",
    saved: "🌱 وفّرت اليوم *{saved} لتر*. شكرًا لك!",
    more: "🔥 يوم حار: {extra} لتر أكثر من المعتاد.",
    same: "👌 تقريبًا مثل المعتاد.",
    ontime_q: "هل أغلقته في الوقت ({due})؟",
    b_ontime: "✅ نعم، في الوقت", b_justnow: "⏱️ لا، الآن فقط",
    noted: "👍 شكرًا! تم الحفظ: {min} دقيقة.",
    remind: "⏰ تذكير: {dot} *{zone}* ينتظر.\nافتح المحبس واضغط ابدأ.",
    missed_q: "❓ هل سقيت {dot} *{zone}* اليوم؟",
    b_yes: "✅ نعم", b_no: "❌ لا",
    howlong: "كم دقيقة اشتغل؟",
    b_choose: "اختر",
    row_other: "✏️ رقم آخر",
    type_min: "اكتب عدد الدقائق كرقم، مثل *45*",
    reported: "📝 تم الحفظ: {dot} {zone} – {min} دقيقة. شكرًا!",
    not_watered: "👍 تمام. {dot} {zone} بدون ري اليوم. أبلغت صاحب المزرعة.",
    cant_q: "لماذا لا تستطيع اليوم؟",
    c_power: "🔌 لا توجد كهرباء", c_pump: "⚙️ المضخة لا تعمل", c_leak: "💦 أنبوب مكسور", c_rain: "🌧️ نزل مطر", c_busy: "👷 عمل آخر", c_other: "❓ سبب آخر",
    problem_q: "ما هي المشكلة؟",
    p_leak: "💦 تسريب / أنبوب مكسور", p_block: "🚫 النقّاط مسدود", p_pump: "⚙️ مشكلة في المضخة", p_power: "🔌 لا توجد كهرباء", p_salt: "🧂 ملوحة / قشرة بيضاء", p_palm: "🌴 النخلة تبدو مريضة", p_other: "📷 شيء آخر",
    problem_ok: "🙏 شكرًا. أبلغت صاحب المزرعة.\nيمكنك أيضًا إرسال 📷 صورة أو 🎤 رسالة صوتية.",
    media_ok: "📩 وصلت. أرسلتها لصاحب المزرعة.",
    menu: "📋 *القائمة* – اختر:",
    b_menu: "📋 القائمة",
    m_today: "💧 خطة اليوم", m_problem: "⚠️ الإبلاغ عن مشكلة", m_test: "🪣 اختبار الماء", m_lang: "🌐 اللغة", m_mode: "🔊 كتابة أو صوت", m_help: "❓ مساعدة",
    help: "ℹ️ *كيف يعمل ساقي*\n1️⃣ أرسل لك وقت الري.\n2️⃣ افتح المحبس واضغط ▶️ ابدأ.\n3️⃣ عندما أقول لك، أغلقه واضغط ⏹️ إيقاف.\n\nيمكنك أيضًا كتابة: *ابدأ*، *إيقاف*، *القائمة*، *مشكلة*.",
    test_q: "🪣 *اختبار الماء* – {dot} *{zone}*\nيقيس كمية الماء التي يعطيها نقّاط واحد. ما الوعاء الذي عندك؟",
    k05: "قارورة 0.5 لتر", k15: "قارورة 1.5 لتر", k10: "سطل 10 لتر",
    test_go: "ضع *{cont}* تحت نقّاط واحد في {dot} {zone}.\nاضغط ابدأ عندما يبدأ الماء بالنزول فيه.",
    b_tstart: "▶️ ابدأ الاختبار",
    test_wait: "⏱️ أحسب الوقت… اضغط امتلأ عندما يمتلئ.",
    b_full: "✅ امتلأ", b_cancel: "✖️ إلغاء",
    test_done: "✅ النقّاط الواحد يعطي *{lph} لتر في الساعة*.\n{dot} {zone}: {lpm} لتر في الدقيقة لكل نخلة.\nتم تحديث الخطط. شكرًا!",
    test_fast: "⚡ سريع جدًا ({s} ثانية). حاول مرة أخرى بوعاء أكبر.",
    test_slow: "🐢 أخذ وقتًا طويلًا جدًا. ابدأ الاختبار من جديد.",
    test_cancel: "✖️ تم إلغاء الاختبار.",
    which: "أي محبس؟",
    b_valves: "المحابس",
    nothing: "✅ لا يوجد شيء الآن.",
    next: "التالي: {dot} {zone} الساعة {time}.",
    all_done: "🌴 انتهت كل المحابس لليوم. شكرًا!",
    already_started: "ℹ️ {dot} {zone} بدأه {name} الساعة {time}.",
    already_done: "ℹ️ {dot} {zone} انتهى اليوم.",
    old_btn: "ℹ️ هذا الزر من يوم سابق.",
    voice_saved: "🎤 وصلت رسالتك الصوتية. أرسلتها لصاحب المزرعة.",
    heard: "🎤 سمعت: «{text}»",
    confirm_q: "هل تقصد: {what}؟",
    what_start: "▶️ ابدأ {dot} {zone}", what_stop: "⏹️ إيقاف {dot} {zone}", what_min: "📝 {dot} {zone} اشتغل {min} دقيقة",
    cancelled: "👌 تمام، لم يتغير شيء.",
    left: "👋 خرجت من ساقي. للعودة أرسل: JOIN {code}",
    unknown: "🤔 عذرًا، لم أفهم. اضغط زرًا أو اكتب *القائمة*.",
    w_hot: "🔥 حار جدًا اليوم ({t}°م) – اسقِ مبكرًا!",
    w_wind: "💨 رياح قوية ({w} كم/س) – افحص النقّاطات من الرمل بعد الري.",
    w_rain: "🌧️ مطر ({mm} ملم) – ماء أقل اليوم.",
    w_cool: "🌤️ يوم معتدل – النخيل يحتاج ماء أقل.",
    w_temp: "🌡️ اليوم: {t}°م",
    w_off: "📡 الطقس المباشر غير متاح – أستخدم الكمية المعتادة لهذا الشهر.",
    carry_more: "➕ أكثر قليلًا اليوم لأن ري أمس كان ناقصًا.",
    carry_less: "➖ أقل قليلًا اليوم لأن أمس أخذ زيادة.",
    o_welcome: "✅ أنت صاحب *{farm}* في ساقي.\nكل مساء الساعة {time} أرسل لك تقريرًا قصيرًا، وأنبّهك إذا بقي محبس مفتوحًا أو لم يُسقَ.\nاكتب *القائمة* للخيارات.",
    o_joined: "👷 *{name}* انضم إلى {farm} في ساقي ({lang}).",
    o_open: "⚠️ {farm}: {dot} *{zone}* ما زال مفتوحًا بعد الوقت بـ {over} دقيقة (حوالي {litres} لتر زيادة).\nالعامل: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* لم يبدأ بعد (تأخير {late} دقيقة).\nالعامل: {worker}",
    o_problem: "🛠️ *مشكلة* – {farm}\n{what}\n{where}من {worker} الساعة {time}",
    o_skip: "ℹ️ {farm}: {dot} {zone} بدون ري اليوم – {why}.\nالعامل: {worker}",
    o_unreach: "📵 لا يستطيع ساقي الوصول إلى *{worker}* في واتساب (لا رد منذ 24 ساعة). اطلب منه أن يرسل *مرحبا* إلى ساقي.",
    o_summary: "📊 *{farm}* – {date}\n✅ المحابس المنجزة: {done} من {total}\n💧 الماء المستخدم: {used} لتر\n📏 المعتاد: {usual} لتر\n🌱 التوفير: *{saved} لتر* ({pct}%)\n⚠️ مشاكل مفتوحة: {problems}\n🌡️ غدًا: {tmax}°م، ETo {et0} ملم",
    o_summary_more: "🔥 استُخدم {extra} لتر أكثر من المعتاد (يوم حار).",
    o_menu: "📋 *قائمة المالك*",
    o_m_report: "📊 تقرير اليوم", o_m_pause: "⏸️ إيقاف اليوم", o_m_resume: "▶️ استئناف", o_m_invite: "🔗 دعوة عامل", o_m_dash: "🖥️ لوحة التحكم",
    o_paused: "⏸️ تم الإيقاف لليوم. لا تذكيرات حتى الغد.",
    o_resumed: "▶️ ساقي يعمل من جديد.",
    o_invite: "🔗 أرسل هذا الرابط للعامل:\n{link}\n\nأو يرسل *JOIN {code}* إلى هذا الرقم.",
    o_dash: "🖥️ لوحة التحكم الخاصة بك:\n{link}",
    o_from: "📩 من {worker} ({farm}):",
    o_voice_sum: "🎤 رسالة صوتية من {worker}: «{text}»",
    o_location: "📍 تم حفظ موقع المزرعة: {lat}، {lon}. سيستخدم الطقس هذا المكان."
  },
  ur: {
    u_min: "منٹ",
    name: "اردو",
    b_text: "📝 تحریر", b_voice: "🔊 آواز", b_both: "📝🔊 دونوں",
    mode_q: "پیغام کیسے بھیجوں؟\n📝 *تحریر* – آپ پڑھیں\n🔊 *آواز* – آپ سنیں\n📝🔊 *دونوں*",
    mode_set_text: "✅ ٹھیک ہے، میں لکھے ہوئے پیغام بھیجوں گا۔",
    mode_set_voice: "✅ ٹھیک ہے، میں آواز والے پیغام بڑے بٹنوں کے ساتھ بھیجوں گا۔",
    mode_set_both: "✅ ٹھیک ہے، میں آواز اور تحریر دونوں بھیجوں گا۔",
    lang_set: "✅ زبان: اردو",
    welcome: "✅ آپ *{farm}* میں شامل ہو گئے۔\nمیں ساقی ہوں 💧۔ ہر روز بتاؤں گا کہ ہر والو کب کھولنا ہے اور کب بند کرنا ہے۔ بس بٹن دبائیں۔\nکسی بھی وقت *مینو* لکھیں۔\n\n🔒 ساقی آپ کا نمبر اور پانی کے اوقات فارم کے مالک کے لیے محفوظ رکھتا ہے۔ بند کرنے کے لیے *LEAVE* بھیجیں۔",
    already_in: "✅ آپ پہلے سے *{farm}* میں ہیں۔",
    plan: "💧 *پانی کا وقت*\n{dot} *{zone}* · {palms} درخت\n⏱️ *{min} منٹ* کے لیے کھولیں\n(ہر درخت کو {lp} لیٹر)",
    b_start: "▶️ شروع", b_later: "⏰ 15 منٹ بعد", b_cant: "❌ آج نہیں ہو سکتا",
    skip: "🌧️ *آج پانی نہیں دینا*\n{dot} *{zone}*: {why}\nوالو بند رکھیں۔ 👍",
    why_rain: "بارش کا امکان ہے ({mm} ملی میٹر)۔",
    why_paused: "مالک نے آج پانی روک دیا ہے۔",
    why_noanswer: "کارکن نے جواب نہیں دیا",
    b_ok: "👍 ٹھیک ہے",
    snoozed: "⏰ ٹھیک ہے، میں {time} پر یاد دلاؤں گا۔",
    started: "✅ {time} پر شروع ہوا۔\n⏰ {dot} *{zone}* کو *{due}* پر بند کریں ({min} منٹ)۔\nمیں یاد دلاؤں گا۔",
    b_stop: "⏹️ بند", b_problem: "⚠️ مسئلہ",
    close_now: "⏰ *وقت پورا!*\n{dot} *{zone}* ابھی بند کریں، پھر \"بند\" دبائیں۔",
    nudge: "❗ {dot} *{zone}* ابھی بھی کھلا ہے – {over} منٹ زیادہ۔\nبراہ کرم ابھی بند کریں۔",
    done: "👍 *ہو گیا!* {dot} {zone}\n⏱️ {min} منٹ · 💧 {litres} لیٹر",
    saved: "🌱 آج آپ نے *{saved} لیٹر* پانی بچایا۔ شکریہ!",
    more: "🔥 گرم دن: معمول سے {extra} لیٹر زیادہ۔",
    same: "👌 تقریباً معمول جتنا۔",
    ontime_q: "کیا آپ نے وقت پر ({due}) بند کیا تھا؟",
    b_ontime: "✅ ہاں، وقت پر", b_justnow: "⏱️ نہیں، ابھی",
    noted: "👍 شکریہ! محفوظ: {min} منٹ۔",
    remind: "⏰ یاد دہانی: {dot} *{zone}* انتظار میں ہے۔\nوالو کھولیں اور \"شروع\" دبائیں۔",
    missed_q: "❓ کیا آج آپ نے {dot} *{zone}* کو پانی دیا؟",
    b_yes: "✅ ہاں", b_no: "❌ نہیں",
    howlong: "کتنے منٹ چلا؟",
    b_choose: "چنیں",
    row_other: "✏️ کوئی اور نمبر",
    type_min: "منٹ نمبر میں لکھیں، جیسے *45*",
    reported: "📝 محفوظ: {dot} {zone} – {min} منٹ۔ شکریہ!",
    not_watered: "👍 ٹھیک ہے۔ {dot} {zone} کو آج پانی نہیں ملا۔ میں نے مالک کو بتا دیا۔",
    cant_q: "آج کیوں نہیں؟",
    c_power: "🔌 بجلی نہیں", c_pump: "⚙️ پمپ خراب ہے", c_leak: "💦 پائپ ٹوٹا ہے", c_rain: "🌧️ بارش ہوئی", c_busy: "👷 دوسرا کام", c_other: "❓ کوئی اور وجہ",
    problem_q: "کیا مسئلہ ہے؟",
    p_leak: "💦 لیک / پائپ ٹوٹا", p_block: "🚫 ڈرپر بند ہے", p_pump: "⚙️ پمپ کا مسئلہ", p_power: "🔌 بجلی نہیں", p_salt: "🧂 نمک / سفید تہہ", p_palm: "🌴 درخت بیمار لگتا ہے", p_other: "📷 کچھ اور",
    problem_ok: "🙏 شکریہ۔ میں نے مالک کو بتا دیا۔\nآپ 📷 تصویر یا 🎤 آواز والا پیغام بھی بھیج سکتے ہیں۔",
    media_ok: "📩 مل گیا۔ میں نے مالک کو بھیج دیا۔",
    menu: "📋 *مینو* – چنیں:",
    b_menu: "📋 مینو",
    m_today: "💧 آج کا پلان", m_problem: "⚠️ مسئلہ بتائیں", m_test: "🪣 پانی کا ٹیسٹ", m_lang: "🌐 زبان", m_mode: "🔊 تحریر یا آواز", m_help: "❓ مدد",
    help: "ℹ️ *ساقی کیسے کام کرتا ہے*\n1️⃣ میں پانی کا وقت بھیجتا ہوں۔\n2️⃣ والو کھولیں اور ▶️ شروع دبائیں۔\n3️⃣ جب میں کہوں، بند کریں اور ⏹️ بند دبائیں۔\n\nآپ یہ بھی لکھ سکتے ہیں: *شروع*، *بند*، *مینو*، *مسئلہ*۔",
    test_q: "🪣 *پانی کا ٹیسٹ* – {dot} *{zone}*\nاس سے پتا چلتا ہے کہ ایک ڈرپر کتنا پانی دیتا ہے۔ آپ کے پاس کون سا برتن ہے؟",
    k05: "0.5 لیٹر بوتل", k15: "1.5 لیٹر بوتل", k10: "10 لیٹر بالٹی",
    test_go: "*{cont}* کو {dot} {zone} کے ایک ڈرپر کے نیچے رکھیں۔\nجب پانی گرنا شروع ہو تو \"شروع\" دبائیں۔",
    b_tstart: "▶️ ٹیسٹ شروع",
    test_wait: "⏱️ وقت گن رہا ہوں… بھر جائے تو \"بھر گیا\" دبائیں۔",
    b_full: "✅ بھر گیا", b_cancel: "✖️ منسوخ",
    test_done: "✅ ایک ڈرپر *{lph} لیٹر فی گھنٹہ* دیتا ہے۔\n{dot} {zone}: ہر درخت کو {lpm} لیٹر فی منٹ۔\nپلان اپ ڈیٹ ہو گئے۔ شکریہ!",
    test_fast: "⚡ بہت جلدی ({s} سیکنڈ)۔ بڑے برتن سے دوبارہ کریں۔",
    test_slow: "🐢 بہت دیر لگی۔ ٹیسٹ دوبارہ شروع کریں۔",
    test_cancel: "✖️ ٹیسٹ منسوخ۔",
    which: "کون سا والو؟",
    b_valves: "والو",
    nothing: "✅ ابھی کچھ نہیں کرنا۔",
    next: "اگلا: {dot} {zone} – {time}۔",
    all_done: "🌴 آج کے سب والو مکمل۔ شکریہ!",
    already_started: "ℹ️ {dot} {zone} کو {name} نے {time} پر شروع کر دیا تھا۔",
    already_done: "ℹ️ {dot} {zone} آج مکمل ہو چکا ہے۔",
    old_btn: "ℹ️ یہ بٹن پچھلے دن کا ہے۔",
    voice_saved: "🎤 آپ کا آواز والا پیغام مل گیا۔ میں نے مالک کو بھیج دیا۔",
    heard: "🎤 میں نے سنا: \"{text}\"",
    confirm_q: "کیا آپ کا مطلب ہے: {what}؟",
    what_start: "▶️ شروع {dot} {zone}", what_stop: "⏹️ بند {dot} {zone}", what_min: "📝 {dot} {zone} – {min} منٹ چلا",
    cancelled: "👌 ٹھیک ہے، کچھ نہیں بدلا۔",
    left: "👋 آپ نے ساقی چھوڑ دیا۔ واپس آنے کے لیے بھیجیں: JOIN {code}",
    unknown: "🤔 معاف کریں، سمجھ نہیں آیا۔ بٹن دبائیں یا *مینو* لکھیں۔",
    w_hot: "🔥 آج بہت گرمی ہے ({t}°C) – جلدی پانی دیں!",
    w_wind: "💨 تیز ہوا ({w} کلومیٹر فی گھنٹہ) – بعد میں ڈرپر میں ریت دیکھیں۔",
    w_rain: "🌧️ بارش ({mm} ملی میٹر) – آج کم پانی۔",
    w_cool: "🌤️ ٹھنڈا دن – درختوں کو کم پانی چاہیے۔",
    w_temp: "🌡️ آج: {t}°C",
    w_off: "📡 موسم کی تازہ معلومات نہیں ملیں – اس مہینے کی عام مقدار استعمال کر رہا ہوں۔",
    carry_more: "➕ آج تھوڑا زیادہ، کیونکہ کل پانی کم ملا۔",
    carry_less: "➖ آج تھوڑا کم، کیونکہ کل زیادہ ملا۔",
    o_welcome: "✅ آپ ساقی پر *{farm}* کے مالک ہیں۔\nہر شام {time} پر مختصر رپورٹ بھیجوں گا، اور اگر کوئی والو کھلا رہ جائے یا پانی نہ دیا جائے تو بتاؤں گا۔\nآپشنز کے لیے *مینو* لکھیں۔",
    o_joined: "👷 *{name}* ساقی پر {farm} میں شامل ہوئے ({lang})۔",
    o_open: "⚠️ {farm}: {dot} *{zone}* وقت کے {over} منٹ بعد بھی کھلا ہے (تقریباً {litres} لیٹر زیادہ)۔\nکارکن: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* ابھی شروع نہیں ہوا ({late} منٹ دیر)۔\nکارکن: {worker}",
    o_problem: "🛠️ *مسئلہ* – {farm}\n{what}\n{where}{worker} نے {time} پر بتایا",
    o_skip: "ℹ️ {farm}: {dot} {zone} کو آج پانی نہیں ملا – {why}۔\nکارکن: {worker}",
    o_unreach: "📵 ساقی واٹس ایپ پر *{worker}* سے رابطہ نہیں کر پا رہا (24 گھنٹے سے جواب نہیں)۔ ان سے کہیں کہ ساقی کو *hi* بھیجیں۔",
    o_summary: "📊 *{farm}* – {date}\n✅ مکمل والو: {total} میں سے {done}\n💧 استعمال شدہ پانی: {used} لیٹر\n📏 معمول: {usual} لیٹر\n🌱 بچت: *{saved} لیٹر* ({pct}%)\n⚠️ کھلے مسائل: {problems}\n🌡️ کل: {tmax}°C، ETo {et0} ملی میٹر",
    o_summary_more: "🔥 معمول سے {extra} لیٹر زیادہ استعمال ہوا (گرم دن)۔",
    o_menu: "📋 *مالک کا مینو*",
    o_m_report: "📊 آج کی رپورٹ", o_m_pause: "⏸️ آج روک دیں", o_m_resume: "▶️ دوبارہ شروع", o_m_invite: "🔗 کارکن کو بلائیں", o_m_dash: "🖥️ ڈیش بورڈ",
    o_paused: "⏸️ آج کے لیے روک دیا گیا۔ کل تک کوئی یاد دہانی نہیں۔",
    o_resumed: "▶️ ساقی دوبارہ فعال ہے۔",
    o_invite: "🔗 یہ لنک کارکن کو بھیجیں:\n{link}\n\nیا وہ اس نمبر پر *JOIN {code}* بھیجیں۔",
    o_dash: "🖥️ آپ کا ڈیش بورڈ:\n{link}",
    o_from: "📩 {worker} کی طرف سے ({farm}):",
    o_voice_sum: "🎤 {worker} کا آواز والا پیغام: \"{text}\"",
    o_location: "📍 فارم کی جگہ محفوظ ہو گئی: {lat}، {lon}۔ موسم اسی جگہ کا ہوگا۔"
  },
  hi: {
    u_min: "मिनट",
    name: "हिन्दी",
    b_text: "📝 लिखकर", b_voice: "🔊 आवाज़", b_both: "📝🔊 दोनों",
    mode_q: "मैसेज कैसे भेजूँ?\n📝 *लिखकर* – आप पढ़ें\n🔊 *आवाज़* – आप सुनें\n📝🔊 *दोनों*",
    mode_set_text: "✅ ठीक है, मैं लिखे हुए मैसेज भेजूँगा।",
    mode_set_voice: "✅ ठीक है, मैं आवाज़ वाले मैसेज बड़े बटनों के साथ भेजूँगा।",
    mode_set_both: "✅ ठीक है, मैं आवाज़ और लिखा हुआ दोनों भेजूँगा।",
    lang_set: "✅ भाषा: हिन्दी",
    welcome: "✅ आप *{farm}* से जुड़ गए।\nमैं साक़ी हूँ 💧। हर दिन बताऊँगा कि हर वाल्व कब खोलना है और कब बंद करना है। बस बटन दबाएँ।\nकभी भी *मेनू* लिखें।\n\n🔒 साक़ी आपका नंबर और पानी देने का समय फ़ार्म मालिक के लिए रखता है। बंद करने के लिए *LEAVE* भेजें।",
    already_in: "✅ आप पहले से *{farm}* में हैं।",
    plan: "💧 *पानी देने का समय*\n{dot} *{zone}* · {palms} पेड़\n⏱️ *{min} मिनट* के लिए खोलें\n(हर पेड़ को {lp} लीटर)",
    b_start: "▶️ शुरू", b_later: "⏰ 15 मिनट बाद", b_cant: "❌ आज नहीं हो पाएगा",
    skip: "🌧️ *आज पानी नहीं देना*\n{dot} *{zone}*: {why}\nवाल्व बंद रखें। 👍",
    why_rain: "बारिश की उम्मीद है ({mm} मिमी)।",
    why_paused: "मालिक ने आज पानी रोक दिया है।",
    why_noanswer: "कर्मचारी ने जवाब नहीं दिया",
    b_ok: "👍 ठीक है",
    snoozed: "⏰ ठीक है, मैं {time} पर याद दिलाऊँगा।",
    started: "✅ {time} पर शुरू हुआ।\n⏰ {dot} *{zone}* को *{due}* पर बंद करें ({min} मिनट)।\nमैं याद दिलाऊँगा।",
    b_stop: "⏹️ बंद", b_problem: "⚠️ समस्या",
    close_now: "⏰ *समय पूरा!*\n{dot} *{zone}* अभी बंद करें, फिर \"बंद\" दबाएँ।",
    nudge: "❗ {dot} *{zone}* अभी भी खुला है – {over} मिनट ज़्यादा।\nकृपया अभी बंद करें।",
    done: "👍 *हो गया!* {dot} {zone}\n⏱️ {min} मिनट · 💧 {litres} लीटर",
    saved: "🌱 आज आपने *{saved} लीटर* पानी बचाया। धन्यवाद!",
    more: "🔥 गर्म दिन: सामान्य से {extra} लीटर ज़्यादा।",
    same: "👌 लगभग सामान्य जितना।",
    ontime_q: "क्या आपने समय पर ({due}) बंद किया था?",
    b_ontime: "✅ हाँ, समय पर", b_justnow: "⏱️ नहीं, अभी",
    noted: "👍 धन्यवाद! सेव किया: {min} मिनट।",
    remind: "⏰ याद दिलाना: {dot} *{zone}* इंतज़ार में है।\nवाल्व खोलें और \"शुरू\" दबाएँ।",
    missed_q: "❓ क्या आज आपने {dot} *{zone}* को पानी दिया?",
    b_yes: "✅ हाँ", b_no: "❌ नहीं",
    howlong: "कितने मिनट चला?",
    b_choose: "चुनें",
    row_other: "✏️ कोई और नंबर",
    type_min: "मिनट नंबर में लिखें, जैसे *45*",
    reported: "📝 सेव किया: {dot} {zone} – {min} मिनट। धन्यवाद!",
    not_watered: "👍 ठीक है। {dot} {zone} को आज पानी नहीं मिला। मैंने मालिक को बता दिया।",
    cant_q: "आज क्यों नहीं?",
    c_power: "🔌 बिजली नहीं", c_pump: "⚙️ पंप ख़राब है", c_leak: "💦 पाइप टूटा है", c_rain: "🌧️ बारिश हुई", c_busy: "👷 दूसरा काम", c_other: "❓ कोई और वजह",
    problem_q: "क्या समस्या है?",
    p_leak: "💦 लीक / पाइप टूटा", p_block: "🚫 ड्रिपर बंद है", p_pump: "⚙️ पंप की समस्या", p_power: "🔌 बिजली नहीं", p_salt: "🧂 नमक / सफ़ेद परत", p_palm: "🌴 पेड़ बीमार लगता है", p_other: "📷 कुछ और",
    problem_ok: "🙏 धन्यवाद। मैंने मालिक को बता दिया।\nआप 📷 फ़ोटो या 🎤 आवाज़ वाला मैसेज भी भेज सकते हैं।",
    media_ok: "📩 मिल गया। मैंने मालिक को भेज दिया।",
    menu: "📋 *मेनू* – चुनें:",
    b_menu: "📋 मेनू",
    m_today: "💧 आज का प्लान", m_problem: "⚠️ समस्या बताएँ", m_test: "🪣 पानी का टेस्ट", m_lang: "🌐 भाषा", m_mode: "🔊 लिखकर या आवाज़", m_help: "❓ मदद",
    help: "ℹ️ *साक़ी कैसे काम करता है*\n1️⃣ मैं पानी देने का समय भेजता हूँ।\n2️⃣ वाल्व खोलें और ▶️ शुरू दबाएँ।\n3️⃣ जब मैं कहूँ, बंद करें और ⏹️ बंद दबाएँ।\n\nआप यह भी लिख सकते हैं: *शुरू*, *बंद*, *मेनू*, *समस्या*।",
    test_q: "🪣 *पानी का टेस्ट* – {dot} *{zone}*\nइससे पता चलता है कि एक ड्रिपर कितना पानी देता है। आपके पास कौन सा बर्तन है?",
    k05: "0.5 लीटर बोतल", k15: "1.5 लीटर बोतल", k10: "10 लीटर बाल्टी",
    test_go: "*{cont}* को {dot} {zone} के एक ड्रिपर के नीचे रखें।\nजब पानी गिरना शुरू हो तो \"शुरू\" दबाएँ।",
    b_tstart: "▶️ टेस्ट शुरू",
    test_wait: "⏱️ समय गिन रहा हूँ… भर जाए तो \"भर गया\" दबाएँ।",
    b_full: "✅ भर गया", b_cancel: "✖️ रद्द करें",
    test_done: "✅ एक ड्रिपर *{lph} लीटर प्रति घंटा* देता है।\n{dot} {zone}: हर पेड़ को {lpm} लीटर प्रति मिनट।\nप्लान अपडेट हो गए। धन्यवाद!",
    test_fast: "⚡ बहुत जल्दी ({s} सेकंड)। बड़े बर्तन से फिर करें।",
    test_slow: "🐢 बहुत देर लगी। टेस्ट फिर से शुरू करें।",
    test_cancel: "✖️ टेस्ट रद्द।",
    which: "कौन सा वाल्व?",
    b_valves: "वाल्व",
    nothing: "✅ अभी कुछ नहीं करना।",
    next: "अगला: {dot} {zone} – {time}।",
    all_done: "🌴 आज के सब वाल्व पूरे हो गए। धन्यवाद!",
    already_started: "ℹ️ {dot} {zone} को {name} ने {time} पर शुरू कर दिया था।",
    already_done: "ℹ️ {dot} {zone} आज पूरा हो चुका है।",
    old_btn: "ℹ️ यह बटन पिछले दिन का है।",
    voice_saved: "🎤 आपका आवाज़ वाला मैसेज मिल गया। मैंने मालिक को भेज दिया।",
    heard: "🎤 मैंने सुना: \"{text}\"",
    confirm_q: "क्या आपका मतलब है: {what}?",
    what_start: "▶️ शुरू {dot} {zone}", what_stop: "⏹️ बंद {dot} {zone}", what_min: "📝 {dot} {zone} – {min} मिनट चला",
    cancelled: "👌 ठीक है, कुछ नहीं बदला।",
    left: "👋 आपने साक़ी छोड़ दिया। वापस आने के लिए भेजें: JOIN {code}",
    unknown: "🤔 माफ़ कीजिए, समझ नहीं आया। बटन दबाएँ या *मेनू* लिखें।",
    w_hot: "🔥 आज बहुत गर्मी है ({t}°C) – जल्दी पानी दें!",
    w_wind: "💨 तेज़ हवा ({w} किमी/घंटा) – बाद में ड्रिपर में रेत देखें।",
    w_rain: "🌧️ बारिश ({mm} मिमी) – आज कम पानी।",
    w_cool: "🌤️ ठंडा दिन – पेड़ों को कम पानी चाहिए।",
    w_temp: "🌡️ आज: {t}°C",
    w_off: "📡 मौसम की ताज़ा जानकारी नहीं मिली – इस महीने की सामान्य मात्रा इस्तेमाल कर रहा हूँ।",
    carry_more: "➕ आज थोड़ा ज़्यादा, क्योंकि कल पानी कम मिला।",
    carry_less: "➖ आज थोड़ा कम, क्योंकि कल ज़्यादा मिला।",
    o_welcome: "✅ आप साक़ी पर *{farm}* के मालिक हैं।\nहर शाम {time} पर छोटी रिपोर्ट भेजूँगा, और अगर कोई वाल्व खुला रह जाए या पानी न दिया जाए तो बताऊँगा।\nविकल्पों के लिए *मेनू* लिखें।",
    o_joined: "👷 *{name}* साक़ी पर {farm} से जुड़े ({lang})।",
    o_open: "⚠️ {farm}: {dot} *{zone}* समय के {over} मिनट बाद भी खुला है (लगभग {litres} लीटर ज़्यादा)।\nकर्मचारी: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* अभी शुरू नहीं हुआ ({late} मिनट देर)।\nकर्मचारी: {worker}",
    o_problem: "🛠️ *समस्या* – {farm}\n{what}\n{where}{worker} ने {time} पर बताया",
    o_skip: "ℹ️ {farm}: {dot} {zone} को आज पानी नहीं मिला – {why}।\nकर्मचारी: {worker}",
    o_unreach: "📵 साक़ी व्हाट्सऐप पर *{worker}* तक नहीं पहुँच पा रहा (24 घंटे से जवाब नहीं)। उनसे कहें कि साक़ी को *hi* भेजें।",
    o_summary: "📊 *{farm}* – {date}\n✅ पूरे वाल्व: {total} में से {done}\n💧 इस्तेमाल हुआ पानी: {used} लीटर\n📏 सामान्य: {usual} लीटर\n🌱 बचत: *{saved} लीटर* ({pct}%)\n⚠️ खुली समस्याएँ: {problems}\n🌡️ कल: {tmax}°C, ETo {et0} मिमी",
    o_summary_more: "🔥 सामान्य से {extra} लीटर ज़्यादा इस्तेमाल हुआ (गर्म दिन)।",
    o_menu: "📋 *मालिक का मेनू*",
    o_m_report: "📊 आज की रिपोर्ट", o_m_pause: "⏸️ आज रोकें", o_m_resume: "▶️ फिर से चालू", o_m_invite: "🔗 कर्मचारी जोड़ें", o_m_dash: "🖥️ डैशबोर्ड",
    o_paused: "⏸️ आज के लिए रोक दिया। कल तक कोई याद नहीं दिलाऊँगा।",
    o_resumed: "▶️ साक़ी फिर से चालू है।",
    o_invite: "🔗 यह लिंक कर्मचारी को भेजें:\n{link}\n\nया वे इस नंबर पर *JOIN {code}* भेजें।",
    o_dash: "🖥️ आपका डैशबोर्ड:\n{link}",
    o_from: "📩 {worker} की ओर से ({farm}):",
    o_voice_sum: "🎤 {worker} का आवाज़ वाला मैसेज: \"{text}\"",
    o_location: "📍 फ़ार्म की जगह सेव हो गई: {lat}, {lon}। मौसम इसी जगह का होगा।"
  },
  bn: {
    u_min: "মিনিট",
    name: "বাংলা",
    b_text: "📝 লেখা", b_voice: "🔊 ভয়েস", b_both: "📝🔊 দুটোই",
    mode_q: "কীভাবে মেসেজ পাঠাব?\n📝 *লেখা* – আপনি পড়বেন\n🔊 *ভয়েস* – আপনি শুনবেন\n📝🔊 *দুটোই*",
    mode_set_text: "✅ ঠিক আছে, আমি লেখা মেসেজ পাঠাব।",
    mode_set_voice: "✅ ঠিক আছে, আমি বড় বোতামসহ ভয়েস মেসেজ পাঠাব।",
    mode_set_both: "✅ ঠিক আছে, আমি ভয়েস আর লেখা দুটোই পাঠাব।",
    lang_set: "✅ ভাষা: বাংলা",
    welcome: "✅ আপনি *{farm}*-এ যোগ দিয়েছেন।\nআমি সাকি 💧। প্রতিদিন বলব কোন ভাল্ব কখন খুলতে আর কখন বন্ধ করতে হবে। শুধু বোতাম চাপুন।\nযেকোনো সময় *মেনু* লিখুন।\n\n🔒 সাকি আপনার নম্বর আর পানি দেওয়ার সময় খামার মালিকের জন্য রাখে। বন্ধ করতে *LEAVE* পাঠান।",
    already_in: "✅ আপনি আগে থেকেই *{farm}*-এ আছেন।",
    plan: "💧 *পানি দেওয়ার সময়*\n{dot} *{zone}* · {palms}টি গাছ\n⏱️ *{min} মিনিট* খুলে রাখুন\n(প্রতিটি গাছে {lp} লিটার)",
    b_start: "▶️ শুরু", b_later: "⏰ 15 মিনিট পরে", b_cant: "❌ আজ পারব না",
    skip: "🌧️ *আজ পানি দিতে হবে না*\n{dot} *{zone}*: {why}\nভাল্ব বন্ধ রাখুন। 👍",
    why_rain: "বৃষ্টির সম্ভাবনা আছে ({mm} মিমি)।",
    why_paused: "মালিক আজ পানি দেওয়া বন্ধ রেখেছেন।",
    why_noanswer: "কর্মী উত্তর দেননি",
    b_ok: "👍 ঠিক আছে",
    snoozed: "⏰ ঠিক আছে, আমি {time}-এ মনে করিয়ে দেব।",
    started: "✅ {time}-এ শুরু হয়েছে।\n⏰ {dot} *{zone}* বন্ধ করুন *{due}*-এ ({min} মিনিট)।\nআমি মনে করিয়ে দেব।",
    b_stop: "⏹️ বন্ধ", b_problem: "⚠️ সমস্যা",
    close_now: "⏰ *সময় শেষ!*\n{dot} *{zone}* এখনই বন্ধ করুন, তারপর \"বন্ধ\" চাপুন।",
    nudge: "❗ {dot} *{zone}* এখনও খোলা – {over} মিনিট বেশি।\nদয়া করে এখনই বন্ধ করুন।",
    done: "👍 *হয়ে গেছে!* {dot} {zone}\n⏱️ {min} মিনিট · 💧 {litres} লিটার",
    saved: "🌱 আজ আপনি *{saved} লিটার* পানি বাঁচিয়েছেন। ধন্যবাদ!",
    more: "🔥 গরম দিন: সাধারণের চেয়ে {extra} লিটার বেশি।",
    same: "👌 প্রায় সাধারণের মতো।",
    ontime_q: "আপনি কি সময়মতো ({due}) বন্ধ করেছিলেন?",
    b_ontime: "✅ হ্যাঁ, সময়মতো", b_justnow: "⏱️ না, এইমাত্র",
    noted: "👍 ধন্যবাদ! রাখা হলো: {min} মিনিট।",
    remind: "⏰ মনে করিয়ে দিচ্ছি: {dot} *{zone}* অপেক্ষা করছে।\nভাল্ব খুলুন আর \"শুরু\" চাপুন।",
    missed_q: "❓ আজ কি {dot} *{zone}*-এ পানি দিয়েছেন?",
    b_yes: "✅ হ্যাঁ", b_no: "❌ না",
    howlong: "কত মিনিট চলেছে?",
    b_choose: "বেছে নিন",
    row_other: "✏️ অন্য সংখ্যা",
    type_min: "মিনিট সংখ্যায় লিখুন, যেমন *45*",
    reported: "📝 রাখা হলো: {dot} {zone} – {min} মিনিট। ধন্যবাদ!",
    not_watered: "👍 ঠিক আছে। {dot} {zone}-এ আজ পানি দেওয়া হয়নি। আমি মালিককে জানিয়েছি।",
    cant_q: "আজ কেন পারবেন না?",
    c_power: "🔌 বিদ্যুৎ নেই", c_pump: "⚙️ পাম্প চলছে না", c_leak: "💦 পাইপ ভাঙা", c_rain: "🌧️ বৃষ্টি হয়েছে", c_busy: "👷 অন্য কাজ", c_other: "❓ অন্য কারণ",
    problem_q: "কী সমস্যা?",
    p_leak: "💦 লিক / পাইপ ভাঙা", p_block: "🚫 ড্রিপার বন্ধ", p_pump: "⚙️ পাম্পের সমস্যা", p_power: "🔌 বিদ্যুৎ নেই", p_salt: "🧂 লবণ / সাদা স্তর", p_palm: "🌴 গাছ অসুস্থ মনে হচ্ছে", p_other: "📷 অন্য কিছু",
    problem_ok: "🙏 ধন্যবাদ। আমি মালিককে জানিয়েছি।\nআপনি 📷 ছবি বা 🎤 ভয়েস মেসেজও পাঠাতে পারেন।",
    media_ok: "📩 পেয়েছি। মালিককে পাঠিয়ে দিয়েছি।",
    menu: "📋 *মেনু* – বেছে নিন:",
    b_menu: "📋 মেনু",
    m_today: "💧 আজকের পরিকল্পনা", m_problem: "⚠️ সমস্যা জানান", m_test: "🪣 পানির পরীক্ষা", m_lang: "🌐 ভাষা", m_mode: "🔊 লেখা না ভয়েস", m_help: "❓ সাহায্য",
    help: "ℹ️ *সাকি কীভাবে কাজ করে*\n1️⃣ আমি পানি দেওয়ার সময় পাঠাই।\n2️⃣ ভাল্ব খুলুন আর ▶️ শুরু চাপুন।\n3️⃣ আমি বললে, বন্ধ করুন আর ⏹️ বন্ধ চাপুন।\n\nআপনি লিখতেও পারেন: *শুরু*, *বন্ধ*, *মেনু*, *সমস্যা*।",
    test_q: "🪣 *পানির পরীক্ষা* – {dot} *{zone}*\nএতে বোঝা যায় একটি ড্রিপার কত পানি দেয়। আপনার কাছে কোন পাত্র আছে?",
    k05: "0.5 লিটার বোতল", k15: "1.5 লিটার বোতল", k10: "10 লিটার বালতি",
    test_go: "*{cont}* {dot} {zone}-এর একটি ড্রিপারের নিচে রাখুন।\nপানি পড়া শুরু হলে \"শুরু\" চাপুন।",
    b_tstart: "▶️ পরীক্ষা শুরু",
    test_wait: "⏱️ সময় গুনছি… ভরে গেলে \"ভরে গেছে\" চাপুন।",
    b_full: "✅ ভরে গেছে", b_cancel: "✖️ বাতিল",
    test_done: "✅ একটি ড্রিপার *ঘণ্টায় {lph} লিটার* দেয়।\n{dot} {zone}: প্রতিটি গাছে মিনিটে {lpm} লিটার।\nপরিকল্পনা আপডেট হয়েছে। ধন্যবাদ!",
    test_fast: "⚡ খুব তাড়াতাড়ি ({s} সেকেন্ড)। বড় পাত্র দিয়ে আবার করুন।",
    test_slow: "🐢 অনেক সময় লেগেছে। আবার পরীক্ষা শুরু করুন।",
    test_cancel: "✖️ পরীক্ষা বাতিল।",
    which: "কোন ভাল্ব?",
    b_valves: "ভাল্ব",
    nothing: "✅ এখন কিছু করার নেই।",
    next: "পরেরটি: {dot} {zone} – {time}।",
    all_done: "🌴 আজকের সব ভাল্ব শেষ। ধন্যবাদ!",
    already_started: "ℹ️ {dot} {zone} {name} {time}-এ শুরু করেছেন।",
    already_done: "ℹ️ {dot} {zone} আজ শেষ হয়ে গেছে।",
    old_btn: "ℹ️ এই বোতামটি আগের দিনের।",
    voice_saved: "🎤 আপনার ভয়েস মেসেজ পেয়েছি। মালিককে পাঠিয়ে দিয়েছি।",
    heard: "🎤 আমি শুনেছি: \"{text}\"",
    confirm_q: "আপনি কি বলতে চান: {what}?",
    what_start: "▶️ শুরু {dot} {zone}", what_stop: "⏹️ বন্ধ {dot} {zone}", what_min: "📝 {dot} {zone} – {min} মিনিট চলেছে",
    cancelled: "👌 ঠিক আছে, কিছু বদলায়নি।",
    left: "👋 আপনি সাকি ছেড়ে দিয়েছেন। ফিরে আসতে পাঠান: JOIN {code}",
    unknown: "🤔 দুঃখিত, বুঝতে পারিনি। বোতাম চাপুন বা *মেনু* লিখুন।",
    w_hot: "🔥 আজ খুব গরম ({t}°C) – তাড়াতাড়ি পানি দিন!",
    w_wind: "💨 জোরে বাতাস ({w} কিমি/ঘণ্টা) – পরে ড্রিপারে বালি আছে কিনা দেখুন।",
    w_rain: "🌧️ বৃষ্টি ({mm} মিমি) – আজ কম পানি।",
    w_cool: "🌤️ ঠান্ডা দিন – গাছের কম পানি লাগবে।",
    w_temp: "🌡️ আজ: {t}°C",
    w_off: "📡 আবহাওয়ার সর্বশেষ তথ্য পাওয়া যায়নি – এই মাসের সাধারণ পরিমাণ ব্যবহার করছি।",
    carry_more: "➕ আজ একটু বেশি, কারণ গতকাল পানি কম পেয়েছে।",
    carry_less: "➖ আজ একটু কম, কারণ গতকাল বেশি পেয়েছে।",
    o_welcome: "✅ আপনি সাকিতে *{farm}*-এর মালিক।\nপ্রতি সন্ধ্যা {time}-এ ছোট রিপোর্ট পাঠাব, আর কোনো ভাল্ব খোলা থাকলে বা পানি না দিলে জানাব।\nবিকল্পের জন্য *মেনু* লিখুন।",
    o_joined: "👷 *{name}* সাকিতে {farm}-এ যোগ দিয়েছেন ({lang})।",
    o_open: "⚠️ {farm}: {dot} *{zone}* সময়ের {over} মিনিট পরেও খোলা (প্রায় {litres} লিটার বেশি)।\nকর্মী: {worker}",
    o_late: "⚠️ {farm}: {dot} *{zone}* এখনও শুরু হয়নি ({late} মিনিট দেরি)।\nকর্মী: {worker}",
    o_problem: "🛠️ *সমস্যা* – {farm}\n{what}\n{where}{worker} জানিয়েছেন {time}-এ",
    o_skip: "ℹ️ {farm}: {dot} {zone}-এ আজ পানি দেওয়া হয়নি – {why}।\nকর্মী: {worker}",
    o_unreach: "📵 সাকি হোয়াটসঅ্যাপে *{worker}*-এর কাছে পৌঁছাতে পারছে না (24 ঘণ্টা কোনো উত্তর নেই)। তাঁকে সাকিতে *hi* পাঠাতে বলুন।",
    o_summary: "📊 *{farm}* – {date}\n✅ শেষ হওয়া ভাল্ব: {total}টির মধ্যে {done}টি\n💧 ব্যবহৃত পানি: {used} লিটার\n📏 সাধারণ: {usual} লিটার\n🌱 সাশ্রয়: *{saved} লিটার* ({pct}%)\n⚠️ খোলা সমস্যা: {problems}\n🌡️ আগামীকাল: {tmax}°C, ETo {et0} মিমি",
    o_summary_more: "🔥 সাধারণের চেয়ে {extra} লিটার বেশি ব্যবহার হয়েছে (গরম দিন)।",
    o_menu: "📋 *মালিকের মেনু*",
    o_m_report: "📊 আজকের রিপোর্ট", o_m_pause: "⏸️ আজ বন্ধ রাখুন", o_m_resume: "▶️ আবার চালু", o_m_invite: "🔗 কর্মী যোগ করুন", o_m_dash: "🖥️ ড্যাশবোর্ড",
    o_paused: "⏸️ আজকের জন্য বন্ধ। আগামীকাল পর্যন্ত কোনো রিমাইন্ডার নেই।",
    o_resumed: "▶️ সাকি আবার চালু।",
    o_invite: "🔗 এই লিংকটি কর্মীকে পাঠান:\n{link}\n\nঅথবা তাঁরা এই নম্বরে *JOIN {code}* পাঠাবেন।",
    o_dash: "🖥️ আপনার ড্যাশবোর্ড:\n{link}",
    o_from: "📩 {worker}-এর কাছ থেকে ({farm}):",
    o_voice_sum: "🎤 {worker}-এর ভয়েস মেসেজ: \"{text}\"",
    o_location: "📍 খামারের অবস্থান রাখা হলো: {lat}, {lon}। আবহাওয়া এই জায়গার হবে।"
  }
};

function sqFill_(s, v) { return String(s).replace(/\{(\w+)\}/g, function (all, k) { return v && v[k] != null ? String(v[k]) : ""; }); }
function sqT_(lang, key, vars) {
  var table = SQ_T[lang] || SQ_T.en;
  var s = table[key] != null ? table[key] : SQ_T.en[key];
  if (s == null) return key;
  return sqFill_(s, vars);
}
/* </SHARED> */
