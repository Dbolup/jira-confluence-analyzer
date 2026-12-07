 HEAD
# Jira Analyzer

A tool for inspecting, comparing, and running automated discovery against Jira/Confluence Cloud sites and Jira/Confluence Data Center instances — project counts, schemes, fields, workflows, spaces, installed apps, and more.

## Requirements

- Node.js 18+ (uses native `fetch` polyfill via `node-fetch`, ES modules)
- npm
- Running the test suite needs a Node version with `node:test` module-mocking support (verified working on Node 24; the flag is `--experimental-test-module-mocks`)

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. (Optional) Set an encryption key used to encrypt credentials before they're stored in the browser's `localStorage`:

   Create a `.env` file in the project root:

   ```
   ENCRYPTION_KEY=some-32-character-secret-key-here
   PORT=3000
   ```

   If `ENCRYPTION_KEY` is not set, a default development key is used and the server logs a warning on startup — fine for local use, but set your own before running this anywhere persistent.

3. Start the server:

   ```bash
   npm start
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Running the tests

```bash
npm test
```

Runs Node's built-in test runner (`node --test`) over every `*.test.js` file — no new dependency added for this. Covers the discovery check logic (`checks/cloud/*.js`, `checks/dc/*.js`), the check registry/orchestrator (`checks/registry.js`), and report generation (`public/js/report.js`). There's no test coverage for the older stats/compare pages' inline scripts.

## Connecting to Jira/Confluence

From the **Credentials** page in the app you can configure two kinds of sources:

- **Cloud sites** — add your Atlassian domain, email, and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens). Credentials are encrypted client-side via the server's `/api/encrypt` endpoint and stored in your browser's `localStorage`; they are never persisted server-side.
- **Data Center connections** — connect directly to your Jira/Confluence Data Center's PostgreSQL or MySQL database (read-only queries). Use a read-only database user if your database supports it. Oracle and MSSQL are not supported yet.

### Reaching a local Data Center database

This app runs locally, so if your Data Center database is also local, you can connect to it directly (`localhost`) without a tunnel.

If instead you're running the app elsewhere (e.g. a hosted deployment) and need to reach a database on your local machine, expose it with a free tunnel via [Pinggy](https://pinggy.io):

```bash
ssh -p 443 -R0:localhost:5432 tcp@a.pinggy.io   # PostgreSQL
ssh -p 443 -R0:localhost:3306 tcp@a.pinggy.io   # MySQL
```

Pinggy will print a TCP link like `tcp://tcp.free.pinggy.link:43215`. Use `tcp.free.pinggy.link` as the Host and `43215` as the Port in the Data Center connection form.

## Discovery

The **Discovery** page runs an automated set of checks against a Cloud or Data Center source and produces a branded A4 report (8 pages, or 9 when the instance has Jira Service Management): a cover with a readiness scorecard, The Bottom Line (one line per finding with what to do), What We Recommend (pieces of work written so they can feed a Statement of Work), Jira configuration numbers, where the custom fields go, duplicate field names marked Decide or Merge, Beyond the Fields (projects, spaces, apps, workflows), and a Decisions and Sign-off page with owner and agreed columns. Optional *Alluvium contact* fields in the wizard put a "Book a scoping session" button on the last page. It walks through four steps — Connect, Validate, Run, and Review & Export — and can save the result as a PDF (generated entirely in the browser).

Cloud discovery covers 6 checks: custom field & issue type volume vs. user count, custom field duplicates & metrics (duplicate names, how many fields are redundant, a by-type breakdown, and — on Cloud only, best-effort — fields on no screen / in no context / unchanged for a year), workflows referencing custom fields, installed apps (flagging scripting apps like ScriptRunner), archived/personal Confluence spaces, and inactive projects. Data Center supports the same 6 checks on Postgres and MySQL (without the Cloud-only usage metrics), with one caveat: the **Installed Apps** check on Data Center is a best-effort approximation (there's no equivalent to Cloud's installed-apps API), so treat its result as a starting point, not a confirmed list — every other check's severity thresholds are provisional placeholders pending real guidance, not confirmed methodology.

**Jira Service Management checks** (Cloud and Data Center): five more checks run when the instance has JSM projects, and add a "Service desk health" page to the report. They cover *same request, many doors* (overlapping request types), *repeat requests* (same person, same summary, within 14 days), *unclear closures* (closed with no resolution or as won't do/duplicate), *skipping the portal* (requests raised by email, by agents in Jira or by API), and *stale work* (open requests untouched for 30+ days), over the last 90 days. On Cloud the API-token user must be a JSM agent or admin to read request types. On Data Center, "skipping the portal" is an approximation (requests with no request type). These checks have not yet been validated against a live JSM site, and their thresholds are provisional.

**Usage-based pricing checks ("Their bill today", Cloud only):** Atlassian bills automation steps, Rovo credits and Assets objects by usage from 3 December 2026. In the Run step, open *Usage-based pricing*, add the customer's **Automation steps** and/or **Rovo credits** exports (Atlassian Administration → Usage → Meters → Export data; the CSV arrives by email; either order), and enter the allowances from their Usage page, or pick the plan and licensed user count to fill them in (Standard/Premium/Enterprise: 400/750/1,000 steps and 25/70/150 Rovo credits per user a month, 10× credits with a Teamwork or Service Collection; still editable, since allowances pool across all of an organisation's subscriptions). The files are read **in the browser**; only a small summary (no account IDs) is sent to the server. The report gains a "Their Bill Today" page covering:
- **Automation:** steps per rule, steps charged for runs that failed or did nothing, branches, scans and clones.
- **Rovo:** credits by feature, including MCP / AI tools, per-event costs and likely waste.
- **Assets:** objects per schema, monthly growth and unused types. Assets is read from the site's Assets API, so it needs no export.

Each meter is compared with its allowance, with the projected overage at editable prices. There's no public API for automation or Rovo usage, hence the exports. Rule names are looked up best-effort and fall back to IDs. Customer CSVs are git-ignored.

Nothing from a discovery run is persisted server-side — findings exist only in that one HTTP response, then in the browser (memory, and the PDF you choose to save).

## Available pages

| Route | Description |
|---|---|
| `/` | Home |
| `/jira-stats` | Jira site stats |
| `/compare` | Jira project comparison |
| `/insights` | Insights (legacy; superseded by Discovery for Cloud) |
| `/confluence-stats` | Confluence site stats |
| `/confluence-compare` | Confluence space comparison |
| `/credentials` | Manage Cloud/Data Center credentials |
| `/discovery` | Automated discovery: Connect → Validate → Run → Review & Export |
=======
# jira-confluence-analyzer
Standalone Jira and Confluence discovery app
 4e71907a3930986cf4ea9cf8dc567b3d7b2000a4
