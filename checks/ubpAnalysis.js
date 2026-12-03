// Shared, pure logic for the usage-based-pricing (UBP) checks: "their bill today".
// Inputs are summaries built in the browser from Atlassian's usage exports
// (public/js/usageExports.js) plus allowances/prices typed into the wizard, and, for Assets,
// counts read from the Assets REST API (checks/cloud/ubpAssets.js).
//
// Thresholds are PROVISIONAL, like every other threshold in this project. Prices default to
// Atlassian's published list prices at launch (Dec 2026) but are inputs, because they change.

export const CATEGORY = 'Usage-based pricing';
export const DEFAULT_PRICES = { per1000Steps: 0.5, perCredit: 0.01, perObjectMonth: 0.02 };
export const THRESHOLDS = { over: 1, overCritical: 1.5, waste: 0.2, thinkDeeper: 0.25, oneAgent: 0.5 };
export const TITLES = { 'ubp-automation': 'Automation Steps', 'ubp-rovo': 'Rovo Credits and AI', 'ubp-assets': 'Assets Objects' };

const PROVISIONAL = 'These lines are provisional, pending Alluvium’s own confirmed guidance.';
const money = (n) => `$${(Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '0%');
const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : String(n));

function base(id, extra) {
  return { id, category: CATEGORY, title: TITLES[id], recommendation: null, error: null, ...extra };
}

// No export / no Assets on the site: the report leaves these out entirely.
export function notProvided(id, why) {
  return base(id, { severity: 'info', value: { provided: false }, summary: why, explanation: '' });
}

// Usage per month: the last 30 days when the export covers at least 30, else scaled up.
export function monthlyRate(summary, field) {
  if (!summary) return null;
  if (summary.days >= 30) return summary.last30;
  return Math.round(((summary[field] || 0) / Math.max(1, summary.days)) * 30);
}

// monthly usage vs allowance → share, overage and its cost. Everything null when no allowance.
export function projection(monthly, allowance, unitCost) {
  if (allowance == null || !(allowance > 0)) return { monthly, allowance: null, share: null, over: null, cost: null };
  const over = Math.max(0, monthly - allowance);
  return { monthly, allowance, share: monthly / allowance, over, cost: over * unitCost };
}

function projectionSeverity(share) {
  if (share == null) return 'info';
  if (share >= THRESHOLDS.overCritical) return 'critical';
  return share > THRESHOLDS.over ? 'warning' : 'info';
}
const worse = (a, b) => (['info', 'warning', 'critical'].indexOf(a) >= ['info', 'warning', 'critical'].indexOf(b) ? a : b);

function billSentence(p, unit, price) {
  if (p.allowance == null) return `No allowance was entered, so the bill can't be projected; enter the ${unit} allowance from the customer's Usage page.`;
  if (!p.over) return `That's ${pct(p.monthly, p.allowance)} of the ${fmt(p.allowance)} ${unit} allowance: no overage at this rate.`;
  return `That's ${pct(p.monthly, p.allowance)} of the ${fmt(p.allowance)} ${unit} allowance: about ${fmt(Math.round(p.over))} over, roughly ${money(p.cost)} a month at ${price}.`;
}

// ---------- Automation steps ----------

const MULTIPLIERS = {
  branch: /related|branch|lookup|for-?each|iterate/i,   // branches over related issues / lookups
  scan: /jql\.scheduled|scheduled/i,                     // scheduled rules scanning issues by JQL
  clone: /clone/i,
};

// names: { [ruleUuid]: { name, state, ownerName } } from the automation/user APIs (best-effort).
export function buildAutomationFinding({ summary, allowance = null, prices = {}, names = {}, error = null }) {
  const price = prices.per1000Steps ?? DEFAULT_PRICES.per1000Steps;
  const monthly = monthlyRate(summary, 'steps');
  const p = projection(monthly, allowance, price / 1000);
  const errorSteps = summary.outcomes?.SOME_ERRORS || 0;
  const noopSteps = summary.outcomes?.NO_ACTIONS_PERFORMED || 0;
  const wasteShare = summary.steps ? (errorSteps + noopSteps) / summary.steps : 0;
  const multiplier = Object.fromEntries(Object.entries(MULTIPLIERS).map(([k, re]) =>
    [k, (summary.components || []).filter((c) => re.test(c.key)).reduce((s, c) => s + c.steps, 0)]));
  const rules = (summary.rules || []).slice(0, 10).map((r) => {
    const n = names[r.id] || {};
    const flags = [];
    if (r.noopSteps && r.noopSteps === r.steps) flags.push('never acts');
    else if (r.noopSteps / r.steps >= 0.5) flags.push('mostly does nothing');
    if (r.errorSteps) flags.push(`${pct(r.errorSteps, r.steps)} in failing runs`);
    if ((r.components || []).some((c) => MULTIPLIERS.branch.test(c.key))) flags.push('branches');
    if ((r.components || []).some((c) => MULTIPLIERS.scan.test(c.key))) flags.push('scheduled scan');
    // Used steps in the period but is off now: past spend, not future.
    if (n.state === 'DISABLED') flags.push('switched off');
    return { id: r.id, name: n.name || null, state: n.state || null, owner: n.ownerName || null, steps: r.steps, errorSteps: r.errorSteps, noopSteps: r.noopSteps, flags };
  });
  let severity = projectionSeverity(p.share);
  if (wasteShare >= THRESHOLDS.waste) severity = worse(severity, 'warning');
  const top = summary.rules?.[0];
  return base('ubp-automation', {
    severity,
    value: {
      provided: true, steps: summary.steps, days: summary.days, from: summary.from, to: summary.to, ruleCount: summary.ruleCount,
      ...p, price, errorSteps, noopSteps, wasteShare, multiplier, rules, months: summary.months || [],
      topRuleShare: top && summary.steps ? top.steps / summary.steps : 0,
    },
    summary: `${fmt(summary.steps)} automation steps in ${summary.days} days across ${summary.ruleCount} rules, about ${fmt(monthly)} a month; ${pct(errorSteps + noopSteps, summary.steps)} were charged for runs that failed or did nothing`,
    explanation: `Every executed trigger, condition, branch and action counts as a step, including runs that end in errors or whose conditions stop them before any action. ${billSentence(p, 'step', `$${price} per 1,000 steps`)} Severity: warning when the projection exceeds the allowance or at least ${Math.round(THRESHOLDS.waste * 100)}% of steps are in failing or no-op runs, critical at ${Math.round(THRESHOLDS.overCritical * 100)}% of the allowance. ${PROVISIONAL}`,
    recommendation: severity === 'info' ? null
      : 'Fix or retire rules whose runs fail, move conditions into the trigger’s JQL so non-matching events don’t start a run, and narrow branches and scheduled scans.',
    error,
  });
}

// ---------- Rovo credits ----------

const isMcp = (s) => /teamwork graph|mcp/i.test(s || '');

export function buildRovoFinding({ summary, allowance = null, prices = {}, error = null }) {
  const price = prices.perCredit ?? DEFAULT_PRICES.perCredit;
  const monthly = monthlyRate(summary, 'credits');
  const p = projection(monthly, allowance, price);
  const total = summary.credits || 0;
  const thinkDeeper = (summary.events || []).filter((e) => /think deeper/i.test(e.event)).reduce((s, e) => s + e.credits, 0);
  const mcp = (summary.features || []).filter((f) => isMcp(f.feature)).reduce((s, f) => s + f.credits, 0)
    || (summary.events || []).filter((e) => isMcp(e.event)).reduce((s, e) => s + e.credits, 0);
  const topAgent = summary.agents?.[0] || null;
  const topAgentShare = topAgent && total ? topAgent.credits / total : 0;
  const signals = [];
  if (total && thinkDeeper / total >= THRESHOLDS.thinkDeeper) signals.push(`“Think Deeper” chats are ${pct(thinkDeeper, total)} of credits`);
  if (topAgentShare >= THRESHOLDS.oneAgent) signals.push(`one agent uses ${pct(topAgent.credits, total)} of credits`);
  if (summary.topUserShare >= THRESHOLDS.oneAgent) signals.push(`one person accounts for ${pct(summary.topUserShare, 1)} of credits`);
  const severity = projectionSeverity(p.share);
  return base('ubp-rovo', {
    severity,
    value: {
      provided: true, credits: total, days: summary.days, from: summary.from, to: summary.to, ...p, price,
      features: summary.features || [], events: summary.events || [], agents: (summary.agents || []).slice(0, 5), agentCount: summary.agentCount || 0,
      users: summary.users || 0, topUserShare: summary.topUserShare || 0, thinkDeeper, mcp, topAgentShare, signals, months: summary.months || [],
    },
    summary: `${fmt(total)} Rovo credits in ${summary.days} days, about ${fmt(monthly)} a month; ${summary.features?.[0] ? `${summary.features[0].feature} is the biggest user (${pct(summary.features[0].credits, total)})` : 'no billable events'}`,
    explanation: `Credits are charged per billable event: agent and chat answers, “Think Deeper” reasoning (several times a Quick Answer), drafts, and enriched Teamwork Graph calls from Claude or other AI tools through the Rovo MCP server. Basic lookups and installing the MCP server are free, so they don't appear in the export. ${billSentence(p, 'credit', `$${price} per credit`)} Severity follows the projection: warning above the allowance, critical at ${Math.round(THRESHOLDS.overCritical * 100)}%. ${PROVISIONAL}`,
    recommendation: severity === 'info' && !signals.length ? null
      : 'Review the agents and chat habits that drive spend (default to Quick Answers, tune the busiest agents), and set a pay-as-you-go cap.',
    error,
  });
}

// ---------- Assets objects ----------

// schemas: [{ name, objects, types, emptyTypes: [name], created30, created90 }] (created* may be null)
export function buildAssetsFinding({ schemas, allowance = null, prices = {}, error = null }) {
  const price = prices.perObjectMonth ?? DEFAULT_PRICES.perObjectMonth;
  const objects = schemas.reduce((s, x) => s + (x.objects || 0), 0);
  const grew = schemas.filter((x) => x.created90 != null);
  const perMonth = grew.length ? Math.round(grew.reduce((s, x) => s + x.created90, 0) / 3) : null;
  const p = projection(objects, allowance, price);
  const emptyTypes = schemas.reduce((s, x) => s + (x.emptyTypes?.length || 0), 0);
  const monthsToAllowance = allowance && perMonth > 0 && objects < allowance ? Math.floor((allowance - objects) / perMonth) : null;
  let severity = projectionSeverity(p.share);
  if (severity === 'info' && monthsToAllowance != null && monthsToAllowance < 6) severity = 'warning';
  const sorted = [...schemas].sort((a, b) => (b.objects || 0) - (a.objects || 0));
  return base('ubp-assets', {
    severity,
    value: { provided: true, objects, ...p, price, perMonth, monthsToAllowance, emptyTypes, schemas: sorted.slice(0, 15), schemaCount: schemas.length },
    summary: `${fmt(objects)} Assets objects in ${schemas.length} ${schemas.length === 1 ? 'schema' : 'schemas'}${perMonth != null ? `, growing by about ${fmt(perMonth)} a month` : ''}; ${emptyTypes} object ${emptyTypes === 1 ? 'type has' : 'types have'} no objects`,
    explanation: `Every stored object counts against the organisation's pooled allowance (Standard 5,000, Premium 50,000, Enterprise 500,000); imports and Assets Discovery add objects every month. ${p.allowance == null ? 'No allowance was entered, so the cost can’t be projected.' : p.over ? `That's ${fmt(Math.round(p.over))} objects over the ${fmt(p.allowance)} allowance, roughly ${money(p.cost)} a month at $${price} per object.` : `That's ${pct(objects, p.allowance)} of the ${fmt(p.allowance)} allowance${monthsToAllowance != null ? `, reached ${monthsToAllowance < 1 ? 'within a month' : `in about ${monthsToAllowance} months`} at the current growth` : ''}.`} Counts include any system schemas, which Atlassian doesn't bill. Severity: warning above the allowance or within six months of it, critical at ${Math.round(THRESHOLDS.overCritical * 100)}%. ${PROVISIONAL}`,
    recommendation: severity === 'info' ? null
      : 'Remove object types and imports nobody uses, limit Discovery to the asset classes that matter, and archive retired assets.',
    error,
  });
}
