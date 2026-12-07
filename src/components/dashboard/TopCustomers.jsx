import { formatPesoShort } from '../../lib/dateRanges';

// The customers who brought in the most in this period, and how many came back more than once.
export default function TopCustomers({ customers }) {
  const { top, total, repeat } = customers;
  const best = top[0]?.spent ?? 0;

  return (
    <section aria-labelledby="customers-heading" className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="customers-heading" className="text-lg font-semibold text-uling">Best customers</h2>
        {total > 0 && (
          <p className="text-sm text-muted">
            <span className="num font-semibold text-uling">{total}</span> {total === 1 ? 'customer' : 'customers'}
            {repeat > 0 && <>, <span className="num font-semibold text-uling">{repeat}</span> came back</>}
          </p>
        )}
      </div>

      {top.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">No customers in this period yet.</p>
      ) : (
        <ol className="mt-4 divide-y divide-line">
          {top.map((row, index) => (
            <li key={row.key} className="flex items-center gap-3 py-3">
              <span className="num grid h-8 w-8 shrink-0 place-items-center rounded-full bg-puti text-sm font-semibold text-uling" aria-hidden="true">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-uling">{row.name}</p>
                <p className="text-sm text-muted">
                  {row.orders} {row.orders === 1 ? 'order' : 'orders'}
                  {row.unpaid > 0 && <span className="text-danger"> · owes <span className="num">{formatPesoShort(row.unpaid)}</span></span>}
                </p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-puti" aria-hidden="true">
                  <div className="h-full rounded-full bg-tina" style={{ width: `${Math.max(4, (row.spent / best) * 100)}%` }} />
                </div>
              </div>
              <span className="num shrink-0 text-sm font-semibold text-uling">{formatPesoShort(row.spent)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
