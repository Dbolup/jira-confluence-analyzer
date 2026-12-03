# Report pages cut off on the left (on screen)

- **Date:** 2026-12-03
- **Status:** Implemented
- **Trigger:** The user's screenshots of a real run show the left side of every report page cut off in the app (logo, section numbers, cover title).

## Goal
On any window width, each report page is fully visible on screen. When the area is narrower than a page, it scrolls horizontally from the page's left edge.

## Context
- Reproduced in the headless harness at a 1100 px window: the left ~60 px of every page is missing.
- `REPORT_CSS` in `public/js/report.js`: `#report-content { display:flex; flex-direction:column; align-items:center; overflow-x:auto }`. A centred flex item wider than its scroll container overflows on **both** sides, and the left overflow is unreachable (it can't be scrolled to). Pages are 794 px; the report area is narrower on laptop screens (260 px sidebar plus page padding).
- The PDF export clones each page on its own, so it isn't affected. Neither is the DC Runner's standalone file, whose body is full width, but it uses the same CSS and benefits too.

## Proposed changes
| File | Change |
|---|---|
| `public/js/report.js` | `#report-content`: `align-items:flex-start` instead of `center`; pages centred with `#report-content > .adr-page { margin:0 auto; }` (auto margins collapse to 0 when there's no room, so nothing is pushed off the left). |
| `public/js/report.test.js` | A test asserting the report CSS doesn't centre pages with `align-items:center`, with a short comment on why. |

### Scope addition (found while verifying)
After the CSS fix the left edge is visible, but screenshots at 1100 px **and** 1700 px windows show the right side clipped: `public/discovery.html` caps every wizard step at `max-width: 700px` (line 42), and a report page needs ~842 px (794 + margin). So the report scrolls sideways on every screen size.

| File | Change |
|---|---|
| `public/discovery.html` | Let the Review & Export step use the full content width: `#wizard-step-3 { max-width: none; }`. The other steps keep their 700 px form width. |

The full page then fits on windows from about 1,230 px wide (260 px sidebar + 128 px page padding + 842 px). Narrower windows scroll sideways from the left edge (the first fix).

**User chose to also scale to fit:** on screen, when the report area is narrower than a page, the report is shrunk with CSS `zoom` (factor = available width ÷ 842, never above 1), recomputed on window resize. `downloadPDF` clears the zoom for the capture and restores it afterwards, so the PDF stays at full A4 resolution.

| File | Change |
|---|---|
| `public/js/report.js` | New exported `fitReportToWidth()`; `render()` calls it and registers one resize listener; `downloadPDF()` clears and restores the zoom. |
| `public/js/report.test.js` | Tests: zoom factor from the width (and none when it fits); export clears and restores it. |

## Steps
1. Change the CSS; add the test; `npm test`.
2. Re-screenshot the harness at 1100 px (cut-off gone, scrolls) and at a wide window (still centred). Re-run the real PDF export (unchanged, 9 pages).

## Risks and impact
Layout only, on screen. The export path (`adr-exporting`, `display:block`) is unaffected.

## Verification
`npm test`; harness screenshots at narrow and wide widths; harness PDF export.

## Verification results
- `npm test`: 135 pass (new: no `align-items:center` on the report container; fit-to-width zoom factor, including none when it fits and waiting while hidden; PDF export clears the zoom for the capture and restores it).
- Harness screenshots of the real discovery.html: at a 1100 px window, before the fix every page lost ~60 px on the left; after it, pages are complete at 900, 1100 and 1700 px windows (shrunk to fit below ~1,230 px).
- Real html2pdf export: 9 pages, the same output as before the fix (full-resolution A4).
- `render()` runs while step 3 is still hidden, so fitting happens through a ResizeObserver on the report area (fires when it becomes visible and on resize), with a window resize listener as the fallback.
