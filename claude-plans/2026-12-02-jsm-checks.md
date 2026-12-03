# Jira Service Management (JSM) checks

- **Date:** 2026-12-02
- **Status:** Implemented (awaiting validation against the user's JSM site)
- **Trigger:** The user shared Alluvium's "5 JSM checks: how well their service desk works" (same request through many doors, repeat requests, unclear closures, skipping the portal, stale work) and asked whether the app does them. It doesn't; they asked for a plan.

## Goal
Discovery runs five JSM checks on Cloud and on Data Center (Postgres/MySQL). Their findings appear in the report on a new "Service desk health" page, in the executive summary, the recommended next steps (as a SOW workstream) and the decisions page. Instances without JSM are unaffected: no page, no noise.

## Context
- Checks follow the existing pattern: one file per check under `checks/cloud/` and `checks/dc/`, registered in `checks/registry.js`, returning the standard finding shape. They run in parallel with a **30-second per-check timeout**.
- Shared, pure logic goes in a module like `checks/customFieldGrouping.js` (here, `checks/jsmAnalysis.js`), so Cloud and DC don't duplicate it.
- Cloud Jira search: the app already uses `POST /rest/api/3/search/approximate-count` (server.js:187) for JQL counts. Issue lists use the enhanced search `GET /rest/api/3/search/jql` (token-paged).
- The report has fixed page numbers (`PAGE`, `TOTAL_PAGES = 8` in `report.js`), so adding a page that's only sometimes present needs dynamic page numbering.
- There's no JSM test site or database here. As with the installed-apps check, the first real run will likely need a correction round.

## The five checks
Every threshold below is **provisional**, labelled as such in the report like the existing ones. The lookback is the **last 90 days** of requests, across all JSM projects.

| # | Check (report wording) | What it measures | Cloud | Data Center | Severity (provisional) |
|---|---|---|---|---|---|
| 1 | **Same request, many doors**: one need, several request types | Request types whose names match after normalising (case, punctuation, plurals, filler words like "request"/"new"), within one portal or across portals | `GET /rest/servicedeskapi/servicedesk`, then `…/servicedesk/{id}/requesttype` for each | `AO_54307E_VIEWPORTFORM` (request types) joined to `AO_54307E_VIEWPORT` (portals) | warning if any duplicate groups; critical if ≥ 15% of request types are redundant |
| 2 | **Repeat requests**: people asking again for the same thing | Requests from the same reporter with a near-identical summary within 14 days of each other | Enhanced search for JSM requests created in the last 90 days (fields: reporter, summary, created), **capped at 2,000 issues** to stay inside the 30 s timeout; the finding says when it sampled | `jiraissue` (reporter, summary, created) for JSM projects in the window; same cap | warning ≥ 5% of requests are repeats; critical ≥ 15% |
| 3 | **Unclear closures**: tickets closed with no clear outcome | Of requests closed in the window, the share in a Done-category status with **no resolution set**, or resolved as Won't Do / Declined / Duplicate / Cannot Reproduce | JQL counts via approximate-count: `statusCategory = Done AND resolution IS EMPTY`, plus the named resolutions, over all done requests | `jiraissue` joined to `issuestatus` (status category) and `resolution` | warning ≥ 10%; critical ≥ 25% |
| 4 | **Skipping the portal**: requests that arrive another way | Share of requests not raised through the customer portal (email, raised by agents in Jira, API) | JQL counts by `request-channel-type` (portal / email / jira / api / anonymousportal) | **Approximation:** requests with no *Customer Request Type* value (created outside the portal flow). DC doesn't keep the channel in a documented column, so this is labelled as an approximation, like DC installed apps | warning ≥ 30% non-portal; critical ≥ 60% |
| 5 | **Stale work**: open tickets nobody is moving | Open requests (not Done category) not updated in 30+ days, as a count and as a share of open requests | approximate-count: `statusCategory != Done AND updated <= -30d` against all open | `jiraissue` + `issuestatus`, `updated < now − 30 days` | warning ≥ 10% of open; critical ≥ 25% |

**JSM projects** are identified by project type `service_desk`: on Cloud with `projectType = service_desk` in JQL and from the servicedesk API; on DC with `project.projecttype = 'service_desk'`. With no JSM projects, every check returns *info, "No Jira Service Management projects found"*, and the report hides the page.

**Permissions:** Cloud's `servicedeskapi` needs the API-token user to be a JSM agent or admin on each service desk. Without that, check 1 degrades to *Not assessed* with that reason, and the others still run on Jira search.

## Report integration
- **New page "Service desk health"** (after "Workflows, apps and content"), only when JSM projects exist: five compact cards (badge, headline number, one line of meaning), in the existing design.
- Page numbers become **dynamic** (`Page n of N`, and the "see page X" references), so the report is 8 pages without JSM and 9 with it.
- Executive summary: a presenter per check, so flagged JSM findings compete for the 3 cards like any other.
- Recommended next steps: a new **"Service desk optimisation"** workstream (consolidate request types, fix closure discipline, steer requests to the portal, triage stale work), triggered by any flagged JSM finding.
- Decisions page: e.g. "Which of the **N duplicate request types** to merge", "Who owns the **N stale requests**".
- Cover "at a glance" stays as is; JSM findings show in readiness signals automatically.

## Proposed changes
| File | Change |
|---|---|
| `checks/jsmAnalysis.js` (new) | Pure helpers: name normalisation + request-type grouping, repeat-request detection (reporter + normalised summary + time window), ratio → severity, finding builders shared by Cloud and DC. |
| `checks/cloud/jsm*.js`, `checks/dc/jsm*.js` (5 + 5 new) | One per check, fetching data and calling the shared builders. |
| `checks/registry.js` | Register the five checks (category "Service desk"). |
| `public/js/report.js` | Dynamic page list/numbering; the new page; presenters; `CHECK_NAME` entries; next-step workstream; decisions. |
| Tests (new + `report.test.js`) | Shared logic (grouping, repeats, thresholds); each check with mocked fetch / fake db; report page shown/hidden; page numbering 8 vs 9. |
| `README.md`, `CLAUDE.md`, `APP_OVERVIEW_REPORT.md` | Document the checks, their thresholds and the DC approximation. |

## Steps
1. Shared logic + its tests.
2. Cloud checks + tests (mocked `node-fetch`, as existing Cloud tests do).
3. DC checks + tests (fake `db`).
4. Registry.
5. Report: dynamic pages, the new page, presenters, workstream, decisions; tests.
6. Render samples with and without JSM, and worst cases, plus a real PDF export in the harness; inspect.
7. Docs.

## Risks and impact
- **Unverified schemas/APIs:** the DC JSM tables (`AO_54307E_*`) and the Cloud `request-channel-type` JQL field come from Atlassian's documented/known schema, but nothing here has run against a live JSM instance. A failure degrades that one check to *Not assessed* with the error, never a wrong number. Expect a correction round on first real use.
- **The 30 s timeout** on large service desks: counts use approximate-count (cheap); only "repeat requests" lists issues, and it's capped and says when it sampled.
- **Heuristics:** "same request" and "repeat" detection are text-similarity heuristics; they can miss or over-match. The report frames them as candidates to review, not facts.
- **Report layout:** dynamic numbering touches every page footer and the "see page X" references; covered by tests and visual checks.
- **Existing checks and the credential flow are unchanged.** The DC Runner picks the checks up automatically through the registry.

## Verification
- `npm test` (new tests for all of the above).
- Visual: report with JSM (9 pages) and without (8 pages), plus the real html2pdf export via the harness.
- **Cannot verify here:** behaviour against a real JSM Cloud site or DC database. Needs a run against one of yours.

## Open questions (defaults in brackets)
1. Lookback and windows: **[90 days of requests, 14-day repeat window, 30 days = stale]**.
2. Severity lines in the table above: **[use as provisional placeholders]**.
3. Do you have a **JSM Cloud site (and ideally a DC database)** I can be pointed at for a first validation run? **[If not, it ships as "unverified", like DC installed apps.]**

## Deviations
- **Next steps page:** with six workstreams, "Complete discovery with full admin access" moves out of the numbered list into a "Before sizing" note (it's a prerequisite, not SOW work). Compact mode also shortens "why" text and the page intro, so six workstreams fit one sheet.
- **Report filtering:** "no JSM" findings are dropped from every part of the report (readiness signals, summary, decisions), not just the JSM page.
- **Unclear closures, Cloud:** the window uses `statusCategoryChangedDate` (so requests closed with no resolution, which have no resolution date, are still counted). Named resolutions are only put in JQL if they exist on the site (an unknown name is a 400). On DC, the window uses `updated` (DC keeps no "moved to Done" date).
- **Check-count tests** (`registry.test.js`, `dc-runner/runDiscovery.test.js`) now derive the expected count from the registry instead of hard-coding 6.

## Verification results
- `npm test`: 131 pass (new: shared logic, 5 Cloud checks with mocked fetch, 5 DC checks with a fake db including engine quoting, report page shown/hidden, dynamic numbering, workstream, decisions, escaping, Not-assessed cards).
- Visual: a 9-page report with all five JSM checks flagged and six workstreams (worst case): every page fits. The no-JSM report is unchanged at 8 pages.
- Real html2pdf export (headless harness) with JSM data: 9 pages, the service desk page renders correctly.
- DC Runner bundle builds and includes the JSM checks.
- **Not verified:** any live JSM site or database. Next step: a Discovery run against the site the user provides.
