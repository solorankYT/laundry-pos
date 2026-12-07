import { formatPesoShort } from '../../lib/dateRanges';

export default function SalesByService({ rows, discounts }) {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);

  return (
    <section aria-labelledby="by-service-heading" className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <h2 id="by-service-heading" className="text-lg font-semibold text-uling">What customers paid for</h2>
      <p className="mt-0.5 text-sm text-muted">Share of order value in this period</p>

      {total === 0 ? (
        <p className="py-10 text-center text-sm text-muted">No orders in this period yet.</p>
      ) : (
        <ul className="mt-5 space-y-4">
          {rows.slice(0, 6).map((row) => {
            const share = Math.round((row.amount / total) * 100);
            return (
              <li key={row.name}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-sm text-uling">{row.name}</span>
                  <span className="shrink-0 text-sm text-muted">
                    <span className="num font-semibold text-uling">{formatPesoShort(row.amount)}</span>
                    <span className="num ml-2 inline-block w-10 text-right">{share}%</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-puti" aria-hidden="true">
                  <div className="h-full rounded-full bg-tina" style={{ width: `${Math.max(share, 1)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {discounts?.count > 0 && (
        <p className="mt-5 border-t border-line pt-4 text-sm text-muted">
          Discounts and free orders:{' '}
          <span className="num font-semibold text-uling">{formatPesoShort(discounts.amount)}</span>{' '}
          on {discounts.count} {discounts.count === 1 ? 'order' : 'orders'}
          {discounts.freeCount > 0 && <> ({discounts.freeCount} free)</>}
        </p>
      )}
    </section>
  );
}
