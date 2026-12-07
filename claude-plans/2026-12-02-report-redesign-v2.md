# Report redesign v2 ("Instance Discovery Report — Alluvium (1).html")

- **Date:** 2026-12-02
- **Status:** Implemented
- **Trigger:** The user supplied a second design for the Discovery report and asked to apply it.

## Goal
The report (on screen, in the html2pdf export, and in the DC Runner file) follows the v2 design, filled with real run data. It keeps everything we've built since the mockup was drawn: the context-aware severities, the SOW next-steps page, the JSM page, the contact call-to-action, the column/height fitting and the PDF export fixes.

## What changes in v2 (from the mockup)
| Page | v1 (built today) | v2 (mockup) |
|---|---|---|
| Every inner page | Header bar + footer | **Left rail** (168 px, light grey): logo, big section number ("01"), section name, rule, **"Key takeaway"** in italic serif, then report/site/"n / N" at the bottom. Content on the right; titles with an *italic teal* accent word |
| Cover | Dark hero top, glance tiles, readiness signals | **Split:** dark navy left (title, intro, site / scan date / scope / prepared by), light-cyan right with a **readiness scorecard**: every finding with a severity bar (3 segments), name and a mono headline metric; legend at the bottom |
| Executive summary | 3 large cards + "also flagged" | **"The Bottom Line":** a verdict paragraph, then **one row per finding** (big coloured number + caption, severity bar, name, "→ action") |
| Jira numbers | Ratio tiles + 4 stat lists | **Tile grids** per group; the first tile of each group is dark navy. Ratios move into the key takeaway |
| Custom fields | Health table + horizontal bars + quick-wins callout | **"From total to removable"** funnel bars (total → distinct names → sharing a name → redundant), **field hygiene** tiles (no screen / no context / idle 365+), **vertical** bar chart by type |
| Duplicates | Two columns (decide / merge) | **One full-width table** with a Decide / Merge **action** column |
| Workflows, apps, content | 2 cards + 2 full-width cards | **"Beyond the Fields":** 2×2 cards with a dark top rule |
| Last page | Decisions list, path, legend, CTA | **"Decisions and Sign-off":** decision table with category, **Owner** line and **Agreed** checkbox; "Then we move to" 3-step line; threshold note; light-cyan CTA box |

## Decisions I'm proposing (defaults)
1. **Keep the two pages the mockup doesn't have, restyled in v2:** "What We Recommend" (SOW workstreams) as section 02 right after the Bottom Line, and "Service desk health" (JSM, only when present) before Decisions. Section numbers and "n / N" are dynamic: 8 pages without JSM, 9 with it. (The mockup has 7 because it predates both.)
2. **Key takeaways are generated from the data** for each page, e.g. "1.8 workflows and 5 screens for every project", "46 fields can go by merging alone", "12 names need your call, 13 are ready to merge", "Your 5 answers unlock an accurate plan". A neutral line is used when there's nothing notable.
3. **Bottom Line verdict** is assembled from the findings ("N findings need attention before planning: … Addressing them first will make the move faster, cheaper and cleaner."). It doesn't claim "your instance is migratable", which a scan can't establish.
4. **Bottom Line rows:** all critical and warning findings first, then "for awareness" ones while there's room. Each row has a fixed height, so the page holds about 7 rows; the rest (e.g. with JSM's extra five) go in an "Also reviewed: …" line. The readiness scorecard on the cover follows the same rule.
5. **Severities stay as the checks now compute them.** The mockup shows field volume as *Critical*, but since the context-aware change it's a *Warning* unless there's evidence of clutter.
6. **Field hygiene tiles** only appear when usage data exists (Cloud). Otherwise one tile explains that usage wasn't available.
7. **Duplicates table** keeps the full-text types and the height budget (now one wide table, so more rows fit).
8. **Decisions sign-off** keeps the existing derived decisions, each with a category tag (Projects / Fields / Apps / Content / Service desk). Owner and Agreed are blank lines and boxes for people to fill in on paper or PDF.

## Proposed changes
| File | Change |
|---|---|
| `public/js/report.js` | New page shell (rail + main) and page builders for all pages in the v2 layout; new CSS (replaces the v1 `adr-` page styles); key-takeaway and verdict generators; scorecard; funnel and vertical bar chart; single duplicates table; sign-off table. Data plumbing (presenters, `buildNextSteps`, `buildDecisions`, JSM, `pageLayout`, height fitting, escaping, `downloadPDF`) is reused. |
| `public/js/report.test.js` | Update structural assertions (page titles, scorecard, Bottom Line rows, sign-off table); add takeaway/verdict tests. |
| `dc-runner/reportWriter.test.js`, docs | Small updates if anything they assert changes; CLAUDE.md section on the report layout. |

## Steps
1. Page shell + CSS; cover; Bottom Line.
2. Recommend (SOW), Jira numbers, custom fields, duplicates, Beyond the Fields, JSM, Decisions.
3. Takeaways + verdict; tests.
4. Visual check against the mockup page by page (same data), plus worst cases (DC, long names, JSM with everything flagged, six workstreams).
5. Real html2pdf export via the headless harness; offline DC Runner print-to-PDF; bundle build.

## Risks and impact
- **Large visual rewrite:** every page changes. Data logic is reused, so the main risk is layout overflow in edge cases. The worst-case renders and the height caps are the guard.
- **Narrower content area** (the rail takes 168 px), so long names wrap more. The duplicates height budget and other caps need recalibrating.
- **PDF export:** the same per-page capture is used, and the CSS variables live on the pages, so the earlier fixes carry over. Re-verified with the harness.
- **Cloud and DC, credentials:** unaffected (report-only change).

## Verification
`npm test`; side-by-side screenshots of every page against the mockup with the mockup's numbers; worst-case renders; real PDF export (8 and 9 pages); DC Runner file printed to PDF.

## Deviations
- **Funnel:** with Cloud usage data, a fifth bar "likely unused or redundant, each counted once" is added (the context-aware clutter metric), so the page matches the Bottom Line figure.
- **What We Recommend:** compact mode (no "Outcome" lines, shorter "Why", one-line intro) starts at 4 workstreams, because the v2 content column is narrower than v1. With 6 workstreams, "complete discovery" is still a "Before sizing" note.
- **Chart labels:** rotated with CSS transforms, not the mockup's `writing-mode`, which html2canvas (PDF export) doesn't support.
- **Rail site name:** breaks only at dots.
- **Removed as dead code:** the v1 executive-summary `PRESENTERS`, `present()`, the v1 duplicates two-column constants and the v1 page CSS. `buildDecisions` still returns strings; the new `buildDecisionItems` adds the area.

## Verification results
- `npm test`: 133 pass. Structural report tests rewritten for v2, plus new ones for the verdict, scorecard headline and decision areas.
- Visual, page by page: the mockup's numbers (Cloud, 8 pages) closely match the mockup with real severities; the DC worst case (hostile field name, 15 plugin-key apps, long type keys, failed check, no usage data); and JSM with everything flagged and six workstreams (9 pages). All fit their sheets.
- Real html2pdf export via the headless harness: 9 pages, correct. DC Runner standalone file printed to PDF: 8 pages. DC Runner bundle builds.
