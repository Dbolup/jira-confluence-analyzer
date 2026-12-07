import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { jsonResponse } from './testUtils.js';

let currentFetchImpl = async () => { throw new Error('No fetch mock configured for this test'); };
mock.module('node-fetch', { exports: { default: (...args) => currentFetchImpl(...args) } });

const { default: anonymousPermissions } = await import('./anonymousPermissions.js');

const ctx = { headers: {}, confluenceBaseUrl: 'https://x.atlassian.net/wiki/rest/api' };
const space = (key, anonymousAccess) => ({ key, permissions: [{ anonymousAccess: false }, { anonymousAccess }] });

test('counts spaces where any permission allows anonymous access, and warns', async () => {
  currentFetchImpl = async (url) => {
    assert.match(url, /expand=permissions/);
    return jsonResponse({ results: [space('OPEN', true), space('PRIV', false), space('ALSO', true)] });
  };
  const finding = await anonymousPermissions(ctx);
  assert.equal(finding.severity, 'warning');
  assert.equal(finding.value.anonymousSpaces, 2);
  assert.equal(finding.value.total, 3);
  assert.deepEqual(finding.value.spaces, ['OPEN', 'ALSO']);
  assert.ok(finding.recommendation);
  assert.equal(finding.error, null);
});

test('no anonymous access anywhere: info, no recommendation', async () => {
  currentFetchImpl = async () => jsonResponse({ results: [space('A', false), space('B', false)] });
  const finding = await anonymousPermissions(ctx);
  assert.equal(finding.severity, 'info');
  assert.equal(finding.value.anonymousSpaces, 0);
  assert.equal(finding.recommendation, null);
});

test('pages through spaces until a short page', async () => {
  const calls = [];
  currentFetchImpl = async (url) => {
    calls.push(url);
    const start = Number(new URL(url).searchParams.get('start'));
    return jsonResponse({ results: start === 0 ? Array.from({ length: 100 }, (_, i) => space(`S${i}`, false)) : [space('LAST', true)] });
  };
  const finding = await anonymousPermissions(ctx);
  assert.equal(calls.length, 2);
  assert.equal(finding.value.total, 101);
  assert.deepEqual(finding.value.spaces, ['LAST']);
});

test('a 404 means no Confluence: the shared not-applicable finding, under this check\'s own id', async () => {
  currentFetchImpl = async () => jsonResponse({}, false, 404, 'Not Found');
  const finding = await anonymousPermissions(ctx);
  assert.equal(finding.id, 'anonymous-permissions');
  assert.equal(finding.value.confluence, false);
});

test('permissions not returned for any space throws (no false all-clear); partly returned is flagged in error', async () => {
  currentFetchImpl = async () => jsonResponse({ results: [{ key: 'A' }, { key: 'B' }] });
  await assert.rejects(() => anonymousPermissions(ctx), /not returned/);
  currentFetchImpl = async () => jsonResponse({ results: [space('A', true), { key: 'B' }] });
  const finding = await anonymousPermissions(ctx);
  assert.equal(finding.value.anonymousSpaces, 1);
  assert.match(finding.error, /1 of 2 spaces/);
});

test('auth and server errors throw for the registry to catch', async () => {
  currentFetchImpl = async () => jsonResponse({}, false, 403, 'Forbidden');
  await assert.rejects(() => anonymousPermissions(ctx), /403/);
});
