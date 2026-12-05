import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { jsonResponse } from './testUtils.js';

// node-fetch is a real import inside customFieldVolume.js, not the global fetch — Node's
// built-in module mocking (--experimental-test-module-mocks, set in package.json's test
// script) intercepts the import itself, so no new test dependency (e.g. nock) is needed.
let currentFetchImpl = async () => { throw new Error('No fetch mock configured for this test'); };
mock.module('node-fetch', { exports: { default: (...args) => currentFetchImpl(...args) } });

const { default: customFieldVolume } = await import('./customFieldVolume.js');

const ctx = { headers: {}, jiraBaseUrl: 'https://x.atlassian.net/rest/api/3' };

test('a large field count stays info and is never compared with users: volume alone is not evidence of clutter', async () => {
  const urls = [];
  currentFetchImpl = async (url) => {
    urls.push(url);
    if (url.includes('/field')) return jsonResponse(Array(4000).fill({ custom: true }));
    if (url.includes('/issuetype')) return jsonResponse(Array(12).fill({}));
    throw new Error('Unexpected URL: ' + url);
  };
  const finding = await customFieldVolume(ctx);
  assert.equal(finding.severity, 'info');
  assert.equal(finding.recommendation, null);
  assert.deepEqual(finding.value, { customFieldCount: 4000, issueTypeCount: 12 });
  assert.equal(finding.error, null);
  assert.ok(!urls.some((u) => u.includes('license')), 'no user-count lookup');
});

test('only counts fields with custom:true', async () => {
  currentFetchImpl = async (url) => {
    if (url.includes('/field')) return jsonResponse([...Array(50).fill({ custom: true }), ...Array(20).fill({ custom: false })]);
    if (url.includes('/issuetype')) return jsonResponse(Array(5).fill({}));
    throw new Error('Unexpected URL: ' + url);
  };
  const finding = await customFieldVolume(ctx);
  assert.equal(finding.value.customFieldCount, 50, 'system fields (custom:false) must not be counted');
});

test('a hard failure on a required call (field) throws, for the registry to catch as unavailable', async () => {
  currentFetchImpl = async (url) => {
    if (url.includes('/field')) return jsonResponse({}, false, 500, 'Internal Server Error');
    return jsonResponse([]);
  };
  await assert.rejects(() => customFieldVolume(ctx), /field 500/);
});
