import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiRefreshCw } from 'react-icons/fi';

import ExportButton from '../components/dashboard/ExportButton';
import ExportDialog from '../components/dashboard/ExportDialog';
import SalesChart from '../components/dashboard/SalesChart';
import SalesByService from '../components/dashboard/SalesByService';
import RecentActivity from '../components/dashboard/RecentActivity';
import BranchTable from '../components/dashboard/BranchTable';

import { formatPesoShort, formatRangeLabel, getRangeForPreset, rangeDayKeys } from '../lib/dateRanges';
import {
  PAYMENT_METHOD_LABELS,
  fetchBranches,
  fetchReadyOrderCount,
  fetchRecentActivity,
  fetchReportData,
  getAddonStats,
  getBranchStats,
  getDiscountStats,
  getPaymentStats,
  getSalesSeries,
  getServiceStats,
} from '../lib/dashboardData';

const PERIODS = [
  { key: 'today', label: 'Today', previous: 'yesterday' },
  { key: 'last_7_days', label: '7 days', previous: 'the 7 days before' },
  { key: 'last_30_days', label: '30 days', previous: 'the 30 days before' },
];

const longDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric' });

export default function Dashboard() {
  const [period, setPeriod] = useState('today');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [refreshedAt, setRefreshedAt] = useState(() => new Date());

  // Re-resolve the Manila calendar day when the owner refreshes after midnight.
  const range = useMemo(() => getRangeForPreset(period, {}, refreshedAt), [period, refreshedAt]);
  const periodInfo = PERIODS.find((item) => item.key === period);

  useEffect(() => {
    const controller = new AbortController();
    fetchBranches(controller.signal).then(setBranches).catch(() => {});
    return () => controller.abort();
  }, []);

  const activeBranches = branches.filter((branch) => branch.active);

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-ink-900">Dashboard</h1>
          <p className="mt-1 text-base text-ink-600">
            {period === 'today' ? longDate.format(refreshedAt) : formatRangeLabel(range.start, range.end)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeBranches.length > 1 && (
            <label className="flex items-center gap-2 text-[15px] text-ink-700">
              <span className="sr-only sm:not-sr-only">Branch</span>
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

          <div role="group" aria-label="Period" className="flex rounded-[12px] bg-ink-100 p-1">
            {PERIODS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={period === item.key}
                onClick={() => { setPeriod(item.key); setRefreshedAt(new Date()); }}
                className={`min-h-10 rounded-[9px] px-4 text-[15px] font-semibold ${
                  period === item.key ? 'bg-surface text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <DashboardResults
        key={`${period}-${refreshedAt.getTime()}`}
        range={range}
        period={period}
        previousLabel={periodInfo.previous}
        branchId={branchId}
        branches={activeBranches}
        onRefresh={() => setRefreshedAt(new Date())}
      />
    </div>
  );
}

function DashboardResults({ range, period, previousLabel, branchId, branches, onRefresh }) {
  const [result, setResult] = useState(null);
  const [activity, setActivity] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchReportData(range),
      fetchReportData({ start: range.comparisonStart, end: range.comparisonEnd }),
    ])
      .then(([current, previous]) => { if (active) setResult({ current, previous }); })
      .catch(() => { if (active) setResult({ error: true }); });
    return () => { active = false; };
  }, [range]);

  useEffect(() => {
    const controller = new AbortController();
    fetchRecentActivity(controller.signal)
      .then((rows) => setActivity(rows))
      .catch(() => { if (!controller.signal.aborted) setActivity([]); });
    return () => controller.abort();
  }, []);

  if (!result) return <DashboardSkeleton />;
  if (result.error) {
    return (
      <div role="alert" className="rounded-xl bg-red-50 p-4 text-base text-red-800">
        The dashboard could not load. Check the internet connection, then try again.
        <button type="button" className="ml-2 font-semibold underline" onClick={onRefresh}>Try again</button>
      </div>
    );
  }

  const inBranch = (data) => ({
    orders: data.orders.filter((order) => !branchId || order.branch_id === branchId),
    payments: data.payments.filter((payment) => !branchId || payment.orders?.branch_id === branchId),
  });
  const current = inBranch(result.current);
  const previous = inBranch(result.previous);

  const money = getPaymentStats(current.orders, current.payments);
  const previousMoney = getPaymentStats(previous.orders, previous.payments);
  const orderCount = current.orders.filter((order) => order.status !== 'cancelled').length;
  const previousOrderCount = previous.orders.filter((order) => order.status !== 'cancelled').length;
  const orderValue = current.orders.filter((order) => order.status !== 'cancelled')
    .reduce((sum, order) => sum + Number(order.total), 0);

  const methods = money.byMethod
    .filter(({ amount }) => amount > 0)
    .map(({ method, amount }) => ({ label: PAYMENT_METHOD_LABELS[method], amount }));

  const addonTotal = getAddonStats(current.orders).reduce((sum, row) => sum + row.revenue, 0);
  const serviceRows = [
    ...getServiceStats(current.orders).map((row) => ({ name: row.name, amount: row.revenue })),
    ...(addonTotal > 0 ? [{ name: 'Add-ons', amount: addonTotal }] : []),
  ].sort((a, b) => b.amount - a.amount);

  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const events = activity === null ? null : activity
    .filter((event) => !branchId || event.orders?.branch_id === branchId)
    .slice(0, 6);
  const showBranches = !branchId && branches.length > 1;

  const exportRange = period === 'today'
    ? { initialPreset: 'today' }
    : { initialPreset: 'custom', initialCustomRange: rangeDayKeys(range) };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <StatCard
          label="Money collected"
          value={formatPesoShort(money.paidAmount)}
          note={<Change current={money.paidAmount} previous={previousMoney.paidAmount} previousLabel={previousLabel} />}
          wide
        />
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
          valueClass={money.unpaidAmount > 0 ? 'text-red-700' : undefined}
          note={money.unpaidCount === 0 ? 'Everyone has paid' : `${money.unpaidCount} ${money.unpaidCount === 1 ? 'order' : 'orders'} to collect`}
          to={money.unpaidCount > 0 ? '/orders?status=all' : undefined}
        />
        <ReadyCard branchId={branchId} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <SalesChart series={getSalesSeries(current.payments, range)} methods={methods} />
        <SalesByService rows={serviceRows} discounts={getDiscountStats(current.orders)} />
      </div>

      <div className={`grid gap-5 ${showBranches ? 'lg:grid-cols-2' : ''}`}>
        <RecentActivity events={events} branchNames={branchNames} />
        {showBranches && <BranchTable rows={getBranchStats(branches, current.orders, current.payments)} />}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-ink-200 bg-surface px-3.5 text-sm font-semibold text-ink-800 hover:border-ink-300 hover:bg-ink-50"
          onClick={onRefresh}
        >
          <FiRefreshCw aria-hidden="true" size={14} />
          Refresh
        </button>
        <ExportButton onClick={() => setExportOpen(true)} />
      </div>

      {exportOpen && (
        <ExportDialog
          open
          onClose={() => setExportOpen(false)}
          {...exportRange}
          snapshot={{ range, data: result.current }}
        />
      )}
    </div>
  );
}

// "12% more than yesterday", in words so nobody has to read arrows or colours.
function Change({ current, previous, previousLabel }) {
  if (!previous && !current) return <span className="text-ink-500">None yet</span>;
  if (!previous) return <span className="text-ink-600">None {previousLabel}</span>;
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return <span className="text-ink-600">Same as {previousLabel}</span>;
  return (
    <span className={percent > 0 ? 'text-green-700' : 'text-amber-800'}>
      {Math.abs(percent)}% {percent > 0 ? 'more' : 'less'} than {previousLabel}
    </span>
  );
}

function StatCard({ label, value, note, valueClass = 'text-ink-900', to, wide = false }) {
  const body = (
    <>
      <p className="text-[15px] font-medium text-ink-600">{label}</p>
      <p className={`figure mt-1 break-words text-[32px] font-bold leading-tight sm:text-4xl ${valueClass}`}>{value}</p>
      <p className="mt-1 text-sm leading-snug">{note}</p>
      {to && <p className="mt-2 text-sm font-semibold text-ink-900 underline decoration-ink-300 underline-offset-4">See orders</p>}
    </>
  );
  const className = `rounded-2xl border border-ink-200 bg-surface p-4 sm:p-5 ${wide ? 'col-span-2 lg:col-span-1' : ''}`;
  return to
    ? <Link to={to} className={`${className} block hover:border-ink-300`}>{body}</Link>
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

function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-5 animate-pulse">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className={`h-32 rounded-2xl bg-ink-100 ${index === 0 ? 'col-span-2 lg:col-span-1' : ''}`} />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[5fr_3fr]">
        <div className="h-80 rounded-2xl bg-ink-100" />
        <div className="h-80 rounded-2xl bg-ink-100" />
      </div>
    </div>
  );
}
