# Name the report file "Full Site Healthcheck - <site url>"

- **Date:** 2026-12-07
- **Status:** Implemented
- **Trigger:** "The output report file should be named 'Full Site Healthcheck - <site url>'."

## Goal
Every report file the app produces is named `Full Site Healthcheck - <site url>` (plus the extension), instead of `discovery-report-<site>.pdf` / `.html`.

## Context
Two places name the file:
- `public/js/report.js:1354-1363` (`downloadPDF`): `safeName` = the site with anything outside `a-zA-Z0-9.-` replaced by `_`, cut to 60 characters; filename `discovery-report-<safeName>.pdf`. The site is `meta.site`, which on Cloud is the domain (for example `acme.atlassian.net`).
- `dc-runner/cli.js:24-26,69` (offline Data Center runner): `discovery-report-<sanitised source.name>-<YYYY-MM-DD>.html`. `source.name` is the connection label the user typed, not necessarily a URL. The file is written to the current folder, and `dc-runner/README.md:28` quotes the old name as an example.
- Also in the HTML: the DC runner's `<title>` ("Discovery Report — <name>", `cli.js:66`) and the cover footer text ("Instance Discovery Report"); these are not file names and are left alone unless you want them changed.
- No test pins the file name (searched `*.test.js`).

## Proposed changes
| File | Change |
|---|---|
| `public/js/report.js` | Export a small `reportFileName(site, ext)` that builds `Full Site Healthcheck - <site>.<ext>`: strips any `http(s)://` and trailing `/`, keeps letters, digits, `.`, `-` and spaces, replaces other characters (including `/ \ : * ? " < > \|`) with `_`, falls back to `Full Site Healthcheck.<ext>` when the site is empty. `downloadPDF` uses it. |
| `dc-runner/cli.js` | Use the same helper for the `.html` name. |
| `dc-runner/README.md`, `README.md` if it quotes the name | Update the example file name. |
| `public/js/report.test.js` | Tests for `reportFileName`: Cloud domain, a full URL, odd characters, empty site; and that `downloadPDF` passes it to html2pdf. |

## Steps
1. Add and export `reportFileName` in `report.js`; use it in `downloadPDF`.
2. Use it in `dc-runner/cli.js`; update the README example.
3. Add tests; run `npm test`.

## Risks and impact
- File names with spaces are fine on every OS but can look odd in terminals; the DC runner prints the path, so quote it in the "Report written to" message.
- Without the date, two runs against the same DC source overwrite each other's file (the old name had the date). See open question.
- On Data Center the "site url" is whatever the user named the connection, so it may not look like a URL.
- The runner binary in `dist/`, if used, needs a rebuild to pick this up.

## Verification
- `npm test`.
- By hand: run a Cloud discovery, download the PDF, check the saved name. The DC runner needs a database, so only its naming helper is covered by tests.

## Open questions
1. Keep a date on the DC runner file (`Full Site Healthcheck - <site> - 2026-12-07.html`) to avoid overwriting, or use the exact name?

## Deviations and verification
- Decision: exact name everywhere, no date on the DC runner file. The DC runner's "Report written to" line now quotes the path because the name has spaces.
- The empty-site fallback in `render()` changed from `'report'` to `''` so the file is `Full Site Healthcheck.pdf`, not `... - report.pdf`.
- `npm test`: 189 pass. Not run: a real PDF download in a browser, or the DC runner against a database.
