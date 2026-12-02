import { ClaimTag } from '../orders/orderUi';
import { businessDateKey, formatPesoShort } from '../../lib/dateRanges';

const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
const dateTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const DOT = {
  discount: 'bg-amber-500',
  cancelled: 'bg-red-600',
  paid: 'bg-green-600',
  done: 'bg-bluing-600',
};

function describe(event) {
  const who = event.staffName;
  const order = event.orders;
  const customer = order?.customer_name;
  switch (event.action) {
    case 'created':
      return event.reason
        ? <><b>{who}</b> took an order for {customer} at {Number(order?.total) === 0 ? 'no charge' : <>a custom price of <span className="figure">{formatPesoShort(order?.total)}</span></>} ({event.reason})</>
        : <><b>{who}</b> took a new order for {customer}</>;
    case 'edited':
      return event.reason
        ? <><b>{who}</b> changed {customer}’s order to a custom price ({event.reason})</>
        : <><b>{who}</b> changed the order for {customer}</>;
    case 'paid': return <><b>{who}</b> received <span className="figure">{formatPesoShort(order?.total)}</span> from {customer}</>;
    case 'done': return <><b>{who}</b> marked {customer}’s laundry ready</>;
    case 'released': return <><b>{who}</b> gave {customer} their laundry</>;
    case 'cancelled': return <><b>{who}</b> voided {customer}’s order{event.reason ? <>: “{event.reason}”</> : ''}</>;
    default: return <><b>{who}</b> updated {customer}’s order</>;
  }
}

export default function RecentActivity({ events, branchNames }) {
  const today = businessDateKey(new Date());

  return (
    <section aria-labelledby="activity-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <h2 id="activity-heading" className="text-lg font-semibold text-ink-900">What happened recently</h2>

      {events === null ? (
        <p className="py-8 text-[15px] text-ink-500">Loading…</p>
      ) : events.length === 0 ? (
        <p className="py-8 text-[15px] text-ink-500">Nothing has happened yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-ink-100">
          {events.map((event) => {
            const when = new Date(event.recorded_at);
            const branch = branchNames.get(event.orders?.branch_id);
            return (
              <li key={event.id} className="flex items-start gap-3 py-3">
                <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[event.reason && ['created', 'edited'].includes(event.action) ? 'discount' : event.action] ?? 'bg-ink-400'}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-snug text-ink-800 [&_b]:font-semibold [&_b]:text-ink-900">{describe(event)}</p>
                  <p className="mt-0.5 text-sm text-ink-500">
                    {businessDateKey(when) === today ? `Today, ${time.format(when)}` : dateTime.format(when)}
                    {branch && <>, {branch}</>}
                  </p>
                </div>
                <ClaimTag code={event.orders?.order_number} size="sm" />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
