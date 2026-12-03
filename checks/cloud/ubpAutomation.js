import fetch from 'node-fetch';
import { buildAutomationFinding, notProvided } from '../ubpAnalysis.js';

// Automation-steps usage comes from the customer's admin export, summarised in the browser
// (ctx.usage.automation): Atlassian has no public API for usage, and the audit-log endpoints are
// internal and unsupported, so they aren't used.
//
// Rule names and on/off state are added best-effort from the automation public API's paged
// rule summary (POST .../rest/v1/rule/summary, max 100 per page, cursor in links.next), first at
// api.atlassian.com, then once via the site gateway. The cloud ID comes from the export's Scope
// column, else <site>/_edge/tenant_info. Owner names come from Jira's user API. UNVERIFIED
// AGAINST A REAL SITE: any failure leaves the rule IDs, with the reason in the finding's error.
const OWNER_LOOKUPS = 8;
const SUMMARY_PAGE = 100;
const MAX_SUMMARY_PAGES = 20; // 2,000 rules

// links.next may be a full URL carrying ?cursor=…, or the cursor itself.
function nextCursor(next) {
  if (!next) return null;
  const s = String(next);
  const m = s.match(/[?&]cursor=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : (/[/?]/.test(s) ? null : s);
}

async function cloudIdFor(siteBase, fromExport) {
  if (fromExport) return fromExport;
  const r = await fetch(`${siteBase}/_edge/tenant_info`);
  if (!r.ok) throw new Error(`tenant_info ${r.status} ${r.statusText}`);
  const id = (await r.json()).cloudId;
  if (!id) throw new Error('tenant_info returned no cloud ID');
  return id;
}

async function ruleSummary(base, headers) {
  const out = {};
  let cursor = null;
  for (let page = 0; page < MAX_SUMMARY_PAGES; page++) {
    const r = await fetch(`${base}/rule/summary`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(cursor ? { limit: SUMMARY_PAGE, cursor } : { limit: SUMMARY_PAGE }),
    });
    if (!r.ok) throw new Error(`rule summary ${r.status} ${r.statusText}`);
    const d = await r.json();
    for (const rule of d.data || []) if (rule.uuid) out[rule.uuid] = { name: rule.name || null, state: rule.state || null };
    cursor = nextCursor(d.links?.next);
    if (!cursor || !(d.data || []).length) break;
  }
  return out;
}

// → { names: { [uuid]: { name, state, ownerName } }, error }
async function ruleNames({ headers, jiraBaseUrl }, exportCloudId, rules) {
  const siteBase = jiraBaseUrl.replace(/\/rest\/api\/3$/, '');
  const names = {};
  let error = null;
  try {
    const cloudId = await cloudIdFor(siteBase, exportCloudId);
    const path = `automation/public/jira/${cloudId}/rest/v1`;
    let summary;
    try { summary = await ruleSummary(`https://api.atlassian.com/${path}`, headers); }
    catch { summary = await ruleSummary(`${siteBase}/gateway/api/${path}`, headers); }
    Object.assign(names, summary);
  } catch (e) {
    error = `Rule names unavailable (${e.message}); rules are shown by ID.`;
  }
  await Promise.allSettled(rules.slice(0, OWNER_LOOKUPS).filter((r) => r.owner).map(async (r) => {
    const res = await fetch(`${jiraBaseUrl}/user?accountId=${encodeURIComponent(r.owner)}`, { headers });
    if (res.ok) names[r.id] = { ...(names[r.id] || {}), ownerName: (await res.json()).displayName || null };
  }));
  return { names, error };
}

export default async function ubpAutomation(ctx) {
  const summary = ctx.usage?.automation;
  if (!summary) return notProvided('ubp-automation', 'No Automation steps export was provided.');
  const { names, error } = await ruleNames(ctx, summary.cloudId, summary.rules || []);
  return buildAutomationFinding({ summary, allowance: ctx.usage.allowances?.steps ?? null, prices: ctx.usage.prices || {}, names, error });
}
