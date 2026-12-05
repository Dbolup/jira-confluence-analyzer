// Volume is context only, never a verdict: a large field count can be legitimate for a complex,
// busy team. It is deliberately not compared with the number of users (same as the Cloud check,
// checks/cloud/customFieldVolume.js). Clutter severity comes from custom-field-analysis.

export default async function customFieldVolume({ db }) {
  const [cfRows, itRows] = await Promise.all([
    // The customfield table is custom-fields-only by nature on DC (unlike Cloud's /field REST
    // endpoint, which mixes system and custom fields) — no filtering needed here.
    db.query('SELECT count(*) as cnt FROM customfield'),
    db.query('SELECT count(*) as cnt FROM issuetype'),
  ]);

  const customFieldCount = Number(cfRows[0]?.cnt ?? 0);
  const issueTypeCount = Number(itRows[0]?.cnt ?? 0);

  return {
    id: 'custom-field-volume',
    category: 'Fields',
    title: 'Custom Field & Issue Type Volume',
    severity: 'info',
    value: { customFieldCount, issueTypeCount },
    summary: `${customFieldCount} custom fields, ${issueTypeCount} issue types`,
    explanation:
      'The number of custom fields and issue types is context, not a problem on its own: a complex team running many processes can genuinely need them. What matters is how many are duplicated or no longer used. See Custom Field Duplicates & Metrics for that evidence.',
    recommendation: null,
    error: null,
  };
}
