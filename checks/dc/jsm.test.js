import { test } from 'node:test';
import assert from 'node:assert/strict';
import jsmRequestTypes from './jsmRequestTypes.js';
import jsmRepeatRequests from './jsmRepeatRequests.js';
import jsmUnclearClosures from './jsmUnclearClosures.js';
import jsmPortalBypass from './jsmPortalBypass.js';
import jsmStaleWork from './jsmStaleWork.js';

// Fake db: the first matching [pattern, rows|fn] wins; records every query.
function fakeDb(responses) {
  const seen = [];
  return {
    seen,
    query: async (sql, params = []) => {
      seen.push({ sql, params });
      for (const [pattern, rows] of responses) if (sql.includes(pattern)) return typeof rows === 'function' ? rows(sql, params) : rows;
      throw new Error('Unmocked query: ' + sql);
    },
  };
}
const ctxFor = (db, type = 'postgres') => ({ site: { type }, db });
const JSM = ["projecttype = 'service_desk'", [{ id: 10 }, { id: 11 }]];

test('no JSM projects: no further queries', async () => {
  const db = fakeDb([["projecttype = 'service_desk'", []]]);
  const ctx = ctxFor(db);
  for (const check of [jsmRequestTypes, jsmRepeatRequests, jsmUnclearClosures, jsmPortalBypass, jsmStaleWork]) {
    assert.equal((await check(ctx)).value.jsmProjects, 0);
  }
  assert.equal(db.seen.length, 1, 'the project lookup is shared across the run');
});

test('request types: quotes Active Objects identifiers per engine', async () => {
  const rows = [{ form_name: 'New laptop', portal_name: 'IT', portal_id: 1 }, { form_name: 'Laptops', portal_name: 'HR', portal_id: 2 }];
  const pg = fakeDb([JSM, ['AO_54307E_VIEWPORTFORM', rows]]);
  const f = await jsmRequestTypes(ctxFor(pg, 'postgres'));
  assert.equal(f.value.groupCount, 1);
  assert.equal(f.value.serviceDesks, 2);
  assert.match(pg.seen[1].sql, /"AO_54307E_VIEWPORTFORM"/);
  const my = fakeDb([JSM, ['AO_54307E_VIEWPORTFORM', rows]]);
  await jsmRequestTypes(ctxFor(my, 'mysql'));
  assert.match(my.seen[1].sql, /`AO_54307E_VIEWPORTFORM`/);
});

test('repeat requests: binds project ids + window, literal LIMIT, flags the cap', async () => {
  const many = Array.from({ length: 2001 }, (_, i) => ({ reporter: 'u1', summary: 'VPN down', created: new Date(Date.now() - i * 60e3) }));
  const db = fakeDb([JSM, ['FROM jiraissue', many]]);
  const f = await jsmRepeatRequests(ctxFor(db));
  assert.equal(f.value.capped, true);
  assert.equal(f.value.requests, 2000);
  const q = db.seen[1];
  assert.match(q.sql, /LIMIT 2001/);
  assert.deepEqual(q.params.slice(0, 2), [10, 11]);
  assert.ok(q.params[2] instanceof Date);
});

test('unclear closures, portal bypass, stale work: counts from SQL', async () => {
  const db = fakeDb([
    JSM,
    ['FROM resolution', [{ id: 1, pname: 'Done' }, { id: 2, pname: "Won't Do" }]],
    ['i.resolution IS NULL', [{ cnt: '6' }]],
    ['i.resolution IN', [{ cnt: '4' }]],
    ['vp-origin', [{ cnt: '70' }]],
    ['i.updated < ?', [{ cnt: '25' }]],
    ['statuscategory <> ?', [{ cnt: '50' }]],
    ['statuscategory = ?', [{ cnt: '40' }]],
    ['FROM jiraissue i WHERE', [{ cnt: '100' }]],
  ]);
  const ctx = ctxFor(db);
  const c = await jsmUnclearClosures(ctx);
  assert.equal(c.value.closed, 40);
  assert.equal(c.value.unclear, 10);
  assert.deepEqual(c.value.negativeNames, ["Won't Do"]);
  const p = await jsmPortalBypass(ctx);
  assert.equal(p.value.nonPortal, 30);
  assert.equal(p.value.approximate, true);
  const s = await jsmStaleWork(ctx);
  assert.equal(s.value.stale, 25);
  assert.equal(s.severity, 'critical'); // 25 of 50
});

test('a failing JSM table query throws, for the registry to report as Not assessed', async () => {
  const db = fakeDb([JSM, ['AO_54307E_VIEWPORTFORM', () => { throw new Error('relation "AO_54307E_VIEWPORTFORM" does not exist'); }]]);
  await assert.rejects(() => jsmRequestTypes(ctxFor(db)), /does not exist/);
});
