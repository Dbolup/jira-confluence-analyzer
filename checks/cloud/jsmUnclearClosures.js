import fetch from 'node-fetch';
import { jsmProjectKeys, inProjects, countJql } from './jsmCommon.js';
import { buildClosuresFinding, noJsmFinding, LOOKBACK_DAYS, NEGATIVE_RESOLUTIONS } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A REAL SITE. "Closed in the window" = moved into the Done status category in
// the last LOOKBACK_DAYS (statusCategoryChangedDate), so requests closed without a resolution
// (which have no resolution date) are still counted.
export default async function jsmUnclearClosures(ctx) {
  const keys = await jsmProjectKeys(ctx);
  if (!keys.length) return noJsmFinding('jsm-unclear-closures');

  // Only query resolutions that exist on this site — a JQL name that doesn't exist is a 400.
  const r = await fetch(`${ctx.jiraBaseUrl}/resolution`, { headers: ctx.headers });
  if (!r.ok) throw new Error(`resolution ${r.status} ${r.statusText}`);
  const negativeNames = (await r.json()).map((x) => x.name).filter((n) => NEGATIVE_RESOLUTIONS.includes(String(n).toLowerCase()));

  const closedJql = `${inProjects(keys)} AND statusCategory = Done AND statusCategoryChangedDate >= -${LOOKBACK_DAYS}d`;
  const quote = (n) => `"${String(n).replace(/"/g, '\\"')}"`;
  const [closed, noResolution, negative] = await Promise.all([
    countJql(ctx, closedJql),
    countJql(ctx, `${closedJql} AND resolution IS EMPTY`),
    negativeNames.length ? countJql(ctx, `${closedJql} AND resolution in (${negativeNames.map(quote).join(', ')})`) : 0,
  ]);
  return buildClosuresFinding({ jsmProjects: keys.length, closed, noResolution, negative, negativeNames });
}
