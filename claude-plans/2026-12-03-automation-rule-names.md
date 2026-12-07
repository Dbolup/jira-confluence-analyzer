# Automation rule names from the public rule-summary API

- **Date:** 2026-12-03
- **Status:** Implemented
- **Trigger:** A colleague's curl reference (`automation-api-curl.md`) documents the automation public API at `api.atlassian.com` and a paged `rule/summary` call. The alluviumdemo report showed rules by ID ("Rule 019e4642") instead of by name.

## Goal
The usage-pricing page names the automation rules behind the step spend, and marks rules that are now switched off. A failed lookup still falls back to IDs, but the report says why instead of failing silently.

## Context
- `checks/cloud/ubpAutomation.js:10-26` looks up the top 8 rules **one request each** at `<site>/gateway/api/automation/public/jira/<cloudId>/rest/v1/rule/<uuid>`, with Jira's user API for owner names. Failures are swallowed by `Promise.allSettled`, so a run with no names gives no reason.
- The cloud ID comes only from the export's Scope column (`usageExports.js` `cloudIdFromScope`). If an export has no Scope column, no names are looked up at all.
- The colleague's reference:
  - Public API base: `https://api.atlassian.com/automation/public/jira/<cloudId>/rest/v1`, Basic auth with email + API token (the credentials the app already uses), Jira admin required.
  - `POST /rule/summary` with `{"limit":100}` (max 100) returns `.data[] {uuid, name, state}`; the next page's cursor is in `.links.next`.
  - `GET https://<site>/_edge/tenant_info` returns `{cloudId}` without auth.
- `checks/ubpAnalysis.js:73-81` merges `names[id] = {name, state, ownerName}` into the top 10 rules; `state` is carried but not shown. `public/js/report.js:1067` shows up to 3 rules: name (or `Rule <id8>`), owner, steps, flags.

## Proposed changes
| File | Change |
|---|---|
| `checks/cloud/ubpAutomation.js` | Replace the per-rule lookup with: (1) cloud ID from the export, else `GET <site>/_edge/tenant_info`; (2) `POST api.atlassian.com/automation/public/jira/<cloudId>/rest/v1/rule/summary` `{limit:100}`, following `links.next` (cursor taken from a URL or used as-is), capped at 20 pages (2,000 rules), building `uuid → {name, state}`; keep the old site-gateway URL as a single fallback base if `api.atlassian.com` fails. Owner names stay as today (Jira user API, top 8). If no names could be found at all, set a short `error` ("Rule names unavailable (rule summary 403 Forbidden); rules are shown by ID."), which already sits alongside the real severity. |
| `checks/ubpAnalysis.js` | Add a `switched off` flag for rules whose state is `DISABLED` (a rule that cost steps in the period but is now off: past spend, not future). |
| `public/js/report.js` | No change needed: flags already render next to each rule. |
| `checks/cloud/ubp.test.js` | Tests: names and state from one summary call; pagination via `links.next`; cloud ID from `tenant_info` when the export has none; `api.atlassian.com` failing → gateway fallback; both failing → IDs plus an `error`, severity unchanged; disabled rule gets the flag. |
| `CLAUDE.md` | Update the UBP paragraph: rule names come from the public `rule/summary` API (still unverified against a live site). |

## Steps
1. Rewrite `ruleNames` in `ubpAutomation.js`; add the flag in `ubpAnalysis.js`.
2. Update and add tests; `npm test`.
3. Render the alluviumdemo-like report with mocked names to check the rule lines still fit on the usage page.
4. Update CLAUDE.md.

## Risks and impact
- Unverified against a live site: whether `api.atlassian.com` accepts the API-token Basic auth for this endpoint (the reference says it does), and the exact shape of `links.next`. Both degrade to IDs with a visible reason.
- Needs a Jira admin account; a non-admin gets 403 → IDs plus the note. The report wording doesn't blame the customer.
- Cloud only (UBP checks have `dc: null`); no DC, credential-format or route changes. The extra calls run inside the check's existing 30 s timeout; 20 pages max keeps it bounded.
- Uses only read endpoints from the reference. The internal audit-log endpoints are not used (unsupported).

## Verification
`npm test`; report render with mocked names. Not verifiable here: the live call. To confirm, rerun Discovery on alluviumdemo with the Automation export and check the usage page shows rule names.

## Open questions
None.

## Deviations
- None.

## Verification results
- `npm test`: 170 pass. New/updated: names and state from one paged `rule/summary` call (second page requested with the decoded cursor from `links.next`); cloud ID from `tenant_info` when the export has none; `api.atlassian.com` 401 → site-gateway fallback; both failing → IDs plus "Rule names unavailable (rule summary 403 Forbidden); rules are shown by ID.", severity unchanged; a DISABLED rule is flagged "switched off".
- Real html2pdf export of the alluviumdemo-like data with three long rule names and a switched-off rule: names and flags render on the usage page (the longest trimmed at a word boundary, as before) and the page still fits.
- Not verified here: the live call against alluviumdemo (auth on api.atlassian.com, the exact `links.next` format).
