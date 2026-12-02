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
import { ORDER_ROW_GRID, activateOnEnter, formatServices, orderCode, useOrderQuickActions } from './orderData'

dayjs.extend(relativeTime)

export default function OrderRow({
  order,
  onClick,
  onUpdateStatus,
  onOpenPayment,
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
  } = useOrderQuickActions({
    order,
    onUpdateStatus,
  })

  const servicesSummary = formatServices(order.order_items)
  const closed = ['released', 'cancelled'].includes(order.status)

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={activateOnEnter(onClick)}
        aria-label={`Open order for ${order.customer_name}`}
        className={`
          grid ${ORDER_ROW_GRID}
          items-center gap-x-4 border-t border-ink-100 px-5 py-3.5
          text-left text-sm cursor-pointer transition-colors
          ${isActive ? 'bg-bluing-50' : 'hover:bg-ink-50'}
        `}
      >
        {/* CLAIM + CUSTOMER */}
        <div className="flex min-w-0 items-center gap-3">
          <ClaimTag code={orderCode(order)} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink-900">{order.customer_name}</p>
            <time dateTime={order.created_at} className="text-xs text-ink-500">
              {dayjs(order.created_at).fromNow()}
            </time>
          </div>
        </div>

        {/* SERVICES */}
        <p className="truncate text-[13px] text-ink-600" title={servicesSummary}>
          {servicesSummary}
        </p>

        {/* TOTAL */}
        <MoneyLine total={order.total} paid={isPaid} regular={order.subtotal} size="sm" />

        {/* STATUS */}
        <div>
          <OrderStatus status={order.status} />
        </div>

        {/* ACTIONS */}
        <div
          className="flex items-center justify-end gap-2"
          onClick={e => e.stopPropagation()}
          onKeyDown={e => e.stopPropagation()}
        >
          {closed ? null : (
            <>
              {!isPaid && (
                <button
                  type="button"
                  onClick={onOpenPayment}
                  disabled={updating}
                  className={`min-h-10 ${button(releaseBlocked ? 'primary' : 'secondary')}`}
                >
                  <Banknote size={15} aria-hidden="true" />
                  {updating ? 'Saving…' : 'Take payment'}
                </button>
              )}

              {advance && !releaseBlocked && (
                <button
                  type="button"
                  onClick={askAdvance}
                  disabled={updating}
                  className={`min-h-10 ${button('primary')}`}
                >
                  {updating ? 'Saving…' : advance.label}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <OrderConfirm
        confirm={confirm}
        onCancel={() => setConfirm(null)}
      />
    </>
  )
}
