import { jsmProjectIds, placeholders, daysAgo } from './jsmCommon.js';
import { buildRepeatsFinding, noJsmFinding, LOOKBACK_DAYS, REPEAT_SAMPLE_CAP } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A LIVE DATABASE. Newest requests first, capped (LIMIT is a literal: mysql2's
// prepared statements reject a bound LIMIT parameter).
export default async function jsmRepeatRequests(ctx) {
  const ids = await jsmProjectIds(ctx);
  if (!ids.length) return noJsmFinding('jsm-repeat-requests');
  const rows = await ctx.db.query(
    `SELECT reporter, summary, created FROM jiraissue
     WHERE project IN (${placeholders(ids.length)}) AND created >= ?
     ORDER BY created DESC LIMIT ${REPEAT_SAMPLE_CAP + 1}`,
    [...ids, daysAgo(LOOKBACK_DAYS)]
  );
  const capped = rows.length > REPEAT_SAMPLE_CAP;
  const issues = rows.slice(0, REPEAT_SAMPLE_CAP).map((r) => ({ reporter: r.reporter, summary: r.summary, created: r.created }));
  return buildRepeatsFinding({ jsmProjects: ids.length, issues, capped });
}
