import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthlyRate, projection, buildAutomationFinding, buildRovoFinding, buildAssetsFinding, notProvided } from './ubpAnalysis.js';

const autoSummary = (over = {}) => ({
  kind: 'automation', steps: 1000, days: 90, last30: 300, ruleCount: 2, from: '2026-09-01T00:00:00.000Z', to: '2026-11-29T00:00:00.000Z',
  outcomes: { SUCCESS: 600, NO_ACTIONS_PERFORMED: 300, SOME_ERRORS: 100 },
  rules: [
    { id: 'r1', steps: 300, owner: 'o1', errorSteps: 0, noopSteps: 300, components: [{ key: 'jira.issue.condition', steps: 150 }] },
    { id: 'r2', steps: 200, owner: 'o2', errorSteps: 100, noopSteps: 0, components: [{ key: 'jira.issue.related', steps: 100 }, { key: 'jira.jql.scheduled', steps: 50 }] },
  ],
  components: [{ key: 'jira.issue.related', steps: 100 }, { key: 'jira.jql.scheduled', steps: 50 }, { key: 'jira.issue.clone', steps: 20 }],
  months: [], ...over,
});

test('monthlyRate: the last 30 days when the export covers 30+, else scaled up to a month', () => {
  assert.equal(monthlyRate({ days: 90, last30: 300, steps: 1000 }, 'steps'), 300);
  assert.equal(monthlyRate({ days: 10, last30: 50, steps: 50 }, 'steps'), 150);
});

test('projection: share, overage and cost against the allowance; nothing projected without one', () => {
  assert.deepEqual(projection(1500, 1000, 0.0005), { monthly: 1500, allowance: 1000, share: 1.5, over: 500, cost: 0.25 });
  assert.equal(projection(1500, null, 0.0005).cost, null);
});

test('automation: wasted steps (failing + no-op runs), multipliers, per-rule flags and names', () => {
  const f = buildAutomationFinding({ summary: autoSummary(), names: { r1: { name: 'Auto-label new issues', ownerName: 'Sam' } } });
  assert.equal(f.value.errorSteps, 100);
  assert.equal(f.value.noopSteps, 300);
  assert.equal(f.severity, 'warning', '40% of steps wasted, even with no allowance entered');
  assert.deepEqual(f.value.multiplier, { branch: 100, scan: 50, clone: 20 });
  assert.equal(f.value.rules[0].name, 'Auto-label new issues');
  assert.ok(f.value.rules[0].flags.includes('never acts'));
  assert.ok(f.value.rules[1].flags.some((x) => /failing runs/.test(x)) && f.value.rules[1].flags.includes('branches'));
  assert.match(f.summary, /40% were charged for runs that failed or did nothing/);
  assert.match(f.explanation, /No allowance was entered/);
});

test('automation: severity from the projection — over the allowance warns, 150% is critical', () => {
  const clean = autoSummary({ outcomes: { SUCCESS: 1000 } });
  assert.equal(buildAutomationFinding({ summary: clean, allowance: 1000 }).severity, 'info');
  assert.equal(buildAutomationFinding({ summary: clean, allowance: 250 }).severity, 'warning');
  const crit = buildAutomationFinding({ summary: clean, allowance: 200, prices: { per1000Steps: 0.5 } });
  assert.equal(crit.severity, 'critical');
  assert.equal(crit.value.cost, 0.05);
});

test('rovo: credits split, MCP and Think Deeper picked out, waste signals, projection', () => {
  const summary = {
    kind: 'rovo', credits: 1000, days: 90, last30: 400, users: 3, topUserShare: 0.6, agentCount: 2,
    features: [{ feature: 'Rovo Agents', credits: 600, events: 60 }, { feature: 'Rovo Chat', credits: 380, events: 20 }, { feature: 'Teamwork Graph', credits: 20, events: 15 }],
    events: [{ event: 'Quick Answer', credits: 650, events: 65, avg: 10 }, { event: 'Think Deeper', credits: 330, events: 15, avg: 22 }, { event: 'TWG MCP Search', credits: 20, events: 15, avg: 1.3 }],
    agents: [{ agent: 'a1', credits: 550, events: 55, feature: 'Rovo Agents' }], months: [],
  };
  const f = buildRovoFinding({ summary, allowance: 300 });
  assert.equal(f.value.mcp, 20);
  assert.equal(f.value.thinkDeeper, 330);
  assert.equal(f.value.signals.length, 3);
  assert.equal(f.severity, 'warning');
  assert.equal(f.value.cost, 1);
});

test('assets: totals, growth, empty types, months to allowance; warns within six months', () => {
  const schemas = [
    { name: 'IT Assets', objects: 4000, types: 10, emptyTypes: ['Printer'], created30: 200, created90: 600 },
    { name: 'Discovery', objects: 500, types: 4, emptyTypes: [], created30: 100, created90: 300 },
  ];
  const f = buildAssetsFinding({ schemas, allowance: 5000 });
  assert.equal(f.value.objects, 4500);
  assert.equal(f.value.perMonth, 300);
  assert.equal(f.value.monthsToAllowance, 1);
  assert.equal(f.severity, 'warning');
  assert.equal(f.value.emptyTypes, 1);
  assert.equal(buildAssetsFinding({ schemas, allowance: 50000 }).severity, 'info');
  assert.equal(buildAssetsFinding({ schemas, allowance: 3000 }).severity, 'critical');
});

test('notProvided findings carry provided:false so the report can leave them out', () => {
  assert.equal(notProvided('ubp-rovo', 'x').value.provided, false);
});
