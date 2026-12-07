import { test } from 'node:test';
import assert from 'node:assert/strict';
import anonymousPermissions from './anonymousPermissions.js';

test('lists spaces with an anonymous VIEWSPACE grant and warns', async () => {
  const db = { query: async (sql) => (sql.includes('spacepermissions') ? [{ spacekey: 'OPEN' }] : [{ cnt: '10' }]) };
  const finding = await anonymousPermissions({ db });
  assert.equal(finding.severity, 'warning');
  assert.equal(finding.value.total, 10, 'coerces Postgres string counts');
  assert.deepEqual(finding.value.spaces, ['OPEN']);
});

test('none: info', async () => {
  const db = { query: async (sql) => (sql.includes('spacepermissions') ? [] : [{ cnt: 4 }]) };
  const finding = await anonymousPermissions({ db });
  assert.equal(finding.severity, 'info');
  assert.equal(finding.value.anonymousSpaces, 0);
});

test('retries with permuserkey when permusername does not exist', async () => {
  const seen = [];
  const db = { query: async (sql) => {
    if (!sql.includes('spacepermissions')) return [{ cnt: 2 }];
    seen.push(sql.includes('sp.permuserkey') ? 'key' : 'name');
    if (sql.includes('sp.permusername')) { const e = new Error('column does not exist'); e.code = '42703'; throw e; }
    return [{ spacekey: 'X' }];
  } };
  const finding = await anonymousPermissions({ db });
  assert.deepEqual(seen, ['name', 'key']);
  assert.equal(finding.value.anonymousSpaces, 1);
});

test('a Jira-only database (no spaces table) is not applicable, not a failure', async () => {
  const db = { query: async () => { const e = new Error('relation "spaces" does not exist'); e.code = '42P01'; throw e; } };
  const finding = await anonymousPermissions({ db });
  assert.equal(finding.id, 'anonymous-permissions');
  assert.equal(finding.value.confluence, false);
});

test('any other query failure throws', async () => {
  const db = { query: async () => { throw new Error('boom'); } };
  await assert.rejects(() => anonymousPermissions({ db }), /boom/);
});
