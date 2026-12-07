// Shared, pure (no I/O) logic for the five Jira Service Management checks, used by both
// checks/cloud/jsm*.js and checks/dc/jsm*.js so the grouping heuristics, severity lines and the
// findings' wording live in exactly one place (same approach as customFieldGrouping.js).
//
// Every threshold here is PROVISIONAL, like every other threshold in this project: a reasonable
// line to start flagging with, not confirmed Alluvium methodology. Each finding says so.
//
// None of these checks has been run against a live JSM site yet (see claude-plans/2026-12-02-jsm-checks.md).

export const CATEGORY = 'Service desk';
export const LOOKBACK_DAYS = 90;
export const REPEAT_WINDOW_DAYS = 14;
export const STALE_DAYS = 30;
export const REPEAT_SAMPLE_CAP = 2000;

export const THRESHOLDS = {
  requestTypes: { warn: 0, crit: 0.15 },   // share of request types that duplicate another
  repeats: { warn: 0.05, crit: 0.15 },     // share of requests that repeat an earlier one
  closures: { warn: 0.10, crit: 0.25 },    // share of closed requests with no clear outcome
  portal: { warn: 0.30, crit: 0.60 },      // share of requests not raised through the portal
  stale: { warn: 0.10, crit: 0.25 },       // share of open requests untouched for STALE_DAYS
};

// Resolutions that close a request without delivering what was asked.
export const NEGATIVE_RESOLUTIONS = ["won't do", 'wont do', 'declined', 'duplicate', 'cannot reproduce', "won't fix", 'rejected'];

export const TITLES = {
  'jsm-request-types': 'Same Request, Many Doors',
  'jsm-repeat-requests': 'Repeat Requests',
  'jsm-unclear-closures': 'Unclear Closures',
  'jsm-portal-bypass': 'Skipping the Portal',
  'jsm-stale-work': 'Stale Work',
};

const PROVISIONAL = 'These lines are provisional, pending Alluvium’s own confirmed guidance.';
const pct = (n, total) => (total ? `${Math.round((n / total) * 100)}%` : '0%');

// Severity from a ratio: info at or below `warn` (strictly above it is a warning; warn 0 means
// "anything at all"), critical at or above `crit`.
export function severityForRatio(ratio, { warn, crit }) {
  if (!(ratio > warn)) return 'info';
  return ratio >= crit ? 'critical' : 'warning';
}

function base(id, extra) {
  return { id, category: CATEGORY, title: TITLES[id], recommendation: null, error: null, ...extra };
}

// Returned by every JSM check when the instance has no JSM projects. The report drops these
// findings entirely, so non-JSM instances see no service-desk noise.
export function noJsmFinding(id) {
  return base(id, {
    severity: 'info',
    value: { jsmProjects: 0 },
    summary: 'No Jira Service Management projects found.',
    explanation: 'This check only applies to Jira Service Management.',
  });
}

// ---------- 1. Same request, many doors ----------

const FILLER = new Set(['a', 'an', 'the', 'for', 'to', 'of', 'and', 'or', 'my', 'please', 'new', 'request', 'requests', 'form', 'ticket', 'issue', 'raise', 'submit', 'get', 'help', 'with']);

// "Request a New Laptop!" and "laptop requests" both become "laptop". Words are sorted so
// "Access request" and "Request access" match too. Deliberately simple and explainable.
export function normalizeRequestTypeName(name) {
  const words = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  return [...new Set(words)].sort().join(' ');
}

// types: [{ name, portal }] → groups of 2+ request types that normalise to the same name.
export function groupRequestTypes(types) {
  const byKey = new Map();
  for (const t of types) {
    const key = normalizeRequestTypeName(t.name);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(t);
  }
  return [...byKey.values()]
    .filter((members) => members.length > 1)
    .map((members) => ({
      name: String(members[0].name).trim(),
      count: members.length,
      names: [...new Set(members.map((m) => String(m.name).trim()))],
      portals: [...new Set(members.map((m) => m.portal).filter(Boolean))],
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function buildRequestTypesFinding({ jsmProjects, serviceDesks, types, error = null }) {
  const groups = groupRequestTypes(types);
  const redundant = groups.reduce((s, g) => s + g.count - 1, 0);
  const share = types.length ? redundant / types.length : 0;
  const severity = severityForRatio(share, THRESHOLDS.requestTypes);
  const acrossPortals = groups.filter((g) => g.portals.length > 1).length;
  return base('jsm-request-types', {
    severity,
    value: { jsmProjects, serviceDesks, requestTypes: types.length, groups: groups.slice(0, 50), groupCount: groups.length, redundant, share, acrossPortals },
    summary: groups.length
      ? `${types.length} request types across ${serviceDesks} portals; ${groups.length} needs offered under more than one request type (${redundant} redundant)`
      : `${types.length} request types across ${serviceDesks} portals; no overlapping request types found`,
    explanation: `Request types count as the same need when their names match after ignoring case, punctuation, plurals and filler words (“new”, “request”…). Several doors for one need confuse customers, split reporting and multiply what has to be migrated and maintained. Warning for any overlap, critical when redundant request types reach ${Math.round(THRESHOLDS.requestTypes.crit * 100)}% of all request types. ${PROVISIONAL}`,
    recommendation: severity === 'info' ? null : 'Consolidate overlapping request types into one per need before migrating, using fields or options to capture the differences.',
    error,
  });
}

// ---------- 2. Repeat requests ----------

export function normalizeSummary(s) {
  return String(s ?? '').toLowerCase().replace(/[0-9]+/g, ' ').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

// issues: [{ reporter, summary, created }] (any order). A request is a repeat when the same
// reporter raised a request with the same normalised summary within REPEAT_WINDOW_DAYS before it.
export function findRepeats(issues, windowDays = REPEAT_WINDOW_DAYS) {
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const sorted = issues
    .map((i) => ({ ...i, t: new Date(i.created).getTime(), key: normalizeSummary(i.summary) }))
    .filter((i) => i.reporter && i.key && !Number.isNaN(i.t))
    .sort((a, b) => a.t - b.t);
  const lastSeen = new Map();
  const bySummary = new Map();
  let repeats = 0;
  for (const i of sorted) {
    const k = `${i.reporter}\u0000${i.key}`;
    const prev = lastSeen.get(k);
    if (prev != null && i.t - prev <= windowMs) {
      repeats++;
      const e = bySummary.get(i.key) || { summary: String(i.summary).trim(), count: 0 };
      e.count++;
      bySummary.set(i.key, e);
    }
    lastSeen.set(k, i.t);
  }
  const examples = [...bySummary.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  return { repeats, examples };
}

export function buildRepeatsFinding({ jsmProjects, issues, capped, error = null }) {
  const { repeats, examples } = findRepeats(issues);
  const share = issues.length ? repeats / issues.length : 0;
  const severity = severityForRatio(share, THRESHOLDS.repeats);
  return base('jsm-repeat-requests', {
    severity,
    value: { jsmProjects, requests: issues.length, repeats, share, capped, examples, windowDays: REPEAT_WINDOW_DAYS, lookbackDays: LOOKBACK_DAYS },
    summary: `${repeats} of ${issues.length} requests (${pct(repeats, issues.length)}) repeat an earlier request from the same person within ${REPEAT_WINDOW_DAYS} days${capped ? ` (latest ${issues.length} requests sampled)` : ''}`,
    explanation: `A request counts as a repeat when the same person raised one with the same summary (ignoring case, numbers and punctuation) within ${REPEAT_WINDOW_DAYS} days before it, over the last ${LOOKBACK_DAYS} days. Repeats usually mean the first request wasn't resolved, or the customer couldn't see its progress. This is a text heuristic: treat the results as candidates to review. Warning from ${Math.round(THRESHOLDS.repeats.warn * 100)}% of requests, critical from ${Math.round(THRESHOLDS.repeats.crit * 100)}%. ${PROVISIONAL}`,
    recommendation: severity === 'info' ? null : 'Review the most-repeated requests: they point at needs that aren’t being met first time, or customers who can’t see progress.',
    error,
  });
}

// ---------- 3. Unclear closures ----------

export function buildClosuresFinding({ jsmProjects, closed, noResolution, negative, negativeNames = [], error = null }) {
  const unclear = noResolution + negative;
  const share = closed ? unclear / closed : 0;
  const severity = severityForRatio(share, THRESHOLDS.closures);
  return base('jsm-unclear-closures', {
    severity,
    value: { jsmProjects, closed, noResolution, negative, unclear, share, negativeNames, lookbackDays: LOOKBACK_DAYS },
    summary: `${unclear} of ${closed} requests closed in the last ${LOOKBACK_DAYS} days (${pct(unclear, closed)}) have no clear outcome: ${noResolution} with no resolution, ${negative} closed as ${negativeNames.length ? negativeNames.join(' / ') : 'won’t do, duplicate or similar'}`,
    explanation: `A closed request has no clear outcome when it reached a Done status without a resolution, or was resolved as won’t do, declined, duplicate or similar. Unclear closures make reporting unreliable and often hide unmet requests. Warning from ${Math.round(THRESHOLDS.closures.warn * 100)}% of closed requests, critical from ${Math.round(THRESHOLDS.closures.crit * 100)}%. ${PROVISIONAL}`,
    recommendation: severity === 'info' ? null : 'Require a resolution on every closing transition, and review the won’t-do and duplicate closures for unmet needs.',
    error,
  });
}

// ---------- 4. Skipping the portal ----------

// byChannel: { email, jira, api, other } counts of non-portal requests (Cloud). `approximate`
// marks the DC proxy (requests with no request type), which can't split by channel.
export function buildPortalFinding({ jsmProjects, total, portal, byChannel = null, approximate = false, error = null }) {
  const nonPortal = Math.max(0, total - portal);
  const share = total ? nonPortal / total : 0;
  const severity = severityForRatio(share, THRESHOLDS.portal);
  const channels = byChannel
    ? Object.entries(byChannel).filter(([, n]) => n > 0).map(([k, n]) => `${n} by ${k === 'jira' ? 'agents in Jira' : k}`).join(', ')
    : '';
  return base('jsm-portal-bypass', {
    severity,
    value: { jsmProjects, total, portal, nonPortal, share, byChannel, approximate, lookbackDays: LOOKBACK_DAYS },
    summary: `${nonPortal} of ${total} requests in the last ${LOOKBACK_DAYS} days (${pct(nonPortal, total)}) didn’t come through the portal${channels ? `: ${channels}` : ''}${approximate ? ' (approximate)' : ''}`,
    explanation: (approximate
      ? 'Data Center doesn’t record the request channel in a documented database column, so this counts requests created without a request type, which usually means raised directly in Jira by an agent. Treat it as an approximation. '
      : '') +
      `Requests that skip the portal bypass its forms, request types and SLAs, so they’re harder to route, measure and migrate cleanly. Warning from ${Math.round(THRESHOLDS.portal.warn * 100)}% of requests, critical from ${Math.round(THRESHOLDS.portal.crit * 100)}%. ${PROVISIONAL}`,
    recommendation: severity === 'info' ? null : 'Find out why customers go around the portal and steer the main channels back to it (email-to-request mapping, agent habits, integrations).',
    error,
  });
}

// ---------- 5. Stale work ----------

export function buildStaleFinding({ jsmProjects, open, stale, error = null }) {
  const share = open ? stale / open : 0;
  const severity = severityForRatio(share, THRESHOLDS.stale);
  return base('jsm-stale-work', {
    severity,
    value: { jsmProjects, open, stale, share, staleDays: STALE_DAYS },
    summary: `${stale} of ${open} open requests (${pct(stale, open)}) haven’t been updated in ${STALE_DAYS}+ days`,
    explanation: `Open requests nobody has touched in ${STALE_DAYS} days are usually forgotten, blocked or already resolved but never closed. They inflate the backlog you’d migrate and hide real demand. Warning from ${Math.round(THRESHOLDS.stale.warn * 100)}% of open requests, critical from ${Math.round(THRESHOLDS.stale.crit * 100)}%. ${PROVISIONAL}`,
    recommendation: severity === 'info' ? null : 'Triage the stale requests: close what’s done or abandoned, and assign or escalate the rest before migrating.',
    error,
  });
}
