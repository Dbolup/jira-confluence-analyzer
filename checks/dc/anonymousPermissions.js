import { noConfluenceFinding } from '../noConfluence.js';
import { buildAnonymousFinding, ANONYMOUS_ID } from '../anonymousAnalysis.js';

// UNVERIFIED AGAINST A REAL INSTANCE. In Confluence's spacepermissions table an anonymous grant is
// a row with neither a group nor a user. The user column is `permusername` on some versions and
// `permuserkey` on others, so a missing-column error retries with the other name.
const isMissingTable = (e) => e?.code === '42P01' || e?.code === 'ER_NO_SUCH_TABLE' || e?.errno === 1146;
const isMissingColumn = (e) => e?.code === '42703' || e?.code === 'ER_BAD_FIELD_ERROR' || e?.errno === 1054;

const anonymousQuery = (userColumn) => `
  SELECT DISTINCT s.spacekey as spacekey
  FROM spacepermissions sp
  JOIN spaces s ON s.spaceid = sp.spaceid
  WHERE sp.permtype = 'VIEWSPACE' AND sp.permgroupname IS NULL AND sp.${userColumn} IS NULL
    AND (s.spacestatus = 'CURRENT' OR s.spacestatus IS NULL)
`;

export default async function anonymousPermissions({ db }) {
  let totalRows, anonRows;
  try {
    totalRows = await db.query("SELECT count(*) as cnt FROM spaces WHERE spacestatus = 'CURRENT' OR spacestatus IS NULL");
    try {
      anonRows = await db.query(anonymousQuery('permusername'));
    } catch (e) {
      if (!isMissingColumn(e)) throw e;
      anonRows = await db.query(anonymousQuery('permuserkey'));
    }
  } catch (e) {
    // A Jira database has no Confluence tables: not applicable, not a failure.
    if (isMissingTable(e)) return noConfluenceFinding(ANONYMOUS_ID, 'Anonymous Access');
    throw e;
  }
  return buildAnonymousFinding({
    total: Number(totalRows[0]?.cnt ?? 0),
    anonymousKeys: anonRows.map((r) => r.spacekey),
  });
}
