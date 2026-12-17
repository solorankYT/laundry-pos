import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { button } from '../components/orders/buttons';
import { peso } from '../components/orders/orderData';
import Notice from '../components/ui/Notice';
import Skeleton from '../components/ui/Skeleton';
import EmptyState from '../components/ui/EmptyState';
import ShiftBalance from '../components/cash/ShiftBalance';
import TargetGauge from '../components/dashboard/TargetGauge';

import ExportDialog from '../components/dashboard/ExportDialog';
import PeriodPicker from '../components/dashboard/PeriodPicker';
import SalesChart from '../components/dashboard/SalesChart';
import SalesByService from '../components/dashboard/SalesByService';
import RecentActivity from '../components/dashboard/RecentActivity';
import BranchTable from '../components/dashboard/BranchTable';
import TopCustomers from '../components/dashboard/TopCustomers';
import StaffActivity from '../components/dashboard/StaffActivity';
import BusyTimes from '../components/dashboard/BusyTimes';

import {
  comparisonLabel,
  daysBetween,
  formatPesoShort,
  getDaysRange,
  matchPreset,
  presetDays,
} from '../lib/dateRanges';
import {
  PAYMENT_METHOD_LABELS,
  fetchBranches,
  fetchReadyOrderCount,
  fetchRecentActivity,
  fetchReportData,
  fetchStaffNames,
  getAddonStats,
  getBranchStats,
  getBusyTimes,
  getDiscountStats,
  getPaymentStats,
  getSalesSeries,
  getServiceStats,
  getStaffStats,
  getTopCustomers,
  getVoidStats,
} from '../lib/dashboardData';
import { fetchExpenses, sumExpenses } from '../lib/expenses';

const longDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric' });
const dayDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

export default function Dashboard() {
  // `preset` remembers a relative choice (Today, This week…) so Refresh after midnight moves with the calendar.
  const [selection, setSelection] = useState(() => ({ preset: 'today', days: presetDays('today') }));
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [staffNames, setStaffNames] = useState(() => new Map());
  const [refreshedAt, setRefreshedAt] = useState(() => new Date());
  const [exportOpen, setExportOpen] = useState(false);
  const [report, setReport] = useState({ key: null });

  const { days, preset } = selection;
  const range = useMemo(() => getDaysRange(days, refreshedAt), [days, refreshedAt]);
  const reportKey = `${days.start}|${days.end}|${refreshedAt.getTime()}`;
  const result = report.key === reportKey ? report : null;

  useEffect(() => {
    const controller = new AbortController();
    fetchBranches(controller.signal).then(setBranches).catch(() => {});
    fetchStaffNames().then(setStaffNames).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchReportData(range),
      fetchReportData({ start: range.comparisonStart, end: range.comparisonEnd }),
      // Expenses are extra: if they can't load, the rest of the dashboard still shows.
      fetchExpenses(range, days.start, days.end).catch(() => null),
    ])
      .then(([current, previous, expenses]) => { if (active) setReport({ key: reportKey, current, previous, expenses }); })
      .catch(() => { if (active) setReport({ key: reportKey, error: true }); });
    return () => { active = false; };
  }, [range, reportKey, days]);

  function choose(value) {
    setSelection({ days: value, preset: matchPreset(value) });
    setRefreshedAt(new Date());
  }

  function refresh() {
    const now = new Date();
    if (preset) setSelection({ preset, days: presetDays(preset, now) });
    setRefreshedAt(now);
  }

  const activeBranches = branches.filter((branch) => branch.active);
  const previousLabel = comparisonLabel(days, refreshedAt);
  const subtitle = preset === 'today' ? longDate.format(refreshedAt) : `Compared with ${previousLabel}`;
  const exportRange = preset === 'today'
    ? { initialPreset: 'today' }
    : { initialPreset: 'custom', initialCustomRange: days };

  const branchSelect = (className) => activeBranches.length > 1 && (
    <label className="min-w-0">
      <span className="sr-only">Branch</span>
      <select
        value={branchId}
        onChange={(event) => setBranchId(event.target.value)}
        className={`h-12 max-w-full rounded-control border border-line bg-surface px-3 text-sm font-medium text-uling ${className}`}
      >
        <option value="">All branches</option>
        {activeBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select>
    </label>
  );

  const iconButton = 'grid h-12 w-12 shrink-0 place-items-center rounded-control border border-line bg-surface text-uling hover:bg-puti';

  return (
    <div>
      {/* PHONE HEADER: stays on top while scrolling, with the dates and export within thumb reach. */}
      <header className="sticky top-0 z-30 space-y-2.5 border-b border-line bg-puti px-4 pb-3 pt-3 md:hidden">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-section text-uling">{preset === 'today' ? 'Today' : 'Dashboard'}</h1>
            <p className="truncate text-xs text-muted">{subtitle}</p>
          </div>
          {branchSelect('w-32 text-sm')}
          <button type="button" aria-label="Refresh" onClick={refresh} className={iconButton}>
            <RefreshCw size={20} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Export to Excel" onClick={() => setExportOpen(true)} className={iconButton}>
            <Download size={20} aria-hidden="true" />
          </button>
        </div>
        <PeriodPicker days={days} onChange={choose} branchId={branchId} compact />
      </header>

      <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
        {/* TABLET + DESKTOP HEADER */}
        <header className="hidden flex-wrap items-end justify-between gap-4 md:flex">
          <div>
            <h1 className="text-title text-uling">{preset === 'today' ? 'Today' : 'Dashboard'}</h1>
            <p className="mt-1 text-base text-muted">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {branchSelect('')}
            <PeriodPicker days={days} onChange={choose} branchId={branchId} />
            <button type="button" aria-label="Refresh" title="Refresh" onClick={refresh} className={iconButton}>
              <RefreshCw size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className={button('secondary')}
            >
              <Download size={20} aria-hidden="true" />
              Export
            </button>
          </div>
        </header>

        {!result ? <DashboardSkeleton /> : result.error ? (
          <Notice>
            The dashboard could not load. Check the internet connection, then{' '}
            <button type="button" className="min-h-12 font-semibold underline underline-offset-4" onClick={refresh}>try again</button>.
          </Notice>
        ) : (
          <DashboardResults
            key={reportKey}
            result={result}
            range={range}
            days={days}
            previousLabel={previousLabel}
            preset={preset}
            branchId={branchId}
            branches={activeBranches}
            staffNames={staffNames}
          />
        )}
      </div>

      {exportOpen && (
        <ExportDialog
          open
          onClose={() => setExportOpen(false)}
          {...exportRange}
          snapshot={result?.current ? { range, data: result.current } : undefined}
        />
      )}
    </div>
  );
}

function DashboardResults({ result, range, days, previousLabel, preset, branchId, branches, staffNames }) {
  const [activity, setActivity] = useState(null);
  const [target, setTarget] = useState(undefined);

  // The shop's daily sales target, for the water-fill gauge on Today.
  useEffect(() => {
    let active = true;
    supabase.from('shops').select('daily_sales_target').maybeSingle().then(({ data, error }) => {
      if (active) setTarget(error ? undefined : (data?.daily_sales_target == null ? null : Number(data.daily_sales_target)));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchRecentActivity(controller.signal)
      .then((rows) => setActivity(rows))
      .catch(() => { if (!controller.signal.aborted) setActivity([]); });
    return () => controller.abort();
  }, []);

  const inBranch = (data) => ({
    orders: data.orders.filter((order) => !branchId || order.branch_id === branchId),
    payments: data.payments.filter((payment) => !branchId || payment.orders?.branch_id === branchId),
  });
  const current = inBranch(result.current);
  const previous = inBranch(result.previous);

  const activeOrders = current.orders.filter((order) => order.status !== 'cancelled');
  const money = getPaymentStats(current.orders, current.payments);
  const previousMoney = getPaymentStats(previous.orders, previous.payments);
  const orderCount = activeOrders.length;
  const previousOrderCount = previous.orders.filter((order) => order.status !== 'cancelled').length;
  const orderValue = activeOrders.reduce((sum, order) => sum + Number(order.total), 0);

  const methods = money.byMethod
    .filter(({ amount }) => amount > 0)
    .map(({ method, amount }) => ({ label: PAYMENT_METHOD_LABELS[method], amount }));

  const addonTotal = getAddonStats(current.orders).reduce((sum, row) => sum + row.revenue, 0);
  const serviceRows = [
    ...getServiceStats(current.orders).map((row) => ({ name: row.name, amount: row.revenue })),
    ...(addonTotal > 0 ? [{ name: 'Add-ons', amount: addonTotal }] : []),
  ].sort((a, b) => b.amount - a.amount);

  const series = getSalesSeries(current.payments, range);
  const customers = getTopCustomers(current.orders);
  const voids = getVoidStats(current.orders);
  const dayCount = daysBetween(days.start, days.end);

  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const events = activity === null ? null : activity
    .filter((event) => !branchId || event.orders?.branch_id === branchId)
    .slice(0, 6);
  const showBranches = !branchId && branches.length > 1;

  const cards = [
    <TopCustomers key="customers" customers={customers} />,
    <StaffActivity key="staff" rows={getStaffStats(current.orders, current.payments, staffNames)} />,
    ...(dayCount >= 7 ? [<BusyTimes key="busy" grid={getBusyTimes(current.orders)} />] : []),
    ...(showBranches ? [<BranchTable key="branches" rows={getBranchStats(branches, current.orders, current.payments)} />] : []),
    <RecentActivity key="activity" events={events} branchNames={branchNames} />,
  ];

  return (
    <div className="space-y-5">
      {/* The one big number, then how each shift's cash count came out. */}
      <section aria-labelledby="sales-heading" className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 rounded-card border border-line bg-surface p-5 shadow-raised sm:p-6">
        <div className="min-w-0">
          <h2 id="sales-heading" className="text-base font-medium text-muted">{preset === 'today' ? 'Sales today' : 'Money collected'}</h2>
          <p className="num mt-1 break-words text-money text-uling md:text-money-lg">{formatPesoShort(money.paidAmount)}</p>
          <p className="mt-2 text-sm text-muted">
            <Change current={money.paidAmount} previous={previousMoney.paidAmount} previousLabel={previousLabel} />
            {methods.length > 0 && <> · {methods.map(({ label, amount }, index) => <span key={label}>{index > 0 && ', '}{label} <span className="num">{formatPesoShort(amount)}</span></span>)}</>}
          </p>
        </div>
        {/* The target is for the whole shop and one day, so the gauge shows only then. */}
        {preset === 'today' && !branchId && target !== undefined && <TargetGauge sales={money.paidAmount} target={target} />}
      </section>

      <ShiftCards range={range} today={preset === 'today'} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Orders received"
          value={orderCount}
          note={<Change current={orderCount} previous={previousOrderCount} previousLabel={previousLabel} />}
        />
        <StatCard
          label="Average order"
          value={formatPesoShort(orderCount ? Math.round(orderValue / orderCount) : 0)}
          note="per order"
        />
        <StatCard
          label="Still unpaid"
          value={formatPesoShort(money.unpaidAmount)}
          valueClass={money.unpaidAmount > 0 ? 'text-danger' : undefined}
          note={money.unpaidCount === 0 ? 'Everyone has paid' : `${money.unpaidCount} ${money.unpaidCount === 1 ? 'order' : 'orders'} to collect`}
          to={money.unpaidCount > 0 ? '/orders?status=all' : undefined}
        />
        <ReadyCard branchId={branchId} />
      </div>

      <Insights
        orderValue={orderValue}
        unpaidAmount={money.unpaidAmount}
        collected={money.paidAmount}
        expenses={result.expenses ? sumExpenses(result.expenses.filter((row) => !branchId || row.branchId === branchId)) : null}
        dayCount={dayCount}
        series={series}
        customers={customers}
        voids={voids}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <SalesChart series={series} methods={methods} />
        <SalesByService rows={serviceRows} discounts={getDiscountStats(current.orders)} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {cards.map((card, index) => (
          <div key={card.key} className={`min-w-0 ${index === cards.length - 1 && cards.length % 2 ? 'lg:col-span-2' : ''}`}>
            {card}
          </div>
        ))}
      </div>
    </div>
  );
}

// Smaller numbers an owner checks after the headline ones.
function Insights({ orderValue, unpaidAmount, collected, expenses, dayCount, series, customers, voids }) {
  const paidShare = orderValue > 0 ? Math.round(((orderValue - unpaidAmount) / orderValue) * 100) : null;
  const best = series.points.reduce((top, point) => (point.amount > (top?.amount ?? 0) ? point : top), null);
  const hourLabel = (hour) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;

  const profit = expenses === null ? null : collected - expenses;
  const tiles = [
    ...(profit === null ? [] : [{
      label: profit < 0 ? 'Loss' : 'Profit',
      value: `${profit < 0 ? '−' : ''}${formatPesoShort(Math.abs(profit))}`,
      valueClass: profit < 0 ? 'text-danger' : undefined,
      note: expenses > 0
        ? <>after <span className="num">{formatPesoShort(expenses)}</span> expenses</>
        : 'No expenses added yet',
      to: '/expenses',
      wide: true,
    }]),
    {
      label: 'Orders already paid',
      value: paidShare === null ? '—' : `${paidShare}%`,
      note: paidShare === null ? 'No orders yet' : 'of this period’s order value',
      meter: paidShare,
    },
    dayCount > 1
      ? { label: 'Daily average', value: formatPesoShort(Math.round(collected / dayCount)), note: `collected over ${dayCount} days` }
      : { label: 'Customers served', value: customers.total, note: customers.repeat > 0 ? `${customers.repeat} with more than one order` : 'unique customers' },
    series.byHour
      ? { label: 'Busiest hour', value: best ? `${hourLabel(best.key)}–${hourLabel(best.key + 1)}` : '—', note: best ? <><span className="num">{formatPesoShort(best.amount)}</span> collected</> : 'No payments yet' }
      : { label: 'Best day', value: best ? dayDate.format(new Date(`${best.key}T00:00:00Z`)) : '—', note: best ? <><span className="num">{formatPesoShort(best.amount)}</span> collected</> : 'No payments yet' },
    {
      label: 'Cancelled orders',
      value: voids.count,
      valueClass: voids.count > 0 ? 'text-danger' : undefined,
      note: voids.count > 0 ? <>worth <span className="num">{formatPesoShort(voids.amount)}</span>, check the reasons</> : 'Nothing cancelled',
      to: voids.count > 0 ? '/orders?status=all' : undefined,
    },
  ];

  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${tiles.length > 4 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
      {tiles.map((tile) => {
        const body = (
          <>
            <p className="text-sm font-medium text-muted">{tile.label}</p>
            <p className={`num mt-0.5 truncate text-section ${tile.valueClass ?? 'text-uling'}`}>{tile.value}</p>
            {tile.meter != null && (
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-puti" aria-hidden="true">
                <div className="h-full rounded-full bg-success" style={{ width: `${tile.meter}%` }} />
              </div>
            )}
            <p className="mt-1 text-xs leading-snug text-muted">{tile.note}</p>
          </>
        );
        const className = `rounded-card border border-line bg-surface px-4 py-3.5 ${tile.wide ? 'col-span-2 lg:col-span-1' : ''}`;
        return tile.to
          ? <Link key={tile.label} to={tile.to} className={`${className} block hover:border-muted`}>{body}</Link>
          : <section key={tile.label} className={className}>{body}</section>;
      })}
    </div>
  );
}

// "12% more than yesterday", in words so nobody has to read arrows or colours.
function Change({ current, previous, previousLabel }) {
  if (!previous && !current) return <span className="text-muted">None yet</span>;
  if (!previous) return <span className="text-muted">None {previousLabel}</span>;
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return <span className="text-muted">Same as {previousLabel}</span>;
  return (
    <span>
      {Math.abs(percent)}% {percent > 0 ? 'more' : 'less'} than {previousLabel}
    </span>
  );
}

function StatCard({ label, value, note, valueClass = 'text-uling', to, wide = false }) {
  const body = (
    <>
      <p className="text-sm font-medium text-muted">{label}</p>
      <p className={`num mt-1 break-words text-title ${valueClass}`}>{value}</p>
      <p className="mt-1 text-sm leading-snug">{note}</p>
      {to && <p className="mt-2 text-sm font-semibold text-tina-ink underline decoration-tina-200 underline-offset-4">See orders</p>}
    </>
  );
  const className = `rounded-card border border-line bg-surface p-4 sm:p-5 ${wide ? 'col-span-2 lg:col-span-1' : ''}`;
  return to
    ? <Link to={to} className={`${className} block hover:border-muted`}>{body}</Link>
    : <section className={className}>{body}</section>;
}

function ReadyCard({ branchId }) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchReadyOrderCount(controller.signal, branchId || undefined)
      .then((count) => { if (!controller.signal.aborted) setResult({ count }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ count: null }); });
    return () => controller.abort();
  }, [branchId]);

  const count = result?.count;
  return (
    <StatCard
      label="Ready for pickup"
      value={result === null ? '…' : count === null ? '—' : count}
      note={result === null ? 'Counting…' : count === null ? 'Could not count' : 'waiting on the shelf'}
      to={count ? '/orders?status=done' : undefined}
    />
  );
}

// Shifts closed in this period: who counted, and whether the drawer was Balanced, Short or Over.
const shiftTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
const shiftDay = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

function ShiftCards({ range, today }) {
  const [state, setState] = useState({ shifts: null, error: false });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    supabase.rpc('cash_history', { p_limit: 30 }).then(({ data, error }) => {
      if (!active) return;
      setState(error ? { shifts: [], error: true } : { shifts: data ?? [], error: false });
    });
    return () => { active = false; };
  }, [version]);

  const shifts = state.shifts?.filter((shift) => {
    const closed = new Date(shift.closed_at);
    return closed >= range.start && closed < range.end;
  });

  return (
    <section aria-labelledby="shifts-heading">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="shifts-heading" className="text-section text-uling">{today ? 'Shifts today' : 'Shifts'}</h2>
        <Link to="/cash" className="inline-flex min-h-12 items-center text-sm font-semibold text-tina-ink underline decoration-tina-200 underline-offset-4">Cash</Link>
      </div>
      {state.error ? (
        <Notice>
          Shifts could not be loaded. Check the connection, then{' '}
          <button type="button" className="min-h-12 font-semibold underline underline-offset-4" onClick={() => setVersion((value) => value + 1)}>try again</button>.
        </Notice>
      ) : shifts === undefined ? (
        <div role="status" aria-label="Loading shifts" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-28 rounded-card" />
          <Skeleton className="h-28 rounded-card" />
        </div>
      ) : shifts.length === 0 ? (
        <div className="rounded-card border border-line bg-surface">
          <EmptyState
            message={today ? 'No shifts closed yet today.' : 'No shifts closed in this period.'}
            action={<Link to="/cash" className={button('secondary')}>Go to Cash</Link>}
          />
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shifts.map((shift) => (
            <li key={shift.id}>
              <Link to="/cash" className="block rounded-card border border-line bg-surface p-4 hover:border-muted sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-uling">{shift.closed_by}</p>
                    <p className="num text-xs text-muted">
                      {!today && <>{shiftDay.format(new Date(shift.closed_at))}, </>}
                      {shift.opened_at && <>{shiftTime.format(new Date(shift.opened_at))}–</>}{shiftTime.format(new Date(shift.closed_at))}
                    </p>
                  </div>
                  <ShiftBalance amount={shift.difference} size="md" />
                </div>
                <p className="mt-3 text-sm text-muted">
                  Envelope <span className="num font-semibold text-uling">{peso(shift.to_remit)}</span>
                  {' · '}{shift.received_at ? 'received' : 'not received yet'}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-5">
      <Skeleton className="h-40 rounded-card" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-28 rounded-card" />
        <Skeleton className="h-28 rounded-card" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-32 rounded-card" />)}
      </div>
    </div>
  );
}
