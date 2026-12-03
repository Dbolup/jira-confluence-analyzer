import fetch from 'node-fetch';

// PROVISIONAL — no confirmed threshold exists yet (Phase 0 of TASKS.md is still waiting on
// real guidance from Wale/Babs). These numbers only encode the one data point from the call:
// ~5 custom fields per user was called out as clearly too many.
// Volume alone is capped at 'warning': a large field count can be legitimate for a complex, busy
// team, so 'critical' is reserved for evidence of clutter (custom-field-analysis). The ratio is
// still reported, as context for that review.
const WARN_PER_USER = 2;

export default async function customFieldVolume({ headers, jiraBaseUrl }) {
  const [fieldsRes, issueTypesRes, licenseRes] = await Promise.all([
    fetch(`${jiraBaseUrl}/field`, { headers }),
    fetch(`${jiraBaseUrl}/issuetype`, { headers }),
    fetch(`${jiraBaseUrl}/license/approximateLicenseCount`, { headers }),
  ]);

  if (!fieldsRes.ok) throw new Error(`field ${fieldsRes.status} ${fieldsRes.statusText}`);
  if (!issueTypesRes.ok) throw new Error(`issuetype ${issueTypesRes.status} ${issueTypesRes.statusText}`);

  const fields = await fieldsRes.json();
  const issueTypes = await issueTypesRes.json();
  const customFieldCount = fields.filter((f) => f.custom).length;
  const issueTypeCount = issueTypes.length;

  // license/approximateLicenseCount may not be reachable with a plain per-site API token
  // (untested from here against a real site) — degrade gracefully rather than fail the check.
  let userCount = null;
  let userCountError = null;
  if (licenseRes.ok) {
    const license = await licenseRes.json();
    userCount = license.value ?? null;
  } else {
    userCountError = `User count endpoint (license/approximateLicenseCount) returned ${licenseRes.status} ${licenseRes.statusText}; ratio could not be computed.`;
  }

  const ratio = userCount && userCount > 0 ? +(customFieldCount / userCount).toFixed(1) : null;

  let severity = 'info';
  if (ratio !== null && ratio > WARN_PER_USER) severity = 'warning';

  const summaryParts = [`${customFieldCount} custom fields`, `${issueTypeCount} issue types`];
  summaryParts.push(userCount !== null ? `~${userCount} users (${ratio}/user)` : 'user count unavailable');

  return {
    id: 'custom-field-volume',
    category: 'Fields',
    title: 'Custom Field & Issue Type Volume',
    severity,
    value: { customFieldCount, issueTypeCount, userCount, ratio },
    summary: summaryParts.join(', '),
    explanation:
      "A high number of custom fields or issue types relative to the user base is worth a closer look, but it is not a problem on its own: a complex team running many processes can genuinely need them. What matters is how many are duplicated or no longer used — see Custom Field Duplicates & Metrics for that evidence. (More than 2 fields per user is flagged for review; this line is provisional, pending Alluvium's own confirmed guidance.)",
    recommendation:
      severity === 'info'
        ? null
        : 'High volume for the size of the team: review with your Jira admins which fields are actively needed before deciding what to consolidate.',
    error: userCountError,
  };
}
