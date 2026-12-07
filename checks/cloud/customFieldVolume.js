import fetch from 'node-fetch';

// Volume is context only, never a verdict: a large field count can be legitimate for a complex,
// busy team. It is deliberately not compared with the number of users. Clutter severity comes
// from custom-field-analysis (duplicates and unused fields).

export default async function customFieldVolume({ headers, jiraBaseUrl }) {
  const [fieldsRes, issueTypesRes] = await Promise.all([
    fetch(`${jiraBaseUrl}/field`, { headers }),
    fetch(`${jiraBaseUrl}/issuetype`, { headers }),
  ]);

  if (!fieldsRes.ok) throw new Error(`field ${fieldsRes.status} ${fieldsRes.statusText}`);
  if (!issueTypesRes.ok) throw new Error(`issuetype ${issueTypesRes.status} ${issueTypesRes.statusText}`);

  const fields = await fieldsRes.json();
  const issueTypes = await issueTypesRes.json();
  const customFieldCount = fields.filter((f) => f.custom).length;
  const issueTypeCount = issueTypes.length;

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
