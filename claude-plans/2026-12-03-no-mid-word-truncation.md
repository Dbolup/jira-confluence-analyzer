# Stop cutting report text mid-word

- **Date:** 2026-12-03
- **Status:** Implemented
- **Trigger:** In a real report, What We Recommend shows "56 fields (8%) look unused or re…". The user flagged that section text is being capped.

## Goal
No sentence in the report is cut short. Where a length limit is genuinely needed (customer names, error messages, chart labels), it ends at a word boundary with "…", never mid-word. The page still always fits its A4 sheet.

## Context
`public/js/report.js` shortens text with `truncate(s, max)`, which cuts at a character count:
- **Line 652, What We Recommend "Why":** cut to 140 characters in compact mode (4+ workstreams), 300 otherwise. This is the reported bug. It also hides the closing sentence ("A large field count can be legitimate for a busy team…").
- **Lists of customer names:** apps (70), workflows (60), JSM request types (80) / portals (40) / request summaries (64). These cut mid-word too.
- **Error messages:** 80–220 characters (technical text from failed checks).
- **Chart labels:** 14 characters, because the rotated label slot is 92 px. This must stay short.

## Proposed changes
| File | Change |
|---|---|
| `public/js/report.js` | (1) **"Why" is never cut.** `buildNextSteps` returns its evidence as separate clauses plus an optional context sentence; `why` stays the joined string, so nothing else changes. (2) **The page fits by flowing, not cutting:** each workstream's height is estimated (as the duplicates table already does), and any that don't fit continue on a second "What We Recommend (continued)" page. Page numbers and rail sections stay dynamic (`pageLayout` gains a page count for this section). (3) A new `trimWords(s, max)` cuts at the last word boundary with "…" and replaces `truncate` for names and errors. Limits are raised so ordinary names show in full (apps/workflows 120, request types 140, summaries 100); only pathological ones are trimmed. Chart labels keep their short limit but break at a word or hyphen. |
| `public/js/report.test.js` | Tests: a long "Why" appears in full; too many/long workstreams flow onto a continuation page with correct numbering; `trimWords` never cuts mid-word. |

## Risks and impact
- The report can grow by one page (9→10 with JSM) when there's a lot of recommended work. Numbering, the rail and "see page N" references already come from `pageLayout`.
- The height estimate is approximate. It's calibrated conservatively against the worst-case render, as with the duplicates table.
- Longer names make the Beyond the Fields cards and JSM rows taller. The item caps (6 apps, 3 workflows, 2 examples) stay, and I'll recheck the worst cases visually.

## Verification
`npm test`; screenshots of What We Recommend with 4, 5 and 6 workstreams (one page vs continuation), worst-case names, and the real PDF export via the harness.

## Deviations
- **"Why" stays one string**, not split into clauses: since it's never shortened, splitting wasn't needed.
- **Compact mode removed entirely:** with continuation pages there's no need to drop the "Outcome" lines, shorten the intro or move "Complete discovery" into a note. Every workstream shows Why, What we'll do and Outcome in full, numbered in order.
- **Chart labels:** font 12→11 px and slot 92→112 px, so type keys up to 18 characters show whole. Longer ones are trimmed at a hyphen or dot where one exists. A single unbroken word can still be cut, since there's no boundary to use.

## Verification results
- `npm test`: 138 pass (new: every Why/What/Outcome appears in full with no line ending in "…"; `paginateSteps` keeps order and never drops a workstream; continuation pages keep section 02; `trimWords` cuts only at word boundaries). Page-position tests now find pages by title.
- Visual: the mockup's numbers give 3 + 1 workstreams across two pages (the 4th plus the SOW call-out don't fit under the 3rd). JSM worst case: 6 workstreams, 3 + 3, all text full. DC worst case: long plugin keys wrap in full.
- Real html2pdf export: 10 pages for the JSM worst case; both recommendation pages complete.
