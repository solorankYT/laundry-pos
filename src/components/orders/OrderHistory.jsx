import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { Ban, Banknote, Check, PackageCheck, Pencil, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { peso, PAYMENT_METHODS } from './orderData'

const STEPS = {
  created: { icon: Plus, dot: 'bg-ink-900 text-white', verb: 'Took the order' },
  edited: { icon: Pencil, dot: 'bg-amber-100 text-amber-900', verb: 'Changed the order' },
  paid: { icon: Banknote, dot: 'bg-green-100 text-green-800', verb: 'Took payment' },
  done: { icon: Check, dot: 'bg-bluing-100 text-bluing-800', verb: 'Marked it ready' },
  released: { icon: PackageCheck, dot: 'bg-green-600 text-white', verb: 'Gave it to the customer' },
  cancelled: { icon: Ban, dot: 'bg-red-100 text-red-800', verb: 'Voided the order' },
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
    supabase.from('staff_profiles').select('user_id, display_name').abortSignal(signal),
  ])
  if (audit.error) throw audit.error
  const names = new Map((staff.data ?? []).map(row => [row.user_id, row.display_name]))
  const paymentRows = [...(payments.data ?? [])]
  return audit.data.map(row => ({
    ...row,
    who: names.get(row.recorded_by) ?? row.recorded_by_email ?? 'Someone',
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
        {[0, 1, 2].map(index => <div key={index} className="h-12 rounded-lg bg-ink-100" />)}
      </div>
    )
  }

  if (error) {
    return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Could not load the history. Check the connection and try again.</p>
  }

  if (events.length === 0) {
    return <p className="py-6 text-center text-sm text-ink-500">No history recorded for this order.</p>
  }

  return (
    <ol className="relative" aria-label="Order history">
      {events.map((event, index) => {
        const step = STEPS[event.action] ?? { icon: Pencil, dot: 'bg-ink-100 text-ink-700', verb: 'Updated the order' }
        const Icon = step.icon
        const last = index === events.length - 1
        return (
          <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
            {!last && <span className="absolute left-[15px] top-8 bottom-0 w-px bg-ink-200" aria-hidden="true" />}
            <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full ${step.dot}`} aria-hidden="true">
              <Icon size={15} />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-[15px] font-semibold leading-snug text-ink-900">
                {step.verb}
                {event.action === 'paid' && (
                  <span className="font-normal text-ink-600">
                    {' '}· <span className="figure">{peso(event.payment?.amount ?? order.total)}</span>
                    {event.payment?.method && <> by {methodLabel(event.payment.method)}</>}
                  </span>
                )}
              </p>
              <p className="truncate text-sm text-ink-600" title={event.email ?? undefined}>
                {event.who}
                {event.email && event.who !== event.email && <span className="text-ink-400"> · {event.email}</span>}
              </p>
              <p className="text-xs text-ink-500">{dayjs(event.recorded_at).format('MMM D, YYYY · h:mm A')}</p>
              {event.reason && (
                <p className="mt-1 rounded-lg bg-ink-50 px-2.5 py-1.5 text-sm text-ink-700">“{event.reason}”</p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
