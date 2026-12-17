import { ClaimTag } from '../orders/orderUi';
import { businessDateKey, formatPesoShort } from '../../lib/dateRanges';
import Skeleton from '../ui/Skeleton';

const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
const dateTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const DOT = {
  discount: 'bg-warning',
  cancelled: 'bg-danger',
  paid: 'bg-success',
  done: 'bg-tina',
};

function describe(event) {
  const who = event.staffName;
  const order = event.orders;
  const customer = order?.customer_name;
  switch (event.action) {
    case 'created':
      return event.reason
        ? <><b>{who}</b> took an order for {customer} at {Number(order?.total) === 0 ? 'no charge' : <>a custom price of <span className="num">{formatPesoShort(order?.total)}</span></>} ({event.reason})</>
        : <><b>{who}</b> took a new order for {customer}</>;
    case 'edited':
      return event.reason
        ? <><b>{who}</b> changed {customer}’s order to a custom price ({event.reason})</>
        : <><b>{who}</b> changed the order for {customer}</>;
    case 'paid': return <><b>{who}</b> received <span className="num">{formatPesoShort(order?.total)}</span> from {customer}</>;
    case 'payment_undone': return <><b>{who}</b> undid the payment for {customer}’s order{event.reason ? <>: “{event.reason}”</> : ''}</>;
    case 'done': return <><b>{who}</b> marked {customer}’s laundry ready</>;
    case 'released': return <><b>{who}</b> gave {customer} their laundry</>;
    case 'cancelled': return <><b>{who}</b> cancelled {customer}’s order{event.reason ? <>: “{event.reason}”</> : ''}</>;
    default: return <><b>{who}</b> updated {customer}’s order</>;
  }
}

export default function RecentActivity({ events, branchNames }) {
  const today = businessDateKey(new Date());

  return (
    <section aria-labelledby="activity-heading" className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <h2 id="activity-heading" className="text-section text-uling">What happened recently</h2>

      {events === null ? (
        <div role="status" aria-label="Loading activity" className="space-y-3 py-2">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : events.length === 0 ? (
        <p className="py-8 text-sm text-muted">Nothing has happened yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {events.map((event) => {
            const when = new Date(event.recorded_at);
            const branch = branchNames.get(event.orders?.branch_id);
            return (
              <li key={event.id} className="flex items-start gap-3 py-3">
                <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[event.reason && ['created', 'edited'].includes(event.action) ? 'discount' : event.action] ?? 'bg-muted'}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug text-uling [&_b]:font-semibold [&_b]:text-uling">{describe(event)}</p>
                  <p className="mt-0.5 text-sm text-muted">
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
