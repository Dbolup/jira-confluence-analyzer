import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  severityForRatio, normalizeRequestTypeName, groupRequestTypes, normalizeSummary, findRepeats,
  buildRequestTypesFinding, buildRepeatsFinding, buildClosuresFinding, buildPortalFinding, buildStaleFinding, noJsmFinding,
} from './jsmAnalysis.js';

test('severityForRatio: info at or below warn, warning above, critical at crit (inclusive)', () => {
  const t = { warn: 0.1, crit: 0.25 };
  assert.equal(severityForRatio(0.1, t), 'info');
  assert.equal(severityForRatio(0.11, t), 'warning');
  assert.equal(severityForRatio(0.25, t), 'critical');
  assert.equal(severityForRatio(0, { warn: 0, crit: 0.15 }), 'info', 'warn 0 means anything above zero');
  assert.equal(severityForRatio(0.01, { warn: 0, crit: 0.15 }), 'warning');
});

test('normalizeRequestTypeName: ignores case, punctuation, plurals, filler words and word order', () => {
  assert.equal(normalizeRequestTypeName('Request a New Laptop!'), 'laptop');
  assert.equal(normalizeRequestTypeName('laptop requests'), 'laptop');
  assert.equal(normalizeRequestTypeName('Access request'), normalizeRequestTypeName('Request access'));
  assert.notEqual(normalizeRequestTypeName('Password reset'), normalizeRequestTypeName('Laptop'));
  assert.equal(normalizeRequestTypeName('Access'), 'access', 'double-s endings are not plurals');
});

test('groupRequestTypes: same need across portals forms one group, unique ones do not', () => {
  const groups = groupRequestTypes([
    { name: 'New laptop', portal: 'IT' }, { name: 'Laptop request', portal: 'HR' }, { name: 'Laptops', portal: 'IT' },
    { name: 'Password reset', portal: 'IT' },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 3);
  assert.deepEqual(groups[0].portals.sort(), ['HR', 'IT']);
});

test('findRepeats: same reporter + same summary within 14 days counts; other reporters, later dates and different text do not', () => {
  const d = (day) => new Date(Date.UTC(2026, 8, day)).toISOString();
  const issues = [
    { reporter: 'a', summary: 'VPN not working', created: d(1) },
    { reporter: 'a', summary: 'vpn NOT working!!', created: d(5) },    // repeat
    { reporter: 'a', summary: 'VPN not working 2', created: d(10) },   // repeat (numbers ignored)
    { reporter: 'b', summary: 'VPN not working', created: d(6) },      // different person
    { reporter: 'a', summary: 'VPN not working', created: d(30) },     // >14 days after the last one
    { reporter: 'a', summary: 'Printer jam', created: d(11) },
  ];
  const { repeats, examples } = findRepeats(issues);
  assert.equal(repeats, 2);
  assert.equal(examples[0].count, 2);
  assert.equal(normalizeSummary('VPN not working 2'), 'vpn not working');
});

test('finding builders: severity, value and wording follow the numbers', () => {
  const rt = buildRequestTypesFinding({ jsmProjects: 2, serviceDesks: 2, types: [{ name: 'Laptop', portal: 'IT' }, { name: 'laptops', portal: 'HR' }, { name: 'VPN', portal: 'IT' }] });
  assert.equal(rt.severity, 'critical'); // 1 redundant of 3 = 33%
  assert.equal(rt.value.redundant, 1);
  assert.equal(rt.category, 'Service desk');

  const rep = buildRepeatsFinding({ jsmProjects: 1, issues: [], capped: false });
  assert.equal(rep.severity, 'info');
  assert.equal(rep.value.requests, 0);

  const cl = buildClosuresFinding({ jsmProjects: 1, closed: 100, noResolution: 8, negative: 4, negativeNames: ["Won't Do"] });
  assert.equal(cl.value.unclear, 12);
  assert.equal(cl.severity, 'warning');
  assert.match(cl.summary, /12 of 100/);

  const p = buildPortalFinding({ jsmProjects: 1, total: 100, portal: 30, byChannel: { email: 50, jira: 20, api: 0, other: 0 } });
  assert.equal(p.value.nonPortal, 70);
  assert.equal(p.severity, 'critical');
  assert.match(p.summary, /50 by email, 20 by agents in Jira/);
  assert.match(buildPortalFinding({ jsmProjects: 1, total: 10, portal: 9, approximate: true }).explanation, /approximation/);

  const st = buildStaleFinding({ jsmProjects: 1, open: 0, stale: 0 });
  assert.equal(st.severity, 'info', 'no open requests does not divide by zero');

  const none = noJsmFinding('jsm-stale-work');
  assert.equal(none.value.jsmProjects, 0);
  assert.equal(none.severity, 'info');
});
