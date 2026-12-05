# Make installed apps / plugins more prominent in the Discovery report

- **Date:** 2026-12-05
- **Status:** Implemented
- **Trigger:** "Make apps/plugin presence more prominent in the report, on page 1, 3 and other necessary pages."

## Goal
A reader sees the apps/plugins picture (how many, which, which carry scripts, Jira vs Confluence) on the cover, in the recommendations, and on the "Beyond the Fields" page, instead of it being one low-severity row that can fall off the scorecard.

## Context
Page numbers from `pageLayout()` (`public/js/report.js:32`): 1 Cover · 2 The Bottom Line · 3 What We Recommend · 4 Jira in numbers · 5 Custom fields · 6 Duplicate fields · 7 Beyond the Fields · [JSM] · [Usage] · Decisions. I read "page 3" as What We Recommend; say so if you meant something else.

Why apps are easy to miss today:
- Cover scorecard (`coverPage`, `MAX_SCORE_ROWS = 7`) and the Bottom Line (`MAX_BOTTOM_ROWS = 7`) sort by severity. `installed-apps` is `info` unless a scripting app exists, so on a busy report it drops into "+ N more" / "Also reviewed".
- What We Recommend (`buildNextSteps`, `report.js:~413`): the apps step comes after fields and workflows, is titled "App audit" unless scripting is present, and shows at most three app names.
- Beyond the Fields (`otherPage`, `report.js:~983`): apps are one quarter of a 2×2 grid, six names, no Jira/Confluence split.
- The Jira-in-numbers page (4) comes from `jiraStats` (counts of schemes, screens, workflows), which has no app data, so it is unchanged.

## Proposed changes
| Where | Change |
|---|---|
| Cover scorecard (page 1) | Always show the apps row when the check ran, pinned in the visible rows whatever its severity (the lowest-severity other row drops to "+ N more" instead). Richer metric line: "12 Jira · 3 Confluence · 2 with scripts". |
| The Bottom Line (page 2) | Same pinning; caption splits Jira / Confluence / scripts. |
| What We Recommend (page 3) | Apps step always present when any app is found, renamed "App & plugin audit", moved up to sit right after custom-field rationalisation. Evidence names up to six apps with Jira/Confluence split and which are scripting apps; actions mention the Marketplace/Data Center availability check per app. |
| Beyond the Fields (page 7) | Apps become a full-width card on top, listing up to 12 apps in two columns grouped Jira / Confluence with the "Scripts" tag, then the other three cards below in a row. Page takeaway leads with the app count. Intro text updated. |
| Decisions page | Already asks about scripts and "still needed"; add one decision per platform only when both Jira and Confluence apps exist, so owners are named separately. |
| `public/js/report.test.js` | New tests: apps row survives the 7-row cap when seven higher-severity findings exist; step order and title; full-width card contents; no change when no apps were found. |
| CSS (`REPORT_CSS`) | A `wide` card modifier and a two-column list; no new fonts or images (the report must stay self-contained). |

## Steps
1. Add a `pinFindings()` helper so the cover and Bottom Line keep the apps finding visible, then use it in both.
2. Extend `BRIEF['installed-apps']` / `ACTION['installed-apps']` for the split counts.
3. Rework the apps step in `buildNextSteps` and its position.
4. Rework `otherPage` layout and CSS.
5. Add tests; run `npm test`.
6. Render the report to HTML and check each touched page against the A4 clip (794 × 1122 px) in a browser, including a worst case (12+ apps, long names, JSM and usage pages present).

## Risks and impact
- Pages clip overflow. The wide apps card plus three cards must fit page 7; the list is capped at 12 names with "and N more" (never character-cut).
- The report is also bundled into the offline DC Runner output; the `dist/` build, if used, needs a rebuild to pick this up.
- DC apps are an approximation (known limitation): the wording must keep saying so on DC.
- Cloud-only data: `confluenceApps` exists only on Cloud, so DC reports show Jira-side apps only.

## Verification
- `npm test`.
- Visual check of pages 1, 2, 3, 7 and the decisions page from a generated report (there are two sample reports in the repo root to compare against).
- Cannot verify here: a real scan with many apps against a live site.

## Open questions
1. Is "page 3" What We Recommend (as assumed)?
2. Should the Jira-in-numbers page (4) also get an "Apps" tile group? It would mix scan-sourced data into a page built from `jiraStats`; I lean no.

## Deviations and verification
- The apps card is tighter than planned: up to 6 names per column (not 12 in two columns), names trimmed at a word boundary to 26 characters, and the generic explanatory note dropped (kept only for Data Center). A worst case (11 Jira apps with long names, 3 Confluence apps, usage and anonymous findings present) overflowed the A4 page and clipped the workflow card until these cuts were made.
- No per-platform decision was added to the decisions page: the existing "still needed" decision already counts Jira and Confluence apps together.
- `npm test`: 188 pass, 0 fail. Checked in headless Chrome: cover, What We Recommend and Beyond the Fields. Not re-checked visually: the Bottom Line page and the decisions page, and the `dist/` bundle was not rebuilt.
