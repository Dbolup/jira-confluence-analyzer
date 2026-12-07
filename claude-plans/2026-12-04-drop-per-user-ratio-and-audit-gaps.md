# Drop the custom-fields-per-user comparison; close gaps against the audit-metrics page

- **Date:** 2026-12-04
- **Status:** Implemented (Parts A and B)
- **Trigger:** Compare the analyzer with the Confluence page "Migration Prep Instance Audit Metrics" (MAVENS space, page 542310696), list what's missing, and stop comparing custom fields to users.

## Goal
1. Custom fields are no longer compared to a user count anywhere: no ratio, no user-count lookup, no per-user severity, no "per user" wording in the report.
2. The gaps between the audit-metrics page and the discovery checks are listed, and the ones the user approves are closed.

## Context
The page's five metrics vs. what exists today:

| Page metric | Today | Verdict |
|---|---|---|
| Duplicate custom fields (same type = true positive, different type = false positive) | `checks/customFieldGrouping.js` groups by normalised name and separates same-type from mixed-type | Covered. Worth a quick check that mixed-type groups are labelled as false positives rather than merge candidates (line ~219 of the grouping file) |
| Unused custom fields (no issues, screens or projects) | `checks/cloud/customFieldAnalysis.js` uses `field/search` with `screensCount`, `contextsCount`, `lastUsed`; "likely unused" = on no screen, in no context, or stale | Mostly covered. "Used in no issues" is approximated by `lastUsed`. Marked UNVERIFIED against a live site in the file header |
| Anonymous permissions (Confluence spaces) | Nothing. Only the JSM portal-bypass check mentions "anonymous" | **Gap** |
| Projects: unused / inactive / archived | `inactiveProjects` flags projects with no update in 180 days, and counts "no activity data" as inactive | **Partial gap**: no separate count of projects with zero issues, and no count of archived projects |
| Installed plugins (Jira **and** Confluence) | `installedApps` (Cloud via UPM `/rest/plugins/1.0/`, `userInstalled`) covers Jira only; DC version is a guess (known limitation in CLAUDE.md) | **Partial gap**: Confluence apps are not listed |

Where the per-user comparison lives:
- `checks/cloud/customFieldVolume.js`: calls `license/approximateLicenseCount`, computes `ratio`, `WARN_PER_USER = 2`, raises `warning`, puts `userCount`/`ratio` in `value`, mentions per-user in `explanation`, sets `error` when the license call fails.
- `checks/dc/customFieldVolume.js`: same, via `SELECT count(*) FROM cwd_user WHERE active = 1`.
- `public/js/report.js:386-387` (next-step "why" text: "N custom fields for ~M users (R per user)") and `:563-564` (scorecard `BRIEF`: big number = ratio, caption "custom fields per user").
- Tests that pin it: `checks/cloud/customFieldVolume.test.js`, `checks/dc/customFieldVolume.test.js`, `public/js/report.test.js:26,35`.
- Docs that describe it: `CLAUDE.md:67` (example of provisional thresholds), `APP_OVERVIEW_REPORT.md:84,194,214`.
- Not affected: `public/js/usageExports.js` per-user allowances (usage-based pricing, unrelated), `jsmAnalysis.js` ratios, the Jira-in-numbers ratios (workflows per project etc.).

## Proposed changes

### Part A: remove the per-user comparison (firm)
| File | Change |
|---|---|
| `checks/cloud/customFieldVolume.js` | Remove the license fetch, `userCount`, `ratio`, `WARN_PER_USER`, the per-user severity and the per-user wording. Severity is always `info` (volume alone is context; clutter severity comes from `custom-field-analysis`). `value` becomes `{ customFieldCount, issueTypeCount }`. `error: null`. Summary: "N custom fields, M issue types". |
| `checks/dc/customFieldVolume.js` | Same; drop the `cwd_user` query. |
| `public/js/report.js` | `:386`: the "why" line becomes "N custom fields across M issue types" (no users). `:563`: scorecard `BRIEF` headline becomes the custom-field count, caption "custom fields". Check `ACTION`/`CHECK_NAME` for the same check still read correctly. |
| `checks/cloud/customFieldVolume.test.js`, `checks/dc/customFieldVolume.test.js` | Replace the ratio/critical-boundary/license-failure tests with: counts only custom fields, severity stays `info` however many fields, no user lookup made. |
| `public/js/report.test.js` | Update the `vol()` fixture and the "719 custom fields for ~70 users" assertion. |
| `CLAUDE.md`, `APP_OVERVIEW_REPORT.md` | Remove "custom fields per user" from the threshold examples and the check table (prose docs, no plan needed but listed for completeness). |

Behaviour change to flag: this check can no longer raise a `warning` by itself. A site with thousands of fields and a clean duplicate/unused analysis will read as `info` on this check; clutter still shows through `custom-field-analysis`.

### Part B: close the gaps (needs a decision, see Open questions)
| Gap | Proposed new/changed check |
|---|---|
| Anonymous permissions | New `anonymous-permissions` check (Confluence). Cloud: list spaces with their permissions and count those granting `anonymous` access. DC: read `spacepermissions` for the anonymous group/user. Return the shared "no Confluence" finding when there is no Confluence. Needs `CHECK_NAME`, `BRIEF`, `ACTION` entries in `report.js` and a registry entry. |
| Empty / archived projects | Extend `inactiveProjects` (Cloud and DC) to also report projects with zero issues and the count of archived projects, keeping the 180-day line. |
| Confluence plugins | Extend `installedApps` to also list customer-installed Confluence apps (Cloud: UPM on `/wiki/rest/plugins/1.0/` if reachable; DC: same caveat as the existing guess). |

## Steps
1. Part A: edit the two volume checks, `report.js`, then the three test files; run `npm test`.
2. Update `CLAUDE.md` and `APP_OVERVIEW_REPORT.md` wording.
3. Part B (only the items approved): implement each as its own small change with tests, following the existing check/test pattern.

## Risks and impact
- Cloud and DC branches both change in Part A and must stay in step.
- Report copy: the scorecard tile and a next-step sentence change meaning. Pages clip overflow, so keep the new text no longer than the old.
- `report.js` is also bundled into the offline DC Runner output (`dc-runner/`, `dist/`). If `dist/` is committed or built, it needs a rebuild to pick up the change (not changed by hand).
- Previously saved reports and the two untracked `Instance Discovery Report — Alluvium*.html` files are static and unaffected.
- Part B: Confluence permission endpoints and the Confluence UPM path are unverified against a live site; both would degrade to `unavailable` with an `error`, not fail the run.

## Verification
- `npm test` (node:test; Cloud checks use module mocking).
- Part A by hand: `npm start`, run a Discovery scan against a Cloud source; confirm the Volume finding shows counts only, no "per user", and the report scorecard and "What We Recommend" read correctly.
- Not verifiable here: Data Center without a database; Part B endpoints without live access to a Confluence site.

## Open questions
1. Do Part A only, or Part A plus all of Part B, or Part A plus selected gaps?
2. Anonymous permissions: should any anonymous access be a `warning`, or `info` with a count?
3. Should the volume check keep any severity at all, or stay `info` always (proposed)?

## Deviations
- `report.js` `ACTION` line for the volume check also changed ("In proportion to the team" implied a team-size comparison); it now reads "Context only; judged by the duplicate and unused-field analysis."
- Verified: `npm test` 169 pass, 0 fail. Not run: a live Discovery scan in the browser.

## Part B: decisions and design (approved 2026-12-04)
Decisions on the open questions: any anonymous access is a `warning`; the volume check stays always-`info`.

- **Anonymous permissions** (new check `anonymous-permissions`, category Confluence, Cloud + DC). Shared builder in `checks/anonymousAnalysis.js`.
  - Cloud: `GET /space?expand=permissions` (paged, cap 30 pages); a space counts when any permission has `anonymousAccess: true`. If no space returns a `permissions` array (listing them needs space-admin rights), the check throws and shows as "Not assessed" rather than claiming "none".
  - DC: `spacepermissions` rows with no group and no user are the anonymous grants; tries `permusername`, falls back to `permuserkey` on a missing-column error.
  - No Confluence (404 / no `spaces` table) returns the shared "no Confluence" finding. `noConfluenceFinding` gains optional `id`/`title` args, and the report's `isNoConfluence` matches on `value.confluence === false`.
  - Report: name, scorecard/Bottom Line entries, a decision item, a recommendation step, and one extra line in the existing Confluence card (no new card, so the fixed A4 layout is untouched). Only space-level access is readable; the site-wide anonymous setting is not exposed by the API, and the finding says so.
- **Empty and archived projects** (extend `inactive-projects`, Cloud + DC): adds `emptyProjects` (zero issues) and `archivedProjects`. Cloud reads `insight.totalIssueCount` and `project/search?status=archived`; DC adds `COUNT(i.id)` to the existing query and reads `project.archived`. The archived lookup degrades to `null` rather than failing the check. Shown as extra text in the existing Inactive projects card.
- **Confluence plugins** (extend `installed-apps`, Cloud only): adds `confluenceApps` from the Confluence UPM (`/wiki/rest/plugins/1.0/`, `userInstalled`). 404 means none; any other failure sets `error` but keeps the Jira result. Not changed on DC: a DC check reads one database, so pointing the source at the Confluence database already covers it (the existing `pluginstate` guess still applies).

### Part B deviations and verification
- No deviations from the design above. `npm test`: 185 pass, 0 fail (16 new tests).
- Not verified: all three new data sources against a live Cloud or Data Center instance (Confluence `expand=permissions`, `spacepermissions` columns, `project.archived`, Confluence UPM), and a rendered PDF.
