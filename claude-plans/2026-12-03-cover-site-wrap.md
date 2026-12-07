# Cover: site name cut off in the PDF

- **Date:** 2026-12-03
- **Status:** Implemented
- **Trigger:** The cover's SITE value ("alluviumdemo.atlassian.net") wraps correctly on screen, but is cut off in the PDF export ("alluviumdemo.atlassiar").

## Cause
The cover meta values (`.adr-cover-l .meta .v` in `public/js/report.js`) rely on `overflow-wrap: anywhere` to break long, space-free values. html2canvas, which renders the PDF, ignores that, so the whole domain is laid out as one unbreakable word, overflows the column and is clipped by the value's `max-height`/`overflow: hidden`. The left rail had the same issue and was fixed with `<wbr>` break points after each dot, which html2canvas honours (verified in earlier exports).

## Change
| File | Change |
|---|---|
| `public/js/report.js` | A small helper `breakable(text)` = escaped text with `<wbr>` after `.`, `-`, `_`, `/` and `@`. Used for the cover meta values (site, prepared for, scope) and reused by the rail's site name (replacing its inline `.replace`). |
| `public/js/report.test.js` | Test: the cover site value has break points after its dots, and stays escaped. |

## Verification
`npm test`; real html2pdf export via the headless harness with a long site name (`alluviumdemo.atlassian.net`) and a long "prepared for": the cover shows both in full.

## Verification results
- `npm test`: 161 pass (new: cover meta values carry `<wbr>` break points and stay escaped).
- Real html2pdf export via the headless harness, site "alluviumdemo.atlassian.net", prepared for "BamBooHR": the cover shows the site in full as "alluviumdemo. / atlassian.net"; the rail is unchanged (same helper).
