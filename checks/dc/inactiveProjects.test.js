import { test } from 'node:test';
import assert from 'node:assert/strict';
import inactiveProjects from './inactiveProjects.js';

function daysAgo(n) { return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString(); }

test('flags projects with a stale MAX(updated) and projects with no issues at all (null last_update)', async () => {
  const db = {
    query: async () => [
      { pkey: 'OLD', last_update: daysAgo(200) },
      { pkey: 'RECENT', last_update: daysAgo(5) },
      { pkey: 'EMPTY', last_update: null }, // LEFT JOIN with zero issues
    ],
  };
  const finding = await inactiveProjects({ db });
  assert.equal(finding.value.totalProjects, 3);
  assert.deepEqual(finding.value.projects.sort(), ['EMPTY', 'OLD'].sort());
  assert.equal(finding.severity, 'warning');
});

test('no projects: does not throw, reports zero', async () => {
  const db = { query: async () => [] };
  const finding = await inactiveProjects({ db });
  assert.equal(finding.value.totalProjects, 0);
  assert.equal(finding.severity, 'info');
});

test('counts projects with zero issues and archived projects; a failing archived query degrades to null', async () => {
  const rows = [{ pkey: 'EMPTY', last_update: null, issue_count: '0' }, { pkey: 'LIVE', last_update: daysAgo(1), issue_count: '7' }];
  let finding = await inactiveProjects({ db: { query: async (sql) => (sql.includes('archived') ? [{ cnt: '2' }] : rows) } });
  assert.equal(finding.value.emptyProjects, 1);
  assert.equal(finding.value.archivedProjects, 2);
  assert.equal(finding.error, null);

  finding = await inactiveProjects({ db: { query: async (sql) => { if (sql.includes('archived')) throw new Error('no such column'); return rows; } } });
  assert.equal(finding.value.emptyProjects, 1);
  assert.equal(finding.value.archivedProjects, null);
  assert.match(finding.error, /Archived projects could not be counted/);
});
