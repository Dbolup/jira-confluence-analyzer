# Missing Confluence: "not applicable", not "Not assessed"

- **Date:** 2026-12-03
- **Status:** Implemented
- **Trigger:** The alluviumdemo report shows "Not assessed: Archived and personal spaces (space 404 Not Found)" because the site has no Confluence. The user asked to treat a missing Confluence as not applicable.

## Goal
When the scanned instance has no Confluence, the report says so plainly and doesn't present it as a gap or a check we still owe the customer. Real failures (auth errors, 500s, timeouts) still show as "Not assessed".

## Context
- `checks/cloud/archivedPersonalSpaces.js:8-9` calls `GET /wiki/rest/api/space` and throws on any non-OK status. On a Jira-only site that's a 404, which the registry turns into an `unavailable` finding.
- `checks/dc/archivedPersonalSpaces.js:7-12` queries the `spaces` table. A Jira DC database has no such table, so the query fails the same way. `dbConnection.js` passes raw driver errors through: Postgres code `42P01` (undefined table), MySQL code `ER_NO_SUCH_TABLE`.
- `public/js/report.js` already drops "nothing to report" findings for JSM (`isNoJsm`, `value.jsmProjects === 0`) and UBP (`isNoUbp`, `value.provided === false`) at the top of `buildReportHtml` (line ~1189). The same pattern fits here.
- The cover's Scope already leaves out "Confluence" when the spaces finding is unavailable or missing (`coverPage`, line ~663).
- Beyond the Fields (line ~983) always renders a "Confluence spaces" card. With no finding it would say "Couldn't be checked in this scan."

## Proposed changes
| File | Change |
|---|---|
| `checks/cloud/archivedPersonalSpaces.js` | On a **404** from `/space`, return an `info` finding with `value: { confluence: false, total: 0, archived: 0, personal: 0 }`, summary "Confluence isn't on this site", `error: null`. Other non-OK statuses still throw. |
| `checks/dc/archivedPersonalSpaces.js` | If a query fails with "table doesn't exist" (`42P01` / `ER_NO_SUCH_TABLE`), return the same no-Confluence finding. Other errors still throw. |
| `public/js/report.js` | `isNoConfluence(f)` (spaces finding with `value.confluence === false`), dropped alongside `isNoJsm`/`isNoUbp`, so it's out of the scorecard, Bottom Line, decisions and the "Not assessed" note. The Beyond the Fields card reads **"No Confluence on this site, so it isn't part of this migration."** (neutral marker) instead of "Couldn't be checked". Cover Scope stays "Jira · …". |
| `checks/cloud/archivedPersonalSpaces.test.js`, `checks/dc/archivedPersonalSpaces.test.js` | 404 / missing table → no-Confluence finding; a 401/500 or another DB error still throws. |
| `public/js/report.test.js` | A no-Confluence finding produces no "Not assessed" note, no spaces row on the cover/Bottom Line, and the card says no Confluence; an `unavailable` spaces finding still produces the note. |
| `CLAUDE.md`, `README.md`/`APP_OVERVIEW_REPORT.md` | One line noting the behaviour. |

## Steps
1. Cloud and DC check changes, with tests.
2. Report filter and card text, with tests.
3. Docs.
4. `npm test`; render a Jira-only report (screenshot + real PDF export).

## Risks and impact
- A 404 could in theory mean a wrong Confluence base URL rather than no Confluence. In this app the base URL is always `https://<domain>/wiki/rest/api`, so a 404 there means Confluence isn't provisioned on the site. 401/403 (permission problems) stay "Not assessed", so access gaps aren't hidden.
- DC: a Jira database pointed at for discovery now reports "no Confluence" rather than an error, which is correct for a single-product DB.
- No change to the credential format, routes or the DC Runner beyond the shared report code it already bundles.

## Verification
`npm test`; render a report with a no-Confluence finding in headless Chrome and through the real html2pdf export: no "Not assessed" line for spaces, card says no Confluence, cover Scope without Confluence. Not verifiable here: a live Jira-only site (alluviumdemo) and a live Jira DC database — the user can rerun Discovery on alluviumdemo to confirm.

## Open questions
None.

## Deviations
- The shared no-Confluence finding lives in a new pure module, `checks/noConfluence.js`, rather than in the Cloud check, so the DC check (and the DC Runner bundle) doesn't pull in `node-fetch`. The build script already ships all of `checks/`.
- `coverPage`'s Scope now also leaves out Confluence when a no-Confluence finding is present, even if space stats were returned (the harness data had leftover sample stats that put "Confluence" back on the cover).
- README.md has no per-check behaviour detail at this level, so only CLAUDE.md and APP_OVERVIEW_REPORT.md were updated.

## Verification results
- `npm test`: 167 pass. New: Cloud 404 → no-Confluence finding, 401/403/500 still throw; DC `42P01` / `ER_NO_SUCH_TABLE` → no-Confluence finding, other DB errors still throw; report: no "Not assessed" note, no spaces row or decision, cover Scope without Confluence (even with space stats present), card "Not applicable"; a genuinely failed spaces check is still "Not assessed".
- Real html2pdf export of the alluviumdemo-like data with the no-Confluence finding: 11 pages; cover Scope "Jira · Usage"; Beyond the Fields card "Not applicable · No Confluence on this site, so it isn't part of this migration."; no "Not assessed" line on the sign-off page.
- Not verified here: a live rerun on alluviumdemo, or a live Jira DC database.
