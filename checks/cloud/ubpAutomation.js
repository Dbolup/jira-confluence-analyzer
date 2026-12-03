import fetch from 'node-fetch';
import { buildAutomationFinding, notProvided } from '../ubpAnalysis.js';

// Automation-steps usage comes from the customer's admin export, summarised in the browser
// (ctx.usage.automation): Atlassian has no public API for usage or the automation audit log.
// Rule names/owners are added best-effort: UNVERIFIED AGAINST A REAL SITE (automation public
// rule API via the site gateway, and Jira's user API). Any failure leaves the rule IDs.
const NAME_LOOKUPS = 8;

async function ruleNames({ site, headers, jiraBaseUrl }, cloudId, rules) {
  const siteBase = jiraBaseUrl.replace(/\/rest\/api\/3$/, '');
  const names = {};
  await Promise.allSettled(rules.slice(0, NAME_LOOKUPS).map(async (r) => {
    const entry = {};
    if (cloudId) {
      const res = await fetch(`${siteBase}/gateway/api/automation/public/jira/${cloudId}/rest/v1/rule/${r.id}`, { headers });
      if (res.ok) { const d = await res.json(); const rule = d.rule || d; entry.name = rule.name || null; entry.state = rule.state || null; }
    }
    if (r.owner) {
      const res = await fetch(`${jiraBaseUrl}/user?accountId=${encodeURIComponent(r.owner)}`, { headers });
      if (res.ok) entry.ownerName = (await res.json()).displayName || null;
    }
    names[r.id] = entry;
  }));
  return names;
}

export default async function ubpAutomation(ctx) {
  const summary = ctx.usage?.automation;
  if (!summary) return notProvided('ubp-automation', 'No Automation steps export was provided.');
  let names = {};
  let error = null;
  try { names = await ruleNames(ctx, summary.cloudId, summary.rules || []); }
  catch (e) { error = `Rule names unavailable (${e.message}); rules are shown by ID.`; }
  return buildAutomationFinding({ summary, allowance: ctx.usage.allowances?.steps ?? null, prices: ctx.usage.prices || {}, names, error });
}
