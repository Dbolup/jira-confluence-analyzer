import { test } from 'node:test';
import assert from 'node:assert/strict';

// render()/downloadPDF() read/write the DOM (document.getElementById) — report.js was written
// for a real browser, so a minimal stub is set up before importing it, the same technique used
// ad-hoc (never as a permanent test) during Phases 3-5's manual verification.
function makeDomStub() {
  const elements = {};
  function makeEl(id) {
    return elements[id] || (elements[id] = { id, value: '', innerHTML: '' });
  }
  globalThis.document = { getElementById: (id) => makeEl(id) };
  return { el: makeEl };
}

const { el } = makeDomStub();
const { escapeHtml, REPORT_CSS, trimWords, wrapLines, paginateSteps, paginateDecisions, fitReportToWidth, render, downloadPDF, estimateLines, fitDupRows, pageLayout, scorecardHeadline, verdict, buildDecisionItems, buildReportHtml, buildNextSteps, buildDecisions, pinApps, reportFileName, SEVERITY_RANK, SEVERITY_LABEL, TOTAL_PAGES } = await import('./report.js');

test('SEVERITY_RANK orders critical > warning > unavailable > info', () => {
  assert.ok(SEVERITY_RANK.critical > SEVERITY_RANK.warning);
  assert.ok(SEVERITY_RANK.warning > SEVERITY_RANK.unavailable);
  assert.ok(SEVERITY_RANK.unavailable > SEVERITY_RANK.info);
});

const meta = { site: 'acme.atlassian.net', finishedAt: new Date().toISOString() };
const vol = (severity) => ({ id: 'custom-field-volume', title: 'Custom Field & Issue Type Volume', severity, value: { customFieldCount: 719 }, error: null });
const cfa = (severity) => ({ id: 'custom-field-analysis', title: 'Custom Field Duplicates & Metrics', severity, value: { duplicateGroupCount: 39, redundant: 46, total: 719, usageAssessed: true, clutter: 120 }, error: null });
const wf = { id: 'workflow-custom-fields', title: 'Workflows', severity: 'info', value: { totalWorkflows: 40, workflowsWithCustomFields: 12 }, error: null };
const apps = (scriptingApps) => ({ id: 'installed-apps', title: 'Installed Apps', severity: scriptingApps.length ? 'warning' : 'info', value: { totalApps: 2, apps: ['ScriptRunner', 'Tempo'], scriptingApps }, error: null });
const inactive = { id: 'inactive-projects', title: 'Inactive Projects', severity: 'warning', value: { totalProjects: 125, inactiveProjects: 52, thresholdDays: 180 }, error: null };

test('buildNextSteps: field, workflow, app, and scope steps appear in priority order with evidence', () => {
  const steps = buildNextSteps([vol('warning'), cfa('warning'), wf, apps(['ScriptRunner']), inactive]);
  assert.deepEqual(steps.map((s) => s.title), ['Custom field rationalisation', 'App & plugin audit', 'Workflow & automation dependency mapping', 'Migration scope review']);
  assert.match(steps[0].why, /719 custom fields/);
  assert.match(steps[0].why, /39 field names used more than once/);
  assert.match(steps[0].why, /legitimate for a busy team/);
  assert.match(steps[3].why, /52 of 125 Jira projects/);
  assert.match(steps[1].why, /2 customer-installed apps found: 2 Jira apps \(ScriptRunner, Tempo\).*scripting app ScriptRunner/);
  for (const s of steps) assert.ok(s.actions && s.outcome);
});

test('buildNextSteps: workflow mapping only appears alongside field rationalisation', () => {
  const steps = buildNextSteps([vol('info'), cfa('info'), wf]);
  assert.ok(!steps.some((s) => /Workflow/.test(s.title)));
});

test('buildNextSteps: incomplete checks add a "complete discovery" step', () => {
  const steps = buildNextSteps([vol('info'), { id: 'inactive-projects', title: 'Inactive Projects', severity: 'unavailable', value: null, error: 'timed out' }]);
  assert.equal(steps.at(-1).title, 'Complete discovery with full admin access');
  assert.match(steps.at(-1).why, /Inactive Projects/);
});

test('buildNextSteps: nothing to act on falls back to a single migration-planning step', () => {
  const steps = buildNextSteps([vol('info'), cfa('info')]);
  assert.deepEqual(steps.map((s) => s.title), ['Migration planning']);
});


// ---------- full report (the branded A4 pages) ----------

const groups = [
  { name: 'Amount', count: 2, types: ['textfield', 'float'], typeMatch: 'mixed' },
  { name: 'Team', count: 2, types: ['textfield'], typeMatch: 'same' },
];
const cfaFull = (over = {}) => ({
  id: 'custom-field-analysis', title: 'Custom Field Duplicates & Metrics', severity: 'warning', error: null,
  value: { total: 719, distinctNames: 673, groups, duplicateGroupCount: 2, fieldsInGroups: 4, redundant: 2, redundantShare: 0.003,
    byType: [{ type: 'textfield', count: 400 }, { type: 'select', count: 319 }], usageAssessed: false, likelyUnused: null, clutter: null, usage: null, ...over },
});
const spaces = { id: 'archived-personal-spaces', title: 'Archived & Personal Spaces', severity: 'info', value: { total: 355, archived: 38, personal: 138 }, error: null };
const all = [vol('warning'), cfaFull(), wf, apps(['ScriptRunner']), spaces, inactive];
const pagesOf = (html) => html.split('<section class="adr-page').slice(1);
// Pages are found by their title, not position: "What We Recommend" can flow onto extra pages.
const pageWith = (html, marker) => pagesOf(html).find((p) => p.includes(marker));
const mainPages = (html) => pagesOf(html).filter((p) => !p.includes('Recommend</em>, continued') && !p.includes('Sign-off</em>, continued'));
const signOffIndex = (pages) => pages.findIndex((p) => p.includes('Decisions and <em>Sign-off</em></h1>'));

test('buildReportHtml: renders exactly TOTAL_PAGES A4 pages in the designed order, with its own stylesheet', () => {
  const html = buildReportHtml(all, meta, 'Acme Corp');
  const pages = pagesOf(html);
  assert.equal(mainPages(html).length, TOTAL_PAGES, 'nine sections; What We Recommend may add continuation pages');
  assert.match(html, /^<div id="report-content"><style>/);
  ['Readiness scorecard', 'The <em>Bottom Line</em>', 'What We <em>Recommend</em>', 'Your Jira Setup', 'Where the <em>Custom Fields</em> Go',
    '<em>Duplicate</em> Field Names', '<em>Beyond</em> the Fields', 'Teamwork <em>Graph</em>', 'Decisions and <em>Sign-off</em>'].forEach((title, i) => {
    assert.ok(mainPages(html)[i].includes(title), `section page ${i + 1} should contain "${title}"`);
  });
  assert.match(pages[1], /<p class="num">01<\/p><p class="name">Summary/, 'inner pages carry a section number in the rail');
  assert.match(pages[1], new RegExp(`<b>2 / ${pages.length}</b>`));
});

test('cover: prepared-for only when given; scorecard lists every finding, worst first, with a headline', () => {
  const cover = pagesOf(buildReportHtml(all, meta, 'Acme Corp'))[0];
  assert.match(cover, /Prepared for<\/p><p class="v">Acme Corp/);
  assert.match(cover, /Six findings, four to review\./);
  const rows = cover.split('class="adr-score"').slice(1);
  assert.equal(rows.length, 6);
  assert.match(rows[0], /adr-sev warning/);
  assert.match(rows.at(-1), /adr-sev info/);
  assert.match(cover, /Jira · Confluence/);
  assert.doesNotMatch(pagesOf(buildReportHtml(all, meta, ''))[0], /Prepared for/);
});

test('scorecardHeadline and verdict wording follow the severities', () => {
  assert.equal(scorecardHeadline([{ severity: 'critical' }, { severity: 'warning' }, { severity: 'info' }]), 'Three findings, one critical.');
  assert.equal(scorecardHeadline([{ severity: 'info' }]), 'One finding, nothing urgent.');
  assert.match(verdict([{ severity: 'critical' }, { severity: 'warning' }]), /^Two findings need attention before we plan the move, one critical\./);
  assert.match(verdict([{ severity: 'info' }]), /^Nothing in this scan needs action/);
  assert.doesNotMatch(verdict([{ severity: 'warning' }]), /migratable/, 'makes no claim a scan cannot support');
});

test('bottom line: one row per finding, critical first; extras beyond seven are named under "Also reviewed"', () => {
  const crit = { ...cfaFull(), severity: 'critical' };
  const many = [vol('warning'), crit, apps(['ScriptRunner']), inactive, wf, spaces,
    { ...wf, id: 'x1', title: 'Extra one', severity: 'info' }, { ...wf, id: 'x2', title: 'Extra two', severity: 'info' }];
  const summary = pagesOf(buildReportHtml(many, meta, ''))[1];
  const rows = summary.split('class="adr-row"').slice(1);
  assert.equal(rows.length, 7);
  assert.match(rows[0], /adr-sev critical/);
  assert.match(summary, /Also reviewed:<\/strong> Extra two/);
  assert.match(summary, /Four findings need attention before we plan the move, one critical/);
  assert.match(summary, /Clean up fields, agree scope and review apps and scripts before we plan the move\./, 'key takeaway names the areas');
});

test('bottom line: nothing flagged says so, and the takeaway is neutral', () => {
  const summary = pagesOf(buildReportHtml([vol('info'), spaces], meta, ''))[1];
  assert.match(summary, /Nothing in this scan needs action before we plan the move/);
  assert.match(summary, /Nothing needs action before planning; the rest is context\./);
});

test('jira page: tiles from General Stats, ratios in the takeaway; failed stats show the reason', () => {
  const stats = { type: 'Cloud', projectCount: 200, workflowCount: 400, screenCount: 1000, fieldCount: 800 };
  const jira = pageWith(buildReportHtml(all, { ...meta, jiraStats: stats }, ''), 'Your Jira Setup');
  assert.match(jira, /2 workflows and 5 screens for every project/);
  assert.match(jira, /<div class="adr-tile dark wide"><p class="l">Projects<\/p><p class="v">200<\/p>/);
  assert.match(jira, /<p class="l">Issue types<\/p><p class="v">—<\/p>/, 'missing metrics show a dash, not 0');
  const failed = pageWith(buildReportHtml(all, { ...meta, jiraStats: { error: 'connect ECONNREFUSED' } }, ''), 'Your Jira Setup');
  assert.match(failed, /weren't available for this scan: connect ECONNREFUSED/);
});

test('jira page on Data Center: the fields tile says "Custom fields", since DC totals are custom-only', () => {
  const stats = { type: 'Data Center', projectCount: 10, workflowCount: 10, screenCount: 10, fieldCount: 719 };
  const jira = pageWith(buildReportHtml(all, { ...meta, jiraStats: stats }, ''), 'Your Jira Setup');
  assert.match(jira, /<p class="l">Custom fields<\/p><p class="v">719<\/p>/);
});

test('custom fields page: funnel always; hygiene tiles only with usage data; takeaway from the numbers', () => {
  const without = pageWith(buildReportHtml([cfaFull()], meta, ''), 'Custom Fields</em> Go');
  assert.match(without, /From total to removable/);
  assert.match(without, /Usage not available/);
  assert.match(without, /2 fields can go by merging alone/);
  const usage = { total: 719, notOnAnyScreen: 10, noContexts: 0, usageKnown: 18, stale: 1 };
  const withUsage = pageWith(buildReportHtml([cfaFull({ usage, usageAssessed: true, likelyUnused: 11, clutter: 13 })], meta, ''), 'Custom Fields</em> Go');
  assert.match(withUsage, /<p class="v">10<\/p><p class="t">on no screen/);
  assert.match(withUsage, /All are configured somewhere/);
  assert.match(withUsage, /likely unused or redundant, each counted once/);
});

test('duplicates page: one table, mixed first (Decide), then unknown (Check), then same-type (Merge)', () => {
  const g = [{ name: 'Team', count: 2, types: ['textfield'], typeMatch: 'same' }, { name: 'Owner', count: 2, types: [], typeMatch: 'unknown' }, groups[0]];
  const dup = pageWith(buildReportHtml([cfaFull({ groups: g, duplicateGroupCount: 3 })], meta, ''), '<em>Duplicate</em> Field');
  const order = ['Amount', 'Owner', 'Team'].map((n) => dup.indexOf(`<td class="name">${n}</td>`));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), 'rows ordered by action');
  assert.match(dup, /Amount<\/td>.*?adr-pill decide">Decide/s);
  assert.match(dup, /Owner<\/td>.*?adr-pill check">Check/s);
  assert.match(dup, /Team<\/td>.*?adr-pill merge">Merge/s);
  assert.match(dup, /All 3 duplicate groups shown/);
  assert.match(dup, /1 name needs your call\. 1 is ready to merge\./);
});

test('duplicates page: fills the table to its height budget and says how many more exist', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ name: `Same ${i}`, count: 2, types: ['float'], typeMatch: 'same' }));
  const dup = pageWith(buildReportHtml([cfaFull({ groups: many, duplicateGroupCount: 80 })], meta, ''), '<em>Duplicate</em> Field');
  const shownRows = (dup.match(/<td class="name">/g) || []).length;
  assert.ok(shownRows > 15 && shownRows < 60, `a page's worth of rows (got ${shownRows})`);
  assert.match(dup, new RegExp(`${shownRows} of 80 duplicate groups shown. The other ${80 - shownRows}`));
});

test('duplicates page: every type is shown in full, never truncated', () => {
  const g = [{ name: 'Department', count: 3, types: ['textfield', 'multiselect', 'select'], typeMatch: 'mixed' },
    { name: 'Owner', count: 2, types: ['com.example.plugin.extremelylongcustomfieldtypekey', 'select'], typeMatch: 'mixed' }];
  const dup = pageWith(buildReportHtml([cfaFull({ groups: g, duplicateGroupCount: 2 })], meta, ''), '<em>Duplicate</em> Field');
  assert.match(dup, />textfield, multiselect, select</);
  assert.match(dup, />com\.example\.plugin\.extremelylongcustomfieldtypekey, select</);
  assert.doesNotMatch(dup.split('<tbody>')[1], /…/);
});

test('duplicates page: long type lists take more height, so fewer rows fit than with short ones', () => {
  const short = Array.from({ length: 40 }, (_, i) => ({ name: `F${i}`, count: 2, types: ['a', 'b'] }));
  const long = Array.from({ length: 40 }, (_, i) => ({ name: `F${i}`, count: 3, types: ['textfield', 'multiselect', 'cascadingselect', 'select'] }));
  const cols = { nameChars: 14, typeChars: 24 };
  assert.ok(fitDupRows(long, 600, cols).rows.length < fitDupRows(short, 600, cols).rows.length);
  assert.ok(fitDupRows(long, 600, cols).used <= 600);
});

test('estimateLines wraps at ", " boundaries and breaks over-long items', () => {
  assert.equal(estimateLines(['select', 'jwm-category'], 24), 1);
  assert.equal(estimateLines(['textfield', 'multiselect', 'select'], 24), 2);
  assert.equal(estimateLines(['x'.repeat(50)], 24), 3);
});

test('buildDecisions: derived from findings, worded for the customer', () => {
  const d = buildDecisions(all);
  assert.match(d[0], /52 inactive projects/);
  assert.ok(d.some((x) => /mixed-type duplicate field/.test(x)));
  assert.ok(d.some((x) => /same-type duplicate fields/.test(x)));
  assert.ok(d.some((x) => /scripts<\/strong> in ScriptRunner/.test(x)));
  assert.ok(d.some((x) => /2 installed apps/.test(x)));
  assert.ok(d.some((x) => /archived and personal Confluence spaces/.test(x)));
  assert.ok(d.some((x) => /Teamwork Graph connectors<\/strong> are in use/.test(x)), 'the generic connector question is always asked');
  assert.ok(d.length <= 7);
  assert.equal(buildDecisions([vol('info')]).length, 1, 'only the generic Teamwork Graph question when nothing else is flagged');
});

test('sign-off page: decisions table with area, owner line and checkbox; CTA uses the contact when given', () => {
  const contactPages = pagesOf(buildReportHtml(all, { ...meta, contact: { name: 'Jane Doe', email: 'jane@example.com' } }, ''));
  const withContact = contactPages.at(-1);
  assert.match(contactPages[signOffIndex(contactPages)], /class="adr-sign"/);
  assert.match(contactPages[signOffIndex(contactPages)], /<td class="n">01<\/td><td class="d">Which of the <strong>52 inactive projects<\/strong> still need to migrate<span class="area">Projects<\/span>/);
  assert.match(contactPages[signOffIndex(contactPages)], /<span class="owner"><\/span><\/td><td class="c"><span class="box"><\/span>/);
  assert.match(withContact, /Jane Doe · jane@example.com/);
  assert.match(withContact, /href="mailto:jane@example.com\?subject=/);
  assert.match(withContact, /Your seven answers unlock an accurate plan\./);
  const generic = pagesOf(buildReportHtml(all, meta, '')).at(-1);
  assert.match(generic, /Contact your Alluvium representative/);
  assert.doesNotMatch(generic, /mailto:/);
  const bad = pagesOf(buildReportHtml(all, { ...meta, contact: { email: 'x" onclick="y' } }, '')).at(-1);
  assert.doesNotMatch(bad, /mailto:/);
});

test('buildDecisionItems: every decision carries its area', () => {
  const items = buildDecisionItems(all);
  assert.deepEqual([...new Set(items.map((d) => d.area))], ['Projects', 'Fields', 'Apps', 'Content', 'Connectors']);
});

test('final page: checks that could not run are named with their reason', () => {
  const failed = { id: 'inactive-projects', title: 'Inactive Projects', severity: 'unavailable', value: null, error: 'timed out after 30000ms' };
  const html = buildReportHtml([vol('info'), failed], meta, '');
  const last = pagesOf(html).at(-1);
  assert.match(last, /Not assessed in this scan:<\/strong> Inactive projects \(timed out after 30000ms\)/);
  assert.match(pagesOf(html)[0], /adr-sev unavailable/, 'shown as Not assessed on the cover scorecard too');
});

test('every customer-defined string is escaped: site, prepared-for, field, app and workflow names, errors', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const findingsEvil = [
    cfaFull({ groups: [{ name: evil, count: 2, types: [evil], typeMatch: 'mixed' }] }),
    { ...apps([evil]), value: { totalApps: 1, apps: [evil], scriptingApps: [evil] } },
    { ...wf, value: { totalWorkflows: 1, workflowsWithCustomFields: 1, details: [{ name: evil }] } },
    { id: 'inactive-projects', title: 'Inactive Projects', severity: 'unavailable', value: null, error: evil },
  ];
  const html = buildReportHtml(findingsEvil, { ...meta, site: evil }, evil);
  assert.ok(!html.includes('<img src=x'), 'raw markup must not survive into the report');
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('render(): writes the report into #findings-area, reading "Prepared For" and the contact from the DOM', () => {
  el('prepared-for').value = 'Acme Corp';
  el('contact-name').value = 'Jane Doe';
  el('contact-email').value = 'jane@example.com';
  render(all, meta);
  const out = el('findings-area').innerHTML;
  assert.match(out, /id="report-content"/);
  assert.match(out, /Prepared for<\/p><p class="v">Acme Corp/);
  assert.match(out, /mailto:jane@example.com/);
  assert.match(out, /Download PDF/);
  assert.match(out, /Back to Run/);
});

test('render(): an empty findings array shows a plain message instead of an empty report shell', () => {
  render([], meta);
  const out = el('findings-area').innerHTML;
  assert.match(out, /No findings returned/);
  assert.doesNotMatch(out, /report-content/);
});

test('SEVERITY_LABEL uses the customer-facing names from the design', () => {
  assert.equal(SEVERITY_LABEL.info, 'For awareness');
  assert.equal(SEVERITY_LABEL.unavailable, 'Not assessed');
});

test('downloadPDF(): one PDF page per report page, never a windowWidth override or CSS page breaks', async () => {
  // Regression guard: capturing #report-content as one canvas with break-after added a blank page
  // after every page, and html2canvas.windowWidth cut the left ~320px off each page.
  render(all, meta);
  const pages = ['p1', 'p2', 'p3'].map((id) => ({ id }));
  const calls = [];
  const worker = {
    set(o) { calls.push(['set', o]); return worker; },
    from(el) { calls.push(['from', el.id]); return worker; },
    toPdf() { return worker; }, toContainer() { return worker; }, toCanvas() { return worker; },
    get() { return worker; }, then(fn) { fn({ addPage() { calls.push(['addPage']); } }); return worker; },
    save() { calls.push(['save']); return Promise.resolve(); },
  };
  globalThis.window = { html2pdf: () => worker };
  const classes = new Set();
  const content = { style: { zoom: '0.8' }, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) }, querySelectorAll: () => pages };
  let zoomDuringCapture;
  const origSave = worker.save;
  worker.save = () => { zoomDuringCapture = content.style.zoom; return origSave(); };
  const orig = globalThis.document.getElementById;
  globalThis.document.getElementById = (id) => (id === 'report-content' ? content : orig(id));
  try {
    await downloadPDF();
  } finally {
    globalThis.document.getElementById = orig;
  }
  const opts = calls.find((c) => c[0] === 'set')[1];
  assert.equal(opts.html2canvas.windowWidth, undefined);
  assert.equal(opts.margin, 0);
  assert.equal(opts.filename, 'Full Site Healthcheck - acme.atlassian.net.pdf');
  assert.deepEqual(calls.filter((c) => c[0] === 'from').map((c) => c[1]), ['p1', 'p2', 'p3']);
  assert.equal(calls.filter((c) => c[0] === 'addPage').length, 2);
  assert.equal(calls.at(-1)[0], 'save');
  assert.ok(!classes.has('adr-exporting'), 'export styling is removed afterwards');
  assert.equal(zoomDuringCapture, '', 'the on-screen fit-to-width zoom is cleared for the capture');
  assert.equal(content.style.zoom, '0.8', 'and restored afterwards');
});

// ---------- Jira Service Management ----------

const { buildRequestTypesFinding, buildRepeatsFinding, buildClosuresFinding, buildPortalFinding, buildStaleFinding, noJsmFinding } = await import('../../checks/jsmAnalysis.js');
const jsmIds = ['jsm-request-types', 'jsm-repeat-requests', 'jsm-unclear-closures', 'jsm-portal-bypass', 'jsm-stale-work'];
const d = (day) => new Date(Date.UTC(2026, 8, day)).toISOString();
const jsmFindings = () => [
  buildRequestTypesFinding({ jsmProjects: 2, serviceDesks: 2, types: [{ name: 'New laptop', portal: 'IT' }, { name: 'Laptop request', portal: 'HR' }, { name: 'VPN', portal: 'IT' }] }),
  buildRepeatsFinding({ jsmProjects: 2, capped: false, issues: [
    { reporter: 'a', summary: '<b>VPN</b> down', created: d(1) }, { reporter: 'a', summary: '<b>VPN</b> down', created: d(2) }] }),
  buildClosuresFinding({ jsmProjects: 2, closed: 100, noResolution: 20, negative: 10, negativeNames: ["Won't Do"] }),
  buildPortalFinding({ jsmProjects: 2, total: 100, portal: 40, byChannel: { email: 50, jira: 10, api: 0, other: 0 } }),
  buildStaleFinding({ jsmProjects: 2, open: 50, stale: 20 }),
];

test('no JSM on the instance: no service-desk page, and the "no JSM" findings appear nowhere', () => {
  const html = buildReportHtml([...all, ...jsmIds.map(noJsmFinding)], meta, '');
  const pages = pagesOf(html);
  assert.equal(mainPages(html).length, 9);
  const visible = html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/data:[^"]+/g, '');
  assert.doesNotMatch(visible, /Service Desk|Repeat requests|No Jira Service Management|JSM/);
  assert.equal(pages[0].split('class="adr-score"').length - 1, 6, 'scorecard ignores them');
});

test('JSM present: a service-desk page sits before the decisions page, and every rail and page reference follows', () => {
  const html = buildReportHtml([...all, ...jsmFindings()], meta, '');
  const pages = pagesOf(html);
  const total = pages.length;
  assert.equal(mainPages(html).length, 10, 'ten sections with JSM');
  const jsmIndex = pages.findIndex((p) => p.includes('Service Desk <em>Health'));
  const sign = signOffIndex(pages);
  assert.equal(jsmIndex, sign - 1, 'just before Decisions and Sign-off');
  assert.match(pages[jsmIndex], new RegExp(`<b>${jsmIndex + 1} / ${total}</b>`));
  assert.match(pages[jsmIndex], /<p class="num">08<\/p><p class="name">Service desk/, 'section numbers ignore continuation pages');
  assert.match(pages.at(-1), /Decisions and <em>Sign-off/);
  assert.match(pages.at(-1), new RegExp(`<b>${total} / ${total}</b>`));
  assert.match(html, new RegExp(`Your answers on page ${sign + 1}`), 'points at the first sign-off page');
  assert.match(pages[0], /Jira · Confluence · JSM/);
  assert.match(pages[0], /\+ \d+ more on page 2/, 'scorecard caps its rows and points to the Bottom Line');
  for (const id of ['Same request, many doors', 'Repeat requests', 'Unclear closures', 'Skipping the portal', 'Stale work']) {
    assert.ok(pages[jsmIndex].includes(id), `${id} row`);
  }
});

test('JSM: flagged findings feed the next steps (Service desk optimisation) and the decisions', () => {
  const steps = buildNextSteps(jsmFindings());
  const sd = steps.find((s) => s.title === 'Service desk optimisation');
  assert.ok(sd);
  assert.match(sd.why, /60% of requests skip the portal/);
  const decisions = buildDecisions(jsmFindings(), pageLayout(true).pg);
  assert.ok(decisions.some((x) => /overlapping request types<\/strong> to merge \(page 9\)/.test(x)));
  assert.ok(decisions.some((x) => /20 stale requests/.test(x)));
});

test('JSM: a check that could not run shows as Not assessed with its reason; customer text is escaped', () => {
  const failing = { id: 'jsm-request-types', category: 'Service desk', title: 'Same Request, Many Doors', severity: 'unavailable', value: null, error: 'servicedeskapi/servicedesk 403 Forbidden' };
  const html = buildReportHtml([...jsmFindings().slice(1), failing], meta, '');
  const jsmPage = pagesOf(html).find((p) => p.includes('Service Desk <em>'));
  assert.match(jsmPage, /adr-sev unavailable.*?Same request, many doors/s);
  assert.match(jsmPage, /403 Forbidden/);
  assert.ok(!html.includes('<b>VPN</b>'), 'request summaries are escaped');
  assert.match(html, /&lt;b&gt;VPN&lt;\/b&gt; down/);
});


test('on screen, pages are centred with auto margins, never align-items:center (which cuts their left side off in a narrow window)', () => {
  const rule = REPORT_CSS.match(/#report-content \{ background[^}]*\}/)[0];
  assert.doesNotMatch(rule, /align-items:center/);
  assert.match(REPORT_CSS, /#report-content > \.adr-page \{ margin:0 auto; \}/);
});

test('fitReportToWidth: shrinks the report to the available width, never enlarges it, and waits while hidden', () => {
  const report = { style: { zoom: '' } };
  assert.equal(fitReportToWidth({ clientWidth: 421 }, report), 0.5);
  assert.equal(report.style.zoom, '0.5');
  assert.equal(fitReportToWidth({ clientWidth: 1600 }, report), 1);
  assert.equal(report.style.zoom, '', 'no zoom when the page fits');
  assert.equal(fitReportToWidth({ clientWidth: 0 }, report), null, 'hidden: nothing to measure yet');
});

test('What We Recommend never shortens text: every Why, What and Outcome appears in full', () => {
  const findings = [...all, ...jsmFindings()];
  const text = pagesOf(buildReportHtml(findings, meta, '')).filter((p) => p.includes('What We <em>Recommend')).join('');
  for (const s of buildNextSteps(findings)) {
    for (const part of [s.why, s.actions, s.outcome]) assert.ok(text.includes(escapeHtml(part)), `full text shown: ${part.slice(0, 40)}`);
  }
  assert.doesNotMatch(text, /…<\/p>/, 'no line ends in a cut-off ellipsis');
});

test('paginateSteps: flows onto further pages when needed, keeps order, never drops a workstream', () => {
  const step = (i) => ({ title: `Step ${i}`, why: 'word '.repeat(80), actions: 'word '.repeat(60), outcome: 'word '.repeat(30) });
  const steps = Array.from({ length: 7 }, (_, i) => step(i));
  const pages = paginateSteps(steps);
  assert.ok(pages.length > 1);
  assert.deepEqual(pages.flat().map((s) => s.title), steps.map((s) => s.title));
  assert.ok(pages.every((p) => p.length >= 1));
  assert.equal(paginateSteps([step(0)]).length, 1);
  const cont = pagesOf(buildReportHtml([...all, ...jsmFindings()], meta, '')).filter((p) => p.includes('Recommend</em>, continued'));
  for (const p of cont) assert.match(p, /<p class="num">02<\/p>/, 'continuation keeps section 02 in the rail');
});

test('trimWords: only shortens over-long text, and only at a word boundary', () => {
  assert.equal(trimWords('short name', 20), 'short name');
  assert.equal(trimWords('Revyz Data Manager for Jira (BYOS) enterprise edition', 30), 'Revyz Data Manager for Jira…');
  assert.equal(trimWords('com.example.cmdb-object-cftype', 20), 'com.example.cmdb…');
  assert.equal(wrapLines('one two three four', 9), 3); // "one two" / "three" / "four"
});

// ---------- Usage-based pricing ("Their Bill Today") ----------

const { buildAutomationFinding, buildRovoFinding, buildAssetsFinding, notProvided: ubpNotProvided } = await import('../../checks/ubpAnalysis.js');
const ubpAuto = (over = {}) => buildAutomationFinding({
  allowance: 100,
  summary: { kind: 'automation', steps: 1000, days: 90, last30: 300, ruleCount: 1, outcomes: { SUCCESS: 500, SOME_ERRORS: 300, NO_ACTIONS_PERFORMED: 200 },
    rules: [{ id: 'rule-uuid-0001', steps: 600, owner: null, errorSteps: 300, noopSteps: 0, components: [{ key: 'jira.issue.related', steps: 200 }] }],
    components: [{ key: 'jira.issue.related', steps: 200 }], months: [], ...over },
  names: { 'rule-uuid-0001': { name: '<script>alert(1)</script> Triage', ownerName: 'Sam' } },
});
const ubpRovoF = () => buildRovoFinding({ allowance: 1000, summary: { kind: 'rovo', credits: 900, days: 90, last30: 300, users: 3, topUserShare: 0.4, agentCount: 1,
  features: [{ feature: 'Rovo Agents', credits: 800, events: 80 }, { feature: 'Teamwork Graph', credits: 100, events: 90 }], events: [{ event: 'Quick Answer', credits: 800, events: 80, avg: 10 }], agents: [], months: [] } });
const ubpAssetsF = () => buildAssetsFinding({ allowance: 5000, schemas: [{ name: 'IT Assets', objects: 6000, types: 3, emptyTypes: ['Fax'], created30: 50, created90: 150 }] });

test('no usage data: the "not provided" findings appear nowhere and the report is unchanged', () => {
  const without = buildReportHtml(all, meta, '');
  const withNone = buildReportHtml([...all, ...['ubp-automation', 'ubp-rovo', 'ubp-assets'].map((id) => ubpNotProvided(id, 'No export'))], meta, '');
  assert.equal(withNone, without);
});

test('usage data present: "Their Bill Today" sits before the decisions page, with bars, overage, drivers and the prices used', () => {
  const html = buildReportHtml([...all, ubpAuto(), ubpRovoF(), ubpAssetsF()], meta, '');
  const pages = pagesOf(html);
  const bill = pageWith(html, 'Their Bill <em>Today');
  assert.ok(bill);
  assert.equal(pages.indexOf(bill), signOffIndex(pages) - 1, 'just before Decisions and Sign-off');
  assert.match(bill, /<strong>300<\/strong> steps a month \(300%\) · <strong>200<\/strong> over ≈ <strong>\$0\.10<\/strong>\/month/);
  assert.match(bill, /Charged for nothing:<\/strong> 300 steps in runs with errors, 200 in runs that did nothing \(50% of 1,000/);
  assert.match(bill, /Teamwork Graph \(MCP, AI tools\) 100/);
  assert.match(bill, /<strong>6,000<\/strong> objects \(120%\) · <strong>1,000<\/strong> over ≈ <strong>\$20\.00<\/strong>\/month/);
  assert.match(bill, /Prices assumed: \$0\.50 per 1,000 steps, \$0\.01 per credit, \$0\.02 per object a month\./);
  assert.match(pages[0], /Jira · Confluence · Usage/);
  assert.ok(!html.includes('<script>alert(1)'), 'rule names are escaped');
});

test('usage data feeds the recommendations and the sign-off decisions', () => {
  const findings = [ubpAuto(), ubpAssetsF()];
  const step = buildNextSteps(findings).find((s) => s.title === 'Usage cost optimisation');
  assert.ok(step);
  assert.match(step.why, /50% of automation steps are charged for runs that failed or did nothing/);
  const decisions = buildDecisionItems(findings);
  assert.ok(decisions.some((d) => d.area === 'Usage' && /failing and no-op automation rules/.test(d.text)));
  assert.ok(decisions.some((d) => d.area === 'Usage' && /cap pay-as-you-go spend/.test(d.text)));
});

test('sign-off never clips: a long sign-off flows onto a continuation page, closing blocks complete on the last page', () => {
  const failing = { id: 'archived-personal-spaces', title: 'Archived & Personal Spaces', severity: 'unavailable', value: null, error: 'space 404 Not Found' };
  const findings = [...all.filter((f) => f.id !== 'archived-personal-spaces'), failing, spaces, ubpAuto(), ubpAssetsF()];
  const items = buildDecisionItems(findings);
  assert.ok(items.length >= 7, `enough decisions to overflow (got ${items.length})`);
  const html = buildReportHtml(findings, { ...meta, contact: { name: 'Jane Doe', email: 'jane@example.com' } }, '');
  const pages = pagesOf(html);
  const first = signOffIndex(pages);
  const cont = pages.slice(first + 1);
  assert.ok(cont.length >= 1 && cont.every((p) => p.includes('Sign-off</em>, continued')));
  assert.ok(!pages[first].includes('Ready to agree scope?'), 'contact box is not squeezed onto the first page');
  const last = pages.at(-1);
  for (const part of ['Then we move to', 'Not assessed in this scan:', 'Ready to agree scope?', 'mailto:jane@example.com']) assert.ok(last.includes(part), part);
  assert.ok(/<td class="n">0[2-9]<\/td>/.test(last), 'the last page carries at least one decision, numbered on from the first page');
  assert.match(last, /<p class="num">0\d<\/p><p class="name">Next steps/, 'continuation keeps the section number');
  const nums = [...pages.slice(first).join('').matchAll(/<td class="n">(\d\d)<\/td>/g)].map((m) => Number(m[1]));
  assert.deepEqual(nums, nums.map((_, i) => i + 1), 'decisions numbered 01, 02, … across pages');
});

test('paginateDecisions: six ordinary decisions stay on one page; the closing blocks never sit alone', () => {
  const d = (t) => ({ text: t, area: 'X' });
  const six = Array.from({ length: 6 }, (_, i) => d(`Whether decision number ${i} about something moderately long is agreed`));
  assert.equal(paginateDecisions(six).length, 1);
  const pages = paginateDecisions([...six, d('one more'), d('and another one')], 'Not assessed in this scan: X (error). We will complete it.');
  assert.ok(pages.length > 1);
  assert.ok(pages.at(-1).length >= 1);
  assert.equal(pages.flat().length, 8);
});

test('cover meta values get <wbr> break points (html2canvas ignores overflow-wrap), and stay escaped', () => {
  const cover = pagesOf(buildReportHtml(all, { ...meta, site: 'alluviumdemo.atlassian.net' }, 'Big-Customer <Ltd>'))[0];
  assert.match(cover, /<p class="k">Site<\/p><p class="v">alluviumdemo\.<wbr>atlassian\.<wbr>net<\/p>/);
  assert.match(cover, /Big-<wbr>Customer &lt;Ltd&gt;/);
});

test('no Confluence on the instance: not applicable, not "Not assessed", and nowhere else in the report', () => {
  const noConf = { id: 'archived-personal-spaces', title: 'Archived & Personal Spaces', severity: 'info', value: { confluence: false, total: 0, archived: 0, personal: 0 }, error: null };
  const html = buildReportHtml([...all.filter((f) => f.id !== 'archived-personal-spaces'), noConf], meta, '');
  assert.doesNotMatch(html, /Not assessed in this scan/);
  assert.doesNotMatch(html, /Archived and personal spaces/, 'no scorecard / Bottom Line row');
  assert.doesNotMatch(html, /archived and personal Confluence spaces/, 'no sign-off decision');
  assert.doesNotMatch(pagesOf(html)[0], /Confluence/, 'cover scope is Jira only');
  const withStats = buildReportHtml([...all.filter((f) => f.id !== 'archived-personal-spaces'), noConf], { ...meta, confluenceStats: { type: 'Cloud', total: 3 } }, '');
  assert.doesNotMatch(pagesOf(withStats)[0], /Confluence/, 'no-Confluence wins over any space stats');
  const other = pageWith(html, '<em>Beyond</em> the Fields');
  assert.match(other, /<span class="lbl">Not applicable<\/span><\/span><h2 class="adr-h2">Confluence spaces<\/h2><p class="adr-small">No Confluence on this site, so it isn’t part of this migration\.<\/p>/);
  assert.doesNotMatch(other, /Couldn't be checked/);
});

test('a spaces check that genuinely failed is still "Not assessed"', () => {
  const failing = { id: 'archived-personal-spaces', title: 'Archived & Personal Spaces', severity: 'unavailable', value: null, error: 'space 401 Unauthorized' };
  const html = buildReportHtml([...all.filter((f) => f.id !== 'archived-personal-spaces'), failing], meta, '');
  assert.match(html, /Not assessed in this scan:<\/strong> Archived and personal spaces \(space 401 Unauthorized\)/);
  assert.match(pageWith(html, '<em>Beyond</em> the Fields'), /Couldn't be checked in this scan/);
});

test('anonymous access: a warning gets a scorecard row, a recommendation step, a decision and a Confluence-card line; no-Confluence drops it', () => {
  const anon = { id: 'anonymous-permissions', title: 'Anonymous Access', severity: 'warning', value: { confluence: true, total: 20, anonymousSpaces: 3, spaces: ['A', 'B', 'C'] }, error: null };
  const html = buildReportHtml([...all, anon], meta, '');
  assert.match(html, /Anonymous access/);
  assert.match(html, /Anonymous access review/);
  assert.match(html, /open to anonymous visitors/);
  assert.match(buildNextSteps([...all, anon]).map((s) => s.title).join('|'), /Anonymous access review/);
  const noConf = { ...anon, severity: 'info', value: { confluence: false, total: 0, archived: 0, personal: 0 } };
  const dropped = buildReportHtml([...all.filter((f) => f.id !== 'archived-personal-spaces'), noConf], meta, '');
  assert.doesNotMatch(dropped, /Anonymous access/);
  assert.doesNotMatch(dropped, /Not assessed in this scan/);
});

test('apps are pinned: an info-level apps finding stays on the cover scorecard and Bottom Line even when seven worse findings outrank it', () => {
  const warn = (id, title) => ({ id, title, severity: 'warning', value: {}, summary: title, error: null });
  const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => warn(`x-${k}`, `Finding ${k}`));
  const appsInfo = { ...apps([]), value: { totalApps: 12, apps: Array.from({ length: 12 }, (_, i) => `App ${i}`), scriptingApps: [], confluenceApps: ['Draw.io', 'Gliffy'] } };
  const { shown, rest } = pinApps([...many, appsInfo], 7);
  assert.equal(shown.length, 7);
  assert.ok(shown.some((f) => f.id === 'installed-apps'), 'apps pinned into the shown rows');
  assert.equal(rest.length, 1, 'the row it displaced moves to the overflow');
  assert.equal(rest[0].id, 'x-g');
  // Already shown, or not run: nothing moves.
  assert.deepEqual(pinApps([appsInfo, ...many], 7).shown[0].id, 'installed-apps');
  assert.equal(pinApps([...many, { ...appsInfo, severity: 'unavailable' }], 7).shown.length, 7);
  assert.ok(!pinApps([...many, { ...appsInfo, severity: 'unavailable' }], 7).shown.some((f) => f.id === 'installed-apps'));
  const html = buildReportHtml([...many, appsInfo], meta, '');
  const cover = pagesOf(html)[0];
  assert.match(cover, /Installed apps/);
  assert.match(cover, /12 Jira · 2 Confluence/);
  assert.match(pagesOf(html)[1], /14<\/p><p class="cap">apps across Jira and Confluence/);
});

test('Beyond the Fields: apps get a full-width card first, split Jira / Confluence with Scripts tags and a count in the takeaway', () => {
  const withConf = { ...apps(['ScriptRunner']), value: { totalApps: 2, apps: ['ScriptRunner', 'Tempo'], scriptingApps: ['ScriptRunner'], confluenceApps: ['Draw.io'] } };
  const html = buildReportHtml([vol('info'), cfaFull(), wf, withConf, spaces, inactive], meta, '');
  const other = pageWith(html, '<em>Beyond</em> the Fields');
  assert.match(other, /class="adr-card wide"[^>]*>.*?Installed apps and plugins/s);
  assert.ok(other.indexOf('Installed apps and plugins') < other.indexOf('Inactive Jira projects'), 'apps card comes first');
  assert.match(other, /<h3>Jira<\/h3>.*ScriptRunner.*Scripts.*<h3>Confluence<\/h3>.*Draw\.io/s);
  assert.match(other, /3 installed apps to check/);
  assert.match(other, /3<\/p><p class="l">customer-installed apps \(2 Jira, 1 Confluence\), 1 with scripts/);
});

test('Beyond the Fields: a long Jira-only list is split into two columns and capped with "and N more"', () => {
  const names = Array.from({ length: 15 }, (_, i) => `App ${i + 1}`);
  const big = { ...apps([]), value: { totalApps: 15, apps: names, scriptingApps: [], confluenceApps: [] } };
  const other = pageWith(buildReportHtml([vol('info'), cfaFull(), wf, big, spaces, inactive], meta, ''), '<em>Beyond</em> the Fields');
  assert.match(other, /App 12/);
  assert.doesNotMatch(other, /App 13/);
  assert.match(other, /and 3 more/);
  assert.doesNotMatch(other, /<h3>/, 'no Jira/Confluence headings without Confluence apps');
});

test('reportFileName: "Full Site Healthcheck - <site url>", host only, with unsafe characters replaced', () => {
  assert.equal(reportFileName('acme.atlassian.net', 'pdf'), 'Full Site Healthcheck - acme.atlassian.net.pdf');
  assert.equal(reportFileName('https://acme.atlassian.net/', 'pdf'), 'Full Site Healthcheck - acme.atlassian.net.pdf');
  assert.equal(reportFileName('Acme DC (prod): jira/1', 'html'), 'Full Site Healthcheck - Acme DC _prod__ jira_1.html');
  assert.equal(reportFileName('', 'pdf'), 'Full Site Healthcheck.pdf');
  assert.equal(reportFileName(undefined, 'html'), 'Full Site Healthcheck.html');
});

test('Teamwork Graph page: always present, says up front it was not scanned, no severity, and carries no dates or prices', () => {
  const html = buildReportHtml(all, meta, '');
  const twg = pageWith(html, 'Teamwork <em>Graph</em></h1>');
  assert.ok(twg, 'page exists in a report with no related findings');
  assert.match(twg, /Not scanned\.<\/strong> This scan did not query Teamwork Graph or your connectors/);
  for (const t of ['Synced, organisation level', 'Synced, user level', 'Direct', 'Smart Link']) assert.ok(twg.includes(t), t);
  assert.match(twg, /Connectors<\/strong> in admin\.atlassian\.com/);
  assert.doesNotMatch(twg, /adr-sev/, 'it is guidance, not a finding: no severity mark');
  assert.doesNotMatch(twg, /\$\d|20\d\d|\d+\.\d+\.\d+/, 'no prices, dates or version numbers');
  assert.match(twg, /<p class="name">Teamwork Graph<\/p>/);
  // Not part of the scorecard or the Bottom Line.
  assert.doesNotMatch(pagesOf(html)[0], /Teamwork Graph/);
  assert.doesNotMatch(pagesOf(html)[1], /Teamwork Graph/);
  // Sits right after Beyond the Fields and before the sign-off page; footer numbers follow the layout.
  const pages = pagesOf(html);
  const idx = pages.findIndex((p) => p.includes('Teamwork <em>Graph</em></h1>'));
  assert.ok(pages[idx - 1].includes('<em>Beyond</em> the Fields'));
  assert.equal(idx, signOffIndex(pages) - 1);
  assert.match(twg, new RegExp(`<b>${idx + 1} / ${pages.length}</b>`));
});

test('Teamwork Graph page: points at the usage page only when there is one, and the decision names the page', () => {
  const noUsage = pageWith(buildReportHtml(all, meta, ''), 'Teamwork <em>Graph</em></h1>');
  assert.doesNotMatch(noUsage, /The usage page/);
  const pg = pageLayout(false, 1, true).pg;
  assert.ok(buildDecisions(all, pg).some((x) => new RegExp(`in use, and who owns each \\(page ${pg.twg}\\)`).test(x)));
});
