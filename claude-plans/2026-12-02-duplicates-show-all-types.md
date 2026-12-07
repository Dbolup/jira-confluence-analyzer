# Duplicates page: show every field type

- **Date:** 2026-12-02
- **Status:** Implemented
- **Trigger:** In the exported PDF, a duplicate group's type list can lose its last type (e.g. "textfield, multiselect," with "select" hidden). The user asked to fix the column widths so all types show.

## Goal
Every type in every duplicate row that's shown on page 6 is fully visible: no truncation, no clipped lines. The page still never overflows its A4 sheet.

## Context
- `public/js/report.js`, `duplicatesPage` / `dupTable`. Both columns are equal width (`.adr-grid2`, about 329 px each). Each type is cut to 20 characters and the list to 44, and the types cell is clamped to 2 lines (`max-height: 32px`). The row caps are fixed (12 mixed, 18 same-type).
- Mixed-type rows are the ones with long, multi-type lists; same-type rows have one type, usually short ("textfield"), so the right column has spare width.

## Proposed changes
| File | Change |
|---|---|
| `public/js/report.js` | (1) Give the "Needs your decision" column more width than "Ready to merge" (about 1.4 : 1); within it, give the types column most of the room. (2) Remove the 20/44-character truncation and the 2-line clamp: type lists wrap at ", " boundaries. (3) Replace the fixed row caps with a **height budget** per column: estimate each row's wrapped line count from its text length and the column width, and add rows until the column's available height is used. Rows that don't fit are counted in the existing "N of M shown, the remaining X…" note, so the page can't overflow however long the types are. |
| `public/js/report.test.js` | Tests: a long type list appears in full (no "…"); many long rows are cut by the height budget and counted in the note. |

## Steps
1. Implement the widths, remove truncation, add the line-estimate budget.
2. Update tests; `npm test`.
3. Re-render the real-numbers sample and the worst case (long type keys); re-run the real html2pdf export in the headless harness, and inspect page 6.

## Risks and impact
- Fewer rows may fit when type lists are long. That's the trade-off for showing them in full, and the note says how many are left.
- The line estimate is approximate (character count × average glyph width). I'll calibrate it conservatively so the PDF, which renders the monospace font slightly wider, never clips.
- Field names in the left column get a bit narrower. They keep their single-line ellipsis, and the full name is in the hover title on screen.

## Verification
`npm test`, plus screenshots of page 6 on screen and in the real PDF export (headless harness), for both the real-numbers sample and the worst case.

## Deviations
- Field **names** also wrap now (previously cut with an ellipsis), so nothing on the page is truncated. The height estimate accounts for both name and type lines.
- Exported `estimateLines`/`fitDupRows` so the budget logic is unit-tested.

## Verification results
- `npm test`: 111 pass.
- On screen: the real-numbers sample shows every type list in full (e.g. "textfield, multiselect, select"). The worst case (very long type keys, a 6-line hostile field name) wraps fully and stays within the page.
- Real html2pdf export (headless harness): 8 pages; page 6 shows all types in full with nothing clipped.
