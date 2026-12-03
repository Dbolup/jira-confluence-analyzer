import { jsmProjectKeys, inProjects, countJql } from './jsmCommon.js';
import { buildStaleFinding, noJsmFinding, STALE_DAYS } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A REAL SITE.
export default async function jsmStaleWork(ctx) {
  const keys = await jsmProjectKeys(ctx);
  if (!keys.length) return noJsmFinding('jsm-stale-work');

  const openJql = `${inProjects(keys)} AND statusCategory != Done`;
  const [open, stale] = await Promise.all([
    countJql(ctx, openJql),
    countJql(ctx, `${openJql} AND updated <= -${STALE_DAYS}d`),
  ]);
  return buildStaleFinding({ jsmProjects: keys.length, open, stale });
}
