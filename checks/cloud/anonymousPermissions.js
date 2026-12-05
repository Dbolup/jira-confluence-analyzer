import fetch from 'node-fetch';
import { noConfluenceFinding } from '../noConfluence.js';
import { buildAnonymousFinding, ANONYMOUS_ID } from '../anonymousAnalysis.js';

// UNVERIFIED AGAINST A REAL SITE. Relies on Confluence's v1 space expand=permissions, where each
// permission carries an `anonymousAccess` flag. Listing permissions needs space-admin rights, so a
// space with no `permissions` array is "unknown", not "closed": if none of the spaces expose them
// the check throws (shown as "Not assessed") instead of reporting a false all-clear.
const PAGE_SIZE = 100;
const MAX_PAGES = 30;

export default async function anonymousPermissions({ headers, confluenceBaseUrl }) {
  const spaces = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await fetch(`${confluenceBaseUrl}/space?limit=${PAGE_SIZE}&start=${page * PAGE_SIZE}&expand=permissions`, { headers });
    if (r.status === 404) return noConfluenceFinding(ANONYMOUS_ID, 'Anonymous Access');
    if (!r.ok) throw new Error(`space permissions ${r.status} ${r.statusText}`);
    const data = await r.json();
    const results = data.results || [];
    spaces.push(...results);
    if (results.length < PAGE_SIZE) break;
  }

  const readable = spaces.filter((s) => Array.isArray(s.permissions));
  if (spaces.length > 0 && readable.length === 0) {
    throw new Error('Space permissions were not returned for any space (space-admin rights are needed to read them).');
  }
  const anonymousKeys = readable
    .filter((s) => s.permissions.some((p) => p.anonymousAccess === true))
    .map((s) => s.key);

  const finding = buildAnonymousFinding({ total: spaces.length, anonymousKeys });
  if (readable.length < spaces.length) {
    finding.error = `Permissions could not be read for ${spaces.length - readable.length} of ${spaces.length} spaces, so the count may be low.`;
  }
  return finding;
}
