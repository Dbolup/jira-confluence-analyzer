# Context-aware custom-field severity + "Recommended Next Steps" section

- **Date:** 2026-12-02
- **Status:** Implemented
- **Trigger:** A sample report flagged "719 custom fields / ~70 users = 10.3/user" as CRITICAL. That is too generic, because a busy, complex team can legitimately need that many fields. The report should also open with recommended next steps telling the customer what to do, framed as work Alluvium can deliver (the basis for a SOW).

## Goal
1. **Volume alone never marks a finding critical.** A high fields-per-user ratio is shown as context ("high volume, needs a usage review"). Severity comes from **evidence of clutter**: duplicates, plus fields that look unused (on Cloud, where usage data exists).
2. **The report opens with "Recommended Next Steps"**, above "Key Areas of Concern". It is a short, ordered list of actions. Each one names the evidence from this run, what Alluvium would do, and the outcome, so it can be lifted straight into a SOW.

## Context
- `checks/cloud/customFieldVolume.js:90-125` and `checks/dc/customFieldVolume.js:550-575` set severity purely from `customFields / users`: `>2` gives warning, `>=5` gives critical. Users are ~70 here, so 10.3/user is critical whatever the fields are actually used for.
- `checks/customFieldGrouping.js` already computes duplicates (`redundant`), and on Cloud `summarizeUsage` (line ~405) counts fields with no screen, no context, or no value change in 365+ days. These are only counts, not per-field, so they can't be combined into one "unused" figure. Severity (`severityFor`, line ~396) uses duplicates only and ignores the usage data.
- `public/js/report.js:78-124` (`buildReportHtml`) renders header → Key Areas of Concern → General Stats → Detailed Findings. `dc-runner/cli.js:11` imports the same `buildReportHtml`, so a change here reaches both the web report/PDF and the offline DC Runner's HTML file.
- Tests that pin the current behavior: `checks/cloud/customFieldVolume.test.js:15` and `checks/dc/customFieldVolume.test.js:12` (critical at the boundary ratio), `checks/customFieldGrouping.test.js:71` (severity rule), and `public/js/report.test.js` (section order and contents).

## Proposed changes
| File | Change |
|---|---|
| `checks/cloud/customFieldVolume.js`, `checks/dc/customFieldVolume.js` | Cap severity at **warning**. Ratio > 2 gives a warning; never critical. Reword summary, explanation and recommendation: "High volume relative to users. This can be legitimate for complex teams; what matters is how many fields are actually used. See *Custom Field Duplicates & Metrics*." |
| `checks/customFieldGrouping.js` | `summarizeUsage` also returns the **ids** of "likely unused" fields (no screen OR no context OR unchanged for 365+ days, when that date is known). New `clutter` metric = the set of redundant duplicates **plus** likely-unused fields, each counted once. When picking which copy of a duplicate group "survives", prefer one that is in use. New severity: no clutter gives info; any clutter gives warning; clutter ≥ **20%** of custom fields gives critical (provisional, labelled as such). Without usage data (DC, or a Cloud usage-call failure), severity falls back to duplicates only, as today, and the finding says usage couldn't be assessed. New metrics row: "Likely unused or redundant (total)". |
| `public/js/report.js` | New pure, exported `buildNextSteps(findings)`. It maps findings to the Alluvium workstreams below. `buildReportHtml` renders them as a **"Recommended Next Steps"** section directly under the header, before Key Areas of Concern. |
| `dc-runner/reportWriter.js` | Add CSS for the new section to its standalone stylesheet. |
| `public/discovery.html` | Add the same CSS for the new section. |
| Tests | Update the pinned critical-ratio tests and severity tests; add tests for the clutter metric and `buildNextSteps`. |

### Next-step mapping (in priority order; a step appears only if its trigger fires)
| # | Workstream (as worded for the customer) | Triggered by | Evidence quoted | What Alluvium does |
|---|---|---|---|---|
| 1 | **Custom field rationalisation** | custom-field-analysis is warning/critical, or volume is warning | duplicate groups, redundant count, likely-unused count, fields/user | Review fields with your admins, merge same-type duplicates, resolve mixed-type conflicts, retire unused fields, and map dependencies with workflows (#2) first |
| 2 | **Workflow & automation dependency mapping** | workflows reference custom fields **and** step 1 fires | N of M workflows reference custom fields | Confirm every field a workflow depends on is kept or remapped before any field is retired or migrated |
| 3 | **App & script audit** | scripting app found, or ≥ 1 installed app | app count, scripting app names | Inventory scripts and their logic, check each app's availability and data-migration path on the target, recommend keep/replace/retire |
| 4 | **Migration scope review** | inactive projects warning, or archived-spaces warning | N of M projects idle 180+ days; archived/personal space counts | A scoping workshop to agree what moves, what is archived and what is left behind, which reduces migration effort and cost |
| 5 | **Complete discovery with full admin access** | any check `unavailable` or with `error` | list of incomplete checks | Re-run with an admin account so the gaps above can be sized properly |
| – | Fallback when nothing fires | no concerns | – | "Your instance looks well-maintained; the next step is migration planning", with one generic planning step |

Each step renders as: **title** · *why (evidence from this run)* · *what we'll do* · *outcome*. It closes with one line: "Alluvium can scope these as a Statement of Work. Contact your Alluvium representative."

## Steps
1. Extend `summarizeUsage` and `analyzeCustomFields` with the per-field likely-unused set and the `clutter` metric; update `severityFor` and the finding text.
2. Cap both volume checks at warning and reword them.
3. Add `buildNextSteps` and render the section in `buildReportHtml`.
4. Add CSS in `discovery.html` and `dc-runner/reportWriter.js`.
5. Update and add tests; run `npm test`.

## Risks and impact
- **Cloud and DC:** DC has no usage data, so it keeps duplicates-only severity. The new section works for both because it reads findings only.
- **DC Runner:** it shares `buildReportHtml`, so its HTML report gains the section too (intended). It needs the CSS added separately, because `reportWriter.js` carries its own stylesheet.
- **PDF:** the new section is inside `#report-content`, so it is exported. Page breaks may shift.
- **Unverified Cloud usage API:** the `/field/search` usage expansion hasn't been run against a live site. If it fails, severity falls back to duplicates only, the same as today.
- **Thresholds are still provisional** (20% clutter, 2 fields/user). This changes *what* drives severity, not whether the numbers are confirmed.
- **Escaping:** next-step text includes app names (customer-defined), so it is HTML-escaped.

## Verification
- `npm test`: all suites pass, including the new ones.
- By hand: `npm start` → `/discovery` → run against a Cloud site. Confirm "Recommended Next Steps" appears above Key Areas of Concern, the 10.3/user volume finding shows **warning, not critical**, and the PDF export includes the section.
- **Cannot verify here:** real Cloud usage-metric output (depends on a live site), and DC rendering without a DC database. The tests use stubbed findings for both.

## Open questions (defaults in brackets)
1. Should next steps include rough effort sizing (S/M/L from counts)? **[No. Sizing belongs in the SOW conversation, not an automated report.]**
2. Should the closing SOW line name a contact or email? **[Generic "contact your Alluvium representative".]**
3. Is 20% "likely unused or redundant" the right line for critical? **[Yes, marked provisional like the other thresholds.]**

## Deviations
- None in scope. Small additions within the plan: the custom-field-analysis `value` also carries `duplicateGroupCount` (its `groups` list is capped at 100, so `buildNextSteps` needs the true count), and the `likelyUnusedIds` list is stripped from `value.usage` so the API response doesn't carry thousands of ids.
- The step title is "App audit" when no scripting app is present, and "App & script audit" when one is.

## Verification results
- `npm test`: 108 pass, 0 fail. The pinned "critical at 5/user" tests now assert warning. New tests cover the clutter metric, evidence-based severity, `buildNextSteps` ordering and triggers, section placement, and escaping.
- Not verified: a live Cloud run (the `/field/search` usage expansion is still unverified against a real site), the PDF layout, and the DC Runner's HTML output against a real database.
