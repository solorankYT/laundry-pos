import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';

import {
  DASHBOARD_PRESETS,
  dayKeyMidnight,
  daysBetween,
  formatDays,
  formatMonth,
  formatPesoShort,
  matchPreset,
  monthWeeks,
  presetDays,
  shiftDay,
  shiftMonth,
  stepDays,
  todayKey,
} from '../../lib/dateRanges';
import { fetchDailyCollections } from '../../lib/dashboardData';

function useMedia(query) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

const WEEKDAY_LETTERS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const longDay = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

function periodTitle(days) {
  const preset = matchPreset(days);
  if (preset) return DASHBOARD_PRESETS.find(({ key }) => key === preset).label;
  const length = daysBetween(days.start, days.end);
  return length === 1 ? 'One day' : `${length} days`;
}

/**
 * The dashboard's period control: ‹ [This week · Nov 30 – Dec 6] ›.
 * The button opens quick picks and a calendar that shows how much was
 * collected each day, so busy and quiet days stand out while choosing.
 */
export default function PeriodPicker({ days, onChange, branchId, compact = false }) {
  const [open, setOpen] = useState(false);
  const wide = useMedia('(min-width: 768px)');
  const wrapRef = useRef(null);
  const previous = stepDays(days, -1);
  const next = stepDays(days, 1);

  useEffect(() => {
    if (!open || !wide) return undefined;
    const onPointer = (event) => { if (!wrapRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, wide]);

  const choose = (value) => { onChange(value); setOpen(false); };
  const panel = open && (
    <PickerPanel
      days={days}
      wide={wide}
      branchId={branchId}
      onApply={choose}
      onClose={() => setOpen(false)}
    />
  );

  const arrow = 'grid h-12 w-12 shrink-0 place-items-center text-muted hover:bg-puti hover:text-uling disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent';

  return (
    <div ref={wrapRef} className={`relative ${compact ? 'w-full' : ''}`}>
      <div className={`flex items-stretch overflow-hidden rounded-control border border-line bg-surface ${compact ? 'w-full' : ''}`}>
        <button type="button" className={`${arrow} border-r border-line`} aria-label="Previous period" disabled={!previous} onClick={() => previous && onChange(previous)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className={`flex min-h-12 min-w-0 items-center gap-2.5 px-3 text-left hover:bg-puti ${compact ? 'flex-1' : 'sm:min-w-[15rem]'}`}
        >
          <CalendarDays size={18} aria-hidden="true" className="shrink-0 text-tina-ink" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold text-uling">{periodTitle(days)}</span>
            <span className="block truncate text-xs text-muted">{formatDays(days)}</span>
          </span>
          <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        <button type="button" className={`${arrow} border-l border-line`} aria-label="Next period" disabled={!next} onClick={() => next && onChange(next)}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>

      {panel && (wide ? panel : createPortal(panel, document.body))}
    </div>
  );
}

function PickerPanel({ days, wide, branchId, onApply, onClose }) {
  const today = todayKey();
  const [draft, setDraft] = useState({ start: days.start, end: days.end });
  const [anchor, setAnchor] = useState(null); // first tap of a new range
  const [hover, setHover] = useState(null);
  // Large screens show two months side by side: the right one is `month`.
  const twoMonths = useMedia('(min-width: 1280px)');
  const [month, setMonth] = useState(days.end.slice(0, 7));
  const months = twoMonths ? [shiftMonth(month, -1), month] : [month];
  const collections = useCollections(months[0], month, branchId);
  const panelRef = useRef(null);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => { panelRef.current?.focus(); }, []);

  // While picking the second day, preview the range under the pointer.
  const shown = anchor
    ? (hover ? (hover < anchor ? { start: hover, end: anchor } : { start: anchor, end: hover }) : { start: anchor, end: anchor })
    : draft;

  function pickDay(key) {
    if (!anchor) {
      setAnchor(key);
      setDraft({ start: key, end: key });
      return;
    }
    setDraft(key < anchor ? { start: key, end: anchor } : { start: anchor, end: key });
    setAnchor(null);
  }

  function pickPreset(key) {
    const value = presetDays(key);
    setDraft(value);
    setAnchor(null);
    onApply(value);
  }

  const max = Math.max(0, ...[...(collections ?? new Map()).values()]);
  const draftTotal = collections ? sumDays(collections, shown) : null;
  const length = daysBetween(shown.start, shown.end);
  const hovered = hover && collections ? { key: hover, amount: collections.get(hover) ?? 0 } : null;
  const activePreset = matchPreset(draft);
  const canGoForward = shiftMonth(month, 1) <= today.slice(0, 7);

  return (
    <div className={wide ? '' : 'fixed inset-0 z-[70] flex items-end'}>
      {!wide && <button type="button" tabIndex={-1} aria-label="Close" onClick={onClose} className="absolute inset-0 bg-scrim" />}
      <section
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal={!wide}
        aria-label="Choose dates"
        className={wide
          ? 'absolute right-0 top-full z-40 mt-2 flex flex-col w-max max-w-[calc(100vw-2rem)] overflow-hidden rounded-card border border-line bg-surface shadow-raised outline-none'
          : 'relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-surface pb-[max(1rem,env(safe-area-inset-bottom))] shadow-raised outline-none'}
      >
        {!wide && (
          <div className="sticky top-0 z-10 bg-surface px-5 pb-2 pt-3">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-uling">Choose dates</h2>
              <button type="button" onClick={onClose} aria-label="Close" className="grid h-12 w-12 place-items-center rounded-control text-muted hover:bg-puti">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div className={wide ? 'flex' : ''}>
          {/* QUICK PICKS */}
          <nav
            aria-label="Quick picks"
            className={wide
              ? 'flex w-44 shrink-0 flex-col gap-0.5 border-r border-line bg-puti/60 p-2'
              : 'flex gap-2 overflow-x-auto px-5 pb-3 [scrollbar-width:none]'}
          >
            {DASHBOARD_PRESETS.map(({ key, label }) => {
              const active = activePreset === key && !anchor;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickPreset(key)}
                  className={wide
                    ? `flex min-h-12 items-center rounded-control px-3 text-left text-sm font-medium ${active ? 'bg-uling text-white' : 'text-uling hover:bg-surface hover:text-uling'}`
                    : `min-h-12 shrink-0 rounded-full border px-4 text-sm font-semibold ${active ? 'border-uling bg-uling text-white' : 'border-line text-uling'}`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* CALENDAR */}
          <div className={wide ? 'p-4' : 'px-4'}>
            <div className="flex items-center justify-between gap-2 pb-2">
              <button type="button" aria-label="Earlier month" onClick={() => setMonth((value) => shiftMonth(value, -1))} className="grid h-12 w-12 place-items-center rounded-full text-muted hover:bg-puti">
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <div className={`grid flex-1 ${twoMonths ? 'grid-cols-2 gap-6' : ''}`}>
                {months.map((key) => (
                  <p key={key} className="text-center text-sm font-semibold text-uling" aria-live="polite">{formatMonth(key)}</p>
                ))}
              </div>
              <button type="button" aria-label="Later month" disabled={!canGoForward} onClick={() => setMonth((value) => shiftMonth(value, 1))} className="grid h-12 w-12 place-items-center rounded-full text-muted hover:bg-puti disabled:opacity-30 disabled:hover:bg-transparent">
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>

            <div className={`grid ${twoMonths ? 'grid-cols-2 gap-6' : ''}`} onPointerLeave={() => setHover(null)}>
              {months.map((key) => (
                <MonthGrid
                  key={key}
                  month={key}
                  today={today}
                  range={shown}
                  collections={collections}
                  max={max}
                  wide={wide}
                  onPick={pickDay}
                  onHover={setHover}
                />
              ))}
            </div>

            <Legend />
          </div>
        </div>

        {/* SUMMARY + APPLY */}
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
          <div className="min-w-0 flex-1 text-sm" aria-live="polite">
            {hovered ? (
              <>
                <p className="font-semibold text-uling">{longDay.format(dayKeyMidnightUtc(hovered.key))}</p>
                <p className="text-muted"><span className="num font-semibold text-uling">{formatPesoShort(hovered.amount)}</span> collected</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-uling">
                  {anchor ? 'Now tap the last day' : `${formatDays(shown)} · ${length} ${length === 1 ? 'day' : 'days'}`}
                </p>
                <p className="text-muted">
                  {draftTotal === null ? 'Loading sales…' : <><span className="num font-semibold text-uling">{formatPesoShort(draftTotal)}</span> collected</>}
                </p>
              </>
            )}
          </div>
          <div className="flex gap-2">
            {wide && (
              <button type="button" onClick={onClose} className="min-h-12 rounded-control px-4 text-sm font-semibold text-uling hover:bg-puti">
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={() => onApply(anchor ? { start: anchor, end: anchor } : draft)}
              className={`min-h-12 rounded-control bg-uling px-5 text-sm font-semibold text-white hover:bg-uling ${wide ? '' : 'min-w-32'}`}
            >
              Show {anchor ? 'this day' : length === 1 ? 'this day' : `${length} days`}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function MonthGrid({ month, today, range, collections, max, wide, onPick, onHover }) {
  const weeks = monthWeeks(month);
  return (
    <table role="grid" aria-label={formatMonth(month)} className="border-separate border-spacing-y-1">
      <thead>
        <tr>
          {WEEKDAY_LETTERS.map((letter) => (
            <th key={letter} scope="col" className="pb-1 text-center text-xs font-medium text-muted">{letter}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week.find(Boolean)}>
            {week.map((key, index) => (
              <td key={key ?? `blank-${index}`} className="p-0">
                {key && (
                  <DayCell
                    dayKey={key}
                    today={today}
                    range={range}
                    amount={collections?.get(key)}
                    loading={!collections}
                    max={max}
                    wide={wide}
                    onPick={onPick}
                    onHover={onHover}
                  />
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DayCell({ dayKey, today, range, amount = 0, loading, max, wide, onPick, onHover }) {
  const future = dayKey > today;
  const inRange = dayKey >= range.start && dayKey <= range.end;
  const isStart = dayKey === range.start;
  const isEnd = dayKey === range.end;
  const edge = isStart || isEnd;
  const share = max > 0 ? amount / max : 0;
  const size = wide ? 'h-12 w-12' : 'h-12 w-[calc((100vw-2rem)/7)] max-w-14';

  // The band behind a range: square in the middle, rounded at its ends.
  const band = inRange
    ? `bg-tina-50 ${isStart ? 'rounded-l-full' : ''} ${isEnd ? 'rounded-r-full' : ''}`
    : '';

  return (
    <div className={band}>
      <button
        type="button"
        disabled={future}
        onClick={() => onPick(dayKey)}
        onPointerEnter={() => !future && onHover(dayKey)}
        onFocus={() => onHover(dayKey)}
        aria-pressed={inRange}
        aria-label={`${longDay.format(dayKeyMidnightUtc(dayKey))}${loading || future ? '' : `, ${formatPesoShort(amount)} collected`}`}
        className={`relative mx-auto flex ${size} flex-col items-center justify-center rounded-full text-sm transition-colors ${
          edge
            ? 'bg-uling font-semibold text-white'
            : future
              ? 'cursor-default text-muted'
              : inRange
                ? 'font-medium text-uling hover:bg-tina-50'
                : 'text-uling hover:bg-puti'
        }`}
      >
        <span className={`num leading-none ${dayKey === today && !edge ? 'font-semibold text-tina-ink' : ''}`}>
          {Number(dayKey.slice(8))}
        </span>
        {/* Sales meter: a short bar whose length shows the day's takings against the busiest day. */}
        {!future && (
          <span className="mt-1 h-1 w-6 overflow-hidden rounded-full bg-puti" aria-hidden="true">
            {!loading && amount > 0 && (
              <span
                className={`block h-full rounded-full ${edge ? 'bg-surface' : 'bg-tina'}`}
                style={{ width: `${Math.max(18, share * 100)}%` }}
              />
            )}
          </span>
        )}
        {dayKey === today && !edge && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-tina" aria-hidden="true" />}
      </button>
    </div>
  );
}

function Legend() {
  return (
    <p className="flex items-center gap-2 pt-2 text-xs text-muted">
      <span className="inline-flex h-1 w-6 overflow-hidden rounded-full bg-puti" aria-hidden="true">
        <span className="block h-full w-2/3 rounded-full bg-tina" />
      </span>
      Longer bar = more money collected that day
    </p>
  );
}

// Daily collections for the months on screen, kept per month span while the picker is open.
function useCollections(firstMonth, lastMonth, branchId) {
  const [cache, setCache] = useState({});
  const key = `${branchId}|${firstMonth}|${lastMonth}`;
  const loaded = key in cache;

  useEffect(() => {
    if (loaded) return undefined;
    let active = true;
    const start = dayKeyMidnight(`${firstMonth}-01`);
    const end = dayKeyMidnight(`${shiftMonth(lastMonth, 1)}-01`);
    fetchDailyCollections(start, end, branchId || undefined)
      .catch(() => new Map())
      .then((data) => { if (active) setCache((current) => ({ ...current, [key]: data })); });
    return () => { active = false; };
  }, [key, loaded, firstMonth, lastMonth, branchId]);

  return cache[key] ?? null;
}

function sumDays(collections, { start, end }) {
  let total = 0;
  for (let key = start; key <= end; key = shiftDay(key, 1)) total += collections.get(key) ?? 0;
  return Math.round(total * 100) / 100;
}

function dayKeyMidnightUtc(key) {
  return new Date(`${key}T00:00:00Z`);
}
