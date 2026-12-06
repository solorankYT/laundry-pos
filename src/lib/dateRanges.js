export const BUSINESS_TIME_ZONE = 'Asia/Manila';
const DAY_MS = 24 * 60 * 60 * 1000;
const manilaDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_week', label: 'This Week' },
  { key: 'last_week', label: 'Last Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'custom', label: 'Custom Range' },
];

export function businessDateKey(date) {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  return manilaDay.format(new Date(date));
}

function calendarDay(key) {
  return new Date(`${key}T00:00:00Z`);
}

function addDays(key, days) {
  return new Date(calendarDay(key).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function monthStart(key, offset) {
  const date = calendarDay(key);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1))
    .toISOString().slice(0, 10);
}

function midnight(key) {
  return new Date(`${key}T00:00:00+08:00`);
}

function range(start, end, comparisonStart, comparisonEnd) {
  return {
    start: midnight(start),
    end: midnight(end),
    comparisonStart: midnight(comparisonStart),
    comparisonEnd: midnight(comparisonEnd),
  };
}

export function isValidCustomRange(custom) {
  return [custom?.start, custom?.end].every((day) => (
    typeof day === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(day)
      && Number.isFinite(calendarDay(day).getTime())
      && calendarDay(day).toISOString().slice(0, 10) === day
  )) && custom.start <= custom.end;
}

// All ranges start at Manila midnight. The end timestamps are exclusive.
export function getRangeForPreset(preset, custom = {}, now = new Date()) {
  const today = businessDateKey(now);
  switch (preset) {
    case 'today':
      return range(today, addDays(today, 1), addDays(today, -1), today);
    // Rolling periods that include today, compared with the same number of days before.
    case 'last_7_days':
    case 'last_30_days': {
      const days = preset === 'last_7_days' ? 7 : 30;
      const end = addDays(today, 1);
      const start = addDays(end, -days);
      return range(start, end, addDays(start, -days), start);
    }
    case 'yesterday':
      return range(addDays(today, -1), today, addDays(today, -2), addDays(today, -1));
    case 'this_week':
    case 'last_week': {
      const weekday = calendarDay(today).getUTCDay();
      const monday = addDays(today, -((weekday + 6) % 7));
      const start = preset === 'this_week' ? monday : addDays(monday, -7);
      return range(start, addDays(start, 7), addDays(start, -7), start);
    }
    case 'this_month':
    case 'last_month': {
      const current = preset === 'this_month' ? 0 : -1;
      return range(
        monthStart(today, current),
        monthStart(today, current + 1),
        monthStart(today, current - 1),
        monthStart(today, current),
      );
    }
    case 'custom': {
      if (!isValidCustomRange(custom)) throw new Error('Choose a valid date range.');
      const end = addDays(custom.end, 1);
      const length = (calendarDay(end) - calendarDay(custom.start)) / DAY_MS;
      return range(custom.start, end, addDays(custom.start, -length), custom.start);
    }
    default:
      throw new Error(`Unknown preset: ${preset}`);
  }
}

export function formatRangeLabel(start, end) {
  const lastDay = new Date(end.getTime() - 1);
  const formatter = new Intl.DateTimeFormat('en-PH', {
    timeZone: BUSINESS_TIME_ZONE, month: 'short', day: 'numeric', year: 'numeric',
  });
  return formatter.formatRange(start, lastDay);
}

export function formatDateShort(date) {
  const key = businessDateKey(date);
  return midnight(key).toLocaleDateString('en-PH', {
    timeZone: BUSINESS_TIME_ZONE, month: 'short', day: 'numeric',
  });
}

export function formatDateTime(value) {
  const date = new Date(value);
  return {
    date: date.toLocaleDateString('en-PH', {
      timeZone: BUSINESS_TIME_ZONE, month: 'short', day: 'numeric', year: 'numeric',
    }),
    time: date.toLocaleTimeString('en-PH', {
      timeZone: BUSINESS_TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true,
    }),
  };
}

export function formatPeso(amount) {
  return `₱${Number(amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Whole pesos when there are no centavos, for numbers people read at a glance.
export function formatPesoShort(amount) {
  return `₱${Number(amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

// The first and last calendar day of a range, as YYYY-MM-DD in Manila time.
export function rangeDayKeys({ start, end }) {
  return { start: businessDateKey(start), end: businessDateKey(new Date(end.getTime() - 1)) };
}

// ---- Dashboard periods: a selection is an inclusive pair of Manila day keys. ----

export function shiftDay(key, days) {
  return addDays(key, days);
}

export function todayKey(now = new Date()) {
  return businessDateKey(now);
}

export function daysBetween(startKey, endKey) {
  return Math.round((calendarDay(endKey) - calendarDay(startKey)) / DAY_MS) + 1;
}

function lastDayOfMonth(key) {
  return addDays(monthStart(key, 1), -1);
}

export const DASHBOARD_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last_7_days', label: 'Last 7 days' },
  { key: 'this_week', label: 'This week' },
  { key: 'last_week', label: 'Last week' },
  { key: 'last_30_days', label: 'Last 30 days' },
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
];

// The days a preset covers, never past today.
export function presetDays(preset, now = new Date()) {
  const today = todayKey(now);
  const keys = rangeDayKeys(getRangeForPreset(preset, {}, now));
  return { start: keys.start, end: keys.end > today ? today : keys.end };
}

export function matchPreset({ start, end }, now = new Date()) {
  return DASHBOARD_PRESETS.find(({ key }) => {
    const days = presetDays(key, now);
    return days.start === start && days.end === end;
  })?.key ?? null;
}

// A whole calendar month, or the month so far when it is the current one.
function isMonthSpan({ start, end }, today) {
  if (start.slice(8) !== '01' || start.slice(0, 7) !== end.slice(0, 7)) return false;
  return end === lastDayOfMonth(start) || end === today;
}

// The same number of days just before, or the same days of the previous month.
export function comparisonDays(days, now = new Date()) {
  const today = todayKey(now);
  if (isMonthSpan(days, today)) {
    const start = monthStart(days.start, -1);
    if (days.end === lastDayOfMonth(days.start)) return { start, end: lastDayOfMonth(start) };
    const end = addDays(start, Math.min(daysBetween(days.start, days.end), daysBetween(start, lastDayOfMonth(start))) - 1);
    return { start, end };
  }
  const length = daysBetween(days.start, days.end);
  return { start: addDays(days.start, -length), end: addDays(days.start, -1) };
}

const monthName = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'long' });

// "yesterday", "the 7 days before", "November", "the same days in November".
export function comparisonLabel(days, now = new Date()) {
  const today = todayKey(now);
  const length = daysBetween(days.start, days.end);
  if (isMonthSpan(days, today)) {
    const previous = monthName.format(calendarDay(monthStart(days.start, -1)));
    return days.end === lastDayOfMonth(days.start) ? previous : `the same days in ${previous}`;
  }
  if (length === 1) return days.start === today ? 'yesterday' : 'the day before';
  const monday = calendarDay(days.start).getUTCDay() === 1;
  if (length === 7 && monday) return 'the week before';
  return `the ${length} days before`;
}

// Timestamps for the dashboard: the chosen days plus the comparison days (end exclusive).
export function getDaysRange(days, now = new Date()) {
  const previous = comparisonDays(days, now);
  return {
    start: midnight(days.start),
    end: midnight(addDays(days.end, 1)),
    comparisonStart: midnight(previous.start),
    comparisonEnd: midnight(addDays(previous.end, 1)),
  };
}

// The period just before or after: by month for whole months, otherwise by the same length.
export function stepDays(days, direction, now = new Date()) {
  const today = todayKey(now);
  if (isMonthSpan(days, today)) {
    const start = monthStart(days.start, direction);
    if (start > today) return null;
    const end = lastDayOfMonth(start);
    return { start, end: end > today ? today : end };
  }
  const length = daysBetween(days.start, days.end);
  const start = addDays(days.start, direction * length);
  if (start > today) return null;
  const end = addDays(days.end, direction * length);
  return { start, end: end > today ? today : end };
}

const shortDay = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const shortDayYear = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const weekdayDay = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

// "Wed, Dec 3", "Nov 30 – Dec 6", "Dec 28, 2025 – Jan 3, 2026".
export function formatDays({ start, end }, now = new Date()) {
  const year = todayKey(now).slice(0, 4);
  if (start === end) {
    return start.slice(0, 4) === year ? weekdayDay.format(calendarDay(start)) : shortDayYear.format(calendarDay(start));
  }
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  if (startYear === year && endYear === year) {
    return `${shortDay.format(calendarDay(start))} – ${shortDay.format(calendarDay(end))}`;
  }
  const first = startYear === endYear ? shortDay : shortDayYear;
  return `${first.format(calendarDay(start))} – ${shortDayYear.format(calendarDay(end))}`;
}

// Monday-first weeks covering a month: arrays of 7 day keys (null outside the month).
export function monthWeeks(monthKey) {
  const first = `${monthKey}-01`;
  const last = lastDayOfMonth(first);
  const lead = (calendarDay(first).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: lead }, () => null);
  for (let key = first; key <= last; key = addDays(key, 1)) cells.push(key);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

export function shiftMonth(monthKey, offset) {
  return monthStart(`${monthKey}-01`, offset).slice(0, 7);
}

export function formatMonth(monthKey) {
  return new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'long', year: 'numeric' })
    .format(calendarDay(`${monthKey}-01`));
}

export function dayKeyMidnight(key) {
  return midnight(key);
}
