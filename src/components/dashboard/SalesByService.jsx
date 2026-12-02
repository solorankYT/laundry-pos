import { formatPesoShort } from '../../lib/dateRanges';

export default function SalesByService({ rows, discounts }) {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);

  return (
    <section aria-labelledby="by-service-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <h2 id="by-service-heading" className="text-lg font-semibold text-ink-900">What customers paid for</h2>
      <p className="mt-0.5 text-[15px] text-ink-500">Share of order value in this period</p>

      {total === 0 ? (
        <p className="py-10 text-center text-[15px] text-ink-500">No orders in this period yet.</p>
      ) : (
        <ul className="mt-5 space-y-4">
          {rows.slice(0, 6).map((row) => {
            const share = Math.round((row.amount / total) * 100);
            return (
              <li key={row.name}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[15px] text-ink-900">{row.name}</span>
                  <span className="shrink-0 text-[15px] text-ink-600">
                    <span className="figure font-semibold text-ink-900">{formatPesoShort(row.amount)}</span>
                    <span className="figure ml-2 inline-block w-10 text-right">{share}%</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
                  <div className="h-full rounded-full bg-bluing-600" style={{ width: `${Math.max(share, 1)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {discounts?.count > 0 && (
        <p className="mt-5 border-t border-ink-100 pt-4 text-[15px] text-ink-600">
          Discounts and free orders:{' '}
          <span className="figure font-semibold text-ink-900">{formatPesoShort(discounts.amount)}</span>{' '}
          on {discounts.count} {discounts.count === 1 ? 'order' : 'orders'}
          {discounts.freeCount > 0 && <> ({discounts.freeCount} free)</>}
        </p>
      )}
    </section>
  );
}
