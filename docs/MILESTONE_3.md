# Milestone 3 · 15 December · working core + 2 real testers

Milestone 3 is **pass or fail**. The submission opens on the dashboard by 13 December and closes on **15 December at 23:59 UAE time**. Submit on the evening of the 15th at the latest; don't wait for the last minute.

The brief asks for three things:

1. **A working core**: the main thing Saqi does, working.
2. **At least 2 real people** who tried it themselves, in person or remotely.
3. **A short recording** of the core being used, plus **written feedback from each tester** saying who they are and how they relate to the problem.

---

## 1. Saqi's working core

> A farm gets **today's watering minutes from the live weather**, the worker records **START and STOP**, and the owner sees **water used against the usual amount**.

There are two ways to show it. Do Plan B first, then add Plan A if there is time.

| | Plan B: web only (do this first) | Plan A: web + WhatsApp |
|---|---|---|
| Time | about 30 minutes | about 30 minutes more |
| Setup | [SETUP.md](SETUP.md) Parts 1 and 2 | SETUP.md Parts 3 and 4: the **📲 Connect WhatsApp** form in the Sheet does most of it |
| The worker uses | a personal web page with START/STOP, timer and alarm | WhatsApp messages, text or voice |
| Enough for Milestone 3? | Yes: live weather, minutes per valve, START/STOP and water saved all work | Yes, and closer to the real product |

Meta's free test number can message **up to 5 phone numbers**. That is enough for the testers, but each one has to be added to the "To" list in Meta first (SETUP.md Part 3 · A, step 4).

**Check that the core works before any tester sees it:**
- [ ] The site opens at `https://YOUR-USERNAME.github.io/saqi-liwa/`, and the note "The Saqi backend is not connected yet" is gone.
- [ ] **Set up my farm** works and shows a farm code and a 6-digit PIN.
- [ ] The **Today** tab shows minutes for each valve and today's weather (not "monthly average").
- [ ] **People → Worker without WhatsApp** gives a worker page link; START and STOP work on it.
- [ ] **Water saved** shows litres used against the usual amount.
- [ ] `#feedback` at the end of the address opens the feedback form, and a test answer appears in the **Feedback** sheet. Delete that test row afterwards.

---

## 2. Day by day

| Day | Do this |
|---|---|
| **Sat 12 Dec** | Upload the repository and switch on GitHub Pages. Do SETUP.md Parts 1 and 2. Tick the checklist above. **Message 3 or 4 possible testers today**, so that at least 2 really happen. |
| **Sun 13 Dec** | First test session. If you have time, connect WhatsApp (Plan A). |
| **Mon 14 Dec** | Second and third sessions. Fix only small things that confused people, such as unclear words or a button that's hard to find. |
| **Tue 15 Dec** | Fill in the Milestone 3 table in the README, put the feedback and recordings in `proof/`, and submit before the evening. |

---

## 3. Who counts as a tester

Each tester must **use Saqi with their own hands**, not just watch you. Good testers, and how they relate to the problem:

- **A farm owner or manager**: decides how long the farm is watered.
- **A farm worker**: opens and closes the valves every day. He can use the worker page or WhatsApp in Urdu, Hindi, Bengali, Arabic or English.
- **A family with date palms at home** on drip irrigation. Many UAE houses have them, often watered by a gardener.
- **An agriculture teacher, student or expert**: knows how palms should be watered.

Team members don't count. Neither does someone who only watched a video.

**Message to send (English)**
> Salam [name]! Our student team built **Saqi**, a free WhatsApp helper that tells farm workers how long to water each date-palm valve, based on today's weather. It needs no sensors. Could you (or someone at your farm) try it for 15 minutes, in person or by phone, before 15 December? It would help us a lot. 🌴

**Message to send (Arabic)**
> السلام عليكم [الاسم]! فريقنا الطلابي سوّى «ساقي»، مساعد مجاني على واتساب يقول لعمّال المزرعة كم دقيقة يسقون كل محبس نخيل حسب طقس اليوم، بدون حساسات. تقدر أنت (أو أحد في مزرعتكم) تجربه ١٥ دقيقة، حضورياً أو بالتلفون، قبل ١٥ ديسمبر؟ بيفيدنا وايد. 🌴

**Ask for consent before you start** (read it out):
> This is a student project for the Tatweer Hackathon. We'd like you to try it and tell us honestly what you think. With your permission we'll record the phone screen, not your face, and use your first name and your comments in our project. You can stop at any time.

> هذا مشروع طلابي لهاكاثون تطوير. نبغاك تجربه وتقول لنا رأيك بصراحة. بإذنك بنسجّل شاشة التلفون (مو وجهك)، وبنستخدم اسمك الأول وكلامك في مشروعنا. تقدر توقف أي وقت.

---

## 4. The 15-minute test session

Hand over the phone and stay quiet. **Only help if they are stuck for more than 30 seconds**, and write down where they got stuck: that is useful feedback.

**Owner part (5 minutes)**
1. Open the site → **Set up my farm**. Enter a farm name, one valve, the number of palms, the tree size (shade at midday), drippers per palm, litres per hour per dripper and the usual minutes.
2. Look at **Today**: the minutes for each valve, and the reason (today's weather).
3. Go to **People → Worker without WhatsApp**, add a worker, and open the **worker page** link on a second phone. With WhatsApp (Plan A), the worker scans the QR code instead.

**Worker part (5 minutes)**, the same person or a real worker
4. On the worker page (or WhatsApp), tap **START**, wait a minute, then tap **STOP**.
5. Optional: the **bottle test**. Hold a bottle under one dripper or any tap and press start and full. It takes 1 to 2 minutes.
6. Back on the owner phone: **Water saved** shows the litres used against the usual amount.

**Feedback (2 to 3 minutes)**
7. Tap **💬 Tester feedback** at the bottom of the page. Workers can tap **💬 Give feedback** on the worker page instead, which opens in their own language. The tester fills it in on their own.

**Remote tester?** Send them the site link and the steps above. Ask them to screen-record themselves (see below), fill in the feedback form, and send you the video on WhatsApp.

---

## 5. The recording (60 to 120 seconds)

How to record the phone screen:
- **iPhone:** Control Centre → ⏺ Screen Recording. Long-press it to switch the microphone on.
- **Android:** swipe down twice → **Screen recorder**.

Shot list:
1. **3 seconds:** "Saqi, tested by [first name], [who they are]."
2. The farm's **Today** screen: minutes for each valve from today's weather.
3. The worker taps **START**, then **STOP**.
4. **Water saved**: litres used against the usual amount.
5. The tester filling in the feedback form.
6. **2 seconds:** "Saqi: the right water for every date palm."

Then:
- **Privacy:** no faces, and blur phone numbers and PINs unless the person agreed in writing.
- **Uploading:** YouTube (Unlisted) or Google Drive (Anyone with the link can view). Put the link in the README table and in the submission. Small clips can go in `proof/recordings/`.

---

## 6. Written feedback

- **On the website:** `https://YOUR-USERNAME.github.io/saqi-liwa/#feedback`, or the 💬 link on every page. The form asks for name, who they are, how they relate to watering palms, what they tried, ease (1 to 5), whether they would use it, what worked and what to change, plus a tick box for consent to share. Each answer lands in the Google Sheet tab **Feedback** with the date and time.
- **No backend yet?** The form turns the answers into a ready WhatsApp message. Put your number in `TEAM_WHATSAPP` near the top of `index.html` so it goes straight to you.
- **Paper or a WhatsApp message is fine too.** What matters is name, who they are, how they relate to the problem, what they tried, what worked, what to change, and the date.
- **Export for the judges:** Feedback tab → File → Download → CSV → save as `proof/feedback/2026-12-14_tester-feedback.csv`. Remove anyone who didn't tick "OK to share". Add a screenshot of the tab too.
- **Workers who don't write English:** keep their original words, and add your translation underneath.

---

## 7. What to submit: checklist

- [ ] Working site link (GitHub Pages)
- [ ] Recording link or links
- [ ] Written feedback from **2 or more** testers in `proof/feedback/`
- [ ] The README's **Milestone 3** table filled in: who they are, how they relate to the problem, what they tried, date and recording
- [ ] One honest line on what testers found hard and what you changed

**Be honest.** Never invent testers or feedback, and don't make a team member look like an outside tester. Two real testers with honest problems are worth more than ten perfect quotes.
