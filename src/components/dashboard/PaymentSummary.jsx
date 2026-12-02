import { Link } from 'react-router-dom';
import { PAYMENT_METHOD_LABELS } from '../../lib/dashboardData';
import { formatPeso } from '../../lib/dateRanges';

// One shade per payment method, so the bar and the legend match.
const METHOD_COLOR = {
  cash: 'bg-ink-900',
  gcash: 'bg-bluing-600',
  other: 'bg-ink-400',
};

export default function PaymentSummary({ stats }) {
  const methods = stats.byMethod.filter(({ method, amount }) => method !== 'other' || amount !== 0);
  const total = stats.paidAmount;

  return (
    <section aria-labelledby="collected-heading" className="rounded-2xl border border-ink-200 bg-white">
      <div className="p-5 sm:p-6">
        <h2 id="collected-heading" className="text-sm font-medium text-ink-600">Money collected</h2>
        <p className="figure mt-1 break-words text-5xl font-bold leading-none text-ink-900 sm:text-6xl">
          {formatPeso(total)}
        </p>

        {total > 0 && (
          <div className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            {methods.filter(({ amount }) => amount > 0).map(({ method, amount }) => (
              <span key={method} className={METHOD_COLOR[method]} style={{ width: `${(amount / total) * 100}%` }} />
            ))}
          </div>
        )}

        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3">
          {methods.map(({ method, amount }) => (
            <div key={method}>
              <dt className="flex items-center gap-1.5 text-sm text-ink-600">
                <span className={`h-2 w-2 rounded-full ${METHOD_COLOR[method]}`} aria-hidden="true" />
                {PAYMENT_METHOD_LABELS[method]}
              </dt>
              <dd className="figure mt-0.5 text-lg font-semibold text-ink-900">{formatPeso(amount)}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-ink-100 px-5 py-4 sm:px-6">
        <div>
          <p className="text-sm font-semibold text-ink-900">
            Still unpaid <span className="figure ml-1 text-red-700">{formatPeso(stats.unpaidAmount)}</span>
          </p>
          <p className="text-sm text-ink-500">
            {stats.unpaidCount} {stats.unpaidCount === 1 ? 'order' : 'orders'} from this period
          </p>
        </div>
        {stats.unpaidCount > 0 && (
          <Link to="/orders?status=all" className="text-sm font-semibold text-ink-900 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">
            See orders
          </Link>
        )}
      </div>
    </section>
  );
}
