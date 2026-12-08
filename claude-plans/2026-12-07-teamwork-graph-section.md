# Add a generic Teamwork Graph section to the Discovery report

- **Date:** 2026-12-07
- **Status:** Implemented
- **Trigger:** "On Teamwork Graph, can we just make a section that writes generic TWG, not that we ran any query."

## Goal
The report has a Teamwork Graph page of general guidance that says plainly it is not based on a scan: no query is run, no new check, no new API call, no data from the customer's instance. It tells the customer what Teamwork Graph and its connectors are, why they matter to a migration, and what to bring to the planning conversation.

## Context
- Pages are built in `buildReportHtml` (`public/js/report.js`) from `pageLayout()` (line 32): cover, summary, What We Recommend (+continuations), Jira in numbers, custom fields, duplicates, Beyond the Fields, [Service desk], [Usage], Decisions (+continuations). Conditional pages (`jsmPage`, `ubpPage`) show the pattern: a `page(ctx, n, { section, takeaway }, inner)` call with `intro()` and the `adr-card` styles.
- `TOTAL_PAGES = 8` and the test "renders exactly TOTAL_PAGES A4 pages" (`report.test.js:79`) count pages, so adding an always-on page raises the base count to 9 and shifts every later page number. Footers and "see page N" references come from `pageLayout()`, so they follow automatically.
- Facts available for the content come from the earlier research (Atlassian docs): connector types (org-level Synced, user-level Synced, Direct, Smart Link); admin.atlassian.com → Connectors with Added and Included-by-Atlassian tabs and a status icon per connector; Rovo credits metered for enriched Teamwork Graph calls while storing indexed third-party objects uses none; Jira Data Center connects through the Rovo Connector plugin or a cloud connector. No documented API lists connectors, which is why the page is generic.
- Not usable as fact: exact billing start dates (Atlassian's own pages disagree) and Data Center minimum versions (also inconsistent), so the page leaves both out.

## Proposed changes
| File | Change |
|---|---|
| `public/js/report.js` | New `twgPage(ctx)`, always included, placed after Beyond the Fields. A banner reads: "General guidance. This scan did not query Teamwork Graph or your connectors." Content, all static text through the existing helpers (nothing customer-defined, so no new `esc()` risk): **(1) What it is**: the layer behind Rovo that connects Atlassian content and, through connectors, third-party tools. **(2) Why it matters for a migration**: connections, permissions and credit use are worth confirming before and after a move (worded as "check", never as findings). **(3) Connector types**: a four-row table (Synced org-level, Synced user-level, Direct, Smart Link) with who sets each up. **(4) Where to look**: admin.atlassian.com → Connectors, both tabs, and the status icon. **(5) Bring to planning**: a short checklist. Rail takeaway: "Not scanned: connectors need a manual check." |
| `public/js/report.js` (`pageLayout`, `TOTAL_PAGES`) | Add the page to the order; base count becomes 9. |
| `public/js/report.js` (`buildDecisionItems`) | One generic item, always present: "Which Teamwork Graph connectors are in use, and who owns each" (area: Rovo and AI). Raises the decision count by one; extra items already flow onto a continuation page. |
| `public/js/report.js` (`REPORT_CSS`) | A small table style for the connector types, reusing the report's fonts and colours; nothing external. |
| `public/js/report.test.js` | Update the page-count test; add tests: the page is present with the "did not query" banner and the four connector types, appears in every report (Cloud, DC, with and without JSM/usage), numbering and footers stay consistent, and the generic decision item is present. |
| `APP_OVERVIEW_REPORT.md`, `CLAUDE.md` | One line each describing the page. |

## Steps
1. Extend `pageLayout` and `TOTAL_PAGES`; add `twgPage` and its styles.
2. Add the decision item.
3. Update and add tests; run `npm test`.
4. Render a report in headless Chrome and check the new page and the pages after it (footers, "see page N") against the A4 clip, including with JSM and usage pages present.

## Risks and impact
- Every report grows by a page and later page numbers shift; the sign-off page and any hard-coded "page N" copy rely on `pageLayout()`, which the tests cover.
- Atlassian renames and changes Teamwork Graph and Rovo features often. The text is kept general (types, where to look) and carries no dates, prices or version numbers.
- The DC runner embeds the same report, so the page appears in offline reports too; `dist/` needs a rebuild to pick it up.
- The page must not read as a finding: no severity mark, not in the scorecard or Bottom Line, and the banner is the first thing on the page.

## Verification
- `npm test`.
- Visual check in headless Chrome of the new page and the following pages with and without JSM and usage pages.
- Cannot verify here: Atlassian's wording and admin menu names against a live admin console.

## Open questions
1. Always include the page, or only when the customer is on Data Center or has provided a Rovo export (where Teamwork Graph is most relevant)? I propose always, since you asked for a generic section.

## Deviations and verification
- Decision: always include the page. The decision item uses the area label "Connectors".
- The connector-types table is two short columns plus "Worth asking" rather than a description column: Atlassian's docs I found state which types need admin setup, but not how each works in enough detail to describe. Only that is stated.
- The generic decision pushes a typical report's sign-off section from one page onto a continuation page more often (the table is height-budgeted); `paginateDecisions` handles it. Tests that assumed one sign-off page now read the first sign-off page.
- `npm test`: 191 pass. Checked in headless Chrome: the new page (fits with room to spare). Not re-checked visually: the sign-off pages, and Atlassian's current menu wording against a live admin console. `dist/` not rebuilt.
