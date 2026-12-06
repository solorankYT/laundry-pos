import { formatPesoShort } from '../../lib/dateRanges';

// The customers who brought in the most in this period, and how many came back more than once.
export default function TopCustomers({ customers }) {
  const { top, total, repeat } = customers;
  const best = top[0]?.spent ?? 0;

  return (
    <section aria-labelledby="customers-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="customers-heading" className="text-lg font-semibold text-ink-900">Best customers</h2>
        {total > 0 && (
          <p className="text-[15px] text-ink-600">
            <span className="figure font-semibold text-ink-900">{total}</span> {total === 1 ? 'customer' : 'customers'}
            {repeat > 0 && <>, <span className="figure font-semibold text-ink-900">{repeat}</span> came back</>}
          </p>
        )}
      </div>

      {top.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-ink-500">No customers in this period yet.</p>
      ) : (
        <ol className="mt-4 divide-y divide-ink-100">
          {top.map((row, index) => (
            <li key={row.key} className="flex items-center gap-3 py-3">
              <span className="figure grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink-100 text-sm font-semibold text-ink-700" aria-hidden="true">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold text-ink-900">{row.name}</p>
                <p className="text-sm text-ink-500">
                  {row.orders} {row.orders === 1 ? 'order' : 'orders'}
                  {row.unpaid > 0 && <span className="text-red-700"> · owes <span className="figure">{formatPesoShort(row.unpaid)}</span></span>}
                </p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
                  <div className="h-full rounded-full bg-bluing-600" style={{ width: `${Math.max(4, (row.spent / best) * 100)}%` }} />
                </div>
              </div>
              <span className="figure shrink-0 text-[15px] font-semibold text-ink-900">{formatPesoShort(row.spent)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
