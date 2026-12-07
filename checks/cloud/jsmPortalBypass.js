import { jsmProjectKeys, inProjects, countJql } from './jsmCommon.js';
import { buildPortalFinding, noJsmFinding, LOOKBACK_DAYS } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A REAL SITE. Uses JSM's `request-channel-type` JQL field
// (portal, anonymousportal, email, jira, api).
export default async function jsmPortalBypass(ctx) {
  const keys = await jsmProjectKeys(ctx);
  if (!keys.length) return noJsmFinding('jsm-portal-bypass');

  const recent = `${inProjects(keys)} AND created >= -${LOOKBACK_DAYS}d`;
  const [total, portal, email, jira, api] = await Promise.all([
    countJql(ctx, recent),
    countJql(ctx, `${recent} AND "request-channel-type" in (portal, anonymousportal)`),
    countJql(ctx, `${recent} AND "request-channel-type" = email`),
    countJql(ctx, `${recent} AND "request-channel-type" = jira`),
    countJql(ctx, `${recent} AND "request-channel-type" = api`),
  ]);
  const other = Math.max(0, total - portal - email - jira - api);
  return buildPortalFinding({ jsmProjects: keys.length, total, portal, byChannel: { email, jira, api, other } });
}
