# Usage-based pricing (UBP) checks: "Their bill today"

- **Date:** 2026-12-03
- **Status:** Implemented (awaiting a live run; Assets and rule-name endpoints unverified)
- **Trigger:** The user shared Alluvium's "3 UBP checks: their bill today" (Automation steps, Rovo credits and AI, Assets objects) and asked for a plan, supplying two real admin exports: `2026-12-03T08_02_11Z_Automation_steps.csv` and `2026-12-03T08_03_22Z_Rovo_credits.csv`.

## Goal
For Cloud sources, Discovery reports what the customer is paying for, or about to pay for, under Atlassian's usage-based pricing (billing started 3 Dec 2026): where automation steps and Rovo credits go, what's wasted, Assets object growth, and each meter's projected bill against its allowance. It feeds a "Their Bill Today" report page, the Bottom Line, a SOW workstream and the decisions. Data Center is out of scope (UBP is Cloud-only).

## What the data allows (researched + the two real exports)
| Meter | Source | What we get | Gaps |
|---|---|---|---|
| **Automation steps** | Admin export CSV (Usage → Meters → Automation steps; **no public API** for usage or the automation audit log) | One row per charged step: `Flow ID` (rule ARI), `Flow owner ID`, `Scope` (project/site ARI), `Component Key` (trigger/condition/branch/action type, e.g. `jira.issue.related`, `jira.jql.scheduled`, `jira.issue.clone`), `Execution Outcome` (`SUCCESS` / `NO_ACTIONS_PERFORMED` / `SOME_ERRORS`), `Usage Count`, `Date`. The sample: 1,372 steps over 90 days, 20 rules, **350 steps in runs with errors**, 401 in runs that did nothing. | No rule **names** (IDs only); no run ID, so steps per run can't be counted. |
| **Rovo credits** | Admin export CSV (**no public API**; AX-2000 open) | One row per billable event: `Feature` (Rovo Agents, Rovo Chat, Self Service Agent, Teamwork Graph = MCP, Draft Reply), `Billable Event` (Quick Answer, Think Deeper, TWG MCP Search, Draft Created), `Agent` (ID), `Actor ID`, `App`, `Usage Count` (credits), `Date`. The sample: 2,846 credits over 90 days; one agent ≈ 70%. | Agent **names** (IDs only); prices/allowance not included. |
| **Assets objects** | Assets REST API (public) | Object counts per schema and per object type; creation dates by AQL (monthly growth per schema, so Discovery/import schemas show up as growth); import sources; object types with no objects. | The allowance depends on the plan (Standard 5k / Premium 50k / Enterprise 500k, pooled). |
| **Allowances & prices** | Not in the exports | Entered by the consultant from the customer's Usage page (allowances), with defaults for list prices: $0.50 per 1,000 steps, $0.01 per credit, $0.02 per object per month. Editable, since Atlassian's prices change. | |

## Design
1. **The CSVs are read in the browser, not uploaded.** A new pure module `public/js/usageExports.js` parses each CSV (header-driven, with a tolerant column lookup) and reduces it to a small summary: per rule, per component type, per outcome, per scope and per month for automation; per feature, billable event, agent, app and month for Rovo. Per-user data is reduced to counts and top-N actor IDs, never sent row by row. The summary goes in the run request: `{ source, usage: { automation, rovo, allowances, prices } }`. This keeps the 100 KB JSON body limit, sends no raw exports to the server, and keeps the server stateless.
2. **Wizard (Run step):** an optional "Usage-based pricing" panel with two file pickers (Automation steps CSV, Rovo credits CSV), plus inputs for the three allowances and the Assets plan tier. The page shows what was parsed ("1,372 steps, 20 rules, 4 Sept – 2 Dec") before running. It's all optional: a run without it behaves exactly as today.
3. **Three new Cloud checks** (`checks/cloud/ubp*.js` + pure logic in `checks/ubpAnalysis.js`, the same pattern as JSM):
   - `ubp-automation`: top rules by steps; **wasted steps** = steps in `SOME_ERRORS` runs (charged despite failing) and in `NO_ACTIONS_PERFORMED` runs (charged, did nothing); **multipliers** = share of steps from branches (`jira.issue.related`), scheduled JQL scans (`jira.jql.scheduled`) and clones; monthly run-rate → projected monthly bill over the allowance. Enrichment (best-effort, degrades to IDs): rule names and owners via the automation rule-management API, since the `Flow ID` ARI carries the rule UUID; the owner display name via Jira's user API.
   - `ubp-rovo`: credits by feature (chat, agents, self-service agent, MCP / Teamwork Graph, drafts) and by billable event; **free vs paid** (the export only lists billable events, so we report what's billed and explain what's free per Atlassian's rules); **likely waste** = heuristics, clearly labelled (high-cost "Think Deeper" share, one agent dominating spend, agents with repeated Quick Answers); the top agents by ID (names aren't in the export: shown as IDs, with a note to label them); run-rate → projected bill over the allowance.
   - `ubp-assets`: API-only. Objects by schema, monthly growth per schema (last 3 months by AQL `created`), object types with zero objects, the total against the plan allowance → projected monthly cost. "Not applicable" when the site has no Assets workspace.
   - Without an export, the automation/Rovo checks return "Not provided" (info), and the report says the export would complete the picture. Severity is provisional, like every other threshold: warning when the projected usage exceeds the allowance or wasted steps are ≥ 20%; critical when the projection is ≥ 150% of the allowance.
4. **Report:**
   - A new **"Their Bill Today"** page (section after Service desk / Beyond the Fields): one row per meter with used vs allowance (bar), the projected monthly bill, and the top drivers (top rules, top features/agents, top schemas).
   - Bottom Line and scorecard entries (`BRIEF`/`ACTION`).
   - A **"Usage cost optimisation"** workstream (fix or retire failing rules, tighten conditions and branches, reschedule scans, tune agents and chat mode, archive unused Assets types, set pay-as-you-go caps).
   - Decisions ("Which failing automation rules to fix or switch off", "Whether to cap pay-as-you-go spend").
   - The page only appears when at least one meter has data. Page numbering is already dynamic (`pageLayout`).
5. **Privacy:** add `*.csv` to `.gitignore`, so customer exports in the repo root are never committed. The two sample files stay local. Tests use small **synthetic** fixtures with the same columns, never the real exports.

## Proposed changes
| File | Change |
|---|---|
| `public/js/usageExports.js` (new) | Pure CSV parsing (quoted fields, BOM) and summarising for both exports; also used by tests. |
| `public/discovery.html` | Optional UBP panel (2 file inputs, allowances, plan tier, prices); parse in the browser; send `usage` with the run. |
| `server.js` | Pass `req.body.usage` into the Cloud check context (validate shape and size; DC ignores it). |
| `checks/ubpAnalysis.js` (new), `checks/cloud/ubpAutomation.js`, `ubpRovo.js`, `ubpAssets.js` (new), `checks/registry.js` | The three checks (Cloud only; `dc: null`). |
| `public/js/report.js` | "Their Bill Today" page, `BRIEF`/`ACTION`/`CHECK_NAME`, workstream, decisions, layout entry. |
| Tests (new + updated) | Parsing (real column layout, quoting, missing columns), summaries, each check (mocked fetch for Assets and rule names), report page shown/hidden, escaping. |
| `.gitignore`, `README.md`, `CLAUDE.md`, `APP_OVERVIEW_REPORT.md` | `*.csv`; document the checks, the export steps for admins, and the limits. |

## Steps
1. Parsing + summary module against the real column layout; synthetic fixtures; tests.
2. Wizard panel + request plumbing; server passes `usage` through.
3. `ubpAnalysis` + the three checks + registry; tests.
4. Report page and integrations; tests.
5. Run against `alluviumdemo` using your two exports in the browser; visual check of the page and the PDF export.
6. Docs, `.gitignore`.

## Risks and impact
- **Unverified APIs:** the automation rule-management API (names/owners) and the Assets REST API haven't been run from here. Failures degrade (IDs instead of names; Assets → Not assessed), never wrong numbers. The first real run will validate them, as with JSM.
- **Atlassian may change the export columns.** Parsing is header-based with clear errors ("expected column `Execution Outcome` not found") rather than silent zeros.
- **Pricing changes:** prices and allowances are inputs with defaults, not hard-coded truths, and the report states which prices it assumed.
- **Interpretation:** whether `NO_ACTIONS_PERFORMED` runs are still billed changed in Nov 2026 (one source says condition-only runs stopped counting from 5 Nov). Because the export lists them as charged usage, we report what the export says, and label it.
- **Existing checks, the Data Center path and credentials:** unchanged. A run without exports behaves exactly as today.

## Verification
`npm test`; a run in the app with the two real exports (`alluviumdemo`), checking the summary numbers against a manual count (e.g. 350 error-run steps, 2,846 credits); report and PDF screenshots with and without exports.

## Open questions (defaults in brackets)
1. Allowances: **[entered per run from the customer's Usage page]**, or do you have Alluvium's standard figures per plan to use as defaults?
2. Rovo agent names: **[show agent IDs, with the share of credits]**. Labelling them would need the customer to tell us, or an API we haven't found.
3. Projection window: **[the average of the last 30 days, extrapolated to a month; the 90-day trend shown alongside]**.

## Deviations
- **Wizard slots are neutral** ("Usage export 1 / 2"): each file is recognised by its columns, so either export can go in either slot. Testing with swapped files showed type-specific labels would mislead.
- **Bill page made compact** to fit one sheet in the worst case (all three meters over allowance plus an error line): the overage is folded into each bar's legend, Rovo features and per-event costs sit on single lines, and the top 3 rules / schemas are listed (the count of others is noted).
- **Decisions cap raised from 6 to 8** (tighter rows beyond 6), so usage decisions aren't crowded out. With nine candidates, the ninth is still left out.
- **Percentages:** a non-zero share under 0.5% reads "<1%", never "0%". Escaped (`hpct`) where used in HTML.
- **MCP label:** "(MCP, AI tools)". The spaced slash version wrapped badly in the html2canvas PDF capture.

## Verification results
- `npm test`: 157 pass (new: CSV parsing incl. quoting/BOM/missing columns; automation and Rovo summaries in the real column layout, with no account IDs in the Rovo summary; ID helpers; projections, waste, multipliers and severities; Assets via mocked API incl. no workspace and failing growth queries; best-effort rule names; report page shown/hidden, contents, escaping, workstream, decisions).
- The real exports summarise to exactly an independent count: 1,378 steps (350 in error runs, 401 no-op), 20 rules; 2,846 credits. Payload 10.8 KB; no account IDs.
- Wizard driven in headless Chrome with the real files (swapped slots): both recognised; payload correct.
- Visual: bill page with real exports (illustrative allowances) and a worst case; sign-off with 8 decisions. Real html2pdf export: correct after the MCP label fix. DC Runner bundle builds.
- **Not verified:** a live Cloud run. Rule names (automation public API via the site gateway) and every Assets endpoint/AQL query are unverified, and both degrade gracefully. Run Discovery on `alluviumdemo` with the two exports to confirm.
