import crypto from 'node:crypto';

/**
 * Pure timezone, sending-window, and inbox capacity helpers shared by the
 * scheduler and health monitor.
 *
 * IMPORTANT: This module must NEVER import any mail, SMTP, IMAP, SMS, or push transport.
 */

const formatterCache = new Map();

/**
 * Computes a deterministic randomized pacing delay (in seconds) in [minDelaySec, maxDelaySec]
 * anchored to `(inboxId, lastSentMs)`. The delay stays constant across every due lead and
 * every scheduler tick until the inbox actually sends its next email, preventing repeated
 * re-rolls from collapsing spacing down to `minDelaySec`.
 */
export function computeStableInboxDelaySec({ inboxId, lastSentMs, minDelaySec = 0, maxDelaySec = 0 }) {
  const lo = Math.max(0, Number.isFinite(Number(minDelaySec)) ? Number(minDelaySec) : 0);
  const hi = Math.max(lo, Number.isFinite(Number(maxDelaySec)) ? Number(maxDelaySec) : lo);
  if (hi <= lo) return lo;
  const hash = crypto
    .createHash('sha256')
    .update(`${String(inboxId || '')}:${String(lastSentMs || 0)}`)
    .digest();
  const fraction = hash.readUInt32BE(0) / 0x1_0000_0000;
  return lo + fraction * (hi - lo);
}

function getFormatter(timeZone) {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * Returns `{ weekday: 'Mon', timeMinutes: 570, hour: 9, dateKey: '2026-11-29' }` in the given IANA timezone.
 */
export function getZonedClock(date, timeZone = 'UTC') {
  const tz = timeZone || 'UTC';
  let parts;
  try {
    parts = getFormatter(tz).formatToParts(date);
  } catch {
    parts = getFormatter('UTC').formatToParts(date);
  }

  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const hour = Number(map.hour === '24' ? 0 : map.hour);
  const minute = Number(map.minute);
  return {
    weekday: map.weekday,
    timeMinutes: hour * 60 + minute,
    hour,
    dateKey: `${map.year}-${map.month}-${map.day}`,
  };
}

export function parseHhMm(str, fallbackMinutes) {
  const match = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallbackMinutes;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function resolveEffectiveTimezone(campaign, lead) {
  return campaign?.timezone_mode === 'per_lead' && lead?.timezone
    ? lead.timezone
    : campaign?.timezone || 'UTC';
}

export function isWithinSendingWindow(campaign, lead, now) {
  const tz = resolveEffectiveTimezone(campaign, lead);
  const clock = getZonedClock(now, tz);
  const allowedDays = Array.isArray(campaign?.sending_days_json)
    ? campaign.sending_days_json
    : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  if (!allowedDays.includes(clock.weekday)) {
    return { allowed: false, reason: `outside_day:${clock.weekday}`, dateKey: clock.dateKey };
  }

  const startMin = parseHhMm(campaign?.window_start, 9 * 60);
  const endMin = parseHhMm(campaign?.window_end, 17 * 60);

  if (clock.timeMinutes < startMin || clock.timeMinutes > endMin) {
    return { allowed: false, reason: 'outside_window', dateKey: clock.dateKey };
  }

  return { allowed: true, dateKey: clock.dateKey, startMin, endMin, clock };
}

/**
 * Computes how many minutes of allowed campaign sending window have elapsed
 * between `dueMs` and `now` in the lead/campaign timezone (capped once it reaches `stopAtMinutes`).
 * Returns 0 if `now` is not currently inside an allowed sending window.
 */
export function getOpenWindowMinutesSinceDue(campaign, lead, dueMs, now, stopAtMinutes = 120) {
  const nowMs = now.getTime();
  if (!Number.isFinite(dueMs) || dueMs > nowMs) return 0;

  const check = isWithinSendingWindow(campaign, lead, now);
  if (!check.allowed) return 0;

  const tz = resolveEffectiveTimezone(campaign, lead);
  const allowedDays = Array.isArray(campaign?.sending_days_json)
    ? campaign.sending_days_json
    : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const { startMin, endMin, clock: nowClock } = check;
  const dueClock = getZonedClock(new Date(dueMs), tz);

  // Due on the exact same local calendar day
  if (dueClock.dateKey === nowClock.dateKey) {
    const effectiveStart = Math.max(startMin, dueClock.timeMinutes);
    return Math.max(0, nowClock.timeMinutes - effectiveStart);
  }

  // Due on an earlier day: start with minutes elapsed in today's open window
  let elapsed = Math.max(0, nowClock.timeMinutes - startMin);
  if (elapsed >= stopAtMinutes) return elapsed;

  // Walk backwards day-by-day (up to 7 previous days) summing open-window overlap
  const dayStepMs = 86_400_000;
  let seenDateKey = nowClock.dateKey;
  for (let offset = 1; offset <= 7; offset += 1) {
    const probeDate = new Date(nowMs - offset * dayStepMs);
    const probeClock = getZonedClock(probeDate, tz);
    if (probeClock.dateKey === seenDateKey) continue;
    seenDateKey = probeClock.dateKey;

    if (probeClock.dateKey < dueClock.dateKey) break;

    if (allowedDays.includes(probeClock.weekday)) {
      if (probeClock.dateKey === dueClock.dateKey) {
        const effectiveStart = Math.max(startMin, dueClock.timeMinutes);
        elapsed += Math.max(0, endMin - effectiveStart);
        break;
      }
      elapsed += Math.max(0, endMin - startMin);
    }

    if (elapsed >= stopAtMinutes) break;
  }

  return elapsed;
}

/**
 * Computes effective inbox daily cap accounting for warm-up ramp.
 * Fail-safe: invalid, missing, or future warmup start dates fall back to the lowest
 * start cap (never NaN / unlimited).
 */
export function getEffectiveInboxCap(inbox, campaign, now) {
  const rawDailyCap = Number(inbox.daily_cap ?? 30);
  let cap = Number.isFinite(rawDailyCap) && rawDailyCap >= 0 ? rawDailyCap : 30;

  if (inbox.warmup_enabled) {
    const rawStartCap = Number(inbox.warmup_start_cap ?? 5);
    const startCap = Number.isFinite(rawStartCap) && rawStartCap > 0 ? rawStartCap : 5;
    const rawIncrement = Number(inbox.warmup_increment_per_day ?? 3);
    const increment = Number.isFinite(rawIncrement) && rawIncrement >= 0 ? rawIncrement : 3;

    const parsedStartMs = inbox.warmup_start_date ? new Date(inbox.warmup_start_date).getTime() : NaN;
    const daysElapsed = Number.isFinite(parsedStartMs)
      ? Math.max(0, Math.floor((now.getTime() - parsedStartMs) / 86_400_000))
      : 0;
    const rampedCap = startCap + daysElapsed * increment;
    cap = Math.min(cap, rampedCap);
  }

  const perInboxCap = Number(campaign?.per_inbox_daily_cap ?? 0);
  if (Number.isFinite(perInboxCap) && perInboxCap > 0) {
    cap = Math.min(cap, perInboxCap);
  }

  return Number.isFinite(cap) ? Math.max(0, cap) : 0;
}

export function getNormalizedInboxSentToday(inbox, todayDateKey) {
  if (inbox.sent_today_date !== todayDateKey) return 0;
  return Number(inbox.sent_today || 0);
}

export function inboxDayKey(inbox, now) {
  return getZonedClock(now, inbox?.timezone || 'UTC').dateKey;
}

export function inboxHourKey(inbox, now) {
  const clock = getZonedClock(now, inbox?.timezone || 'UTC');
  return `${clock.dateKey}T${String(clock.hour).padStart(2, '0')}`;
}

export function sentThisHour(inbox, now) {
  if (inbox.sent_hour_key !== inboxHourKey(inbox, now)) return 0;
  return Number(inbox.sent_this_hour || 0);
}

export function inboxHasCapacity(inbox, campaign, now) {
  const dayKey = inboxDayKey(inbox, now);
  const cap = getEffectiveInboxCap(inbox, campaign, now);
  if (getNormalizedInboxSentToday(inbox, dayKey) >= cap) return false;
  const hourlyCap = Number(inbox.hourly_cap ?? 10);
  if (hourlyCap > 0 && sentThisHour(inbox, now) >= hourlyCap) return false;
  return true;
}

export function resolveWarmupStartDate(rawDate, fallbackIso) {
  const trimmed = String(rawDate || '').trim();
  if (!trimmed) return fallbackIso;
  const parsed = new Date(trimmed).getTime();
  if (!Number.isFinite(parsed)) {
    throw new Error(
      'Invalid warmup_start_date value. Provide a valid ISO date/time string or leave it blank to start the gradual ramp today.'
    );
  }
  return new Date(parsed).toISOString();
}

/**
 * Applies a PATCH update to an inbox record, ensuring that turning warm-up ON later
 * restarts the ramp from today's lowest start cap and repairing invalid start dates.
 */
export function buildPatchedInbox(existing, body, now = new Date()) {
  const nowIso = now.toISOString();
  const nextWarmupEnabled =
    body.warmup_enabled !== undefined ? Boolean(body.warmup_enabled) : Boolean(existing.warmup_enabled);

  let nextWarmupStartDate = existing.warmup_start_date || '';
  if (body.warmup_start_date !== undefined && String(body.warmup_start_date).trim() !== '') {
    nextWarmupStartDate = resolveWarmupStartDate(body.warmup_start_date, nowIso);
  } else if (nextWarmupEnabled && !existing.warmup_enabled) {
    // Turning warmup ON later must restart the ramp from day 0 (warmup_start_cap)
    nextWarmupStartDate = nowIso;
  } else if (nextWarmupEnabled) {
    const existingMs = nextWarmupStartDate ? new Date(nextWarmupStartDate).getTime() : NaN;
    if (!Number.isFinite(existingMs)) {
      nextWarmupStartDate = nowIso;
    }
  }

  return {
    ...existing,
    display_name: body.display_name ?? existing.display_name,
    status: body.status ?? existing.status,
    daily_cap: body.daily_cap !== undefined ? Number(body.daily_cap) : existing.daily_cap,
    hourly_cap: body.hourly_cap !== undefined ? Number(body.hourly_cap) : (existing.hourly_cap || 10),
    timezone: body.timezone ?? (existing.timezone || 'UTC'),
    warmup_enabled: nextWarmupEnabled,
    warmup_start_date: nextWarmupStartDate,
    warmup_start_cap: body.warmup_start_cap !== undefined ? Number(body.warmup_start_cap) : existing.warmup_start_cap,
    warmup_increment_per_day:
      body.warmup_increment_per_day !== undefined
        ? Number(body.warmup_increment_per_day)
        : existing.warmup_increment_per_day,
    consecutive_errors: body.status === 'active' ? 0 : existing.consecutive_errors,
    pause_reason: body.status === 'active' ? '' : body.pause_reason ?? existing.pause_reason,
    credentials_json: body.credentials ?? existing.credentials_json,
  };
}
