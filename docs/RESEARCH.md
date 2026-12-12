# How Saqi works out the water — and where every number comes from

Saqi does not invent an irrigation rule. It applies field research done in the UAE with sap-flow sensors on date palms, and it uses live weather for the farm's location.

## 1. The formula

For one valve, every day, **per palm**:

| Step | Formula | Source |
|---|---|---|
| Weather | **ETo** (mm/day) = FAO-56 reference evapotranspiration for the farm's location, today's forecast | Open-Meteo `et0_fao_evapotranspiration` |
| Palm water use | **ETc = 0.95 × LI × ETo × A** (litres; A = area per palm in m²) | Al-Muaini et al. 2019b (commercial farms): ETc ≈ 0.95 × LI × ETo |
| Palm size | **LI** = light interception = share of the ground shaded at midday. Owner picks 10 / 20 / 30 / 50 / 70 %. Default 30 % ("mature, well pruned") | LI was measured with a light-stick in the same study. ICBA's mature trees at 8 × 8 m intercepted 26 % (fresher water) and 20 % (salty water) |
| Safety + salt | **need = ETc × (1 + 0.25 + leaching)** | The study recommends irrigating at **1.5 × ETc**: a 25 % safety factor plus a 25 % leaching fraction |
| Very salty water | **leaching = max(0.25, ECw ÷ (2 × 32))** | FAO-29 leaching requirement for drip / high-frequency irrigation, LR = ECw / (2 × max ECe), with max ECe = 32 dS/m for date palm. Below 16 dS/m this is under 25 %, so the research value stays |
| Rain | credit = 0.5 × rain (mm) × A × min(1, LI ÷ 0.3), only for showers ≥ 2 mm. Under 15 % of the need left → no watering | Saqi's rule of thumb (small showers evaporate from hot sand). Rare in Liwa, and conservative |
| Yesterday | ± half of yesterday's shortfall or excess, at most 25 % of today | Saqi's rule (sandy soil stores little) |
| Step-down | week 1 ≥ 75 %, week 2 ≥ 60 % of the farm's usual amount | Saqi's safety rule: avoid shocking palms used to more water, and build trust |
| Minutes | **minutes = litres ÷ (drippers × L/h of one dripper ÷ 60)** | The dripper flow comes from the owner, then from the bottle test |

The values in italics in the Settings sheet (safety, minimum leaching, max ECe, step-down) can be changed without code.

## 2. Does it match the measurements?

| Check | Saqi's formula | Measured or recommended | Source |
|---|---|---|---|
| ICBA tree (LI 0.26, 64 m²), June, ETo ≈ 10 mm | water use ≈ 158 L/day, **need ≈ 237 L/day** | sap flow ≈ 190 L/day | 2019a |
| ICBA tree, December, ETo ≈ 4.4 mm | water use ≈ 70 L/day, **need ≈ 104 L/day** | sap flow ≈ 81 L/day | 2019a |
| Mature pruned palm (LI 0.30), water 5 dS/m, year average with Liwa ETo | **188 L/day** | 210 L/day recommended at 5 dS/m | 2019a |
| Farmers' current practice | — | ≈ 275 L/day per tree, all year, whatever the salinity | 2019a |
| Big crowns (LI 0.50), year average | **313 L/day** | median commercial-farm water use ≈ 2 × ICBA's; ~10 % of trees used > 100 m³/year | 2019b |

The 0.95 × LI relation gives water use about 15 % below the sap-flow figures, but **Saqi's daily need, with its 25 % safety and 25 % leaching margins, is always above what the trees were measured to use** (237 > 190 L in June, 104 > 81 L in December). The automated test `water model reproduces the published numbers` checks these numbers on every build.

**Worked example (the README's impact figure).** One mature, pruned palm at 8 × 8 m on 5 dS/m water, using the monthly ETo below:
- Saqi gives ≈ 68.6 m³ a year (188 L/day).
- The common practice of 275 L/day all year gives 100.4 m³.
- The difference is ≈ **31.8 m³ per palm per year (32 %)**, or ≈ 31,800 m³ for 1,000 palms.

Most of that comes from autumn, winter and spring. **Saqi is not a "less water" app.** It gives the amount the research says, and that can be *more* in summer for large palms.

## 3. The monthly fallback (only if the forecast is unavailable)

`SQ_ET0_MONTH` (mm/day, January to December):

| Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 3.5 | 4.4 | 5.8 | 7.5 | 9.2 | 10.2 | 10.0 | 9.4 | 8.0 | 6.2 | 4.5 | 3.6 |

These are **approximate** long-term values for inland Abu Dhabi, rounded and consistent with the ICBA June/December measurements above. They total about 2,508 mm a year. Saqi uses them only after both the live forecast and the last saved forecast fail. The worker's message then says *"live weather unavailable — using the normal amount for this month"*, and the dashboard marks the day.

To replace them with exact values for your farm, average 10 years of Open-Meteo's historical `et0_fao_evapotranspiration` per month.

## 4. Limits — said plainly

- The coefficients come from **mature palms on drip irrigation in the UAE**. For young palms, LI is the owner's estimate, so check by eye in the first weeks: leaves, soil moisture at 20–30 cm.
- **Light interception from shade is an estimate.** The research used a light-stick. Shade at midday is a sound proxy around solar noon in summer, and overestimates in winter, when shadows are longer. Saqi asks for the summer-noon look.
- **Flow differs along a drip line.** Test a dripper near the start and one near the end of the line: Saqi uses the median of the last 3 tests.
- **Worker taps are honest data, not sensor data.** Late taps trigger *"did you close it on time?"*. Valves left open without STOP are excluded from savings, never counted as savings.
- Saqi does **not** replace advice on fertiliser, pests or the pollination season. It is about the daily amount of water.

## 5. References

1. **Al-Muaini A., Green S., Dakheel A., Abdullah A.-H., Abou Dahr W.A., Dixon S., Kemp P., Clothier B. (2019a).** Irrigation management with saline groundwater of a date palm cultivar in the hyper-arid United Arab Emirates. *Agricultural Water Management* 211: 123–131. (Sap flow at ICBA near Dubai; water at 5 and 15 dS/m; Kc; 1.5 × ETc.) PDF on ICBA's site: https://ramsap.biosaline.org/sites/default/files/publicationsfile/al-muaini_dakheel_2019_-_date_palm.pdf
2. **Al-Muaini A., Green S., Abou Dahr W.A., Kennedy L., Kemp P., Dawoud M., Clothier B. (2019b).** Water use and irrigation requirements for date palms on commercial farms in the hyper-arid United Arab Emirates. *Agricultural Water Management* 223: 105702. doi:10.1016/j.agwat.2019.105702 — https://ideas.repec.org/a/eee/agiwat/v223y2019ic47.html (ETc ≈ 0.95 × LI × ETo; 10 farms; irrigate at 1.5 × ETc.)
3. **Al-Muaini A., Green S., Dakheel A., Abdullah A.-H., Sallam O., Abou Dahr W.A., Dixon S., Kemp P., Clothier B. (2019c).** Water requirements for irrigation with saline groundwater of three date-palm cultivars with different salt-tolerances in the hyper-arid United Arab Emirates. *Agricultural Water Management* 222: 213–220. doi:10.1016/j.agwat.2019.05.022
4. **Ayers R.S., Westcot D.W. (1985).** *Water quality for agriculture.* FAO Irrigation and Drainage Paper 29 Rev. 1. https://www.fao.org/4/t0234e/t0234E00.htm (crop salt tolerance tables; leaching requirement)
5. **Allen R.G., Pereira L.S., Raes D., Smith M. (1998).** *Crop evapotranspiration.* FAO Irrigation and Drainage Paper 56. (ETo definition used by Open-Meteo.)
6. **The Water Network** — interview with Brent Clothier on the sap-flow study: farms were applying about three times what the palms needed. https://thewaternetwork.com/water-news-post-TFp/gZALnMQWLIaGqsoL05PmUQ
7. **Khaleej Times (2025)** — FAO irrigation specialist on flood irrigation, groundwater depletion and salinity in Gulf date farming. https://www.khaleejtimes.com/uae/smart-irrigation-date-palms-groundwater-saline-expert-warns
8. **Open-Meteo** forecast API and terms: free for non-commercial use (under 10,000 calls a day), data under CC BY 4.0. https://open-meteo.com/en/terms
