// ESO item links carry display codes in the name. `^n` marks the name, `^p`/`^m` are other
// name variants, and a plural flag such as `^ns` or `^ps` tells the game the noun keeps its
// singular form when counted ("Raw Ancestor Silk^ns" is "5 Raw Ancestor Silk"). The codes are
// formatting, never part of the name, so they are stripped before a sale is stored or shown.
const ESO_NAME_CODE = /\^[A-Za-z0-9]+/g;

export function cleanItemName(value) {
  return String(value ?? '').replace(ESO_NAME_CODE, '').replace(/\s+/g, ' ').trim();
}

// Rows written before the addon stripped the codes still carry them. Rewrite the distinct
// names that have one; running this again finds nothing to do.
export async function normalizeStoredTraderItemNames(db, { log = () => {} } = {}) {
  const [rows] = await db.execute("SELECT DISTINCT item_name FROM guildsync_trader_entries WHERE item_name LIKE '%^%'");
  let updated = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const stored = String(row?.item_name ?? '');
    const clean = cleanItemName(stored).slice(0, 255);
    if (!clean || clean === stored) continue;
    const [result] = await db.execute('UPDATE guildsync_trader_entries SET item_name=? WHERE item_name=?', [clean, stored]);
    updated += Number(result?.affectedRows) || 0;
  }
  if (updated) log(`Normalized ${updated} trader item name(s) recorded with ESO display codes.`);
  return { updated };
}
