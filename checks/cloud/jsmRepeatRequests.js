import fetch from 'node-fetch';
import { jsmProjectKeys, inProjects } from './jsmCommon.js';
import { buildRepeatsFinding, noJsmFinding, LOOKBACK_DAYS, REPEAT_SAMPLE_CAP } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A REAL SITE. Lists recent requests through the enhanced search endpoint
// (GET /search/jql, token-paged), newest first, capped at REPEAT_SAMPLE_CAP to stay inside the
// registry's 30 s per-check timeout.
export default async function jsmRepeatRequests(ctx) {
  const keys = await jsmProjectKeys(ctx);
  if (!keys.length) return noJsmFinding('jsm-repeat-requests');

  const jql = `${inProjects(keys)} AND created >= -${LOOKBACK_DAYS}d ORDER BY created DESC`;
  const issues = [];
  let token = null;
  let capped = false;
  for (;;) {
    const params = new URLSearchParams({ jql, fields: 'summary,reporter,created', maxResults: '100' });
    if (token) params.set('nextPageToken', token);
    const r = await fetch(`${ctx.jiraBaseUrl}/search/jql?${params}`, { headers: ctx.headers });
    if (!r.ok) throw new Error(`search/jql ${r.status} ${r.statusText}`);
    const data = await r.json();
    for (const i of data.issues || []) {
      issues.push({ reporter: i.fields?.reporter?.accountId, summary: i.fields?.summary, created: i.fields?.created });
    }
    if (issues.length >= REPEAT_SAMPLE_CAP) { capped = !data.isLast && Boolean(data.nextPageToken); break; }
    if (data.isLast || !data.nextPageToken) break;
    token = data.nextPageToken;
  }
  return buildRepeatsFinding({ jsmProjects: keys.length, issues: issues.slice(0, REPEAT_SAMPLE_CAP), capped });
}
