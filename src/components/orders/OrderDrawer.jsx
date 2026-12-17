import { useEffect, useEffectEvent, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { X, Pencil, Ban, Banknote, NotebookPen, Printer, Trash2, Undo2 } from 'lucide-react'
import {
  ClaimTag,
  MoneyLine,
  OrderConfirm,
  StageProgress,
} from './orderUi'
import { button } from './buttons'
import Notice from '../ui/Notice'
import { orderCode, useOrderQuickActions, peso, PAYMENT_METHODS, formatPickup, isRejectedOrderWrite, orderActionError } from './orderData'
import { formatKg, moneyTimes } from './pricing'
import { printClaimStub } from './claimStub'
import SmsStatus from './SmsStatus'
import OrderHistory from './OrderHistory'
import { staffName, useStaffNames } from '../../lib/staffNames'
import { useAuth } from '../../hooks/useAuth'
import { businessDateKey } from '../../lib/dateRanges'
import OrderDatePicker from './OrderDatePicker'
import { useBackButton } from '../../hooks/useBackButton'

// Secondary order actions: icon over a short label on phones, side by side from sm up.
const SMALL_ACTION = 'min-w-0 max-sm:flex-col max-sm:gap-1 max-sm:px-1 max-sm:py-1.5 max-sm:text-xs'

// Quick reasons for Undo payment, so nobody has to type.
const UNDO_REASONS = ['Not paid yet', 'Wrong payment method', 'Wrong order', 'Other']
const CANCEL_REASONS = ['Customer changed mind', 'Entered by mistake', 'Entered twice', 'Other']
const DELETE_REASONS = ['Test order', 'Entered twice', 'Entered by mistake', 'Other']

// Big reason buttons, so nobody has to type. "Other" opens a short text box.
function ReasonPicker({ reasons, value, other, onChange, onOtherChange, disabled }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold text-uling">Why?</legend>
      <div className="grid grid-cols-2 gap-2">
        {reasons.map(reason => (
          <button
            key={reason}
            type="button"
            aria-pressed={value === reason}
            onClick={() => onChange(reason)}
            className={`min-h-12 rounded-control border px-3.5 text-left text-base ${value === reason ? 'border-tina-ink bg-tina-50 font-semibold text-tina-ink' : 'border-line bg-surface text-uling hover:bg-puti'}`}
          >
            {reason}
          </button>
        ))}
      </div>
      {value === 'Other' && (
        <input
          className="mt-2 block h-12 w-full rounded-control border border-line bg-surface px-3.5 text-base text-uling outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
          placeholder="Type the reason"
          maxLength={150}
          autoFocus
          value={other}
          onChange={event => onOtherChange(event.target.value)}
        />
      )}
    </fieldset>
  )
}

const reasonText = (value, other) => (value === 'Other' ? other.trim() : value)

// Undo a status a few minutes later: Ready until the text goes out, Picked up for 15 minutes.
const UNDO_RELEASE_MS = 15 * 60 * 1000

export default function OrderDrawer({
  order,
  onClose,
  onUpdateStatus,
  onMarkPaid,
  onEdit,
  onVoid,
  onDelete,
  onUndoPayment,
  startPayment,
  actionError,
}) {
  const [visible, setVisible] = useState(false)
  const [panel, setPanel] = useState(startPayment ? 'payment' : null)
  const [panelError, setPanelError] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  // Payment date: optional, owners only, hidden until asked for. Null means today.
  const [paidOn, setPaidOn] = useState(null)
  const { role } = useAuth()
  // The phone's Back button steps back like Escape: an open step first, then the order itself.
  useBackButton(true, () => {
    if (panel && !requestInFlight.current && !paymentUnconfirmed) showPanel(null)
    else if (!panel) handleClose()
  })
  const today = businessDateKey(new Date())
  const orderDay = businessDateKey(order.created_at)
  const [pendingPaymentAmount, setPendingPaymentAmount] = useState(null)
  const paymentUnconfirmed = pendingPaymentAmount !== null
  const [voidReason, setVoidReason] = useState('')
  const [voidOther, setVoidOther] = useState('')
  const [deleteReason, setDeleteReason] = useState('')
  const [deleteOther, setDeleteOther] = useState('')
  const [undoReason, setUndoReason] = useState('')
  const [undoOther, setUndoOther] = useState('')
  const [tab, setTab] = useState('details')
  const staffNames = useStaffNames()
  const paymentRequest = useRef(null)
  const requestInFlight = useRef(false)

  const {
    updating,
    setUpdating,
    confirm,
    setConfirm,
    isPaid,
    advance,
    releaseBlocked,
    askAdvance,
  } = useOrderQuickActions({ order, onUpdateStatus })

  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  const completed = ['released', 'cancelled'].includes(order.status)
  const isFree = Number(order.total) === 0
  const canChangeOrder = !completed && !isPaid
  // Any order still in the shop can be edited; a paid one keeps its total.
  const canEditOrder = !completed
  const hasPayment = isPaid && !isFree
  // A payment taken by mistake can be taken back until the order is released.
  const canUndoPayment = !completed && hasPayment
  const undoText = reasonText(undoReason, undoOther)
  const voidText = reasonText(voidReason, voidOther)
  const deleteText = reasonText(deleteReason, deleteOther)
  // The time is read once when the order opens, which is close enough for a 15-minute window.
  const [openedAt] = useState(() => Date.now())
  const canUndoRelease = order.status === 'released' && order.updated_at
    && openedAt - new Date(order.updated_at).getTime() < UNDO_RELEASE_MS
  const code = orderCode(order)
  const regularPrice = Number(order.subtotal ?? order.total)
  const discounted = regularPrice > Number(order.total)

  const items = [
    ...(order.order_items ?? []).map(item => {
      const perKg = item.pricing === 'per_kg'
      const charged = Number(item.quantity)
      return {
        id: `item-${item.id}`,
        name: item.service_name,
        qty: charged,
        unit: Number(item.price),
        subtotal: moneyTimes(item.price, charged),
        detail: perKg
          ? (item.weight_kg
            ? `Weighed ${formatKg(item.weight_kg)}, charged ${formatKg(charged)} minimum at ${peso(item.price)}/kg`
            : `${formatKg(charged)} × ${peso(item.price)}/kg`)
          : `${charged} × ${peso(item.price)}`,
      }
    }),
    ...(order.order_addons ?? []).map(addon => ({
      id: `addon-${addon.id}`,
      name: addon.addon_name ?? addon.addons?.name ?? 'Add-on',
      qty: addon.quantity,
      unit: Number(addon.unit_price),
      subtotal: Number(addon.total),
      detail: `${addon.quantity} × ${peso(addon.unit_price)}`,
    })),
  ]

  function handleClose() {
    if (requestInFlight.current || updating) return
    if (paymentUnconfirmed && !window.confirm('Payment may already be recorded. Close and check the order before collecting again?')) return
    onClose()
  }

  // Escape steps back one level: the confirm dialog handles its own Escape, an open payment or
  // void form closes first, then the panel itself.
  const onEscape = useEffectEvent(event => {
    if (event.key !== 'Escape' || confirm) return
    if (panel && !requestInFlight.current && !paymentUnconfirmed) showPanel(null)
    else if (!panel) handleClose()
  })
  useEffect(() => {
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [])

  function showPanel(next) {
    setPanelError('')
    setPanel(next)
  }

  async function submitPayment(event) {
    event.preventDefault()
    if (requestInFlight.current || !paymentMethod) return

    paymentRequest.current ??= {
      id: crypto.randomUUID(),
      method: paymentMethod,
      amount: Number(order.total),
      paidOn: paidOn && paidOn !== today ? paidOn : null,
    }
    requestInFlight.current = true
    setUpdating(true)
    setPanelError('')
    try {
      const { error, status } = await onMarkPaid(order.id, paymentRequest.current)
      if (!error) {
        setPendingPaymentAmount(null)
        showPanel(null)
      } else if (isRejectedOrderWrite(error, status)) {
        paymentRequest.current = null
        setPendingPaymentAmount(null)
        setPanelError(orderActionError(error, 'Payment was rejected. Check the order before trying again.'))
      } else {
        setPendingPaymentAmount(paymentRequest.current.amount)
        setPanelError('Payment could not be confirmed. Retry this payment before collecting again.')
      }
    } finally {
      requestInFlight.current = false
      setUpdating(false)
    }
  }

  async function submitVoid(event) {
    event.preventDefault()
    if (requestInFlight.current || !voidText) return

    requestInFlight.current = true
    setUpdating(true)
    setPanelError('')
    try {
      const error = await onVoid(order.id, voidText)
      if (error) setPanelError(error)
    } finally {
      requestInFlight.current = false
      setUpdating(false)
    }
  }

  async function submitUndoPayment(event) {
    event.preventDefault()
    if (requestInFlight.current || !undoText) return

    requestInFlight.current = true
    setUpdating(true)
    setPanelError('')
    try {
      const error = await onUndoPayment(order.id, undoText)
      if (error) setPanelError(error)
      else {
        setUndoReason('')
        setUndoOther('')
        showPanel(null)
      }
    } finally {
      requestInFlight.current = false
      setUpdating(false)
    }
  }

  async function submitDelete(event) {
    event.preventDefault()
    if (requestInFlight.current || !deleteText) return

    requestInFlight.current = true
    setUpdating(true)
    setPanelError('')
    try {
      const error = await onDelete(order.id, deleteText)
      if (error) setPanelError(error)
    } finally {
      requestInFlight.current = false
      setUpdating(false)
    }
  }

  async function printStub() {
    setPanelError('')
    const error = await printClaimStub(order)
    if (error) setPanelError(error)
  }

  return (
    <div className="fixed inset-0 z-[60]">
      <div
        onClick={handleClose}
        aria-hidden="true"
        className={`
          fixed inset-0 z-40
          bg-scrim
          transition-opacity duration-200
          ${visible ? 'opacity-100' : 'opacity-0'}
        `}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Order for ${order.customer_name}`}
        className={`
          fixed z-50 flex flex-col bg-surface

          inset-x-0 bottom-0 max-h-[92dvh] rounded-t-sheet

          md:inset-y-0 md:right-0 md:left-auto md:w-[440px] md:max-h-none md:rounded-none
          md:border-l md:border-line

          transition-transform duration-200 ease-out
          ${visible ? 'translate-y-0 md:translate-x-0' : 'translate-y-full md:translate-x-full'}
        `}
      >
        <div className="flex justify-center pt-2.5 md:hidden" aria-hidden="true">
          <div className="h-1 w-9 rounded-full bg-line" />
        </div>

        {/* Phones: header, totals and details scroll together, so the details always have room;
            only the actions stay pinned. Larger screens: the header stays and the details scroll. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:overflow-hidden">

        {/* HEADER: tag, customer, close */}
        <header className="px-5 pt-2 md:pt-6">
          <div className="flex items-start justify-between gap-3">
            <ClaimTag code={code} size="lg" />
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close order"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-control text-muted hover:bg-puti active:bg-line"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <h2 className="mt-2 text-title text-uling md:mt-4">
            {order.customer_name}
          </h2>
          <p className="mt-1 text-sm text-muted">
            Dropped off {dayjs(order.created_at).format('MMM D, h:mm A')}
            {(order.created_by || order.created_by_email) && <> · taken by {staffNames ? staffName(staffNames, order.created_by, order.created_by_email) : '…'}</>}
          </p>
          {order.entered_at && (
            <p className="mt-1 text-sm text-muted">
              Entered {dayjs(order.entered_at).format('MMM D, h:mm A')}
            </p>
          )}
        </header>

        {/* TOTAL AND PROGRESS */}
        <div className="mx-5 mt-4 rounded-card bg-puti px-4 py-4">
          <MoneyLine total={order.total} paid={isPaid} regular={order.subtotal} size="lg" />
          <div className="mt-3">
            <StageProgress status={order.status} />
          </div>
        </div>

        {/* TABS (hidden while a step such as payment or undo is open, so its buttons fit) */}
        {!panel && <div role="tablist" aria-label="Order sections" className="mx-5 mt-4 flex gap-1 rounded-control bg-puti p-1">
          {[['details', 'Details'], ['history', 'History']].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`order-tab-${key}`}
              aria-selected={tab === key}
              aria-controls={`order-panel-${key}`}
              onClick={() => setTab(key)}
              className={`min-h-12 flex-1 rounded-control text-sm font-semibold ${tab === key ? 'bg-surface text-tina-ink ring-1 ring-line' : 'text-muted hover:text-uling'}`}
            >
              {label}
            </button>
          ))}
        </div>}

        {tab === 'history' && !panel && (
          <div id="order-panel-history" role="tabpanel" aria-labelledby="order-tab-history" className="mt-3 border-t border-line px-5 py-4 md:min-h-0 md:flex-1 md:overflow-y-auto">
            <OrderHistory order={order} />
          </div>
        )}

        {/* DETAILS */}
        <div id="order-panel-details" role="tabpanel" aria-labelledby="order-tab-details" hidden={tab !== 'details' || Boolean(panel)} className="mt-3 space-y-5 border-t border-line px-5 py-4 md:min-h-0 md:flex-1 md:overflow-y-auto">
          <section aria-labelledby="order-items-heading">
            <h3 id="order-items-heading" className="num mb-1 text-base font-semibold text-uling">
              {items.length} {items.length === 1 ? 'item' : 'items'}
            </h3>
            {items.length > 0 ? (
              <ul className="divide-y divide-line">
                {items.map(item => (
                  <li key={item.id} className="flex items-baseline justify-between gap-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-base text-uling">{item.name}</p>
                      <p className="num text-xs text-muted">
                        {item.detail}
                      </p>
                    </div>
                    <p className="num shrink-0 text-base font-semibold text-uling">
                      {peso(item.subtotal)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-2 text-sm text-muted">This order has no items.</p>
            )}
            {discounted && (
              <dl className="mt-1 space-y-1 border-t border-line pt-2.5 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Regular price</dt>
                  <dd className="num text-uling">{peso(regularPrice)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">{isFree ? 'Free' : 'Discount'}: {order.discount_reason}</dt>
                  <dd className="num text-uling">−{peso(regularPrice - Number(order.total))}</dd>
                </div>
                <div className="flex justify-between gap-4 font-semibold">
                  <dt className="text-uling">Charged</dt>
                  <dd className="num text-uling">{isFree ? 'Free' : peso(order.total)}</dd>
                </div>
              </dl>
            )}
          </section>

          {(order.customer_phone || order.pickup_at) && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {order.customer_phone && (
                <>
                  <dt className="text-muted">Phone</dt>
                  <dd className="text-uling">
                    <a href={`tel:${order.customer_phone.replace(/\s/g, '')}`} className="inline-flex min-h-12 items-center font-medium text-tina-ink underline decoration-tina-200 underline-offset-4">
                      {order.customer_phone}
                    </a>
                  </dd>
                </>
              )}
              {order.pickup_at && (
                <>
                  <dt className="text-muted">Pickup</dt>
                  <dd className="text-uling">{formatPickup(order.pickup_at)}</dd>
                </>
              )}
            </dl>
          )}

          {['done', 'released'].includes(order.status) && <SmsStatus order={order} />}

          {order.notes && (
            <section className="flex gap-2.5 rounded-control bg-tina-50 px-3.5 py-3 text-uling">
              <NotebookPen size={20} aria-hidden="true" className="mt-px shrink-0 text-muted" />
              <div>
                <h3 className="text-xs font-semibold text-muted">Note</h3>
                <p className="text-base leading-snug">{order.notes}</p>
              </div>
            </section>
          )}
        </div>

        </div>

        {/* ACTIONS */}
        <div className={`overflow-y-auto border-t border-line bg-surface px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${panel ? 'mt-4 min-h-0' : 'shrink-0'}`}>
          {(panelError || actionError) && (
            <Notice className="mb-2">{panelError || actionError}</Notice>
          )}
          {panel === 'payment' && (
            <form className="space-y-3" onSubmit={submitPayment}>
              <fieldset disabled={updating || paymentUnconfirmed}>
                <legend className="mb-2 text-base font-semibold text-uling">
                  Collect <span className="num">{peso(paymentUnconfirmed ? pendingPaymentAmount : order.total)}</span> by
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {PAYMENT_METHODS.map(method => (
                    <label
                      key={method.value}
                      className={`
                        flex min-h-12 cursor-pointer items-center justify-center rounded-control border text-sm font-semibold
                        has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-tina-ink has-[:focus-visible]:outline-offset-2
                        ${paymentMethod === method.value
                          ? 'border-tina-ink bg-banlaw text-uling'
                          : 'border-line bg-surface text-uling hover:bg-puti'}
                      `}
                    >
                      <input
                        type="radio"
                        name="payment-method"
                        value={method.value}
                        checked={paymentMethod === method.value}
                        onChange={event => setPaymentMethod(event.target.value)}
                        required
                        className="sr-only"
                      />
                      {method.label}
                    </label>
                  ))}
                </div>
                {role === 'manager' && (
                  paidOn === null ? (
                    <button
                      type="button"
                      onClick={() => setPaidOn(orderDay < today ? orderDay : today)}
                      className="mt-1 inline-flex min-h-12 items-center text-sm font-semibold text-tina-ink hover:underline"
                    >
                      Paid on another day?
                    </button>
                  ) : (
                    <div className="mt-3">
                      <label htmlFor="drawer-paid-on" className="mb-1.5 block text-sm font-medium text-uling">
                        Payment date <span className="font-normal text-muted">(optional)</span>
                      </label>
                      <OrderDatePicker
                        id="drawer-paid-on"
                        label="Choose the payment date"
                        value={paidOn}
                        today={today}
                        min={orderDay}
                        onChange={setPaidOn}
                      />
                      <p className="mt-1.5 text-sm text-muted">
                        The sale counts on this day. The money still goes in today&apos;s cash count.{' '}
                        <button type="button" className="font-semibold text-tina-ink underline" onClick={() => setPaidOn(null)}>
                          Use today
                        </button>
                      </p>
                    </div>
                  )
                )}
              </fieldset>
              <PanelActions
                label={paymentUnconfirmed ? 'Retry payment' : 'Record payment'}
                updating={updating}
                submitDisabled={!paymentMethod}
                cancelDisabled={paymentUnconfirmed}
                onCancel={() => showPanel(null)}
              />
            </form>
          )}
          {panel === 'void' && (
            <form className="space-y-3" onSubmit={submitVoid}>
              <div>
                <p className="text-base font-semibold text-uling">Cancel order #{code}?</p>
                <p className="mt-1 text-sm text-muted">It stays on the list as Cancelled, so you can still see it.</p>
              </div>
              <ReasonPicker
                reasons={CANCEL_REASONS}
                value={voidReason}
                other={voidOther}
                onChange={setVoidReason}
                onOtherChange={setVoidOther}
                disabled={updating}
              />
              <PanelActions
                label="Cancel order"
                tone="danger"
                updating={updating}
                submitDisabled={!voidText}
                onCancel={() => showPanel(null)}
              />
            </form>
          )}
          {panel === 'undo' && (
            <form className="space-y-3" onSubmit={submitUndoPayment}>
              <div>
                <p className="text-base font-semibold text-uling">Undo the payment of <span className="num">{peso(order.total)}</span>?</p>
                <p className="mt-1 text-sm text-muted">
                  The order goes back to <b>not paid</b>, and <span className="num">{peso(order.total)}</span> comes off this shift&apos;s cash count. You can take payment again later.
                </p>
              </div>
              <ReasonPicker
                reasons={UNDO_REASONS}
                value={undoReason}
                other={undoOther}
                onChange={setUndoReason}
                onOtherChange={setUndoOther}
                disabled={updating}
              />
              <PanelActions
                label="Undo payment"
                tone="danger"
                updating={updating}
                submitDisabled={!undoText}
                onCancel={() => showPanel(null)}
              />
            </form>
          )}
          {panel === 'delete' && (
            <form className="space-y-3" onSubmit={submitDelete}>
              <div>
                <p className="text-base font-semibold text-uling">Delete order #{code}?</p>
                <p className="mt-1 text-sm text-muted">
                  It disappears from the order list and sales.
                  {isPaid && !isFree && <> The <span className="num">{peso(order.total)}</span> payment comes off today&apos;s cash count.</>}
                  {' '}A record of it is kept for the owner.
                </p>
              </div>
              <ReasonPicker
                reasons={DELETE_REASONS}
                value={deleteReason}
                other={deleteOther}
                onChange={setDeleteReason}
                onOtherChange={setDeleteOther}
                disabled={updating}
              />
              <PanelActions
                label="Delete order"
                tone="danger"
                updating={updating}
                submitDisabled={!deleteText}
                onCancel={() => showPanel(null)}
              />
            </form>
          )}
          {!panel && (
            <div className="space-y-2">
              {canChangeOrder && (
                <button
                  type="button"
                  onClick={() => showPanel('payment')}
                  disabled={updating}
                  className={`w-full ${button(releaseBlocked || !advance ? 'primary' : 'secondary')}`}
                >
                  <Banknote size={20} aria-hidden="true" />
                  Take payment
                </button>
              )}

              {advance && !releaseBlocked && (
                <button
                  type="button"
                  onClick={askAdvance}
                  disabled={updating}
                  className={`w-full ${button('primary')}`}
                >
                  {updating ? 'Saving…' : advance.label}
                </button>
              )}
              {releaseBlocked && <p className="text-center text-sm text-muted">Take payment first, then give it to the customer.</p>}
              {order.status === 'done' && onUpdateStatus && (
                <button type="button" onClick={() => onUpdateStatus(order.id, 'pending')} disabled={updating} className={`w-full ${button('quiet')}`}>
                  <Undo2 size={20} aria-hidden="true" />
                  Not ready yet
                </button>
              )}
              {canUndoRelease && onUpdateStatus && (
                <button type="button" onClick={() => onUpdateStatus(order.id, 'done')} disabled={updating} className={`w-full ${button('secondary')}`}>
                  <Undo2 size={20} aria-hidden="true" />
                  Not picked up yet
                </button>
              )}

              {/* Phones: one row of small icon buttons, so the pinned bar stays short. */}
              <div className="flex gap-1 pt-1 sm:flex-wrap">
                {/* The stub goes out when the order is made; once released it has been handed back. */}
                {!completed && (
                  <button type="button" onClick={printStub} className={`flex-1 ${button('quiet')} ${SMALL_ACTION} bg-transparent`}>
                    <Printer size={20} aria-hidden="true" />
                    <span>Print<span className="max-sm:hidden"> claim</span> stub</span>
                  </button>
                )}
                {canEditOrder && onEdit && (
                  <button type="button" onClick={() => onEdit(order)} disabled={updating} className={`flex-1 ${button('quiet')} ${SMALL_ACTION} bg-transparent`}>
                    <Pencil size={20} aria-hidden="true" />
                    Edit
                  </button>
                )}
                {canUndoPayment && onUndoPayment && (
                  <button type="button" onClick={() => showPanel('undo')} disabled={updating} className={`flex-1 ${button('quiet')} ${SMALL_ACTION} bg-transparent`}>
                    <Undo2 size={20} aria-hidden="true" />
                    <span>Undo<span className="max-sm:hidden"> payment</span></span>
                  </button>
                )}
                {canEditOrder && !hasPayment && onVoid && (
                  <button type="button" onClick={() => showPanel('void')} disabled={updating} className={`flex-1 ${button('quiet')} ${SMALL_ACTION} bg-transparent text-danger hover:bg-danger-bg`}>
                    <Ban size={20} aria-hidden="true" />
                    <span>Cancel<span className="max-sm:hidden"> order</span></span>
                  </button>
                )}
                {onDelete && (
                  <button type="button" onClick={() => showPanel('delete')} disabled={updating} className={`flex-1 ${button('quiet')} ${SMALL_ACTION} bg-transparent text-danger hover:bg-danger-bg`}>
                    <Trash2 size={20} aria-hidden="true" />
                    Delete
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <OrderConfirm confirm={confirm} onCancel={() => setConfirm(null)} />
    </div>
  )
}


function PanelActions({ label, tone = 'primary', updating, submitDisabled, cancelDisabled, onCancel }) {
  return (
    <div className="flex gap-2">
      <button type="button" onClick={onCancel} disabled={updating || cancelDisabled} className={`flex-1 ${button('secondary')}`}>
        Go back
      </button>
      <button
        type="submit"
        disabled={updating || submitDisabled}
        className={`flex-1 ${button(tone === 'danger' ? 'danger' : 'primary')}`}
      >
        {updating ? 'Saving…' : label}
      </button>
    </div>
  )
}
