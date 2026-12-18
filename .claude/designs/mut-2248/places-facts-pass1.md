# MUT-2248 places: fact pass 1 (research agent, 2026-12-18)

**Status: NOT publishable.** Pass 1 used web search only; the gov.il office finder (Tax Authority assessing and VAT office by locality) was unreachable, so every office assignment is unverified. MUT ticket "Places: verified local facts" re-checks each row in a real browser on gov.il, btl.gov.il, cbs.gov.il and the local authority's own site before anything ships. Wikipedia figures are placeholders for the CBS figure.

# MTB3A place fact sheet (research pass 1, 2026-12-18)

Partial sheet. The official locality-to-office mapping was not reachable (gov.il finder is dynamic; one gov.il page returned 403). The only official PDF found (https://www.gov.il/BlobFolder/policy/tax_office_list/he/TAX_OFFICES_2018.pdf) lists assessing offices only, no locality column. "unverified" rows need the gov.il office finder in a real browser. CBS and municipal sites were not opened directly; populations come via Wikipedia "List of Israeli cities" (https://en.wikipedia.org/wiki/List_of_Israeli_cities), which cites CBS 2024 estimates and the 2022 census.

## Generic
- VAT 18% from 1 Jan 2025 (was 17%): https://www.chamber.org.il/serviceslobby/finance/1427/154872/ , medium (no Tax Authority page fetched).
- Osek patur ceiling 2026: NIS 122,833 (2025: 120,000), from search summary and commercial sources, e.g. https://www.kolzchut.org.il/he/עוסק_פטור , medium, verify on gov.il.
- Open osek patur file: https://www.gov.il/en/service/request-open-exempt-dealer-via-internet (403 on fetch; seen in search), medium.
- Osek murshe (form 821): https://www.gov.il/en/service/vat-821 , high.
- Professions barred from osek patur (accountants, doctors, lawyers): secondary only, medium.
- Which assessing office handles a file (business location vs residence): sources conflict, unverified.
- Tax Authority locality search reportedly removed 20 Jul 2026, restored 29 Jul 2026 with wrong results: https://www.prisha.co.il/Article/איתור-פקיד-שומה-I-מס-הכנסה-I-לפי-רשימת-יישובים (secondary), medium.
- VAT offices are regional, by appointment: https://www.gov.il/en/service/scheduling-appointment-taxes , medium.
- National Insurance branches (25 listed, sub-branches not shown): https://www.btl.gov.il/snifim/Pages/default.aspx , high. Akko, Sakhnin, Umm al-Fahm, Ma'alot, Shaghur are not main branches; coverage unverified.
- Self-employed counts by locality, chambers of commerce: none found.
- Assessing office list (secondary, not official): https://www.cpa.co.il/tax-assessors-codes/ and https://www.nbn.org.il/life-in-israel/government-services/government-office-locations/income-tax-offices/ . Lists Jerusalem 1/3/2 (41/43/45) and Autonomy (48), Haifa (10), Nazareth (5), Akko (7), Tel Aviv 1/3/4/5, Afula (2), Hadera (17), Safed (4), Tiberias (1); no locality mapping.

## Per place (office rows are from the office list only; assignment per locality unverified unless stated)

| Place | Authority | Assessing office | VAT office | NI branch | Population | Licensing page |
|---|---|---|---|---|---|---|
| Jerusalem | Jerusalem municipality, city council, Jerusalem District (Wikipedia list) | Jerusalem 1/2/3/Autonomy exist (Kanfei Nesharim 66; Migdal Daniel, Jaffa St 236); assignment unverified | unverified | Jerusalem (Ben Shetah 4) and Jerusalem North/East Jerusalem (Bar Lev 16), btl.gov.il | 1,050,153 (2024 est.); 1,005,919 (2022 census), includes East Jerusalem | not found |
| Haifa | Haifa municipality, Haifa District | Haifa (10), Sderot Pal-Yam 15 | unverified | Haifa (Plumim Blvd 8); Krayot branch also | 297,082 (2024); 289,507 (2022) | not found |
| Nazareth | Nazareth city council, Northern District | Nazareth (5), Marj Ibn Amer 3001 | unverified | Nazareth (Government Campus Rd); news says moved 10 Jun 2026 to Kiryat HaMemshala (https://www.ice.co.il/local-news/news/article/1116334) | 75,704 (2024); 77,295 (2022) | not found |
| Akko | Acre city council, Northern District | Akko (7), Shalom HaGalil 1 | unverified | unverified (no Akko main branch) | 52,885 (2024); 50,555 (2022) | not found |
| Jish | Local council, Northern District, Safed subdistrict (https://en.wikipedia.org/wiki/Jish) | unverified (Safed a candidate) | unverified | unverified | 3,243 (2024); about 63% Christian, 37% Muslim (2022 CBS per Wikipedia) | not found |
| Jaffa | Part of Tel Aviv-Yafo municipality, Tel Aviv District | Tel Aviv 1/3/4/5 exist; which covers Jaffa unverified | unverified | Tel Aviv-Yafo (Yitzhak Sadeh 17) | Tel Aviv-Yafo 494,900 (2024); no Jaffa-only figure | https://www.tel-aviv.gov.il/Business/BusinessLicense/Pages/onlinelicenseBIZ.aspx (high) |
| Sakhnin | City council, Northern District | unverified | unverified | unverified | 33,728 (2024); 32,355 (2022) | not found |
| Umm al-Fahm | City council, Haifa District | not on list; unverified | unverified | unverified | 60,209 (2024); 57,560 (2022) | not found |
| Musmus | Ma'ale Iron local council since 1996, Haifa District (https://en.wikipedia.org/wiki/Musmus) | unverified | unverified | unverified | 4,215 (mid-2016, outdated) | not found |
| Beit Hanina | Neighbourhood of Jerusalem (al-Jadida); old village outside boundary under PA (https://en.wikipedia.org/wiki/Beit_Hanina) | as Jerusalem, unverified | unverified | probably Jerusalem North, unverified | over 27,000 (2007, outdated) | not found |
| Shuafat | East Jerusalem neighbourhood in Jerusalem boundary; refugee camp behind barrier (https://en.wikipedia.org/wiki/Shuafat) | as Jerusalem, unverified | unverified | probably Jerusalem North, unverified | no sourced figure | not found |
| Arraba | City since 2016 (local council from 1965), Northern District (https://en.wikipedia.org/wiki/Arraba,_Israel) | unverified | unverified | unverified | 27,175 (2024) | not found |
| Deir al-Asad | Separate local council, reinstated 2008 after Shaghur dissolved (https://en.wikipedia.org/wiki/Deir_al-Asad) | unverified | unverified | unverified | 12,619 (2022), 99.9% Muslim | not found |
| Tarshiha | Part of Ma'alot-Tarshiha city council, Northern District | not on list; unverified | unverified | unverified | Ma'alot-Tarshiha 23,042 (2024); 22,720 (2022) | not found |

All authority and population cells are Wikipedia-sourced, medium confidence. NI and office cells marked unverified need the official finders.

## Sensitivities
- East Jerusalem (Beit Hanina, Shuafat): annexed after 1967, internationally treated as occupied; residents mostly hold permanent residency. Say only "in the Jerusalem municipality" or "served by [office]". Avoid "capital", "occupied", "annexed", "Palestine"/"Israel" for the area.
- Barrier splits: old Beit Hanina is outside the municipality under the PA; Shuafat camp is serviced mostly by UNRWA. Rules may differ; do not generalize.
- Names: Arabic primary with official Hebrew beside it (forms use Hebrew). Check Jaffa/يافا/יפו, Acre/عكا/עכו, סח'נין, מסמס, עראבה. Avoid "Arab-Israeli"/"Palestinian" labels unless sourced.
- "Arab-majority" or "mixed city": no CBS or municipal source found; do not assert. Languages: no source; omit.
- Merged authorities (Tarshiha, Musmus, Jaffa): figures and licensing belong to the larger body.
- Re-pull populations from cbs.gov.il; Musmus (2016) and Beit Hanina (2007) are outdated.
- Do not state office assignments publicly until verified in the gov.il finder.
