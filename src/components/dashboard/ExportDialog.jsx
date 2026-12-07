import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { button } from '../orders/buttons';
import Notice from '../ui/Notice';
import { getRangeForPreset, formatRangeLabel, isValidCustomRange, PRESETS } from '../../lib/dateRanges';

const REPORT_OPTIONS = [
  { key: 'daily_summary', label: 'Daily Summary', hint: 'Cash, GCash, and outstanding balances by day' },
  { key: 'sales', label: 'Sales', hint: 'Daily totals and individual collections' },
  { key: 'orders', label: 'Orders', hint: 'Order list with status' },
  { key: 'services', label: 'Services', hint: 'Performance by service' },
  { key: 'payments', label: 'Payments', hint: 'Payments by method and cashier' },
  { key: 'profit', label: 'Profit & Expenses', hint: 'Money collected, expenses and profit' },
  { key: 'full', label: 'Full Report', hint: 'All of the above in one workbook' },
];

/**
 * Modal export dialog. Defaults to whatever period the dashboard is
 * currently showing, and — if `activeFilters` is passed (e.g. the owner is
 * viewing filtered orders) — offers to export just those results.
 */
export default function ExportDialog({ open, onClose, initialPreset = 'today', initialCustomRange, activeFilters, snapshot, hasCustomerData = true }) {
  const [preset, setPreset] = useState(initialPreset);
  const [customRange, setCustomRange] = useState(initialCustomRange || {});
  const [reportType, setReportType] = useState('daily_summary');
  const [useFilters, setUseFilters] = useState(Boolean(activeFilters));
  const [status, setStatus] = useState('idle');

  if (!open) return null;

  const validRange = preset !== 'custom' || isValidCustomRange(customRange);
  const range = validRange ? getRangeForPreset(preset, customRange) : null;
  const rangeLabel = range ? formatRangeLabel(range.start, range.end) : 'Choose a valid date range.';
  const snapshotMatches = range && snapshot
    && snapshot.range.start.getTime() === range.start.getTime()
    && snapshot.range.end.getTime() === range.end.getTime();

  async function handleExport() {
    if (!range) return;
    setStatus('working');
    try {
      const { exportToExcel } = await import('../../lib/exportExcel');
      await exportToExcel({
        reportType,
        range,
        data: snapshotMatches ? snapshot.data : undefined,
        filters: useFilters ? activeFilters : {},
        hasCustomerData,
      });
      onClose();
    } catch (err) {
      console.error(err);
      setStatus('error');
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="export-title" className="fixed inset-0 z-50 flex items-end justify-center bg-scrim sm:items-center sm:p-4">
      <div className="sheet-in max-h-[90vh] w-full overflow-y-auto rounded-t-sheet bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-raised sm:max-w-md sm:rounded-sheet">
        <div className="flex items-center justify-between mb-4">
          <h2 id="export-title" className="text-section text-uling">Export report</h2>
          <button aria-label="Close export" disabled={status === 'working'} onClick={onClose} className="-mr-2 grid h-12 w-12 place-items-center rounded-control text-muted hover:bg-puti">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <label htmlFor="export-range" className="block text-sm font-medium text-uling">Date range</label>
        <select
          id="export-range"
          className="mt-1.5 mb-1 block h-12 w-full rounded-control border border-line bg-surface px-3 text-base text-uling focus:border-tina-ink focus:outline-none focus:ring-1 focus:ring-tina-ink"
          value={preset}
          onChange={(e) => setPreset(e.target.value)}
        >
          {PRESETS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>

        {preset === 'custom' && (
          <div className="flex items-center gap-1.5 mb-2">
            <input
              type="date"
              aria-label="Start date"
              className="h-12 min-w-0 flex-1 rounded-control border border-line bg-surface px-2 text-base text-uling"
              value={customRange.start || ''}
              onChange={(e) => setCustomRange((c) => ({ ...c, start: e.target.value }))}
            />
            <span className="text-sm text-muted">to</span>
            <input
              type="date"
              aria-label="End date"
              className="h-12 min-w-0 flex-1 rounded-control border border-line bg-surface px-2 text-base text-uling"
              value={customRange.end || ''}
              onChange={(e) => setCustomRange((c) => ({ ...c, end: e.target.value }))}
            />
          </div>
        )}

        <p className="text-xs text-muted mb-4">{rangeLabel}</p>

        <p className="mb-1.5 text-sm font-medium text-uling">Report</p>
        <div className="space-y-1 mb-4">
          {REPORT_OPTIONS.map((opt) => (
            <label
              key={opt.key}
              className={`flex min-h-12 cursor-pointer items-start gap-2.5 rounded-control border px-3 py-2.5 ${
                reportType === opt.key ? 'border-tina-ink bg-banlaw' : 'border-line hover:bg-puti'
              }`}
            >
              <input
                type="radio"
                name="reportType"
                className="mt-1 accent-tina"
                checked={reportType === opt.key}
                onChange={() => setReportType(opt.key)}
              />
              <span>
                <span className="block text-sm text-uling">{opt.label}</span>
                <span className="block text-xs text-muted">{opt.hint}</span>
              </span>
            </label>
          ))}
        </div>

        {activeFilters && Object.keys(activeFilters).length > 0 && (
          <label className="mb-4 flex min-h-12 items-center gap-2 text-sm text-uling">
            <input type="checkbox" checked={useFilters} onChange={(e) => setUseFilters(e.target.checked)} />
            Export current results only ({Object.values(activeFilters).join(', ')})
          </label>
        )}

        {status === 'error' && (
          <Notice className="mb-3">The report could not be made. Check the connection and try again.</Notice>
        )}

        <div className="mt-1 flex gap-3">
          <button type="button" disabled={status === 'working'} onClick={onClose} className={`flex-1 ${button('secondary')}`}>
            Cancel
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={!validRange || status === 'working'}
            className={`flex-1 ${button('primary')}`}
          >
            <Download size={20} aria-hidden="true" />
            {status === 'working' ? 'Preparing\u2026' : 'Export to Excel'}
          </button>
        </div>
      </div>
    </div>
  );
}
