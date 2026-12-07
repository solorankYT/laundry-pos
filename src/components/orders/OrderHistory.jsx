import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { Ban, Banknote, Check, PackageCheck, Pencil, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fetchStaffNames, staffName } from '../../lib/staffNames'
import { peso, PAYMENT_METHODS } from './orderData'

const STEPS = {
  created: { icon: Plus, dot: 'bg-uling text-white', verb: 'Took the order' },
  edited: { icon: Pencil, dot: 'bg-warning-bg text-warning', verb: 'Changed the order' },
  paid: { icon: Banknote, dot: 'bg-success-bg text-success', verb: 'Took payment' },
  done: { icon: Check, dot: 'bg-tina-50 text-tina-ink', verb: 'Marked it ready' },
  released: { icon: PackageCheck, dot: 'bg-success text-white', verb: 'Gave it to the customer' },
  cancelled: { icon: Ban, dot: 'bg-danger-bg text-danger', verb: 'Voided the order' },
}

const methodLabel = method => PAYMENT_METHODS.find(item => item.value === method)?.label ?? method

// Everything that happened to one order, oldest first, with who did it.
async function fetchOrderHistory(orderId, signal) {
  const [audit, payments, staff] = await Promise.all([
    supabase.from('order_audit')
      .select('id, action, reason, recorded_at, recorded_by, recorded_by_email')
      .eq('order_id', orderId)
      .order('recorded_at', { ascending: true })
      .order('id', { ascending: true })
      .abortSignal(signal),
    // Payment details are visible to managers only; staff still see who took payment.
    supabase.from('order_payments')
      .select('id, amount, method, recorded_at')
      .eq('order_id', orderId)
      .order('recorded_at', { ascending: true })
      .abortSignal(signal),
    fetchStaffNames().catch(() => new Map()),
  ])
  if (audit.error) throw audit.error
  const names = staff
  const paymentRows = [...(payments.data ?? [])]
  return audit.data.map(row => ({
    ...row,
    who: staffName(names, row.recorded_by, row.recorded_by_email),
    email: row.recorded_by_email,
    payment: row.action === 'paid' ? paymentRows.shift() : undefined,
  }))
}

export default function OrderHistory({ order }) {
  const [state, setState] = useState({ events: null, error: false })
  // Reload when the order changes status or payment while the panel is open.
  const version = `${order.id}|${order.status}|${order.payment_status}|${order.updated_at ?? ''}`

  useEffect(() => {
    const controller = new AbortController()
    fetchOrderHistory(order.id, controller.signal)
      .then(events => setState({ events, error: false }))
      .catch(() => { if (!controller.signal.aborted) setState({ events: [], error: true }) })
    return () => controller.abort()
  }, [order.id, version])

  const { events, error } = state

  if (events === null) {
    return (
      <div role="status" aria-label="Loading history" className="space-y-4 animate-pulse">
        {[0, 1, 2].map(index => <div key={index} className="h-12 rounded-lg bg-puti" />)}
      </div>
    )
  }

  if (error) {
    return <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">Could not load the history. Check the connection and try again.</p>
  }

  if (events.length === 0) {
    return <p className="py-6 text-center text-sm text-muted">No history recorded for this order.</p>
  }

  return (
    <ol className="relative" aria-label="Order history">
      {events.map((event, index) => {
        const step = STEPS[event.action] ?? { icon: Pencil, dot: 'bg-puti text-uling', verb: 'Updated the order' }
        const Icon = step.icon
        const last = index === events.length - 1
        return (
          <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
            {!last && <span className="absolute left-[15px] top-8 bottom-0 w-px bg-line" aria-hidden="true" />}
            <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full ${step.dot}`} aria-hidden="true">
              <Icon size={15} />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-sm font-semibold leading-snug text-uling">
                {step.verb}
                {event.action === 'paid' && (
                  <span className="font-normal text-muted">
                    {' '}· <span className="num">{peso(event.payment?.amount ?? order.total)}</span>
                    {event.payment?.method && <> by {methodLabel(event.payment.method)}</>}
                  </span>
                )}
              </p>
              <p className="truncate text-sm text-muted" title={event.email ?? undefined}>
                {event.who}
              </p>
              <p className="text-xs text-muted">{dayjs(event.recorded_at).format('MMM D, YYYY · h:mm A')}</p>
              {event.reason && (
                <p className="mt-1 rounded-lg bg-puti px-2.5 py-1.5 text-sm text-uling">“{event.reason}”</p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
