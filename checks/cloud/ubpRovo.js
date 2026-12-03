import { buildRovoFinding, notProvided } from '../ubpAnalysis.js';

// Rovo credit usage comes only from the customer's admin export (no public API; Atlassian
// request AX-2000), summarised in the browser (ctx.usage.rovo). No network calls here.
export default async function ubpRovo(ctx) {
  const summary = ctx.usage?.rovo;
  if (!summary) return notProvided('ubp-rovo', 'No Rovo credits export was provided.');
  return buildRovoFinding({ summary, allowance: ctx.usage.allowances?.credits ?? null, prices: ctx.usage.prices || {} });
}
