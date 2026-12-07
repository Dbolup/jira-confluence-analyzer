import fetch from 'node-fetch';
import { jsmProjectKeys } from './jsmCommon.js';
import { buildRequestTypesFinding, noJsmFinding } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A REAL SITE. Uses the JSM REST API (/rest/servicedeskapi), which needs the
// API-token user to be an agent or admin on each service desk.
export default async function jsmRequestTypes(ctx) {
  const keys = await jsmProjectKeys(ctx);
  if (!keys.length) return noJsmFinding('jsm-request-types');

  const sdBase = ctx.jiraBaseUrl.replace(/\/rest\/api\/3$/, '/rest/servicedeskapi');
  const page = async (url) => {
    const out = [];
    for (let start = 0, i = 0; i < 50; i++) {
      const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}start=${start}&limit=100`, { headers: ctx.headers });
      if (!r.ok) throw new Error(`${url.replace(sdBase, 'servicedeskapi')} ${r.status} ${r.statusText}`);
      const data = await r.json();
      const values = data.values || [];
      out.push(...values);
      if (data.isLastPage !== false || !values.length) break;
      start += values.length;
    }
    return out;
  };

  const desks = await page(`${sdBase}/servicedesk`);
  const types = [];
  for (const d of desks) {
    const rts = await page(`${sdBase}/servicedesk/${d.id}/requesttype`);
    types.push(...rts.map((t) => ({ name: t.name, portal: d.projectName || d.projectKey })));
  }
  return buildRequestTypesFinding({ jsmProjects: keys.length, serviceDesks: desks.length, types });
}
