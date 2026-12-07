// Reads Atlassian's usage-based-pricing exports (Atlassian Administration → Usage → Meters →
// Export data) in the browser and reduces each to a small summary that is sent with the
// Discovery run. The raw CSV never leaves the browser: the server's JSON body limit is 100 KB,
// an export can hold up to a million events, and the rows carry per-user account IDs.
//
// Pure (no DOM), so it is unit-tested directly and could run anywhere.
//
// Column layouts confirmed against real exports from 2026-12-03:
//   Automation steps: Usage Id, Usage Count, Date, App, Flow owner ID, Flow ID, Scope,
//                     Component Key, Execution, Execution Outcome
//   Rovo credits:     Usage Id, Usage Count, Date, Org ID, Site ID, Site Name, Billable Event,
//                     App, Actor ID, Feature, Agent, Forge App ID, Feature Status
// Columns are looked up by header name, so Atlassian reordering or adding columns is harmless;
// a missing required column is a clear error, never silent zeros.

const DAY_MS = 24 * 60 * 60 * 1000;
const TOP_RULES = 50;
const TOP_AGENTS = 20;
const TOP_SCOPES = 20;

// RFC 4180-style CSV: quoted fields, doubled quotes, commas/newlines inside quotes, CRLF, BOM.
export function parseCsv(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); if (row.length > 1 || row[0] !== '') rows.push(row); }
  const [header = [], ...body] = rows;
  return { header: header.map((h) => h.trim()), rows: body };
}

const norm = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');

function columns(header, required, optional, kind) {
  const index = new Map(header.map((h, i) => [norm(h), i]));
  const out = {};
  for (const [key, name] of Object.entries(required)) {
    if (!index.has(norm(name))) throw new Error(`Expected column "${name}" not found. Is this the ${kind} export?`);
    out[key] = index.get(norm(name));
  }
  for (const [key, name] of Object.entries(optional)) out[key] = index.has(norm(name)) ? index.get(norm(name)) : -1;
  return out;
}

const cell = (row, i) => (i >= 0 ? String(row[i] ?? '').trim() : '');
const count = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const month = (t) => new Date(t).toISOString().slice(0, 7);
const add = (map, key, by, extra) => {
  const e = map.get(key) || { key, n: 0, events: 0, ...(extra || {}) };
  e.n += by; e.events += 1;
  map.set(key, e);
  return e;
};
const top = (map, max) => [...map.values()].sort((a, b) => b.n - a.n || String(a.key).localeCompare(String(b.key))).slice(0, max);

function span(times) {
  if (!times.length) return { from: null, to: null, days: 0 };
  const min = Math.min(...times);
  const max = Math.max(...times);
  return { from: new Date(min).toISOString(), to: new Date(max).toISOString(), days: Math.max(1, Math.round((max - min) / DAY_MS) + 1) };
}

// Usage in the 30 days up to the last event: the basis for a monthly projection.
function last30(entries, to) {
  if (!to) return 0;
  const cutoff = new Date(to).getTime() - 30 * DAY_MS;
  return entries.reduce((s, [t, n]) => (t > cutoff ? s + n : s), 0);
}

// "ari:cloud:automation::automation-rule/<rule-uuid>/partition/<uuid>" → "<rule-uuid>"
export const ruleUuid = (ari) => (String(ari).match(/automation-rule\/([0-9a-f-]{36})/i) || [])[1] || String(ari);
// "ari:cloud:jira:<cloudId>:project/10500" or "…::site/<cloudId>" → "<cloudId>"
export const cloudIdFromScope = (ari) => (String(ari).match(/(?:ari:cloud:[a-z-]+:([0-9a-f-]{36}):)|(?:site\/([0-9a-f-]{36}))/i) || []).slice(1).find(Boolean) || null;

export function summariseAutomation(text) {
  const { header, rows } = parseCsv(text);
  const c = columns(header,
    { count: 'Usage Count', date: 'Date', flow: 'Flow ID', component: 'Component Key', outcome: 'Execution Outcome' },
    { owner: 'Flow owner ID', scope: 'Scope', app: 'App' }, 'Automation steps');
  const rules = new Map();
  const components = new Map();
  const outcomes = {};
  const scopes = new Map();
  const months = new Map();
  const timed = [];
  let steps = 0;
  let cloudId = null;
  for (const r of rows) {
    const n = count(cell(r, c.count));
    const t = Date.parse(cell(r, c.date));
    const outcome = cell(r, c.outcome) || 'UNKNOWN';
    const id = ruleUuid(cell(r, c.flow));
    const component = cell(r, c.component) || 'unknown';
    const scope = cell(r, c.scope);
    steps += n;
    outcomes[outcome] = (outcomes[outcome] || 0) + n;
    const rule = add(rules, id, n, { owner: cell(r, c.owner) || null, errorSteps: 0, noopSteps: 0, components: {}, scopes: {} });
    if (outcome === 'SOME_ERRORS') rule.errorSteps += n;
    if (outcome === 'NO_ACTIONS_PERFORMED') rule.noopSteps += n;
    rule.components[component] = (rule.components[component] || 0) + n;
    if (scope) rule.scopes[scope] = (rule.scopes[scope] || 0) + n;
    add(components, component, n);
    if (scope) add(scopes, scope, n);
    if (!cloudId && scope) cloudId = cloudIdFromScope(scope);
    if (!Number.isNaN(t)) { timed.push([t, n]); add(months, month(t), n); }
  }
  const s = span(timed.map(([t]) => t));
  return {
    kind: 'automation',
    rows: rows.length,
    steps,
    ...s,
    last30: last30(timed, s.to),
    cloudId,
    ruleCount: rules.size,
    outcomes,
    rules: top(rules, TOP_RULES).map(({ key, n, owner, errorSteps, noopSteps, components: comp, scopes: sc }) => ({
      id: key, steps: n, owner, errorSteps, noopSteps,
      components: Object.entries(comp).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => ({ key: k, steps: v })),
      scope: Object.entries(sc).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
    })),
    components: top(components, 100).map(({ key, n }) => ({ key, steps: n })),
    scopes: top(scopes, TOP_SCOPES).map(({ key, n }) => ({ scope: key, steps: n })),
    months: [...months.values()].sort((a, b) => a.key.localeCompare(b.key)).map(({ key, n }) => ({ month: key, steps: n })),
  };
}

export function summariseRovo(text) {
  const { header, rows } = parseCsv(text);
  const c = columns(header,
    { count: 'Usage Count', date: 'Date', feature: 'Feature' },
    { event: 'Billable Event', agent: 'Agent', app: 'App', actor: 'Actor ID', site: 'Site Name' }, 'Rovo credits');
  const features = new Map();
  const events = new Map();
  const agents = new Map();
  const apps = new Map();
  const actors = new Map();
  const months = new Map();
  const timed = [];
  let credits = 0;
  let site = null;
  for (const r of rows) {
    const n = count(cell(r, c.count));
    const t = Date.parse(cell(r, c.date));
    const feature = cell(r, c.feature) || 'Unknown';
    credits += n;
    add(features, feature, n);
    add(events, cell(r, c.event) || 'Unknown', n);
    const agent = cell(r, c.agent);
    if (agent) add(agents, agent, n, { feature });
    add(apps, cell(r, c.app) || 'Not recorded', n);
    const actor = cell(r, c.actor);
    if (actor) add(actors, actor, n);
    if (!site) site = cell(r, c.site) || null;
    if (!Number.isNaN(t)) { timed.push([t, n]); add(months, month(t), n); }
  }
  const s = span(timed.map(([t]) => t));
  // Per-user usage leaves the browser only as counts and shares, never as account IDs.
  const actorTotals = [...actors.values()].map((a) => a.n).sort((a, b) => b - a);
  return {
    kind: 'rovo',
    rows: rows.length,
    credits,
    ...s,
    last30: last30(timed, s.to),
    site,
    features: top(features, 50).map(({ key, n, events: e }) => ({ feature: key, credits: n, events: e })),
    events: top(events, 50).map(({ key, n, events: e }) => ({ event: key, credits: n, events: e, avg: e ? +(n / e).toFixed(1) : 0 })),
    agents: top(agents, TOP_AGENTS).map(({ key, n, events: e, feature }) => ({ agent: key, credits: n, events: e, feature })),
    agentCount: agents.size,
    apps: top(apps, 20).map(({ key, n }) => ({ app: key, credits: n })),
    users: actorTotals.length,
    topUserShare: credits ? +(actorTotals[0] / credits).toFixed(3) : 0,
    months: [...months.values()].sort((a, b) => a.key.localeCompare(b.key)).map(({ key, n }) => ({ month: key, credits: n })),
  };
}

// Picks the right summariser from the header, so the user can drop either file in either slot.
export function summariseUsageExport(text) {
  const { header } = parseCsv(String(text).split(/\r?\n/, 1)[0]);
  const h = new Set(header.map(norm));
  if (h.has('executionoutcome') || h.has('flowid')) return summariseAutomation(text);
  if (h.has('billableevent') || h.has('feature')) return summariseRovo(text);
  throw new Error('Not a recognised usage export: expected an "Automation steps" or "Rovo credits" export from Atlassian Administration → Usage.');
}

// Monthly allowances by plan, for the wizard's auto-fill. Allowances pool across every product
// subscription in the organisation, so the figure on the customer's Usage page is authoritative;
// these estimate it from one plan and user count. Sources (checked 2026-12-03): automation steps
// from Atlassian's Jira pricing page; Rovo credits per user from consistent third-party sources
// (Atlassian's allowance page couldn't be read directly); Assets objects per organisation.
export const PLAN_ALLOWANCES = {
  free: { stepsFlat: 150, stepsPerUser: null, creditsPerUser: null, objects: null },
  standard: { stepsPerUser: 400, creditsPerUser: 25, objects: 5000 },
  premium: { stepsPerUser: 750, creditsPerUser: 70, objects: 50000 },
  enterprise: { stepsPerUser: 1000, creditsPerUser: 150, objects: 500000 },
};
export const COLLECTION_CREDIT_MULTIPLIER = 10; // Teamwork / Service Collections: 250 / 700 / 1,500 per user

// → { steps, credits, objects }, null where the plan/users don't determine a value.
export function allowancesFor(plan, users, collection = false) {
  const p = PLAN_ALLOWANCES[String(plan || '').toLowerCase()];
  if (!p) return { steps: null, credits: null, objects: null };
  const n = Number.isFinite(Number(users)) && Number(users) > 0 ? Math.floor(Number(users)) : null;
  return {
    steps: p.stepsFlat ?? (n && p.stepsPerUser ? n * p.stepsPerUser : null),
    credits: n && p.creditsPerUser ? n * p.creditsPerUser * (collection ? COLLECTION_CREDIT_MULTIPLIER : 1) : null,
    objects: p.objects,
  };
}
