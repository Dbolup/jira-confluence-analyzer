// The finding for a Confluence check on an instance without Confluence (Cloud: the space endpoint
// returns 404; DC: the database has no `spaces` table). Not applicable, rather than a check that
// failed: the report drops it (`value.confluence === false`). Pure, so the DC checks can share it
// without pulling in node-fetch. Defaults to the archived-and-personal-spaces check's identity.
export function noConfluenceFinding(id = 'archived-personal-spaces', title = 'Archived & Personal Spaces') {
  return {
    id,
    category: 'Confluence',
    title,
    severity: 'info',
    value: { confluence: false, total: 0, archived: 0, personal: 0 },
    summary: "Confluence isn't on this instance",
    explanation: 'No Confluence was found on this instance, so there is nothing to scope here.',
    recommendation: null,
    error: null,
  };
}
