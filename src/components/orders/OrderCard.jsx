import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import { Banknote } from 'lucide-react'
import {
  ClaimTag,
  MoneyLine,
  OrderConfirm,
  OrderStatus,
} from './orderUi'
import { button } from './buttons'
import { activateOnEnter, formatServices, orderCode, useOrderQuickActions } from './orderData'

dayjs.extend(relativeTime)

export default function OrderCard({
  order,
  onUpdateStatus,
  onOpenPayment,
  onClick,
  isActive,
}) {
  const {
    updating,
    confirm,
    setConfirm,
    isPaid,
    advance,
    releaseBlocked,
    askAdvance,
  } = useOrderQuickActions({ order, onUpdateStatus })

  const closed = ['released', 'cancelled'].includes(order.status)

  return (
    <>
      <article
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={activateOnEnter(onClick)}
        aria-label={`Open order for ${order.customer_name}`}
        className={`
          flex flex-col rounded-card border bg-surface text-left cursor-pointer transition-colors
          ${isActive ? 'border-tina-ink ring-1 ring-tina-ink' : 'border-line hover:border-muted'}
        `}
      >
        <div className="px-4 pt-4 pb-3">
          <div className="flex items-center justify-between gap-3">
            <ClaimTag code={orderCode(order)} size="sm" />
            <OrderStatus status={order.status} />
          </div>

          <h3 className="mt-3 truncate text-base font-semibold leading-snug text-uling">
            {order.customer_name}
          </h3>
          <p className="truncate text-xs text-muted">
            {formatServices(order.order_items)}
          </p>

          <div className="mt-3 flex items-end justify-between gap-3">
            <MoneyLine total={order.total} paid={isPaid} regular={order.subtotal} />
            <time dateTime={order.created_at} className="shrink-0 pb-1 text-xs text-muted">
              {dayjs(order.created_at).fromNow()}
            </time>
          </div>
        </div>

        {!closed && (
          <div
            className="mt-auto flex gap-2 border-t border-line px-3 py-3"
            onClick={e => e.stopPropagation()}
            onKeyDown={e => e.stopPropagation()}
          >
            {!isPaid && (
              <button
                type="button"
                onClick={onOpenPayment}
                disabled={updating}
                className={`flex-1 ${button('secondary')}`}
              >
                <Banknote size={20} aria-hidden="true" />
                {updating ? 'Saving…' : 'Take payment'}
              </button>
            )}

            {advance && !releaseBlocked && (
              <button
                type="button"
                onClick={askAdvance}
                disabled={updating}
                className={`flex-1 ${button('secondary')}`}
              >
                {updating ? 'Saving…' : advance.label}
              </button>
            )}
          </div>
        )}

        {releaseBlocked && (
          <p className="-mt-1 px-4 pb-3 text-xs text-muted">Take payment first, then give it to the customer.</p>
        )}
      </article>

      <OrderConfirm
        confirm={confirm}
        onCancel={() => setConfirm(null)}
      />
    </>
  )
}
