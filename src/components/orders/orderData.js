import { useRef, useState } from 'react'

// Each embed names its shop-aware foreign key. Projects that still have the original
// single-column keys from before the multi-tenant migration would otherwise reject these
// selects as ambiguous (PGRST201).
export const ORDER_SELECT = `
  *,
  order_items!order_items_order_fk(id,service_id,service_name,price,quantity,pricing,weight_kg),
  order_addons!order_addons_order_fk(id,addon_id,quantity,unit_price,total,addon_name,addons!order_addons_addon_fk(name))
`

export const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'gcash', label: 'GCash' },
  { value: 'other', label: 'Other' },
]

export function searchPattern(value) {
  const term = value.replace(/^#\s*/, '')
  const normalized = /^[+\d][\d ()-]*$/.test(term) ? term.replace(/\D/g, '') : term
  return '%' + normalized.replace(/[\\%_]/g, '\\$&') + '%'
}

export function isRejectedOrderWrite(error, status) {
  if (error?.code === 'P0002') return true
  return status >= 400 && status < 500 && /^(22|23|42)/.test(error?.code ?? '')
}

export function orderActionError(error, fallback) {
  return ['22023', 'P0002', '42501'].includes(error?.code) ? error.message : fallback
}

export function formatPickup(value) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export const STAGES = ['pending', 'done', 'released']

export const STAGE_LABEL = {
  pending: 'Pending',
  done: 'Ready',
  released: 'Released',
  cancelled: 'Voided',
}

export const NEXT_ACTION = {
  pending: { next: 'done', label: 'Mark ready' },
  done: { next: 'released', label: 'Release order' },
  released: null,
}

export const ORDER_ROW_GRID =
  'grid-cols-[minmax(0,1.3fr)_minmax(0,1.5fr)_minmax(132px,0.8fr)_104px_272px]'

const PESO = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })

export function peso(n) {
  return PESO.format(Number(n) || 0)
}

export function orderCode(order) {
  if (order.order_number) return order.order_number
  if (order.id) return String(order.id)
  return null
}

export function formatServices(items) {
  if (!items || items.length === 0) return 'No services'

  return items
    .map(item => {
      const quantity = Number(item.quantity)
      if (item.pricing === 'per_kg') {
        return `${item.service_name} ${quantity.toLocaleString('en-PH', { maximumFractionDigits: 2 })} kg`
      }
      return quantity > 1 ? `${item.service_name} ×${quantity}` : item.service_name
    })
    .join(', ')
}

export function isOrderPaid(order) {
  return order.payment_status === true || order.payment_status === 'paid'
}

export function useOrderQuickActions({ order, onUpdateStatus }) {
  const [updating, setUpdating] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const statusRequest = useRef(false)

  const isPaid = isOrderPaid(order)
  const advance = NEXT_ACTION[order.status]
  const releaseBlocked = advance?.next === 'released' && !isPaid

  const runAdvance = async () => {
    setConfirm(null)
    if (!advance || statusRequest.current || releaseBlocked) return

    statusRequest.current = true
    setUpdating(true)
    try {
      await onUpdateStatus(order.id, advance.next)
    } finally {
      statusRequest.current = false
      setUpdating(false)
    }
  }

  const askAdvance = e => {
    e?.stopPropagation?.()
    if (!advance || updating || releaseBlocked) return

    setConfirm({
      message:
        advance.next === 'released'
          ? 'Release this order to the customer?'
          : 'Mark this order ready for pickup?',
      label: advance.label,
      action: runAdvance,
    })
  }

  return {
    updating,
    setUpdating,
    confirm,
    setConfirm,
    isPaid,
    advance,
    releaseBlocked,
    askAdvance,
  }
}

export function activateOnEnter(handler) {
  return e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handler(e)
    }
  }
}
