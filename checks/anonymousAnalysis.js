// Shared by checks/cloud/ and checks/dc/ anonymousPermissions: the finding built from the list of
// spaces that allow anonymous (not-logged-in) access.
const MAX_LISTED = 50;

export const ANONYMOUS_ID = 'anonymous-permissions';

export function buildAnonymousFinding({ total, anonymousKeys }) {
  const n = anonymousKeys.length;
  return {
    id: ANONYMOUS_ID,
    category: 'Confluence',
    title: 'Anonymous Access',
    severity: n > 0 ? 'warning' : 'info',
    value: { confluence: true, total, anonymousSpaces: n, spaces: anonymousKeys.slice(0, MAX_LISTED) },
    summary: n > 0
      ? `${n} of ${total} Confluence spaces allow anonymous access`
      : `No Confluence spaces (of ${total}) allow anonymous access`,
    explanation:
      'Spaces that anyone can read without logging in are a security and privacy decision. Atlassian Cloud and your current site may not behave the same way, so each one should be kept or closed on purpose rather than carried across by default. Only space-level access can be read here; the site-wide anonymous-access setting is not exposed to this scan.',
    recommendation: n > 0 ? 'Review each space with anonymous access and decide whether to keep it open in the cloud.' : null,
    error: null,
  };
}
