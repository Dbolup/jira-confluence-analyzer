import { jsmProjectIds, quoteIdent } from './jsmCommon.js';
import { buildRequestTypesFinding, noJsmFinding } from '../jsmAnalysis.js';

// UNVERIFIED AGAINST A LIVE DATABASE. Request types and portals live in JSM's Active Objects
// tables: AO_54307E_VIEWPORTFORM (request types) and AO_54307E_VIEWPORT (portals). If the names
// differ on this version, the query fails and the check reports "Not assessed" with the error.
export default async function jsmRequestTypes(ctx) {
  const ids = await jsmProjectIds(ctx);
  if (!ids.length) return noJsmFinding('jsm-request-types');
  const q = quoteIdent(ctx);
  const rows = await ctx.db.query(
    `SELECT f.${q('NAME')} AS form_name, v.${q('NAME')} AS portal_name, v.${q('ID')} AS portal_id
     FROM ${q('AO_54307E_VIEWPORTFORM')} f JOIN ${q('AO_54307E_VIEWPORT')} v ON f.${q('VIEWPORT_ID')} = v.${q('ID')}`
  );
  const types = rows.map((r) => ({ name: r.form_name, portal: r.portal_name }));
  const serviceDesks = new Set(rows.map((r) => r.portal_id)).size;
  return buildRequestTypesFinding({ jsmProjects: ids.length, serviceDesks, types });
}
