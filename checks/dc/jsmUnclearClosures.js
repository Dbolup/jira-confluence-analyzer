import { jsmProjectIds, placeholders, daysAgo, count, DONE_CATEGORY } from './jsmCommon.js';
import { buildClosuresFinding, noJsmFinding, LOOKBACK_DAYS, NEGATIVE_RESOLUTIONS } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A LIVE DATABASE. DC keeps no "moved to Done" date in jiraissue, so "closed in
// the window" uses the last update date of requests now in a Done status: a close approximation.
export default async function jsmUnclearClosures(ctx) {
  const ids = await jsmProjectIds(ctx);
  if (!ids.length) return noJsmFinding('jsm-unclear-closures');
  const since = daysAgo(LOOKBACK_DAYS);
  const where = `i.project IN (${placeholders(ids.length)}) AND s.statuscategory = ? AND i.updated >= ?`;
  const params = [...ids, DONE_CATEGORY, since];
  const fromDone = 'FROM jiraissue i JOIN issuestatus s ON i.issuestatus = s.id';

  const resolutions = await ctx.db.query('SELECT id, pname FROM resolution');
  const negative = resolutions.filter((r) => NEGATIVE_RESOLUTIONS.includes(String(r.pname).toLowerCase()));

  const [closed, noResolution, negativeCount] = await Promise.all([
    count(ctx, `SELECT count(*) AS cnt ${fromDone} WHERE ${where}`, params),
    count(ctx, `SELECT count(*) AS cnt ${fromDone} WHERE ${where} AND i.resolution IS NULL`, params),
    negative.length
      ? count(ctx, `SELECT count(*) AS cnt ${fromDone} WHERE ${where} AND i.resolution IN (${placeholders(negative.length)})`, [...params, ...negative.map((r) => r.id)])
      : 0,
  ]);
  return buildClosuresFinding({ jsmProjects: ids.length, closed, noResolution, negative: negativeCount, negativeNames: negative.map((r) => r.pname) });
}
