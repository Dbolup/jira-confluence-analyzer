// Shared Data Center plumbing for the JSM checks (checks/dc/jsm*.js).
//
// JSM project ids are looked up once per discovery run and shared by all five checks (they get
// the same ctx from runChecks; a WeakMap keyed by ctx memoises the lookup).
const projectsByCtx = new WeakMap();

export function jsmProjectIds(ctx) {
  if (!projectsByCtx.has(ctx)) {
    projectsByCtx.set(ctx, ctx.db.query("SELECT id FROM project WHERE projecttype = 'service_desk'").then((rows) => rows.map((r) => Number(r.id))));
  }
  return projectsByCtx.get(ctx);
}

// "?, ?, ?" for an IN list (queries use MySQL-style placeholders; the db layer converts for Postgres).
export const placeholders = (n) => Array.from({ length: n }, () => '?').join(', ');

// Active Objects tables (JSM's own, e.g. AO_54307E_VIEWPORT) have upper-case names, which Postgres
// only matches when quoted; MySQL quotes identifiers with backticks.
export const quoteIdent = (ctx) => (ctx.site?.type === 'mysql' ? (s) => `\`${s}\`` : (s) => `"${s}"`);

export const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

export const count = async (ctx, sql, params) => Number((await ctx.db.query(sql, params))[0]?.cnt ?? 0);

// Jira's status categories: 3 = Done (statuscategory table: 1 undefined, 2 to do, 3 done, 4 in progress).
export const DONE_CATEGORY = 3;
