# Jira Analyzer: What It Checks, How, and Why

*A plain-language overview of the tool*

---

## 1. What this tool is for

Before a company moves its Jira and Confluence setup (for example from its own servers to Atlassian Cloud, or from one Cloud site to another), someone has to understand what is actually in there. Over the years these systems build up clutter: fields nobody uses, projects nobody touches, add-ons that hide custom logic. All of that makes a migration slower, riskier and more expensive.

The Jira Analyzer gives Alluvium a fast first look at a customer's setup. It:

- **counts** what exists (projects, fields, workflows, spaces and so on),
- **compares** projects or spaces side by side, including across different sites,
- **runs an automated "Discovery" health check** that flags the areas most likely to cause problems or extra cost, and produces a report that can be exported as a PDF.

It works with both kinds of Atlassian setup:

| Setup type | What it means | How the tool reads it |
|---|---|---|
| **Cloud** | Jira/Confluence hosted by Atlassian (e.g. `company.atlassian.net`) | Through Atlassian's official online interface, using the customer's email and a personal access token |
| **Data Center** | Jira/Confluence the customer runs on its own servers | By reading the system's database directly (PostgreSQL or MySQL only) |

**The tool only reads.** It never changes anything in the customer's Jira or Confluence.

---

## 2. The main areas of the app

| Page | What it does | Why it's useful |
|---|---|---|
| **Credentials** | Stores connection details for Cloud sites and Data Center databases | You set things up once and reuse them on every page |
| **Jira Stats** | Shows headline counts for one or more Jira sites: projects, custom fields, workflows, issue types, statuses, priorities, screens, permission and notification setups, saved filters, and more | Shows how big and complex a site is at a glance, and lets you compare sites next to each other |
| **Jira Compare** | Picks specific projects (even from different sites) and lines up their settings: who leads the project, how many issues and components it has, and which workflow, permission, notification, field and screen setup it uses | Shows whether projects that "should" behave the same really do, and what has to line up after a move |
| **Confluence Stats** | Counts spaces: total, active, archived, team spaces and personal spaces | Shows how big the Confluence side is |
| **Confluence Compare** | For chosen spaces, counts pages, blog posts and attachments (plus whiteboards, databases, folders, smart links and calendars on Cloud), and shows the space owner | Shows how much content each space holds, which drives migration effort |
| **Discovery** | The automated health check (see next section) | Turns raw numbers into findings, a risk level and a recommendation |

---

## 3. Discovery: the automated health check

Discovery is the core of the tool. It runs in four steps:

1. **Connect**: choose the Cloud site or Data Center database.
2. **Validate**: a quick test that the login details work before the full run starts.
3. **Run**: all checks run at once. Each one has a 30-second time limit, so one slow or failing check can't stop the others.
4. **Review & Export**: a branded report, 9 pages (10 when the instance has Jira Service Management). It opens with a cover showing a **readiness scorecard**, then **The Bottom Line**: one line per finding with its rating and what to do. Next comes **What We Recommend**: a short, prioritised list of pieces of work, each with the evidence from this run, what Alluvium would do and the expected outcome, written so they can go straight into a Statement of Work. Then the Jira configuration numbers, custom fields, duplicate field names (marked *Decide* or *Merge*), "Beyond the Fields" (apps, projects, spaces, workflows), a short **Teamwork Graph** page of general guidance (clearly marked as not scanned) and, with JSM, a service desk page. It ends with **Decisions and Sign-off**: the decisions needed from the customer, with space for an owner and a tick when agreed, and any check that couldn't run. Every page carries a one-line key takeaway. It can be saved as a PDF.

### Recommended Next Steps

| Step | Shown when… |
|---|---|
| Custom field rationalisation | The field volume or duplicate/unused check raises a concern |
| Workflow & automation dependency mapping | The step above appears **and** workflows depend on custom fields |
| App (& script) audit | Any customer-installed apps are found |
| Migration scope review | Inactive projects, or a high share of archived spaces |
| Complete discovery with full admin access | Any check couldn't finish |
| Migration planning | None of the above apply |

### How findings are rated

Each check gives its finding one of four ratings:

| Rating | Meaning |
|---|---|
| 🔴 **Critical** | A significant problem that will probably add real cost or risk |
| 🟠 **Warning** | Worth reviewing with the customer |
| 🔵 **Info** | Useful background; no action needed on its own |
| ⚪ **Unavailable** | The tool couldn't get this information (for example, the account lacked permission). The report says why. |

> **Important caveat:** the cut-off points behind these ratings (for example "180 days counts as inactive") are **placeholder figures for now**. They are reasonable starting points, not confirmed Alluvium methodology. Each finding in the report says this.

---

### The six checks

#### Check 1: Custom Field & Issue Type Volume
**What it checks:** How many custom fields and issue types exist, compared with the number of users.

**How:** It counts the custom fields and issue types and divides the field count by the number of active users.

**Rating:**
- Always informational: custom fields are not compared with the number of users; clutter is judged by the duplicate and unused-field analysis
- This check **never rates Critical on its own.** A complex, busy team can genuinely need a lot of fields, so the number alone doesn't prove a problem. Whether the fields are actually duplicated or unused is decided by Check 2.

**Why it matters:** A high count *can* mean years of one-off requests were never tidied up, and every unneeded field adds work to the migration, to screens and to reporting. The count is a prompt to look closer, not a verdict.

---

#### Check 2: Custom Field Duplicates & Metrics
**What it checks:** Whether several custom fields share the same name, and how much clutter that creates.

**How:** It groups fields whose names match (ignoring capital letters and extra spaces). For each group it notes whether the copies are the **same kind** of field (for example, all text boxes) or **different kinds** (one text box and one dropdown called the same thing). It also works out how many fields could go if each group were merged into one, and breaks fields down by kind.

On **Cloud only**, it also tries to find:
- fields that don't appear on any screen,
- fields that aren't switched on for any project,
- fields whose values haven't changed in over a year.

**Rating (Cloud, where usage data is available):** based on evidence, not volume.
- Any field that looks unused or is a redundant duplicate → Warning
- Those make up 20% or more of all custom fields → Critical
- A large field set where every field is in use → Info (no concern)

**Rating (Data Center, or when usage data isn't available):** based on duplicates only.
- Any duplicates → Warning
- Redundant duplicates make up 10% or more of all custom fields → Critical

**Why it matters:** Same-kind duplicates can usually be merged safely. Different-kind duplicates are a real conflict, and a person has to decide which meaning to keep. Cleaning these up before a migration is much cheaper than after.

---

#### Check 3: Workflows Referencing Custom Fields
**What it checks:** Which workflows (the step-by-step processes issues move through) depend on specific custom fields.

**How:** It scans each workflow's rules for references to custom fields and lists each workflow with the fields it relies on.

**Rating:** Always Info. This is an inventory, not a problem in itself.

**Why it matters:** If a workflow sets or checks a field, that field has to exist and behave the same way after the move, or the workflow breaks. This list shows what must be preserved.

**Limitation:** It's a best-effort scan. Some add-ons store field references in a form the tool can't see, so treat the list as a starting point, not a complete inventory.

---

#### Check 4: Installed Apps
**What it checks:** Which add-on apps the customer has installed, and whether any of them are scripting apps such as **ScriptRunner**.

**How:**
- **Cloud:** It reads the official list of installed apps and leaves out Atlassian's own built-in components, so only apps the customer chose to add are counted.
- **Data Center:** No equivalent official list exists, so it **approximates**. It reads the system's internal plugin records and treats anything not published by Atlassian as customer-installed.

**Rating:** Warning if a scripting app is found; otherwise Info.

**Why it matters:** Every app is something the new environment needs too, or a feature to replace. Scripting apps matter most because they hold custom code the tool can't read, so someone has to go through those scripts by hand before migrating.

**Limitation:** The Data Center version is the **least reliable check** in the tool. Confirm its result against the app list in the customer's admin screen.

---

#### Check 5: Archived & Personal Spaces (Confluence)
**What it checks:** How many Confluence spaces are archived, and how many are personal spaces belonging to individuals.

**How:** It counts total, archived and personal spaces.

**Rating:** Warning if more than 30% of spaces are archived; otherwise Info. If the instance has no Confluence at all, the report says Confluence isn't part of this migration rather than listing it as "Not assessed".

**Why it matters:** Archived spaces often don't need to move at all, or can move last. Many personal spaces usually means a lot of content that only one person looks after. Both are easy ways to reduce migration scope and cost.

---

#### Check 6: Inactive Projects
**What it checks:** Which Jira projects have had no issue activity in the last 180 days.

**How:** For each project it finds the most recent update to any of its issues. Projects with no updates in 180 days, or no issues at all, are listed as inactive.

**Rating:** Warning if any inactive projects are found; otherwise Info.

**Why it matters:** Inactive projects can be archived, left out of the migration, or at least checked with the customer before anyone spends effort moving them.

---

### Jira Service Management checks (only when the instance has JSM)

These five checks look at how well the service desk works, over the last 90 days of requests. They appear on a "Service desk health" page, which is left out entirely for instances without JSM. They have not yet been tested against a live JSM site, and every threshold is a placeholder.

| Check | What it looks for | Why it matters | Flags when… |
|---|---|---|---|
| **Same request, many doors** | Request types that are really the same need (e.g. "New laptop" and "Laptop request"), in one portal or across portals | Customers pick different doors, reporting splits, and every extra request type has to be migrated | Any overlap (critical at 15% of request types) |
| **Repeat requests** | The same person raising the same request again within 14 days | The first request probably wasn't resolved, or the customer couldn't see progress | 5% of requests (critical at 15%) |
| **Unclear closures** | Requests closed with no resolution, or as won't do / duplicate / declined | Reporting can't be trusted, and unmet needs stay hidden | 10% of closed requests (critical at 25%) |
| **Skipping the portal** | Requests raised by email, by agents directly in Jira, or by API instead of the portal | They bypass forms, routing and SLAs. *On Data Center this is approximate.* | 30% of requests (critical at 60%) |
| **Stale work** | Open requests nobody has updated in 30+ days | Forgotten work inflates the backlog to migrate and hides real demand | 10% of open requests (critical at 25%) |

When any of these flags, the report's next steps include a **Service desk optimisation** piece of work.

### Usage-based pricing checks: "their bill today" (Cloud only)

From 3 December 2026 Atlassian charges for automation steps, Rovo AI credits and Assets objects above each plan's allowance. These checks show where that spend goes and what it will cost. They appear on a "Their Bill Today" page, which is left out when no usage data is provided.

| Check | Where the data comes from | What it shows |
|---|---|---|
| **Automation steps** | The customer's *Automation steps* export from Atlassian Administration (there's no API for it), uploaded in the app | Which rules use the most steps; steps charged for runs that **failed** or **did nothing**; branches, scheduled scans and clones that multiply the count; the monthly rate against the allowance and the projected bill |
| **Rovo credits and AI** | The customer's *Rovo credits* export, uploaded in the app | Credits by feature (agents, chat, self-service agent, drafts, and Claude or other AI tools through MCP); average credits per event; likely waste (e.g. one agent or one person dominating spend, heavy "Think Deeper" use); the projected bill |
| **Assets objects** | Read directly from the site | Objects by schema, monthly growth (imports and Discovery), object types nobody uses; the count against the allowance and the projected cost |

The exports are read in the consultant's browser, and only a summary is sent to the server. Prices and allowances are entered per run, because Atlassian's prices and each customer's allowances differ. When spend is over the allowance or partly wasted, the report recommends a **Usage cost optimisation** piece of work and adds decisions such as which failing rules to switch off and whether to cap pay-as-you-go spend.

### Summary table

| # | Check | Area | Flags a concern when… | Typical action |
|---|---|---|---|---|
| 1 | Custom Field & Issue Type Volume | Fields | Always informational (the count is context; not compared with users) | Review which fields are really needed |
| 2 | Custom Field Duplicates & Usage | Fields | Fields look unused or duplicated (critical at 20%+ on Cloud; 10%+ duplicates elsewhere) | Merge duplicates; retire unused fields |
| 3 | Workflows Using Custom Fields | Workflows | Never (inventory only) | Make sure those fields survive the move |
| 4 | Installed Apps | Apps | A scripting app (e.g. ScriptRunner) is installed | Inventory the scripts by hand |
| 5 | Archived & Personal Spaces | Confluence | More than 30% of spaces archived | Agree with the customer what can be left behind |
| 6 | Inactive Projects | Projects | Any project idle for 180+ days | Agree with the customer what needs to move |

---

## 4. Security and privacy

- **Login details are encrypted** before the browser saves them, and they are stored **only in the user's own browser**. The server keeps no copy.
- **Nothing from a Discovery run is saved on the server.** Results exist only on screen and in any PDF the user chooses to save.
- **Read-only access.** For Data Center, we recommend that customers give the tool a database login that can only read.
- **Data Center Runner (offline option):** for customers who don't want their database reachable from outside, there is a standalone program they can run on their own server. It runs the same checks, makes no other network connections, needs nothing else installed, and writes a single HTML report file. Its source code is provided so the customer's security team can review it first.

---

## 5. Known limitations

1. **The rating cut-offs are placeholders.** Figures such as 20% unused or redundant, 10% duplicates, 30% archived and 180 days inactive are sensible starting points pending Alluvium's own confirmed guidance.
2. **Installed Apps on Data Center is an approximation.** Always confirm it against the customer's admin screen.
3. **Workflow field references are best-effort.** Some add-on rules won't be detected.
4. **Some extra field-usage details are Cloud-only:** fields not on any screen, not switched on for any project, or unchanged for a year.
5. **User counts on Data Center can be off** if the customer has several user directories (for example a company directory alongside Jira's own).
6. **Only PostgreSQL and MySQL databases are supported** for Data Center. Oracle and Microsoft SQL Server are not supported yet.
7. **Some Cloud checks haven't been tested against a live customer site yet** (for example the field-usage details). If one fails, it shows as "Unavailable" with a reason; it doesn't produce a wrong number.
