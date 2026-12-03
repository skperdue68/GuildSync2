// System-wide diagnostics are not guild administration. A GuildSync admin must also be
// named in GUILDSYNC_SYSTEM_ADMIN_IDS by the deployment, so one guild administrator cannot
// grant themselves access to every service's logs and health.
export const SYSTEM_ADMIN_IDS_SETTING = 'GUILDSYNC_SYSTEM_ADMIN_IDS';
export const SYSTEM_ADMIN_REQUIRED = 'System administrator access is required to view system diagnostics.';

export function parseSystemAdminIds(env = process.env) {
 const values = String(env[SYSTEM_ADMIN_IDS_SETTING] || '').split(/[\s,]+/).filter(Boolean);
 const ids = new Set(), invalid = [];
 for (const value of values) {
  if (/^\d{1,32}$/.test(value)) ids.add(value);
  else if (invalid.length < 20) invalid.push(value.slice(0, 32));
 }
 return { ids: [...ids], invalid };
}

export function createSystemAdminAccess({ loginDB, roleViews, env = process.env } = {}) {
 const parsed = parseSystemAdminIds(env), allowed = new Set(parsed.ids);
 const fail = message => { const error = new Error(message || SYSTEM_ADMIN_REQUIRED); error.status = 403; return error; };

 // Every call re-reads the account: a cached admin claim or socket role is not authority.
 async function authorize({ userId, roleViewId = '', switched = false, claims = null } = {}) {
  if (!allowed.size) throw fail('System administrator access is not configured on this server.');
  const id = String(userId ?? '').trim();
  if (!/^\d{1,32}$/.test(id)) throw fail();
  if (switched) throw fail('System diagnostics are unavailable while another account is in use.');
  if (claims) {
   if (String(claims.sub ?? '') !== id || claims.role !== 'admin' || claims.user_switch?.active) throw fail();
  }
  if (!allowed.has(id)) throw fail();
  let rows;
  try {
   [rows] = await loginDB.execute('SELECT role, allowed FROM guildsync_users WHERE discord_user_id = ? LIMIT 1', [id]);
  } catch {
   throw fail('System administrator access could not be verified.');
  }
  if (Number(rows?.[0]?.allowed) !== 1) throw fail();
  const actualRole = rows[0].role;
  const role = roleViews?.effective(roleViewId, actualRole) || actualRole;
  if (actualRole !== 'admin' || role !== 'admin') throw fail();
  return { userId: id, role, actualRole };
 }

 // One boolean for clients that must not offer the diagnostics destinations. It is
 // advisory: every request and live subscription still runs authorize().
 async function capability(claims, roleViewId = '') {
  try {
   await authorize({ userId: claims?.sub, claims, roleViewId, switched: Boolean(claims?.user_switch?.active) });
   return true;
  } catch {
   return false;
  }
 }

 return { configured: allowed.size > 0, ids: parsed.ids, invalid: parsed.invalid, authorize, capability };
}
