import { jsmProjectIds, placeholders, daysAgo, count } from './jsmCommon.js';
import { buildPortalFinding, noJsmFinding, LOOKBACK_DAYS } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A LIVE DATABASE, and an APPROXIMATION: DC doesn't record the request channel
// in a documented column, so "came through the portal" is approximated as "has a Customer Request
// Type" (custom field type com.atlassian.servicedesk:vp-origin). Requests without one were usually
// raised directly in Jira by an agent.
export default async function jsmPortalBypass(ctx) {
  const ids = await jsmProjectIds(ctx);
  if (!ids.length) return noJsmFinding('jsm-portal-bypass');
  const params = [...ids, daysAgo(LOOKBACK_DAYS)];
  const recent = `i.project IN (${placeholders(ids.length)}) AND i.created >= ?`;
  const [total, withType] = await Promise.all([
    count(ctx, `SELECT count(*) AS cnt FROM jiraissue i WHERE ${recent}`, params),
    count(ctx, `SELECT count(DISTINCT i.id) AS cnt FROM jiraissue i
                JOIN customfieldvalue v ON v.issue = i.id
                JOIN customfield f ON v.customfield = f.id
                WHERE ${recent} AND f.customfieldtypekey = 'com.atlassian.servicedesk:vp-origin'`, params),
  ]);
  return buildPortalFinding({ jsmProjects: ids.length, total, portal: withType, approximate: true });
}
