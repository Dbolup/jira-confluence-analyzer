import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { jsonResponse } from './testUtils.js';

let currentFetchImpl = async () => { throw new Error('No fetch mock configured for this test'); };
const calls = [];
mock.module('node-fetch', { exports: { default: (...args) => { calls.push(args); return currentFetchImpl(...args); } } });

const { default: ubpAutomation } = await import('./ubpAutomation.js');
const { default: ubpRovo } = await import('./ubpRovo.js');
const { default: ubpAssets } = await import('./ubpAssets.js');

const ctx = (usage) => ({ headers: {}, jiraBaseUrl: 'https://x.atlassian.net/rest/api/3', usage });
const autoSummary = {
  kind: 'automation', steps: 10, days: 30, last30: 10, ruleCount: 1, cloudId: 'cloud-1', outcomes: { SUCCESS: 10 },
  rules: [{ id: 'rule-1', steps: 10, owner: 'acc-1', errorSteps: 0, noopSteps: 0, components: [] }], components: [], months: [],
};

test('automation and Rovo checks report "not provided" without an export, and make no network calls', async () => {
  calls.length = 0;
  assert.equal((await ubpAutomation(ctx(null))).value.provided, false);
  assert.equal((await ubpRovo(ctx({ rovo: null }))).value.provided, false);
  assert.equal(calls.length, 0);
});

test('automation: rule names and owners are looked up best-effort; failures leave IDs, not errors', async () => {
  currentFetchImpl = async (url) => {
    if (url.includes('/gateway/api/automation/public/jira/cloud-1/rest/v1/rule/rule-1')) return jsonResponse({ rule: { name: 'Triage bot', state: 'ENABLED' } });
    if (url.includes('/user?accountId=acc-1')) return jsonResponse({ displayName: 'Sam Admin' });
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await ubpAutomation(ctx({ automation: autoSummary, allowances: { steps: 100 }, prices: {} }));
  assert.equal(f.value.rules[0].name, 'Triage bot');
  assert.equal(f.value.rules[0].owner, 'Sam Admin');
  currentFetchImpl = async () => jsonResponse({}, false, 403, 'Forbidden');
  const g = await ubpAutomation(ctx({ automation: autoSummary, allowances: {}, prices: {} }));
  assert.equal(g.value.rules[0].name, null);
  assert.notEqual(g.severity, 'unavailable');
});

test('assets: no Assets workspace on the site is "not provided", not an error', async () => {
  currentFetchImpl = async () => jsonResponse({}, false, 404, 'Not Found');
  assert.equal((await ubpAssets(ctx(null))).value.provided, false);
  currentFetchImpl = async () => jsonResponse({ values: [] });
  assert.equal((await ubpAssets(ctx(null))).value.provided, false);
});

test('assets: schemas, empty object types and growth by AQL; a failing growth query keeps the counts', async () => {
  const aql = [];
  currentFetchImpl = async (url, opts) => {
    if (url.endsWith('/rest/servicedeskapi/assets/workspace')) return jsonResponse({ values: [{ workspaceId: 'ws-1' }] });
    if (url.includes('/workspace/ws-1/v1/objectschema/list')) return jsonResponse({ values: [{ id: 1, name: 'IT Assets', objectCount: 4200, objectTypeCount: 3 }] });
    if (url.includes('/objectschema/1/objecttypes/flat')) return jsonResponse([{ name: 'Laptop', objectCount: 4200 }, { name: 'Printer', objectCount: 0 }, { name: 'Phone', objectCount: 0 }]);
    if (url.includes('/object/aql')) { const q = JSON.parse(opts.body).qlQuery; aql.push(q); return jsonResponse({ total: q.includes('-30d') ? 100 : 300 }); }
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await ubpAssets(ctx({ allowances: { objects: 5000 }, prices: {} }));
  assert.equal(f.value.objects, 4200);
  assert.equal(f.value.emptyTypes, 2);
  assert.equal(f.value.perMonth, 100);
  assert.ok(aql.every((q) => q.startsWith('objectSchemaId = 1 AND Created > now(')));
  currentFetchImpl = async (url, opts) => (url.includes('/object/aql') ? jsonResponse({}, false, 400, 'Bad Request') : (await (async () => {
    if (url.endsWith('/rest/servicedeskapi/assets/workspace')) return jsonResponse({ values: [{ workspaceId: 'ws-1' }] });
    if (url.includes('objectschema/list')) return jsonResponse({ values: [{ id: 1, name: 'IT Assets', objectCount: 4200, objectTypeCount: 1 }] });
    return jsonResponse([{ name: 'Laptop', objectCount: 4200 }]);
  })()));
  const g = await ubpAssets(ctx(null));
  assert.equal(g.value.objects, 4200);
  assert.equal(g.value.perMonth, null);
  assert.match(g.error, /Monthly growth could not be read/);
});
