import fetch from 'node-fetch';
import { buildAssetsFinding, notProvided } from '../ubpAnalysis.js';

// UNVERIFIED AGAINST A REAL SITE. Assets object counts via the public Assets REST API:
//   workspace id: GET <site>/rest/servicedeskapi/assets/workspace
//   schemas:      GET api.atlassian.com/jsm/assets/workspace/<id>/v1/objectschema/list
//   types:        GET …/objectschema/<schemaId>/objecttypes/flat   (objectCount per type)
//   growth:       POST …/object/aql  { qlQuery: 'objectSchemaId = X AND Created > now(-90d)' } → total
// No workspace (no Assets on the site) → "not provided", which the report leaves out. A failing
// growth query only drops the growth figure; the counts still stand.
const MAX_SCHEMAS = 15;

export default async function ubpAssets(ctx) {
  const { headers, jiraBaseUrl } = ctx;
  const siteBase = jiraBaseUrl.replace(/\/rest\/api\/3$/, '');
  const w = await fetch(`${siteBase}/rest/servicedeskapi/assets/workspace`, { headers });
  if (w.status === 404) return notProvided('ubp-assets', 'Assets is not enabled on this site.');
  if (!w.ok) throw new Error(`assets/workspace ${w.status} ${w.statusText}`);
  const workspaceId = (await w.json()).values?.[0]?.workspaceId;
  if (!workspaceId) return notProvided('ubp-assets', 'Assets is not enabled on this site.');

  const api = `https://api.atlassian.com/jsm/assets/workspace/${workspaceId}/v1`;
  const list = await fetch(`${api}/objectschema/list?maxResults=100`, { headers });
  if (!list.ok) throw new Error(`objectschema/list ${list.status} ${list.statusText}`);
  const raw = (await list.json()).values || [];

  const count = async (qlQuery) => {
    const r = await fetch(`${api}/object/aql?startAt=0&maxResults=1&includeAttributes=false`, { method: 'POST', headers, body: JSON.stringify({ qlQuery }) });
    if (!r.ok) return null;
    const d = await r.json();
    return typeof d.total === 'number' ? d.total : null;
  };

  let growthFailed = false;
  const schemas = await Promise.all(raw.slice(0, MAX_SCHEMAS).map(async (s) => {
    let types = [];
    const t = await fetch(`${api}/objectschema/${s.id}/objecttypes/flat`, { headers });
    if (t.ok) types = await t.json();
    const [created30, created90] = await Promise.all([
      count(`objectSchemaId = ${s.id} AND Created > now(-30d)`),
      count(`objectSchemaId = ${s.id} AND Created > now(-90d)`),
    ]);
    if (created90 == null) growthFailed = true;
    return {
      name: s.name, key: s.objectSchemaKey || null, objects: s.objectCount ?? 0, types: s.objectTypeCount ?? types.length,
      emptyTypes: (Array.isArray(types) ? types : []).filter((x) => !x.objectCount).map((x) => x.name),
      created30, created90,
    };
  }));
  return buildAssetsFinding({
    schemas,
    allowance: ctx.usage?.allowances?.objects ?? null,
    prices: ctx.usage?.prices || {},
    error: growthFailed ? 'Monthly growth could not be read for every schema (AQL by creation date); counts are unaffected.' : (raw.length > MAX_SCHEMAS ? `Showing the first ${MAX_SCHEMAS} of ${raw.length} schemas.` : null),
  });
}
