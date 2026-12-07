// Guild ranks run from lowest to highest. The names match the ESO roster ranks
// this guild uses and the Discord rank roles the bot keeps in step with them.
export const GUILD_RANK_KEYS = ['gangster', 'associate', 'soldier', 'capo', 'caporegime', 'consigliere', 'kingpin'];
// A blank or "everyone" minimum leaves the surface open to every approved account.
const GUILD_VISIBILITY_EVERYONE = 'everyone';

const aliases = {
  gangster: ['gangster', 'gangsters'],
  associate: ['associate', 'associates'],
  soldier: ['soldier', 'soldiers'],
  capo: ['capo', 'capos'],
  caporegime: ['caporegime', 'caporegimes', 'caporegieme', 'caporegiemes', 'capo regime', 'capo regimes'],
  consigliere: ['consigliere', 'consiglieri', 'consiglieres'],
  kingpin: ['kingpin', 'kingpins']
};
const keyFor = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const canonicalByAlias = new Map();
for (const [rank, names] of Object.entries(aliases)) {
  for (const name of names) canonicalByAlias.set(keyFor(name), rank);
}

export function normalizeGuildRank(value) {
  return canonicalByAlias.get(keyFor(value)) || '';
}

export function guildRankOrder(value) {
  return GUILD_RANK_KEYS.indexOf(normalizeGuildRank(value));
}

export function isEveryoneMinimum(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return !text || text === GUILD_VISIBILITY_EVERYONE || text === 'off' || text === 'none' || text === 'disabled';
}

export function normalizeMinimumGuildRank(value) {
  if (isEveryoneMinimum(value)) return GUILD_VISIBILITY_EVERYONE;
  // Keep an unrecognized value rather than turning it into a blank minimum, so a
  // hand-edited .env cannot accidentally open a gated surface to everyone.
  return normalizeGuildRank(value) || String(value).trim().toLowerCase();
}

// A member with no recognized rank is below every configured minimum. With no
// minimum (everyone), the surface stays visible to them as it does today.
export function guildRankAllows(rank, minimum) {
  if (isEveryoneMinimum(minimum)) return true;
  const required = guildRankOrder(minimum);
  const current = guildRankOrder(rank);
  return required >= 0 && current >= 0 && current >= required;
}

export function highestGuildRank(values = []) {
  let best = '';
  for (const value of values) {
    const rank = normalizeGuildRank(value);
    if (rank && guildRankOrder(rank) > guildRankOrder(best)) best = rank;
  }
  return best;
}

// Two sources answer the same question: the ESO roster rank of every linked,
// active character, and the Discord rank roles the member holds. Either can be
// missing (no linked character, roles not synced yet), so the highest wins.
export async function guildRankForDiscordUser(db, discordUserId, {log = () => {}} = {}) {
  const id = String(discordUserId || '').trim();
  if (!id) return '';
  const ranks = [];

  try {
    const [roster] = await db.execute(
      `SELECT roster.rank_name
       FROM guildsync_member_links links
       INNER JOIN guildsync_roster_members roster
         ON LOWER(TRIM(LEADING '@' FROM links.eso_account_name)) = LOWER(roster.account_name)
       WHERE links.discord_user_id = ? AND links.link_status = 'linked' AND roster.in_roster = 1`,
      [id]
    );
    for (const row of roster || []) ranks.push(row.rank_name);
  } catch (error) {
    // A deployment without links or a roster still uses Discord roles, but the
    // failure must not be mistaken for an unranked member.
    log(`Guild roster rank lookup failed: ${error.message}`);
  }

  try {
    const [roles] = await db.execute(
      `SELECT roles.role_name
       FROM discord_member_roles member_roles
       INNER JOIN discord_roles roles ON roles.role_id = member_roles.role_id
       WHERE member_roles.discord_id = ?`,
      [id]
    );
    for (const row of roles || []) ranks.push(row.role_name);
  } catch (error) {
    log(`Discord rank role lookup failed: ${error.message}`);
  }

  return highestGuildRank(ranks);
}

export function guildVisibilitySettings(env = process.env) {
  return {
    guildChatMinimum: normalizeMinimumGuildRank(env.GUILDSYNC_GUILD_CHAT_MIN_RANK),
    bankingOtherMinimum: normalizeMinimumGuildRank(env.GUILDSYNC_BANKING_OTHER_MIN_RANK)
  };
}

export async function guildVisibilityFor(db, discordUserId, env = process.env, {log = () => {}} = {}) {
  const settings = guildVisibilitySettings(env);
  const rank = await guildRankForDiscordUser(db, discordUserId, {log});
  return {
    guild_chat: guildRankAllows(rank, settings.guildChatMinimum),
    banking_other: guildRankAllows(rank, settings.bankingOtherMinimum)
  };
}
