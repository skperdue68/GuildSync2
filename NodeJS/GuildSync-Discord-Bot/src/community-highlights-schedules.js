// Automatic highlight posts run on Eastern wall-clock times so a guild's schedule does
// not drift with daylight saving. Occurrences are compared as local YYYY-MM-DDTHH:MM
// keys, which avoids converting a wall time to UTC and back on every check.
export const EASTERN_ZONE = 'America/New_York';

const wallClock = new Intl.DateTimeFormat('en-US', {
  timeZone: EASTERN_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const stampFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: EASTERN_ZONE,
  month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
});

const pad = value => String(value).padStart(2, '0');
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export function formatEasternStamp(timestamp) {
  return Number.isFinite(Number(timestamp)) ? stampFormat.format(new Date(Number(timestamp))) : '';
}

function wallTime(now = Date.now()) {
  const parts = Object.fromEntries(wallClock.formatToParts(new Date(Number(now)))
    .filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  const year = Number(parts.year), month = Number(parts.month), day = Number(parts.day);
  const hour = Number(parts.hour), minute = Number(parts.minute);
  return {
    year, month, day, hour, minute,
    minutes: hour * 60 + minute,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  };
}

const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function addDays(date, offset) {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + offset));
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

function addMonths(date, offset) {
  const shifted = new Date(Date.UTC(date.year, date.month - 1 + offset, 1));
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1 };
}

const keyFor = (date, time) => `${date.year}-${pad(date.month)}-${pad(date.day)}T${time}`;
const minuteOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// Changing when or where a schedule posts is a new schedule from the state's point of
// view: it adopts the latest occurrence instead of treating the edit as a missed post.
// Enabled is included so turning a schedule back on also waits for the next slot.
export const scheduleFingerprint = schedule => JSON.stringify([
  String(schedule?.channelId || ''), String(schedule?.card || ''),
  String(schedule?.frequency || ''), String(schedule?.time || ''),
  schedule?.frequency === 'weekly' ? (schedule.weekdays || []).join(',') : '',
  schedule?.frequency === 'monthly' ? Number(schedule.dayOfMonth) || 0 : '',
  schedule?.enabled === false ? 0 : 1
]);

// Two rows with the same channel, card and moment would post the same card twice.
const scheduleIdentity = schedule => JSON.stringify([
  String(schedule?.channelId || ''), String(schedule?.card || ''),
  String(schedule?.frequency || ''), String(schedule?.time || ''),
  schedule?.frequency === 'weekly' ? (schedule.weekdays || []).join(',') : '',
  schedule?.frequency === 'monthly' ? Number(schedule.dayOfMonth) || 0 : ''
]);

// The most recent occurrence at or before now, not the next one. A missed occurrence
// is posted once when the bot comes back, then the schedule waits for its next slot.
export function latestScheduleOccurrence(schedule, now = Date.now()) {
  if (!schedule || !timePattern.test(String(schedule.time || ''))) return null;
  const local = wallTime(now);
  const target = minuteOf(schedule.time);

  if (schedule.frequency === 'daily') {
    const date = local.minutes >= target ? { year: local.year, month: local.month, day: local.day }
      : addDays(local, -1);
    return { key: keyFor(date, schedule.time) };
  }

  if (schedule.frequency === 'weekly') {
    const weekdays = Array.isArray(schedule.weekdays) ? schedule.weekdays : [];
    // Seven days back covers the case where today is the only selected weekday and
    // its time has not arrived yet; the latest occurrence is then last week.
    for (let offset = 0; offset <= 7; offset++) {
      const date = addDays(local, -offset);
      if (!weekdays.includes(new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay())) continue;
      if (offset === 0 && local.minutes < target) continue;
      return { key: keyFor(date, schedule.time) };
    }
    return null;
  }

  if (schedule.frequency === 'monthly') {
    const day = Number(schedule.dayOfMonth);
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    for (let offset = 0; offset <= 12; offset++) {
      const month = addMonths(local, -offset);
      if (day > daysInMonth(month.year, month.month)) continue;
      // Today's slot only counts once its time has passed; a later day this month is
      // still in the future and must roll back to the previous valid month.
      if (offset === 0 && (day > local.day || (day === local.day && local.minutes < target))) continue;
      return { key: keyFor({ ...month, day }, schedule.time) };
    }
  }

  return null;
}

// The same shape the backend validates, normalized again so an edited env value or
// an older saved override cannot start a malformed worker.
export function parseHighlightsSchedules(value) {
  let list;
  try {
    list = typeof value === 'string' ? JSON.parse(value || '[]') : value;
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];

  const ids = new Set(), identities = new Set();
  return list.flatMap(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const id = String(entry.id || '').trim();
    const channelId = String(entry.channelId || '').trim();
    const card = String(entry.card || '').trim().toLowerCase();
    const time = String(entry.time || '').trim();
    const frequency = ['daily', 'weekly', 'monthly'].includes(entry.frequency) ? entry.frequency : null;
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || ids.has(id)
      || !/^[1-9]\d{0,31}$/.test(channelId)
      || !/^[a-z0-9-]+$/.test(card) || !frequency || !timePattern.test(time)) return [];
    const enabled = !(entry.enabled === false || String(entry.enabled ?? '').trim().toLowerCase() === 'false');
    const schedule = { id, enabled, channelId, card, frequency, time };
    if (frequency === 'weekly') {
      const weekdays = [...new Set((Array.isArray(entry.weekdays) ? entry.weekdays : []).map(Number))]
        .filter(day => Number.isInteger(day) && day >= 0 && day <= 6).sort((a, b) => a - b);
      if (!weekdays.length) return [];
      schedule.weekdays = weekdays;
    }
    if (frequency === 'monthly') {
      const dayOfMonth = Number(entry.dayOfMonth);
      if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) return [];
      schedule.dayOfMonth = dayOfMonth;
    }
    if (identities.has(scheduleIdentity(schedule))) return [];
    ids.add(id);
    identities.add(scheduleIdentity(schedule));
    return [schedule];
  });
}
