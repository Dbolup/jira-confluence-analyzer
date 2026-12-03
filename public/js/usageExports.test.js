import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, summariseAutomation, summariseRovo, summariseUsageExport, ruleUuid, cloudIdFromScope, allowancesFor } from './usageExports.js';

// Synthetic fixtures in the real export layouts (column order as Atlassian exports them).
const CLOUD = '11111111-2222-3333-4444-555555555555';
const RULE_A = 'aaaaaaaa-0000-0000-0000-000000000001';
const RULE_B = 'bbbbbbbb-0000-0000-0000-000000000002';
const ari = (u) => `ari:cloud:automation::automation-rule/${u}/partition/cccccccc-0000-0000-0000-000000000000`;
const AUTO_HEADER = 'Usage Id,Usage Count,Date,App,Flow owner ID,Flow ID,Scope,Component Key,Execution,Execution Outcome';
const autoRow = (i, n, date, rule, comp, outcome) =>
  `id${i},${n},${date},,712020:owner-${rule.slice(0, 4)},${ari(rule)},ari:cloud:jira:${CLOUD}:project/10500,${comp},Standard,${outcome}`;
const AUTO = [AUTO_HEADER,
  autoRow(1, 1, '2026-09-05T10:00Z', RULE_A, 'jira.issue.event.trigger:created', 'NO_ACTIONS_PERFORMED'),
  autoRow(2, 1, '2026-09-05T10:00Z', RULE_A, 'jira.issue.condition', 'NO_ACTIONS_PERFORMED'),
  autoRow(3, 1, '2026-11-20T10:00Z', RULE_B, 'jira.jql.scheduled', 'SOME_ERRORS'),
  autoRow(4, 2, '2026-11-20T10:00Z', RULE_B, 'jira.issue.related', 'SOME_ERRORS'),
  autoRow(5, 1, '2026-12-02T10:00Z', RULE_B, 'jira.issue.edit', 'SUCCESS'),
].join('\n');
const ROVO = ['Usage Id,Usage Count,Date,Org ID,Site ID,Site Name,Billable Event,App,Actor ID,Feature,Agent,Forge App ID,Feature Status',
  'u1,10,2026-11-01T09:00Z,org,site,demo,Quick Answer,Jira Service Management,712020:user-1,Rovo Agents,agent-1,,GA',
  'u2,10,2026-11-02T09:00Z,org,site,demo,Quick Answer,Jira Service Management,712020:user-1,Rovo Agents,agent-1,,GA',
  'u3,40,2026-11-03T09:00Z,org,site,demo,Think Deeper,,712020:user-2,Rovo Chat,,,GA',
  'u4,1,2026-11-04T09:00Z,org,site,demo,TWG MCP Search,,712020:user-2,Teamwork Graph,twg,,GA',
].join('\r\n');

test('parseCsv: quoted fields with commas, doubled quotes and newlines; BOM; blank lines', () => {
  const { header, rows } = parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\n"multi\nline",2\n\n');
  assert.deepEqual(header, ['a', 'b']);
  assert.deepEqual(rows, [['x, y', 'he said "hi"'], ['multi\nline', '2']]);
});

test('ID helpers pull the rule UUID and cloud id out of Atlassian resource identifiers', () => {
  assert.equal(ruleUuid(ari(RULE_A)), RULE_A);
  assert.equal(cloudIdFromScope(`ari:cloud:jira:${CLOUD}:project/1`), CLOUD);
  assert.equal(cloudIdFromScope(`ari:cloud:jira-servicedesk::site/${CLOUD}`), CLOUD);
});

test('summariseAutomation: totals, outcomes, per-rule waste, components, months and cloud id', () => {
  const s = summariseAutomation(AUTO);
  assert.equal(s.steps, 6);
  assert.deepEqual(s.outcomes, { NO_ACTIONS_PERFORMED: 2, SOME_ERRORS: 3, SUCCESS: 1 });
  assert.equal(s.ruleCount, 2);
  assert.equal(s.cloudId, CLOUD);
  const b = s.rules.find((r) => r.id === RULE_B);
  assert.equal(b.steps, 4);
  assert.equal(b.errorSteps, 3);
  assert.equal(s.rules.find((r) => r.id === RULE_A).noopSteps, 2);
  assert.deepEqual(s.months.map((m) => m.month), ['2026-09', '2026-11', '2026-12']);
  assert.equal(s.last30, 4, 'only the steps in the 30 days up to the last event');
  assert.equal(s.days, 89);
});

test('summariseRovo: credits by feature, event (with average), agent; users only as counts, never IDs', () => {
  const s = summariseRovo(ROVO);
  assert.equal(s.credits, 61);
  assert.equal(s.features[0].feature, 'Rovo Chat');
  assert.deepEqual(s.events.find((e) => e.event === 'Quick Answer'), { event: 'Quick Answer', credits: 20, events: 2, avg: 10 });
  assert.equal(s.agents[0].agent, 'agent-1');
  assert.equal(s.users, 2);
  assert.ok(!JSON.stringify(s).includes('712020:'), 'no account IDs leave the browser');
});

test('summariseUsageExport detects the export type from its columns; wrong files get a clear error', () => {
  assert.equal(summariseUsageExport(AUTO).kind, 'automation');
  assert.equal(summariseUsageExport(ROVO).kind, 'rovo');
  assert.throws(() => summariseUsageExport('Name,Email\nx,y'), /Not a recognised usage export/);
  assert.throws(() => summariseAutomation('Usage Count,Date,Flow ID\n1,2026-01-01T00:00Z,x'), /Expected column "Component Key" not found/);
});

test('allowancesFor: per-user steps and credits by plan, Free flat, Collections ×10, Assets per org', () => {
  assert.deepEqual(allowancesFor('standard', 71), { steps: 28400, credits: 1775, objects: 5000 });
  assert.deepEqual(allowancesFor('premium', 10), { steps: 7500, credits: 700, objects: 50000 });
  assert.deepEqual(allowancesFor('Enterprise', 10, true), { steps: 10000, credits: 15000, objects: 500000 });
  assert.deepEqual(allowancesFor('free', 10), { steps: 150, credits: null, objects: null });
  assert.deepEqual(allowancesFor('standard', ''), { steps: null, credits: null, objects: 5000 }, 'no users: per-user values left blank');
  assert.deepEqual(allowancesFor('', 10), { steps: null, credits: null, objects: null });
});
