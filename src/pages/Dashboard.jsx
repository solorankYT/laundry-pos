import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiPackage, FiRefreshCw } from 'react-icons/fi';

import DateRangeSelector from '../components/dashboard/DateRangeSelector';
import ExportButton from '../components/dashboard/ExportButton';
import ExportDialog from '../components/dashboard/ExportDialog';
import PaymentSummary from '../components/dashboard/PaymentSummary';
import TodaysOrders from '../components/dashboard/TodaysOrders';

import { formatRangeLabel, getRangeForPreset } from '../lib/dateRanges';
import { fetchReportData, fetchReadyOrderCount, getPaymentStats } from '../lib/dashboardData';

export default function Dashboard() {
  const [preset, setPreset] = useState('today');
  const [customRange, setCustomRange] = useState(null);
  const [refreshedAt, setRefreshedAt] = useState(() => new Date());

  function refresh() {
    setRefreshedAt(new Date());
  }
  // Re-resolve the Manila calendar day when the owner refreshes after midnight.
  const range = useMemo(
    () => getRangeForPreset(preset, customRange ?? {}, refreshedAt),
    [preset, customRange, refreshedAt],
  );

  function handleRangeChange(nextPreset, nextCustom) {
    setPreset(nextPreset);
    if (nextPreset === 'custom') setCustomRange(nextCustom);
    refresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 sm:text-3xl">Dashboard</h1>
          <p className="mt-1 text-sm text-ink-500">
            {formatRangeLabel(range.start, range.end)} (Philippine time)
          </p>
        </div>
        <DateRangeSelector preset={preset} customRange={customRange} onChange={handleRangeChange} />
      </div>
      <DashboardResults
        key={`${range.start.getTime()}-${range.end.getTime()}-${refreshedAt.getTime()}`}
        range={range}
        preset={preset}
        customRange={customRange}
        onRefresh={refresh}
      />
    </div>
  );
}

function DashboardResults({ range, preset, customRange, onRefresh }) {
  const [result, setResult] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetchReportData(range)
      .then((data) => { if (active) setResult({ data }); })
      .catch(() => { if (active) setResult({ error: true }); });
    return () => { active = false; };
  }, [range]);

  if (!result) return <DashboardSkeleton />;
  if (result.error) {
    return (
      <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
        The dashboard could not load. Check the connection and try again.
        <button type="button" className="ml-2 font-semibold underline" onClick={onRefresh}>Try again</button>
      </div>
    );
  }

  const { orders, payments } = result.data;
  const collections = getPaymentStats(orders, payments);

  return (
    <div className="space-y-5">
      <div className="grid items-stretch gap-4 lg:grid-cols-[2fr_1fr]">
        <PaymentSummary stats={collections} />
        <ReadyForPickup />
      </div>
      <TodaysOrders orders={orders} title="Recent orders" limit={3} />
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-ink-200 bg-white px-3.5 text-sm font-semibold text-ink-800 hover:border-ink-300 hover:bg-ink-50"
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
          initialPreset={preset}
          initialCustomRange={customRange}
          snapshot={{ range, data: result.data }}
        />
      )}
    </div>
  );
}

function ReadyForPickup() {
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchReadyOrderCount(controller.signal)
      .then((count) => { if (!controller.signal.aborted) setResult({ count }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ count: null }); });
    return () => controller.abort();
  }, []);

  return (
    <section aria-labelledby="ready-heading" className="flex flex-col justify-between gap-5 rounded-2xl border border-ink-200 bg-white p-5 sm:p-6">
      <div>
        <h2 id="ready-heading" className="flex items-center gap-2 text-sm font-medium text-ink-600">
          <FiPackage aria-hidden="true" size={16} />
          Ready for pickup
        </h2>
        <div className="mt-1" aria-live="polite">
          {result === null ? <p className="text-sm text-ink-500">Counting ready orders…</p>
            : result.count === null ? <p className="text-sm text-ink-500">The ready count could not load.</p>
              : <>
                <p className="figure text-5xl font-bold leading-none text-ink-900">{result.count}</p>
                <p className="mt-2 text-sm text-ink-500">
                  {result.count === 1 ? 'order' : 'orders'} waiting to be picked up, from any day
                </p>
              </>}
        </div>
      </div>
      <Link to="/orders?status=done" className="inline-flex min-h-11 w-fit items-center rounded-[10px] border border-ink-200 px-3.5 text-sm font-semibold text-ink-800 hover:border-ink-300 hover:bg-ink-50">
        See ready orders
      </Link>
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-5 animate-pulse">
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="h-64 rounded-2xl bg-ink-100" />
        <div className="h-44 rounded-2xl bg-ink-100 lg:h-full" />
      </div>
      <div className="h-40 rounded-2xl bg-ink-100" />
    </div>
  );
}
