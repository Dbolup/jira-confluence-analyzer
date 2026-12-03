# Decisions and Sign-off page overflows (contact box cut off)

- **Date:** 2026-12-03
- **Status:** Implemented
- **Trigger:** In a real report (alluviumdemo) the "Ready to agree scope?" box on the last page is cut off and can't be scrolled into view.

## Cause
`decisionsPage` (`public/js/report.js`) renders up to 8 decisions (cap raised from 6 for the usage decisions), the "Then we move to" path, the thresholds note, an optional "Not assessed" note and the contact box on one fixed 1122 px page that clips overflow. With 8 decisions plus a not-assessed note it's ~100 px too tall. The cap increase wasn't paired with a way for the page to grow.

## Change
| File | Change |
|---|---|
| `public/js/report.js` | Paginate the sign-off page like What We Recommend: estimate each decision row's height (word-wrap estimate on the decision column) and the fixed blocks (title, lede, table header, path, notes, contact box). If everything fits, one page as today. Otherwise rows flow onto "Decisions and Sign-off, continued" pages, with numbering continuing, and the path, notes and contact box always complete on the last page. `pageLayout` gains a decisions page count; continuation pages share section 08 in the rail; "Your answers on page N" still points at the first decisions page. The row compaction for >6 decisions is dropped (no longer needed). |
| `public/js/report.test.js` | Tests: a long sign-off (8 decisions + a long not-assessed note) flows onto a continuation page; the contact box and path are on the final page; numbering and rail section stay correct; short sign-offs stay one page. |

## Verification
`npm test`; render the alluviumdemo-like case (8 decisions + not-assessed note) and a short case, on screen and through the real PDF export.

## Deviations
- Estimates calibrated against a measured render: 1,034 px usable height, ~38 characters per line in the decision column, ~380 px for the closing blocks (path, notes, contact box). Six ordinary decisions stay on one page; eight with a not-assessed note split 7 + 1.
- When the closing blocks don't fit under the last rows, the last decision is carried over with them, so a continuation page never holds the closing blocks alone.

## Verification results
- `npm test`: 160 pass (new: a long sign-off flows onto a continuation page, with the path, notes, contact box and mailto on the last page, decisions numbered 01… across pages and the rail section kept; six ordinary decisions stay one page; the closing blocks never sit alone). Position-based tests now find the sign-off page by title.
- Rendered the alluviumdemo-like case (8 decisions + "space 404 Not Found" note + contact email): 11 pages, contact box complete; the real html2pdf export matches.
