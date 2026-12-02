import { Link } from 'react-router-dom';
import { ClaimTag, OrderStatus } from '../orders/orderUi';
import { formatPeso } from '../../lib/dateRanges';

export default function TodaysOrders({ orders, title, limit = 8 }) {
  const rows = orders.slice(0, limit);

  return (
    <section aria-labelledby="recent-orders-heading" className="rounded-2xl border border-ink-200 bg-white">
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2 sm:px-6">
        <h2 id="recent-orders-heading" className="text-[15px] font-semibold text-ink-900">{title}</h2>
        <Link to="/orders?status=all" className="text-sm font-semibold text-ink-900 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">
          All orders
        </Link>
      </div>

      {rows.length === 0 ? (
        <p className="px-5 pb-6 pt-2 text-sm text-ink-500 sm:px-6">
          No orders in this period yet.
        </p>
      ) : (
        <ul className="divide-y divide-ink-100 px-5 pb-2 sm:px-6">
          {rows.map((o) => (
            <li key={o.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto_auto] sm:gap-x-5">
              <ClaimTag code={o.order_number ?? o.id} size="sm" />
              <p className="truncate text-[15px] text-ink-900">{o.customer_name}</p>
              <p className="hidden truncate text-sm text-ink-500 sm:block">
                {(o.order_items || []).map((item) => item.service_name).join(', ')}
              </p>
              <p className="figure text-right text-[15px] font-semibold text-ink-900">{formatPeso(o.total)}</p>
              <div className="col-start-2 sm:col-start-auto sm:justify-self-end">
                <OrderStatus status={o.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
