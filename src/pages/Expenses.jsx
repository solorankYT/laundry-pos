import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';

import PeriodPicker from '../components/dashboard/PeriodPicker';
import Pagination from '../components/ui/Pagination';
import Sheet from '../components/settings/Sheet';
import { INPUT, saveError } from '../components/settings/forms';
import { button } from '../components/orders/buttons';
import {
  comparisonDays,
  comparisonLabel,
  dayKeyMidnight,
  daysBetween,
  formatDays,
  formatPesoShort,
  matchPreset,
  presetDays,
  shiftDay,
  todayKey,
} from '../lib/dateRanges';
import { fetchBranches, fetchDailyCollections } from '../lib/dashboardData';
import {
  EXPENSE_CATEGORIES,
  categoryLabel,
  deleteExpense,
  expensesByCategory,
  fetchExpenses,
  saveExpense,
  sumExpenses,
} from '../lib/expenses';
import { staffName, useStaffNames } from '../lib/staffNames';

const monthShort = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short' });
const monthLong = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const dayLabel = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const utcDay = (key) => new Date(`${key}T00:00:00Z`);

function sumDays(map, start, end) {
  let cents = 0;
  for (let key = start; key <= end; key = shiftDay(key, 1)) cents += Math.round((map.get(key) ?? 0) * 100);
  return cents / 100;
}

// The last six calendar months up to this one, as { start, end } day keys.
function lastMonths(today, count = 6) {
  const months = [];
  let start = `${today.slice(0, 7)}-01`;
  for (let index = 0; index < count; index += 1) {
    const nextMonth = shiftDay(start, 32).slice(0, 7);
    const end = shiftDay(`${nextMonth}-01`, -1);
    months.unshift({ start, end: end > today ? today : end });
    start = `${shiftDay(start, -1).slice(0, 7)}-01`;
  }
  return months;
}

export default function Expenses() {
  const [selection, setSelection] = useState(() => ({ preset: 'this_month', days: presetDays('this_month') }));
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(null);
  const [state, setState] = useState({ key: null });
  const names = useStaffNames();

  const { days } = selection;
  const today = todayKey();
  const previous = comparisonDays(days);
  const months = useMemo(() => lastMonths(today), [today]);
  // One fetch covers the chosen period, the one before it and the last six months.
  const windowStart = [previous.start, months[0].start].sort()[0];
  const windowEnd = days.end > today ? days.end : today;
  const key = `${windowStart}|${windowEnd}|${branchId}|${reload}`;

  useEffect(() => {
    const controller = new AbortController();
    fetchBranches(controller.signal).then(setBranches).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    const range = { start: dayKeyMidnight(windowStart), end: dayKeyMidnight(shiftDay(windowEnd, 1)) };
    Promise.all([
      fetchDailyCollections(range.start, range.end, branchId || undefined),
      fetchExpenses(range, windowStart, windowEnd),
    ])
      .then(([income, expenses]) => { if (active) setState({ key, income, expenses }); })
      .catch(() => { if (active) setState({ key, error: true }); });
    return () => { active = false; };
  }, [key, windowStart, windowEnd, branchId]);

  const activeBranches = branches.filter((branch) => branch.active);
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const loaded = state.key === key ? state : null;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 sm:text-3xl">Profit &amp; expenses</h1>
          <p className="mt-1 text-[15px] text-ink-600">Money collected minus what the shop spent</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {activeBranches.length > 1 && (
            <label>
              <span className="sr-only">Branch</span>
              <select
                value={branchId}
                onChange={(event) => setBranchId(event.target.value)}
                className="h-11 rounded-[10px] border border-ink-200 bg-surface px-3 text-[15px] font-medium text-ink-900"
              >
                <option value="">All branches</option>
                {activeBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </label>
          )}
          <div className="min-w-0 flex-1 sm:flex-none">
            <PeriodPicker
              days={days}
              branchId={branchId}
              compact
              onChange={(value) => setSelection({ days: value, preset: matchPreset(value) })}
            />
          </div>
          <button type="button" onClick={() => setEditing({})} className={`w-full sm:w-auto ${button('primary')}`}>
            <Plus size={18} aria-hidden="true" />
            Add expense
          </button>
        </div>
      </header>

      {!loaded ? (
        <div role="status" aria-label="Loading" className="space-y-5 animate-pulse">
          <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((index) => <div key={index} className="h-32 rounded-2xl bg-ink-100" />)}</div>
          <div className="h-72 rounded-2xl bg-ink-100" />
        </div>
      ) : loaded.error ? (
        <div role="alert" className="rounded-xl bg-red-50 p-4 text-base text-red-800">
          Expenses could not load. Check the internet connection, then try again.
          <button type="button" className="ml-2 font-semibold underline" onClick={() => setReload((value) => value + 1)}>Try again</button>
        </div>
      ) : (
        <ProfitView
          days={days}
          previous={previous}
          months={months}
          income={loaded.income}
          expenses={loaded.expenses.filter((row) => !branchId || row.branchId === branchId)}
          branchFiltered={Boolean(branchId)}
          branchNames={activeBranches.length > 1 ? branchNames : null}
          names={names}
          onEdit={setEditing}
        />
      )}

      {editing && (
        <ExpenseSheet
          expense={editing.id ? editing : null}
          branches={activeBranches}
          defaultBranch={branchId}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setReload((value) => value + 1); }}
        />
      )}
    </div>
  );
}

function ProfitView({ days, previous, months, income, expenses, branchFiltered, branchNames, names, onEdit }) {
  const inRange = (rows, { start, end }) => rows.filter((row) => row.day >= start && row.day <= end);
  const current = inRange(expenses, days);
  const collected = sumDays(income, days.start, days.end);
  const spent = sumExpenses(current);
  const profit = Math.round((collected - spent) * 100) / 100;
  const before = {
    collected: sumDays(income, previous.start, previous.end),
    spent: sumExpenses(inRange(expenses, previous)),
  };
  before.profit = before.collected - before.spent;
  const previousLabel = comparisonLabel(days);
  const length = daysBetween(days.start, days.end);

  const trend = months.map((month) => {
    const monthCollected = sumDays(income, month.start, month.end);
    const monthSpent = sumExpenses(inRange(expenses, month));
    return { ...month, collected: monthCollected, spent: monthSpent, profit: monthCollected - monthSpent };
  });

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        <SummaryCard label="Money collected" value={formatPesoShort(collected)}
          note={<Change current={collected} previous={before.collected} label={previousLabel} goodWhen="up" />} />
        <SummaryCard label="Expenses" value={formatPesoShort(spent)}
          note={<Change current={spent} previous={before.spent} label={previousLabel} goodWhen="down" />} />
        <SummaryCard
          label={profit < 0 ? 'Loss' : 'Profit'}
          value={`${profit < 0 ? '−' : ''}${formatPesoShort(Math.abs(profit))}`}
          valueClass={profit < 0 ? 'text-red-700' : 'text-green-700'}
          emphasis
          note={<ProfitChange current={profit} previous={before.profit} label={previousLabel} />}
        />
      </div>

      <Verdict collected={collected} spent={spent} profit={profit} length={length} days={days} />

      {branchFiltered && (
        <p className="text-sm text-ink-500">Showing this branch’s expenses only. Expenses for the whole shop are left out.</p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <MonthlyTrend months={trend} />
        <ByCategory rows={expensesByCategory(current)} total={spent} collected={collected} />
      </div>

      <ExpenseList rows={current} days={days} branchNames={branchNames} names={names} onEdit={onEdit} />
    </div>
  );
}

// One plain sentence that says how the period went.
function Verdict({ collected, spent, profit, length, days }) {
  let text;
  if (collected === 0 && spent === 0) text = 'No money collected or spent in this period yet.';
  else if (spent === 0) text = 'No expenses recorded for this period yet. Add rent, salaries and bills to see your real profit.';
  else if (profit < 0) text = <>You spent <b className="figure">{formatPesoShort(-profit)}</b> more than you collected.</>;
  else {
    const kept = Math.round((profit / collected) * 100);
    text = <>You kept <b className="figure">₱{kept}</b> of every ₱100 collected{length > 1 ? <>, about <b className="figure">{formatPesoShort(Math.round(profit / length))}</b> a day</> : ''}.</>;
  }
  return (
    <p className="rounded-2xl border border-ink-200 bg-surface px-5 py-4 text-[15px] text-ink-800">
      <span className="font-semibold text-ink-900">{formatDays(days)}:</span> {text}
    </p>
  );
}

function SummaryCard({ label, value, note, valueClass = 'text-ink-900', emphasis = false }) {
  return (
    <section className={`rounded-2xl border bg-surface p-4 sm:p-5 ${emphasis ? 'border-ink-900 ring-1 ring-ink-900' : 'border-ink-200'}`}>
      <p className="text-[15px] font-medium text-ink-600">{label}</p>
      <p className={`figure mt-1 break-words text-[32px] font-bold leading-tight sm:text-4xl ${valueClass}`}>{value}</p>
      <p className="mt-1 text-sm leading-snug">{note}</p>
    </section>
  );
}

// "12% more than last month", coloured by whether that is good news.
function Change({ current, previous, label, goodWhen }) {
  if (!previous && !current) return <span className="text-ink-500">None yet</span>;
  if (!previous) return <span className="text-ink-600">None {label}</span>;
  const percent = Math.round(((current - previous) / Math.abs(previous)) * 100);
  if (percent === 0) return <span className="text-ink-600">Same as {label}</span>;
  const good = goodWhen === 'up' ? percent > 0 : percent < 0;
  return (
    <span className={good ? 'text-green-700' : 'text-amber-800'}>
      {Math.abs(percent)}% {percent > 0 ? 'more' : 'less'} than {label}
    </span>
  );
}

// Profit can go below zero, so say the peso difference instead of a percent.
function ProfitChange({ current, previous, label }) {
  const difference = Math.round((current - previous) * 100) / 100;
  if (difference === 0) return <span className="text-ink-600">Same as {label}</span>;
  return (
    <span className={difference > 0 ? 'text-green-700' : 'text-amber-800'}>
      <span className="figure">{formatPesoShort(Math.abs(difference))}</span> {difference > 0 ? 'better' : 'worse'} than {label}
    </span>
  );
}

function MonthlyTrend({ months }) {
  const max = Math.max(1, ...months.flatMap((month) => [month.collected, month.spent]));
  return (
    <section aria-labelledby="trend-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="trend-heading" className="text-lg font-semibold text-ink-900">Last 6 months</h2>
        <p className="flex items-center gap-4 text-sm text-ink-600">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-bluing-600" aria-hidden="true" />Collected</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-ink-300" aria-hidden="true" />Expenses</span>
        </p>
      </div>

      <div className="mt-6 grid h-48 grid-cols-6 items-end gap-2 border-b border-ink-200 sm:gap-4" aria-hidden="true">
        {months.map((month) => (
          <div key={month.start} className="flex h-full items-end justify-center gap-0.5 sm:gap-1">
            {[['collected', 'bg-bluing-600'], ['spent', 'bg-ink-300']].map(([field, color]) => (
              <div
                key={field}
                title={`${monthLong.format(utcDay(month.start))}: ${field === 'collected' ? 'collected' : 'expenses'} ${formatPesoShort(month[field])}`}
                className={`w-3 rounded-t-[4px] sm:w-5 ${color}`}
                style={{ height: `${month[field] > 0 ? Math.max(2, (month[field] / max) * 100) : 0}%` }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-6 gap-2 text-center sm:gap-4" aria-hidden="true">
        {months.map((month) => (
          <div key={month.start}>
            <p className="text-xs font-medium text-ink-500">{monthShort.format(utcDay(month.start))}</p>
            <p className={`figure mt-0.5 text-xs font-semibold sm:text-sm ${month.profit < 0 ? 'text-red-700' : 'text-ink-900'}`}>
              {month.profit < 0 ? '−' : ''}{shortPeso(Math.abs(month.profit))}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-1 text-center text-xs text-ink-500" aria-hidden="true">Profit each month</p>

      <table className="sr-only">
        <caption>Money collected, expenses and profit for the last 6 months</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Collected</th><th scope="col">Expenses</th><th scope="col">Profit</th></tr></thead>
        <tbody>
          {months.map((month) => (
            <tr key={month.start}>
              <th scope="row">{monthLong.format(utcDay(month.start))}</th>
              <td>{formatPesoShort(month.collected)}</td>
              <td>{formatPesoShort(month.spent)}</td>
              <td>{formatPesoShort(month.profit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function shortPeso(amount) {
  if (amount >= 1000) return `₱${(amount / 1000).toFixed(amount >= 10000 ? 0 : 1)}k`;
  return `₱${Math.round(amount)}`;
}

function ByCategory({ rows, total, collected }) {
  return (
    <section aria-labelledby="category-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <h2 id="category-heading" className="text-lg font-semibold text-ink-900">Where the money went</h2>
      <p className="mt-0.5 text-[15px] text-ink-500">Share of expenses in this period</p>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-ink-500">No expenses in this period yet.</p>
      ) : (
        <ul className="mt-5 space-y-4">
          {rows.map((row) => {
            const share = Math.round((row.amount / total) * 100);
            const ofIncome = collected > 0 ? Math.round((row.amount / collected) * 100) : null;
            return (
              <li key={row.category}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[15px] text-ink-900">{row.label}</span>
                  <span className="shrink-0 text-[15px] text-ink-600">
                    <span className="figure font-semibold text-ink-900">{formatPesoShort(row.amount)}</span>
                    <span className="figure ml-2 inline-block w-10 text-right">{share}%</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
                  <div className="h-full rounded-full bg-ink-500" style={{ width: `${Math.max(share, 1)}%` }} />
                </div>
                {ofIncome !== null && <p className="mt-1 text-xs text-ink-500">₱{ofIncome} of every ₱100 collected</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const EXPENSE_PAGE_SIZE = 25;

function ExpenseList({ rows, days, branchNames, names, onEdit }) {
  const [page, setPage] = useState(0);
  // A shorter list (a new period or branch) can leave the page past the end.
  const lastPage = Math.max(0, Math.ceil(rows.length / EXPENSE_PAGE_SIZE) - 1);
  const shownPage = Math.min(page, lastPage);
  const visible = rows.slice(shownPage * EXPENSE_PAGE_SIZE, (shownPage + 1) * EXPENSE_PAGE_SIZE);
  const groups = [];
  for (const row of visible) {
    if (groups.at(-1)?.day !== row.day) groups.push({ day: row.day, rows: [] });
    groups.at(-1).rows.push(row);
  }

  return (
    <section aria-labelledby="list-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="list-heading" className="text-lg font-semibold text-ink-900">Expenses</h2>
        <p className="text-sm text-ink-500">{formatDays(days)} · {rows.length} {rows.length === 1 ? 'entry' : 'entries'}</p>
      </div>
      <p className="mt-0.5 text-sm text-ink-500">Cash taken from the drawer on the Cash page is included automatically.</p>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-ink-500">Nothing recorded yet. Tap <b>Add expense</b> for rent, salaries, bills and supplies.</p>
      ) : (
        <div className="mt-3">
          {groups.map((group) => (
            <div key={group.day}>
              <h3 className="sticky top-0 bg-surface py-2 text-xs font-semibold uppercase tracking-wide text-ink-500">{dayLabel.format(utcDay(group.day))}</h3>
              <ul className="divide-y divide-ink-100 border-y border-ink-100">
                {group.rows.map((row) => {
                  const body = (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-semibold text-ink-900">
                          {categoryLabel(row.category)}
                          {row.note && <span className="font-normal text-ink-600"> · {row.note}</span>}
                        </p>
                        <p className="truncate text-sm text-ink-500">
                          {row.source === 'drawer' ? 'Taken from the drawer' : 'Recorded'} by {staffName(names, row.recordedBy)}
                          {branchNames && <> · {row.branchId ? branchNames.get(row.branchId) ?? 'Branch' : 'Whole shop'}</>}
                        </p>
                      </div>
                      <span className="figure shrink-0 text-[15px] font-semibold text-ink-900">{formatPesoShort(row.amount)}</span>
                    </>
                  );
                  return (
                    <li key={row.id}>
                      {row.source === 'expense' ? (
                        <button type="button" onClick={() => onEdit(row)} className="flex min-h-14 w-full items-center gap-3 py-2.5 text-left hover:bg-ink-50" aria-label={`Edit ${categoryLabel(row.category)} expense of ${formatPesoShort(row.amount)}`}>
                          {body}
                        </button>
                      ) : (
                        <div className="flex min-h-14 items-center gap-3 py-2.5">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <Pagination
            page={shownPage}
            pageSize={EXPENSE_PAGE_SIZE}
            total={rows.length}
            noun={rows.length === 1 ? 'entry' : 'entries'}
            label="Expense pages"
            onChange={setPage}
            className="mt-3"
          />
        </div>
      )}
    </section>
  );
}

function ExpenseSheet({ expense, branches, defaultBranch, onClose, onSaved }) {
  const today = todayKey();
  const [amountText, setAmountText] = useState(expense ? String(expense.amount) : '');
  const [category, setCategory] = useState(expense?.category ?? '');
  const [day, setDay] = useState(expense?.day ?? today);
  const [note, setNote] = useState(expense?.note ?? '');
  const [branchId, setBranchId] = useState(expense ? expense.branchId ?? '' : defaultBranch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const amount = Number(amountText.replace(/,/g, ''));
  const validAmount = Number.isFinite(amount) && amount > 0 && Math.round(amount * 100) === amount * 100;
  const needsNote = category === 'other' && !note.trim();
  const hint = EXPENSE_CATEGORIES.find((item) => item.key === category)?.hint;

  async function save(event) {
    event.preventDefault();
    if (!validAmount) return setError('Enter the amount spent.');
    if (!category) return setError('Choose what the expense was for.');
    if (needsNote) return setError('Say what the expense was for.');
    setBusy(true);
    setError('');
    try {
      await saveExpense({ id: expense?.id, day, category, amount, note, branchId });
      onSaved();
    } catch (failure) {
      setError(saveError(failure));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await deleteExpense(expense.id);
      onSaved();
    } catch (failure) {
      setError(saveError(failure));
      setBusy(false);
    }
  }

  return (
    <Sheet title={expense ? 'Edit expense' : 'Add expense'} onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-4">
        <label className="block text-sm font-medium text-ink-800">
          Amount
          <span className="mt-1.5 flex h-14 items-center rounded-[10px] border border-ink-200 bg-surface focus-within:border-bluing-500 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-bluing-600">
            <span className="pl-3.5 text-lg text-ink-500" aria-hidden="true">₱</span>
            <input
              aria-label="Amount"
              inputMode="decimal"
              autoFocus
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              placeholder="0"
              className="figure h-full w-full bg-transparent px-2 text-2xl font-semibold text-ink-900 outline-none"
            />
          </span>
        </label>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-ink-800">What for</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {EXPENSE_CATEGORIES.map((item) => (
              <label
                key={item.key}
                className={`flex min-h-12 cursor-pointer items-center justify-center rounded-[10px] border px-2 text-center text-sm font-semibold
                  has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-bluing-600 has-[:focus-visible]:outline-offset-2
                  ${category === item.key ? 'border-ink-900 bg-ink-900 text-ink-50' : 'border-ink-200 bg-surface text-ink-800 hover:border-ink-300'}`}
              >
                <input type="radio" name="category" value={item.key} checked={category === item.key} onChange={() => setCategory(item.key)} className="sr-only" />
                {item.label}
              </label>
            ))}
          </div>
          {hint && <p className="mt-1.5 text-xs text-ink-500">{hint}</p>}
        </fieldset>

        <div className={`grid gap-3 ${branches.length > 1 ? 'grid-cols-2' : ''}`}>
          <label className="block text-sm font-medium text-ink-800">
            Date paid
            <input type="date" value={day} max={today} onChange={(event) => setDay(event.target.value)} required className={INPUT} />
          </label>
          {branches.length > 1 && (
            <label className="block text-sm font-medium text-ink-800">
              Branch
              <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className={INPUT}>
                <option value="">Whole shop</option>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </label>
          )}
        </div>

        <label className="block text-sm font-medium text-ink-800">
          Note {category !== 'other' && <span className="font-normal text-ink-500">(optional)</span>}
          <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} placeholder={category === 'salaries' ? 'e.g. Maricel, Dec 1–15' : 'e.g. Meralco November bill'} className={INPUT} />
        </label>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="submit" disabled={busy} className={`flex-1 ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>

      {expense && (
        <div className="mt-6 border-t border-ink-100 pt-4">
          {!confirmingDelete ? (
            <button type="button" onClick={() => setConfirmingDelete(true)} className="min-h-11 text-sm font-semibold text-red-700 underline decoration-red-200 underline-offset-4">
              Delete this expense
            </button>
          ) : (
            <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
              <p className="text-sm text-red-900">Delete this {categoryLabel(expense.category).toLowerCase()} expense of <b className="figure">{formatPesoShort(expense.amount)}</b>? Profit will go up by the same amount.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmingDelete(false)} disabled={busy} className={`flex-1 ${button('secondary')}`}>Keep it</button>
                <button type="button" onClick={remove} disabled={busy} className="min-h-11 flex-1 rounded-[10px] bg-red-600 px-3 text-sm font-semibold text-white disabled:opacity-40">
                  {busy ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
