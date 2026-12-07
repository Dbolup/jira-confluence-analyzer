import { test } from 'node:test';
import assert from 'node:assert/strict';
import archivedPersonalSpaces from './archivedPersonalSpaces.js';

function fakeDb({ current, global, personal, archived }) {
  return {
    query: async (sql) => {
      if (sql.includes("spacestatus = 'CURRENT'") && sql.includes("spacetype = 'global'")) return [{ cnt: global }];
      if (sql.includes("spacetype = 'personal'")) return [{ cnt: personal }];
      if (sql.includes("spacestatus = 'ARCHIVED'")) return [{ cnt: archived }];
      if (sql.includes("spacestatus = 'CURRENT'")) return [{ cnt: current }];
      throw new Error('Unmocked query: ' + sql);
    },
  };
}

test('total is current + archived (not the DC stats page\'s "total", which excludes archived)', async () => {
  const db = fakeDb({ current: 6, global: 5, personal: 1, archived: 4 });
  const finding = await archivedPersonalSpaces({ db });
  assert.equal(finding.value.total, 10);
  assert.equal(finding.value.archived, 4);
  assert.equal(finding.severity, 'warning'); // 4/10 = 40% > 30%
});

test('below the threshold stays info', async () => {
  const db = fakeDb({ current: 9, global: 8, personal: 1, archived: 1 });
  const finding = await archivedPersonalSpaces({ db });
  assert.equal(finding.severity, 'info');
});

test('no spaces table (a Jira database): no Confluence, not applicable rather than an error', async () => {
  for (const err of [Object.assign(new Error('relation "spaces" does not exist'), { code: '42P01' }),
    Object.assign(new Error("Table 'jira.spaces' doesn't exist"), { code: 'ER_NO_SUCH_TABLE', errno: 1146 })]) {
    const finding = await archivedPersonalSpaces({ db: { query: async () => { throw err; } } });
    assert.equal(finding.value.confluence, false);
    assert.equal(finding.severity, 'info');
    assert.equal(finding.error, null);
  }
});

test('other database errors still throw', async () => {
  const db = { query: async () => { throw Object.assign(new Error('permission denied for table spaces'), { code: '42501' }); } };
  await assert.rejects(() => archivedPersonalSpaces({ db }), /permission denied/);
});
