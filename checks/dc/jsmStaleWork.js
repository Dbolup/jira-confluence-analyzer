import { jsmProjectIds, placeholders, daysAgo, count, DONE_CATEGORY } from './jsmCommon.js';
import { buildStaleFinding, noJsmFinding, STALE_DAYS } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A LIVE DATABASE.
export default async function jsmStaleWork(ctx) {
  const ids = await jsmProjectIds(ctx);
  if (!ids.length) return noJsmFinding('jsm-stale-work');
  const where = `i.project IN (${placeholders(ids.length)}) AND s.statuscategory <> ?`;
  const from = 'FROM jiraissue i JOIN issuestatus s ON i.issuestatus = s.id';
  const [open, stale] = await Promise.all([
    count(ctx, `SELECT count(*) AS cnt ${from} WHERE ${where}`, [...ids, DONE_CATEGORY]),
    count(ctx, `SELECT count(*) AS cnt ${from} WHERE ${where} AND i.updated < ?`, [...ids, DONE_CATEGORY, daysAgo(STALE_DAYS)]),
  ]);
  return buildStaleFinding({ jsmProjects: ids.length, open, stale });
}
