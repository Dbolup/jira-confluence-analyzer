# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Jira Analyzer: an Express app (ES modules, no build step) that inspects, compares, and runs automated discovery against Jira/Confluence **Cloud** sites and **Data Center** instances. Cloud sources are read through the Atlassian REST APIs; Data Center sources are read by querying the product's own PostgreSQL/MySQL database directly.

Note: `../CLAUDE.md` (the parent `alluvium/` directory) describes an unrelated TypeScript/SQLite e-commerce project. Its rules (e.g. `src/queries/`) do not apply here.

## Commands

```bash
npm install     # node_modules is not checked in
npm start       # node server.js, serves on $PORT (default 3000)
npm test        # node --experimental-test-module-mocks --test, runs every *.test.js file
```

No linter or build step. `npm start` loads `.env` via `dotenv/config` (the first import in `server.js`), so `ENCRYPTION_KEY`/`PORT` in a `.env` file work as documented in the README.

## Architecture

### `server.js` is the only server

`index.js` and `utils/` (a legacy, Cloud-only, plaintext-credential server incompatible with the current frontend) were deleted; everything routes through `server.js`, which is self-contained: routes, AES encryption, Cloud REST calls, and Data Center SQL are all in this one file except the `checks/` discovery engine (below).

### Credential flow (server is stateless)

1. `public/credentials.html` posts secrets to `POST /api/encrypt`, which returns AES-256-CBC ciphertext as `ENC:<iv-hex>:<data-hex>`.
2. The browser stores the ciphertext in `localStorage` under `defaultCloudCreds`, `savedCloudSites`, and `savedDCConnections`. Nothing is persisted server-side.
3. Every analysis page sends the stored (still-encrypted) source objects in the request body, and `server.js` calls `decrypt()` on each use (`getAuthHeaders` for Cloud, `queryDB`/`openDbConnection` for Data Center).

`decrypt()` returns its input unchanged if the value lacks the `ENC:` prefix or decryption fails — this is also why manually-entered ("Manual Cloud Domain...", inline Discovery wizard entries) credentials work transparently alongside saved/encrypted ones without any special-casing. If `ENCRYPTION_KEY` changes, previously saved credentials fail as Atlassian/DB auth errors, not as decryption errors. The key must be exactly 32 bytes for `aes-256-cbc`; if `ENCRYPTION_KEY` isn't set, a fallback dev key is used and the server logs a startup warning.

### Request shape and Cloud/DC branching

Each `/api/*` route takes a source (or list of sources) and branches on `source.type`: `'cloud'` uses `fetch` against `https://<domain>/rest/api/3` (Jira) or `/wiki/rest/api` (Confluence); `'postgres'`/`'mysql'` goes through Data Center SQL. Oracle and MSSQL are not supported — routes that accept a DB type reject anything else with a clear error rather than mishandling it.

Two DB-querying patterns coexist for different needs:
- `queryDB(config, query, params)` — opens a connection, runs one query, closes it. Used by every route except discovery.
- `openDbConnection(config)` — opens one connection/pool and returns `{ query, close }`, reused across several queries. Used only by `/api/discovery/run`'s Data Center path, since one discovery run touches up to 6 checks (plus 2 stats functions) that together issue many queries; every other DC route's simpler "connect once per query" behavior is untouched.

Both translate the same MySQL-style `?` placeholders into Postgres's `$1, $2, ...` internally, so call sites write one query string regardless of engine.

Data Center queries target the Jira/Confluence schemas directly (`project`, `jiraissue`, `nodeassociation`, `customfield`, `cwd_user`, `spaces`, `content`, `jiraworkflows`, ...), so column and table names must match Atlassian's DC schema.

### Discovery engine (`checks/`)

`POST /api/discovery/run` and `POST /api/discovery/validate` run a registry of checks (`checks/registry.js`) against a single source — Cloud, or DC on Postgres/MySQL. Each check lives in its own file under `checks/cloud/` or `checks/dc/` and returns a "finding":

```js
{ id, category, title, severity: 'info'|'warning'|'critical'|'unavailable', value, summary, explanation, recommendation, error, details? }
```

`details` is optional — `{ tables: [{ title, columns, rows, note? }] }`. The `custom-field-analysis` check is the first user; its duplicate-detection/metrics logic is shared between `checks/cloud/` and `checks/dc/` via the pure `checks/customFieldGrouping.js` rather than duplicated. The report itself no longer renders `details` tables or per-check explanation text: it reads each finding's `value` directly (see Frontend below).

`error` is set when something didn't fully work — paired with `severity: 'unavailable'` when nothing useful came out of the check at all, but can also sit alongside a real severity when a check partially degraded (e.g. got real counts but a sub-call for the ratio failed). `runChecks(type, ctx)` runs every check matching `type` in parallel with a 30s per-check timeout; a thrown error or timeout becomes an `unavailable` finding rather than failing the whole batch. Cloud checks receive `{ site, headers, jiraBaseUrl, confluenceBaseUrl }`; DC checks receive `{ site, db }`.

**JSM checks** (`jsm-*`, category "Service desk"): five checks sharing pure logic in `checks/jsmAnalysis.js` (thresholds, windows, heuristics, finding builders). The JSM project list is looked up once per run through `jsmCommon.js` (Cloud and DC), memoised in a `WeakMap` keyed by the shared `ctx`. On an instance without JSM, each check returns an info finding with `value.jsmProjects === 0`; `buildReportHtml` drops those, and adds the "Service desk health" page only when real JSM findings exist, so **page numbers are dynamic** (`pageLayout()`). DC request types read JSM's Active Objects tables (`AO_54307E_*`), which need engine-specific identifier quoting (`quoteIdent`). None of the JSM checks has been validated against a live instance yet.

**UBP checks** (`ubp-*`, category "Usage-based pricing", Cloud only, `dc: null`): automation steps and Rovo credits come from the customer's admin **CSV exports**, which `public/js/usageExports.js` summarises **in the browser**. The summary goes in the run request as `usage` (`server.js` `usageFromRequest` passes it into the Cloud ctx as `ctx.usage`), because there's no public API for either meter, `express.json()` keeps its 100 KB default, and per-user rows must not leave the browser. Assets objects come from the Assets REST API. Shared logic, thresholds and default prices are in `checks/ubpAnalysis.js`. Without an export or Assets, the findings have `value.provided === false` and the report drops them, so a run without usage data is unchanged. Rule names and on/off state come from one paged call to the automation public API (`POST api.atlassian.com/automation/public/jira/<cloudId>/rest/v1/rule/summary`, falling back once to the site gateway; cloud ID from the export or `/_edge/tenant_info`); a failure leaves rule IDs plus the reason in the finding's `error`. The internal audit-log endpoints are deliberately not used (unsupported). The rule-summary call and the Assets endpoints are unverified against a live site and degrade gracefully. `*.csv` is git-ignored: customer exports contain account IDs, so never commit them or use them as test fixtures.

**Known limitation:** `checks/dc/installedApps.js` is the least certain check in the project — Data Center has no documented database table listing installed apps the way Cloud's UPM REST API does, so it guesses at an internal `pluginstate` table and approximates "customer-installed" by excluding `com.atlassian.*` plugin keys. Treat its output as a rough approximation, and expect it may need correcting against a real instance (the Cloud version needed two rounds of real-world correction before it worked: the endpoint itself, then the userInstalled filter).

**Audit-metrics checks** (from the Confluence page "Migration Prep Instance Audit Metrics"): `anonymous-permissions` (Confluence spaces open to anonymous visitors; Cloud reads `space?expand=permissions`, DC reads `spacepermissions`; both unverified against a live instance), `inactive-projects` also reports `emptyProjects` and `archivedProjects`, and Cloud `installed-apps` also lists `confluenceApps` from Confluence's UPM. Custom fields are deliberately not compared with user counts.

**No Confluence** (the Cloud `/space` call returns 404, or a DC database has no `spaces` table): `archivedPersonalSpaces` and `anonymousPermissions` return the shared finding from `checks/noConfluence.js` with `value.confluence === false`. The report drops it like the JSM/UBP "nothing to report" findings and the Confluence card reads "Not applicable". Auth and server errors still throw and show as "Not assessed".

**Severity thresholds are provisional placeholders** (e.g. share of unused or redundant fields, days of inactivity, % archived spaces) — they're not confirmed Alluvium methodology, just enough to produce a real signal. Each is marked as such in its check's own `explanation` text.

### Frontend

`public/*.html` are static pages with inline `<script>` blocks — no framework. The sidebar menu and the localStorage-loading code are copy-pasted into each page, so a change to either must be repeated in every page (except `insights.html`, which predates the current sidebar and uses its own older layout/nav — it isn't linked from any other page's sidebar). Routes for the pages are declared explicitly in `server.js`.

**One exception:** `public/js/report.js` is the first shared frontend module in the codebase, extracted from `discovery.html`'s inline script so report-generation logic is unit-testable. `discovery.html` loads it via a `<script type="module">` bootstrap that assigns `render`/`downloadPDF` onto `window`, because the rest of that page's script is a classic (non-module) script whose inline `onclick="..."` handlers can only resolve functions on the global object — a module's own top-level bindings aren't global by default.

`discovery.html` itself is a 4-step wizard (Connect → Validate → Run → Review & Export), reusing the show/hide-by-class pattern `insights.html` established for its own two-step flow. PDF export uses `html2pdf.js` (loaded from cdnjs) targeting just the `#report-content` element, not `window.print()` — the older pages (`compare.html`, `confluence-compare.html`, `insights.html`) still use `window.print()` with `@media print` CSS.

**The Discovery report** (`buildReportHtml` in `report.js`) is fixed A4 pages (794 × 1122 px) in the Alluvium v2 design: a split cover with a readiness scorecard, then inner pages with a left rail (section number + a data-generated "Key takeaway") — The Bottom Line (verdict + one row per finding) · What We Recommend (`buildNextSteps`, SOW workstreams) · Jira in numbers (tile grids) · Custom fields (funnel, hygiene, by-type chart) · Duplicate fields (one Decide/Merge table) · Beyond the Fields (full-width apps card, then cards) · Teamwork Graph (`twgPage`: static, generic guidance that says it was not scanned; no query, no severity, no dates or prices) · [Service desk health, JSM only] · Decisions and Sign-off (`buildDecisionItems`: decision, area, owner line, checkbox). 9 pages, or 10 with JSM (more with continuation pages); numbering comes from `pageLayout()`. Per-finding one-liners for the scorecard and Bottom Line live in `BRIEF`/`ACTION`; the verdict and scorecard headline are generated (`verdict`, `scorecardHeadline`) and deliberately make no claim a scan can't support. Things to know when changing it:
- It is self-contained: the output embeds its own stylesheet (`REPORT_CSS`, classes prefixed `adr-`) and the logos/fonts from `public/js/reportAssets.js` as data URIs. The same output is written to a standalone file by the offline DC Runner (`dc-runner/cli.js` → `reportWriter.js`), which has no network, so never reference external fonts or images from the report.
- Pages clip overflow, so every variable-length list is capped or flows: What We Recommend never shortens its text and continues onto extra pages (`paginateSteps`, estimated heights; continuation pages share section 02 in the rail), and the duplicates table fills to a height budget. Never cut prose with a character limit; over-long names/errors go through `trimWords` (word boundary only).
- Everything customer-defined (site, names, error messages) must go through `esc()`.
- Each check needs a customer-facing name in `CHECK_NAME` and entries in `BRIEF` (headline number, caption, scorecard metric) and `ACTION` (the "→" line); a new check without them falls back to its raw summary text.
- html2canvas (the PDF export) doesn't support `writing-mode`, so rotated text (the by-type chart labels) uses CSS transforms.
- The CSS reset is `.adr-page *` on purpose: it must beat the host page's element rules (`discovery.html` sets `* { font-family }` and `h1/h2` margins) but lose to the `adr-` class rules declared after it.

## Tests

`node:test` (built-in, no new dependency). Cloud checks import `node-fetch` directly rather than using the global `fetch`, so their tests use Node's experimental module mocking (`mock.module()`, requires `--experimental-test-module-mocks`, set in `package.json`'s `test` script) to intercept that import — DC checks need no such mocking since they already receive `db` via dependency injection. `render()`/`downloadPDF()` tests use a minimal hand-rolled `document` stub, not a full DOM library.
