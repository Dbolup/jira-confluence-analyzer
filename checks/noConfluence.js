// The archived-and-personal-spaces finding for an instance without Confluence (Cloud: the space
// endpoint returns 404; DC: the database has no `spaces` table). Not applicable, rather than a
// check that failed: the report drops it (`value.confluence === false`). Pure, so the DC check
// can share it without pulling in node-fetch.
export function noConfluenceFinding() {
  return {
    id: 'archived-personal-spaces',
    category: 'Confluence',
    title: 'Archived & Personal Spaces',
    severity: 'info',
    value: { confluence: false, total: 0, archived: 0, personal: 0 },
    summary: "Confluence isn't on this instance",
    explanation: 'No Confluence was found on this instance, so there are no spaces to scope.',
    recommendation: null,
    error: null,
  };
}
