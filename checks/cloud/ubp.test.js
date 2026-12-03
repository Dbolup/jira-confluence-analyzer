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

const PUB = 'https://api.atlassian.com/automation/public/jira/cloud-1/rest/v1/rule/summary';
const GW = 'https://x.atlassian.net/gateway/api/automation/public/jira/cloud-1/rest/v1/rule/summary';
const twoRules = { ...autoSummary, ruleCount: 2, rules: [...autoSummary.rules, { id: 'rule-2', steps: 5, owner: null, errorSteps: 0, noopSteps: 0, components: [] }] };

test('automation: names and on/off state come from one paged rule-summary call; owners from the user API', async () => {
  const bodies = [];
  currentFetchImpl = async (url, opts) => {
    if (url === PUB) {
      const body = JSON.parse(opts.body);
      bodies.push(body);
      assert.equal(opts.method, 'POST');
      if (!body.cursor) return jsonResponse({ data: [{ uuid: 'rule-1', name: 'Triage bot', state: 'ENABLED' }], links: { next: '?cursor=abc%3D' } });
      return jsonResponse({ data: [{ uuid: 'rule-2', name: 'Old sync', state: 'DISABLED' }], links: {} });
    }
    if (url.includes('/user?accountId=acc-1')) return jsonResponse({ displayName: 'Sam Admin' });
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await ubpAutomation(ctx({ automation: twoRules, allowances: { steps: 100 }, prices: {} }));
  assert.deepEqual(bodies, [{ limit: 100 }, { limit: 100, cursor: 'abc=' }]);
  assert.equal(f.value.rules[0].name, 'Triage bot');
  assert.equal(f.value.rules[0].owner, 'Sam Admin');
  assert.ok(!f.value.rules[0].flags.includes('switched off'));
  assert.equal(f.value.rules[1].name, 'Old sync');
  assert.ok(f.value.rules[1].flags.includes('switched off'));
  assert.equal(f.error, null);
});

test('automation: cloud ID from tenant_info when the export has none', async () => {
  currentFetchImpl = async (url) => {
    if (url === 'https://x.atlassian.net/_edge/tenant_info') return jsonResponse({ cloudId: 'cloud-1' });
    if (url === PUB) return jsonResponse({ data: [{ uuid: 'rule-1', name: 'Triage bot', state: 'ENABLED' }] });
    if (url.includes('/user?')) return jsonResponse({}, false, 404, 'Not Found');
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await ubpAutomation(ctx({ automation: { ...autoSummary, cloudId: null }, allowances: {}, prices: {} }));
  assert.equal(f.value.rules[0].name, 'Triage bot');
  assert.equal(f.error, null);
});

test('automation: api.atlassian.com failing falls back to the site gateway once', async () => {
  currentFetchImpl = async (url) => {
    if (url === PUB) return jsonResponse({}, false, 401, 'Unauthorized');
    if (url === GW) return jsonResponse({ data: [{ uuid: 'rule-1', name: 'Triage bot', state: 'ENABLED' }] });
    if (url.includes('/user?')) return jsonResponse({ displayName: 'Sam Admin' });
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await ubpAutomation(ctx({ automation: autoSummary, allowances: {}, prices: {} }));
  assert.equal(f.value.rules[0].name, 'Triage bot');
  assert.equal(f.error, null);
});

test('automation: both lookups failing leaves IDs with the reason, not an unavailable finding', async () => {
  currentFetchImpl = async () => jsonResponse({}, false, 403, 'Forbidden');
  const g = await ubpAutomation(ctx({ automation: autoSummary, allowances: {}, prices: {} }));
  assert.equal(g.value.rules[0].name, null);
  assert.equal(g.error, 'Rule names unavailable (rule summary 403 Forbidden); rules are shown by ID.');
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
