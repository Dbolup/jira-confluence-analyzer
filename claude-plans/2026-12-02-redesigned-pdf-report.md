# Integrate the redesigned Discovery PDF report

- **Date:** 2026-12-02
- **Status:** Implemented
- **Trigger:** User supplied a redesign (`Instance Discovery Report — Alluvium.html`, repo root) and asked to integrate it into the app.

## Goal
The Discovery report (on screen, in the downloaded PDF, and in the offline DC Runner's HTML file) uses the new Alluvium design: fixed A4 pages, branded cover, executive summary, and a closing next-steps page. It is **populated from real run data**, not the sample numbers in the mockup.

## Context
- **The redesign file** is a design-tool export: a 1.6 MB bundle of 7 iframes, each itself a bundle (React + a design runtime + 2 logo PNGs + 2 woff2 fonts). The pages are **static HTML with inline styles**; React is only the tool's renderer and isn't needed. Sample data is hard-coded (site "alluvium", 223 projects, 719 fields…).
- **Pages:** 1 Cover (dark hero, "at a glance" tiles, readiness signals) · 2 Executive summary (one card per concern: big number, "What this means for you", "Our recommendation") · 3 Jira in numbers (3 ratio tiles + 4 grouped stat cards) · 4 Custom fields up close (field-health table, by-type bar chart, "quick wins" callout) · 5 Duplicate field names ("Needs your decision" = mixed types / "Ready to merge" = same type) · 6 Workflows, apps and content (workflow refs, apps list, Confluence space bar, inactive-projects bar) · 7 Next steps ("Decisions we need from you", "The path from here", severity legend, CTA with `[CONTACT NAME] · [EMAIL ADDRESS]` placeholders).
- **Brand:** Montserrat (body), Georgia/Gelasio (headings, Georgia first), JetBrains Mono (numbers). Colours: navy `#132230`, slate `#303840`, cyan `#009DC2`/`#88D0E0`, teal `#007387`, amber `#D87808`. Badges: Critical (red), Warning (amber), "For awareness" (= our `info`).
- **Current report:** `public/js/report.js` `buildReportHtml(findings, meta, preparedFor)` produces header → Recommended Next Steps → Key Areas of Concern → General Stats → Detailed Findings. It's used by `discovery.html` (on screen + `html2pdf` export) and `dc-runner/cli.js:66` (standalone HTML via `reportWriter.js`, which carries a **duplicated** copy of the report CSS). The DC Runner runs **offline**, so web fonts and remote images can't be relied on there.
- The mockup predates the context-aware severity change: it shows the field-volume finding as "Critical". The integrated report will show whatever the checks now return (warning).

## Approach
- **Rebuild `buildReportHtml` to emit the new pages** as HTML strings (no React), driven by `findings`, `meta.jiraStats`, `meta.confluenceStats` and `preparedFor`. Keep the same function signature, so `discovery.html` and the DC Runner need no call-site changes.
- **Classes, not inline styles.** The mockup's inline styles become one scoped stylesheet (prefixed `adr-`) that `report.js` exports and **embeds in its own output** (a `<style>` inside `#report-content`). This removes the duplicated CSS in `reportWriter.js` and `discovery.html`, so there's one source of truth.
- **Assets embedded as data URIs** in a new `public/js/reportAssets.js`: the two logos (white-on-dark for the cover, dark for page headers) and the Latin subsets of Montserrat and JetBrains Mono already in the mockup (~66 KB woff2). This means the PDF and the offline DC Runner render identically with no network. Headings use Georgia (the mockup's first choice) with Gelasio as a web-only fallback, so no third font is embedded. OFL licence text is kept alongside the fonts.
- **Fixed pages with hard caps on variable content**, since each A4 page is fixed-height and clips overflow:
  - Executive summary: at most **3** concern cards, then an "Also flagged: …" line.
  - Duplicates: at most **18 rows per column**, with a note naming the rest.
  - Apps: at most **8** names, then "and N more".
  - Custom field types: top 10 + "Other".
  - Long names are truncated with an ellipsis.
- **Pages, in order:**
  1. **Cover**: site, scan date, "Prepared for" (if given, alongside "Prepared by Alluvium"); at-a-glance tiles (projects, custom fields, Confluence spaces, installed apps; "—" when unknown); readiness signals = count of findings per severity, listing their names. Rows with zero findings are hidden, and a "Not assessed" row appears if any check is unavailable.
  2. **Executive summary**: intro sentence with the live count; one card per critical/warning finding (critical first), each built by a small per-check "presenter" (headline number + caption + plain-language meaning) plus the check's own recommendation. If nothing is flagged: "No findings need action before planning".
  3. **Recommended Next Steps** *(new page, not in the mockup)*: the SOW workstreams from `buildNextSteps` (Why / What we'll do / Outcome), in the new visual style. This keeps your earlier requirement that next steps sit near the front.
  4. **Jira in numbers**: ratio tiles (workflows per project, screens per project, and % of fields that are custom on Cloud or custom-field count on DC, where the field total is custom-only) + 4 grouped stat cards. Missing values show "—"; if stats failed, the page shows the reason.
  5. **Custom fields up close**: health table (usage rows on Cloud only, plus the new "likely unused or redundant" row), by-type bars, and a "quick wins" callout computed from the numbers.
  6. **Duplicate field names**: split by `typeMatch` into "Needs your decision" (mixed) and "Ready to merge" (same). DC's `unknown` type matches go in a third "Needs checking" group.
  7. **Workflows, apps and content**: as in the mockup, data-driven. Severity badges come from the findings; on DC the apps card notes that names are plugin keys and are approximate.
  8. **Next steps**: "Decisions we need from you", derived from findings (inactive projects, mixed-type duplicates, same-type merge approval, likely-unused fields, apps/scripts, archived/personal spaces); "The path from here" (static 3 stages, as designed); severity legend; and the CTA.
  - Any check that **couldn't run** is listed on page 7 with its error, so failures stay visible now that the old "Detailed Findings" cards are gone.
- **CTA contact:** two new optional inputs next to "Prepared for" in the Discovery wizard: *Alluvium contact name* and *contact email*. If an email is given, the CTA shows the name/email and a "Book a scoping session" mailto button. If not, it shows "Contact your Alluvium representative" and no button. The DC Runner always uses the generic version.
- **On screen:** pages stack at true size on a grey backdrop, with horizontal scroll inside the findings area on narrow screens. Back/Download buttons are unchanged.
- **PDF:** `downloadPDF` switches to margin 0, A4, one canvas page per `.adr-page` (CSS page breaks), and `scale: 2`. Pages are 1122 px tall rather than 1123 px to avoid the known html2pdf rounding issue that adds blank pages.
- The old "Key Areas of Concern", "General Stats" tables and "Detailed Findings" cards are **removed**; their content is carried by pages 1–8. Per-check explanation paragraphs and `details` tables are replaced by the designed pages.

## Proposed changes
| File | Change |
|---|---|
| `public/js/report.js` | Rewrite `buildReportHtml` as the 8-page builder, plus the per-check presenters, decisions builder, `REPORT_CSS` export and A4 `downloadPDF` settings. Keep `buildNextSteps`, `escapeHtml`, `render`, `SEVERITY_RANK`. Escape all customer-defined text, including `site` and `preparedFor`, which are unescaped today. Drop `findingCard`/`statsTable` if nothing else uses them. |
| `public/js/reportAssets.js` (new) | Logo and font data URIs + `@font-face` CSS. |
| `public/fonts/OFL-Montserrat.txt`, `public/fonts/OFL-JetBrainsMono.txt` (new) | Font licences, as required by the OFL. |
| `public/discovery.html` | Add the 2 contact inputs; pass them to `render`; remove the now-unused old report CSS; add the grey page backdrop / horizontal-scroll wrapper. |
| `dc-runner/reportWriter.js` | Drop the duplicated `REPORT_CSS` (the report now carries its own); set the body backdrop and print rules (`@page { size: A4; margin: 0 }`). |
| `scripts/build-dc-runner.sh` | Add `public/js/reportAssets.js` to the source tarball list. |
| `public/js/report.test.js`, `dc-runner/reportWriter.test.js` | Replace assertions about the old sections with ones for the new pages. |
| `Instance Discovery Report — Alluvium.html` | Leave as-is (untracked design reference). Not committed by this change. |

## Steps
1. Extract the logos and font subsets from the mockup into `reportAssets.js`; add the licence files.
2. Translate the mockup's inline styles into the scoped `REPORT_CSS`.
3. Write the page builders, presenters and decisions logic in `report.js`.
4. Update `downloadPDF` for A4 pages; wire the contact inputs in `discovery.html`.
5. Simplify `reportWriter.js`; update the build tarball list.
6. Update tests; run `npm test`.
7. Render a sample report to a scratch HTML file from the screenshot's numbers, and check it visually against the mockup.

## Risks and impact
- **Fixed-height pages clip overflow.** The caps above are the guard; very long names are truncated. An instance with unusual values (e.g. 300-character field names) could still look cramped.
- **PDF page breaks with html2pdf** are fiddly. Blank or split pages are possible until checked in a real browser. I can't run a browser PDF export here.
- **Report size:** embedding fonts and logos adds ~120 KB to each report/PDF render. That's acceptable, and needed for offline rendering.
- **Cloud vs DC:** DC has no usage metrics (those rows are hidden), plugin keys for apps (labelled), custom-only field totals (different 3rd tile) and `unknown` duplicate types (a third group). Each needs its own branch and a test.
- **Information loss:** the per-check explanation text and the raw "General Stats" tables go away. The provisional-threshold caveat moves to the legend on the final page, as in the mockup.
- **Copy-pasted frontend:** only `discovery.html` renders the report, so no other pages change.
- **Credentials/encryption:** untouched.

## Verification
- `npm test`: all suites pass, including new tests for page count and order, severity → badge mapping, the concern cap, duplicate splitting (same/mixed/unknown), decisions derivation, CTA with and without contact, escaping of hostile field/app/site names, and the DC variants.
- Render a sample report to an HTML file and look at it (screenshot if possible) next to the mockup.
- **By hand (needs a browser):** `npm start` → `/discovery` → run against a Cloud site → check the 8 pages on screen → Download PDF → confirm 8 A4 pages with no blank or split pages. Also run the DC Runner (`npm run`/build script) against a DB if one is available. **I can't do either here.**

## Open questions (defaults in brackets)
1. Keep a new **"Recommended Next Steps" page 3** (SOW workstreams) in addition to the mockup's final next-steps page? **[Yes, so next steps stay near the front, as you asked earlier.]**
2. Fill the CTA **contact** from new optional inputs in the wizard? **[Yes; generic text when left blank. Alternative: a fixed address in an env var.]**
3. Drop the old "Detailed Findings" cards (per-check explanations and raw tables) entirely? **[Yes, the designed pages replace them; failed checks are listed on the last page.]**

## Deviations
- **Not-assessed checks** are named, with their reason, in the "Not assessed" row of the last page's legend rather than in a separate list. It saves space, and it's the same information.
- **Next steps page compact mode:** when all 5 workstreams fire, their "Outcome" lines are dropped so the page still fits one A4 sheet. Long "why" evidence is truncated at 300 characters.
- **Duplicates page:** the mixed/unknown column is capped at 12 rows, the same-type column at 18. Each type cell is clamped to two lines. "Needs checking" (DC unknown types) only appears when there's room; otherwise those groups are counted in the "remaining" note.
- **CSS reset** is `.adr-page *` (class specificity), not a zero-specificity reset. Rendering inside discovery.html showed that its global `* { font-family }` and `h1/h2` margins leaked into the report otherwise.
- **`reportWriter.js`** also escapes the HTML `<title>` (previously unescaped) and adds `@page { size: A4; margin: 0 }` print rules, so the offline file prints to an 8-page PDF from any browser.
- **Docs:** updated CLAUDE.md (report architecture and gotchas), README (Discovery section) and APP_OVERVIEW_REPORT.md.

## Verification results
- `npm test`: 107 pass, 0 fail. New tests cover page count/order, cover signals, summary card cap and ordering, Jira ratios plus the DC variant and a failed-stats variant, usage-dependent rows and quick wins, duplicate splitting and caps, decisions, the CTA with/without/invalid contact, not-assessed reasons, escaping across all customer-defined strings, and that the standalone file has no network references.
- Rendered three samples with headless Chrome and inspected every page as a screenshot: the mockup's numbers (Cloud); a worst case (DC, 1,500 fields, 56 duplicate groups with long type keys, 15 plugin-key apps, a hostile `<img>` field name, a failed check); and a 5-workstream case. All fit their A4 page after the fixes above.
- Rendered inside discovery.html's real stylesheet: fonts and spacing are correct.
- The DC Runner esbuild bundle builds and contains the embedded fonts. The standalone file printed to PDF via headless Chrome gives **8 A4 pages**, colours intact.
- ~~**Not verified:** the in-app **html2pdf** "Download PDF" export (needs a real browser click). Its page-break behaviour with the 1122 px pages is the main remaining risk. Also not verified: a live Cloud/DC run end to end.

## Follow-up fix: in-app "Download PDF" (2026-12-02)
The user's real export showed every page cut off on the left, with a blank page after each one. I reproduced both in headless Chrome with a local harness: the real discovery.html and report.js, html2pdf from cdnjs, and the PDF captured from the DOM. The broken export gave 15 pages.
- **Left cut-off:** `html2canvas.windowWidth: 794`. html2pdf centres its clone container in the real window, but the override made html2canvas crop as if the window were 794 px wide, offset by the centring (~320 px). Removed.
- **Blank pages:** `break-after: page` on pages that end exactly on the A4 boundary makes html2pdf pad a full blank page. Removed.
- `downloadPDF` now captures **each `.adr-page` separately** and adds one PDF page per report page, so there's no slicing and no rounding drift.
- That exposed a third issue: colour variables were defined only on `#report-content`, so pages cloned out of it lost every brand colour. The tokens are now on `.adr-page` too.
- **Verified:** the real export gives **8 pages**, full width, with correct colours, fonts and logos, at 1440 px and 1024 px window widths. A regression test now guards against `windowWidth` overrides and single-canvas capture (`npm test`: 108 pass).
