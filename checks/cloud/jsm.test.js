import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { jsonResponse } from './testUtils.js';

let currentFetchImpl = async () => { throw new Error('No fetch mock configured for this test'); };
const calls = [];
mock.module('node-fetch', { exports: { default: (...args) => { calls.push(args); return currentFetchImpl(...args); } } });

const { default: jsmRequestTypes } = await import('./jsmRequestTypes.js');
const { default: jsmRepeatRequests } = await import('./jsmRepeatRequests.js');
const { default: jsmUnclearClosures } = await import('./jsmUnclearClosures.js');
const { default: jsmPortalBypass } = await import('./jsmPortalBypass.js');
const { default: jsmStaleWork } = await import('./jsmStaleWork.js');

// A fresh ctx per test: the JSM project lookup is memoised per ctx object.
const newCtx = () => ({ headers: {}, jiraBaseUrl: 'https://x.atlassian.net/rest/api/3' });
const projects = (keys) => jsonResponse({ values: keys.map((key) => ({ key })), isLast: true });
const jqlOf = (opts) => JSON.parse(opts.body).jql;

test('no JSM projects: every check returns the "no JSM" finding without further calls', async () => {
  currentFetchImpl = async (url) => {
    if (url.includes('typeKey=service_desk')) return projects([]);
    throw new Error('Unexpected URL: ' + url);
  };
  const ctx = newCtx();
  calls.length = 0;
  for (const check of [jsmRequestTypes, jsmRepeatRequests, jsmUnclearClosures, jsmPortalBypass, jsmStaleWork]) {
    const f = await check(ctx);
    assert.equal(f.value.jsmProjects, 0);
  }
  assert.equal(calls.length, 1, 'the project lookup is shared by all five checks in one run');
});

test('request types: reads every service desk and groups overlapping request types', async () => {
  currentFetchImpl = async (url) => {
    if (url.includes('typeKey=service_desk')) return projects(['IT', 'HR']);
    if (url.includes('/servicedeskapi/servicedesk?')) return jsonResponse({ values: [{ id: 1, projectName: 'IT' }, { id: 2, projectName: 'HR' }], isLastPage: true });
    if (url.includes('/servicedesk/1/requesttype')) return jsonResponse({ values: [{ name: 'New laptop' }, { name: 'VPN access' }], isLastPage: true });
    if (url.includes('/servicedesk/2/requesttype')) return jsonResponse({ values: [{ name: 'Laptop request' }], isLastPage: true });
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await jsmRequestTypes(newCtx());
  assert.equal(f.value.requestTypes, 3);
  assert.equal(f.value.groupCount, 1);
  assert.deepEqual(f.value.groups[0].portals.sort(), ['HR', 'IT']);
});

test('request types: a servicedeskapi permission error throws (registry reports it as Not assessed)', async () => {
  currentFetchImpl = async (url) => (url.includes('typeKey=service_desk') ? projects(['IT']) : jsonResponse({}, false, 403, 'Forbidden'));
  await assert.rejects(() => jsmRequestTypes(newCtx()), /servicedeskapi\/servicedesk 403/);
});

test('repeat requests: pages through search/jql and stops at the sample cap', async () => {
  let page = 0;
  currentFetchImpl = async (url) => {
    if (url.includes('typeKey=service_desk')) return projects(['IT']);
    if (url.includes('/search/jql?')) {
      page++;
      const issues = Array.from({ length: 100 }, (_, i) => ({ fields: { reporter: { accountId: `u${i % 10}` }, summary: 'VPN down', created: new Date(Date.now() - (page * 100 + i) * 3600e3).toISOString() } }));
      return jsonResponse({ issues, nextPageToken: `t${page}`, isLast: false });
    }
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await jsmRepeatRequests(newCtx());
  assert.equal(f.value.requests, 2000);
  assert.equal(f.value.capped, true);
  assert.ok(f.value.repeats > 0);
  assert.match(new URL(calls.at(-1)[0]).searchParams.get('jql'), /project in \("IT"\) AND created >= -90d/);
});

test('unclear closures: only queries resolutions that exist on the site', async () => {
  const jqls = [];
  currentFetchImpl = async (url, opts) => {
    if (url.includes('typeKey=service_desk')) return projects(['IT']);
    if (url.endsWith('/resolution')) return jsonResponse([{ name: 'Done' }, { name: "Won't Do" }, { name: 'Duplicate' }]);
    if (url.includes('approximate-count')) {
      const jql = jqlOf(opts); jqls.push(jql);
      if (jql.includes('IS EMPTY')) return jsonResponse({ count: 5 });
      if (jql.includes('resolution in')) return jsonResponse({ count: 15 });
      return jsonResponse({ count: 100 });
    }
    throw new Error('Unexpected URL: ' + url);
  };
  const f = await jsmUnclearClosures(newCtx());
  assert.equal(f.value.unclear, 20);
  assert.equal(f.severity, 'warning');
  assert.ok(jqls.some((j) => j.includes(`resolution in ("Won't Do", "Duplicate")`)));
  assert.ok(jqls.every((j) => !j.includes('Declined')), 'resolutions missing from the site are never put in JQL');
});

test('portal bypass and stale work: counts by JQL', async () => {
  currentFetchImpl = async (url, opts) => {
    if (url.includes('typeKey=service_desk')) return projects(['IT']);
    const jql = jqlOf(opts);
    if (jql.includes('in (portal, anonymousportal)')) return jsonResponse({ count: 40 });
    if (jql.includes('= email')) return jsonResponse({ count: 50 });
    if (jql.includes('= jira')) return jsonResponse({ count: 10 });
    if (jql.includes('= api')) return jsonResponse({ count: 0 });
    if (jql.includes('updated <= -30d')) return jsonResponse({ count: 30 });
    if (jql.includes('statusCategory != Done')) return jsonResponse({ count: 120 });
    return jsonResponse({ count: 100 });
  };
  const p = await jsmPortalBypass(newCtx());
  assert.equal(p.value.nonPortal, 60);
  assert.equal(p.severity, 'critical');
  const s = await jsmStaleWork(newCtx());
  assert.equal(s.value.stale, 30);
  assert.equal(s.value.open, 120);
  assert.equal(s.severity, 'critical', '30 of 120 = 25%, the critical line (inclusive)');
});
