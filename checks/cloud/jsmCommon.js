import fetch from 'node-fetch';

// Shared Cloud plumbing for the JSM checks (checks/cloud/jsm*.js).
//
// The JSM project list is looked up once per discovery run and shared by all five checks: they
// receive the same ctx object from runChecks, so a WeakMap keyed by ctx memoises the lookup.
const projectsByCtx = new WeakMap();

export function jsmProjectKeys(ctx) {
  if (!projectsByCtx.has(ctx)) projectsByCtx.set(ctx, loadJsmProjectKeys(ctx));
  return projectsByCtx.get(ctx);
}

async function loadJsmProjectKeys({ jiraBaseUrl, headers }) {
  const keys = [];
  let startAt = 0;
  for (let page = 0; page < 50; page++) {
    const r = await fetch(`${jiraBaseUrl}/project/search?typeKey=service_desk&startAt=${startAt}&maxResults=50`, { headers });
    if (!r.ok) throw new Error(`project/search (service_desk) ${r.status} ${r.statusText}`);
    const data = await r.json();
    const values = data.values || [];
    keys.push(...values.map((p) => p.key));
    if (data.isLast || values.length < 50) break;
    startAt += 50;
  }
  return keys;
}

// JQL clause restricting to the JSM projects. Keys are quoted; Jira project keys are
// [A-Z][A-Z0-9_]*, so quoting is enough.
export const inProjects = (keys) => `project in (${keys.map((k) => `"${k}"`).join(', ')})`;

// Approximate issue count for a JQL query (same endpoint server.js uses for project issue counts).
export async function countJql({ jiraBaseUrl, headers }, jql) {
  const r = await fetch(`${jiraBaseUrl}/search/approximate-count`, { method: 'POST', headers, body: JSON.stringify({ jql }) });
  if (!r.ok) throw new Error(`search/approximate-count ${r.status} ${r.statusText}`);
  const data = await r.json();
  if (typeof data.count !== 'number') throw new Error('search/approximate-count returned no count');
  return data.count;
}
