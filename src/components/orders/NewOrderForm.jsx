import { createElement, useEffect, useState, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { PAYMENT_METHODS, orderActionError, isRejectedOrderWrite, peso } from './orderData'
import { fetchCustomer, searchCustomers } from '../../lib/customers'
import { DISCOUNT_REASONS, chargedQuantity, formatKg, isPerKg, lineTotal, parseAmount } from './pricing'
import {
  X,
  Plus,
  Minus,
  NotebookPen,
  BadgePercent,
  UserRound,
  Check,
  Droplet,
  Flower2,
  Shirt,
  WashingMachine,
  Wind,
  Printer,
} from 'lucide-react'
import { BUTTON, button } from './buttons'
import { autoPrintStub, setAutoPrintStub } from './claimStub'
import Notice from '../ui/Notice'
import Skeleton from '../ui/Skeleton'
import { businessDateKey } from '../../lib/dateRanges'
import OrderDatePicker from './OrderDatePicker'
import useKeyboardOpen from '../../hooks/useKeyboardOpen'
import { useBackButton } from '../../hooks/useBackButton'
import ConfirmModal from '../ui/ConfirmModal'
import { phoneHint } from '../../lib/phone'

function orderLines(rows, type) {
  const items = {}

  for (const row of rows ?? []) {
    const isService = type === 'service'
    const id = isService ? row.service_id : row.addon_id
    const quantity = Number(row.quantity)
    const perKg = isService && row.pricing === 'per_kg'
    items[id] = {
      id,
      name: isService ? row.service_name : row.addon_name ?? row.addons?.name ?? 'Add-on',
      price: Number(isService ? row.price : row.unit_price),
      quantity: (items[id]?.quantity ?? 0) + quantity,
      ...(perKg && {
        pricing: 'per_kg',
        // Show the weight from the scale, not the minimum that was charged.
        weightText: String(Number(row.weight_kg ?? row.quantity)),
        minimum_kg: null,
      }),
    }
  }

  return items
}

const BRANCH_STORAGE_KEY = 'laundry-pos:last-branch'

function rememberedBranch() {
  try {
    return localStorage.getItem(BRANCH_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function rememberBranch(branchId) {
  try {
    localStorage.setItem(BRANCH_STORAGE_KEY, branchId)
  } catch {
    // Storage can be unavailable (private mode). The picker still works without it.
  }
}

function toManilaInput(value) {
  if (!value) return ''
  return new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().slice(0, 16)
}

// Quick pickup choices, so nobody has to work a date-and-time picker: later today at 5 PM
// (until 4 PM), then tomorrow and the next days at 5 PM. Values are Manila 'YYYY-MM-DDTHH:mm'.
function pickupChoices(now = new Date()) {
  const manila = toManilaInput(now.toISOString())
  const day = manila.slice(0, 10)
  const hour = Number(manila.slice(11, 13))
  const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
  const weekday = key => new Intl.DateTimeFormat('en-PH', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${key}T00:00:00Z`))
  const choices = []
  if (hour < 16) choices.push({ label: 'Today 5 PM', value: `${day}T17:00` })
  choices.push({ label: 'Tomorrow 5 PM', value: `${addDays(day, 1)}T17:00` })
  choices.push({ label: `${weekday(addDays(day, 2))} 5 PM`, value: `${addDays(day, 2)}T17:00` })
  choices.push({ label: `${weekday(addDays(day, 3))} 5 PM`, value: `${addDays(day, 3)}T17:00` })
  return choices
}

export default function NewOrderForm({ order, customerId, onClose, onCreated }) {
  const nameRef = useRef(null)
  const request = useRef(null)
  const submittingRef = useRef(false)
  const keyboardOpen = useKeyboardOpen()
  const isEditing = !!order
  // A paid order can be edited, but its total must stay the same as the payment.
  const paidTotal = order?.payment_status && Number(order.total) > 0 ? Number(order.total) : null

  const [services, setServices] = useState([])
  const [addons, setAddons] = useState([])
  // Branches an owner can choose from. Empty when staff are tied to a branch, when the shop has
  // only one branch, or when editing: the database then picks the branch itself.
  const [branchChoices, setBranchChoices] = useState([])
  const [branchId, setBranchId] = useState('')
  // Each device remembers whether it prints the claim stub as soon as an order is created.
  const [printStub, setPrintStub] = useState(autoPrintStub)
  const [catalogState, setCatalogState] = useState('loading')
  const [catalogVersion, setCatalogVersion] = useState(0)
  const [selectedServices, setSelectedServices] = useState(() => orderLines(order?.order_items, 'service'))
  const [selectedAddons, setSelectedAddons] = useState(() => orderLines(order?.order_addons, 'addon'))
  const [customerName, setCustomerName] = useState(order?.customer_name ?? '')
  const [customerPhone, setCustomerPhone] = useState(order?.customer_phone ?? '')
  // A saved customer chosen from the suggestions (or passed in from their page).
  const [customer, setCustomer] = useState(null)
  // Which field the suggestions follow while someone types: 'name', 'phone' or null.
  const [suggestFor, setSuggestFor] = useState(null)
  const [suggestions, setSuggestions] = useState({ term: '', rows: [] })
  const [pickupTime, setPickupTime] = useState(toManilaInput(order?.pickup_at))
  const [pickupChoicesNow] = useState(() => pickupChoices())
  const [pickupOther, setPickupOther] = useState(() => Boolean(order?.pickup_at))
  const [phoneTouched, setPhoneTouched] = useState(Boolean(order?.customer_phone))
  const [askLeave, setAskLeave] = useState(null) // null, 'unsaved' or 'retry'
  const [paymentMethod, setPaymentMethod] = useState('')
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [showNotes, setShowNotes] = useState(Boolean(order?.notes))
  const [submitting, setSubmitting] = useState(false)
  const [retryLocked, setRetryLocked] = useState(false)
  const [errors, setErrors] = useState({})
  const [focusWeightId, setFocusWeightId] = useState(null)

  // Custom price: charge less than the regular price (or nothing), with a reason.
  const startingDiscount = order && Number(order.total) < Number(order.subtotal ?? order.total)
  const startingReason = order?.discount_reason ?? ''
  const { role } = useAuth()
  // Order date: today, or an earlier day an owner picks. Never a future day.
  const today = businessDateKey(new Date())
  const [orderDate, setOrderDate] = useState(today)
  const canBackdate = role === 'manager' && !isEditing
  const isLate = canBackdate && orderDate !== today
  // Payment date: optional and hidden until an owner asks for it. Null means today.
  const [paidOn, setPaidOn] = useState(null)
  const paidEarlier = canBackdate && Boolean(paymentMethod) && paidOn !== null && paidOn !== today
  // The shop's own discount options, set by the owner on the Services page.
  const [discountSettings, setDiscountSettings] = useState({
    percents: [10, 20], reasons: DISCOUNT_REASONS, managersOnly: false,
  })
  const shopReasons = discountSettings.reasons
  const existingReason = order?.discount_reason ?? null
  // 'regular', 'pct:<number>', 'free' or 'custom' (an amount the cashier types).
  const [priceMode, setPriceMode] = useState(
    !startingDiscount ? 'regular' : Number(order.total) === 0 ? 'free' : 'custom'
  )
  const [customText, setCustomText] = useState(startingDiscount ? String(Number(order.total)) : '')
  // The price controls stay hidden until someone needs them.
  const [priceOpen, setPriceOpen] = useState(Boolean(startingDiscount))
  const [reason, setReason] = useState(
    !startingReason ? '' : (order?.discount_reason && DISCOUNT_REASONS.includes(startingReason)) ? startingReason : 'Other'
  )
  const [otherReason, setOtherReason] = useState(
    startingReason && !DISCOUNT_REASONS.includes(startingReason) ? startingReason : ''
  )

  // Has anything been typed or chosen? Then closing asks first, so an order is never lost.
  const formSnapshot = JSON.stringify([
    customerName.trim(), customerPhone.trim(), pickupTime, notes.trim(), paymentMethod, priceMode, customText,
    Object.values(selectedServices).map(line => [line.id, line.quantity, line.weightText ?? '']),
    Object.values(selectedAddons).map(line => [line.id, line.quantity]),
  ])
  const [startSnapshot] = useState(formSnapshot)
  const dirty = formSnapshot !== startSnapshot

  useEffect(() => {
    const controller = new AbortController()

    async function loadCatalog() {
      const [serviceResult, addonResult, staffBranchResult, branchResult, settingsResult] = await Promise.all([
        supabase.from('services').select('id,name,price,pricing,minimum_kg').eq('is_active', true).is('deleted_at', null)
          .order('sort_order').order('name').abortSignal(controller.signal),
        supabase.from('addons').select('id,name,price').eq('is_active', true).is('deleted_at', null)
          .order('sort_order').order('name').abortSignal(controller.signal),
        isEditing ? { data: null } : supabase.rpc('current_branch_id').abortSignal(controller.signal),
        isEditing ? { data: [] } : supabase.from('branches').select('id,name').eq('active', true).order('name').abortSignal(controller.signal),
        supabase.from('shops').select('discount_percents,discount_reasons,discounts_managers_only').maybeSingle().abortSignal(controller.signal),
      ])

      if (controller.signal.aborted) return
      if (serviceResult.error || addonResult.error || staffBranchResult.error || branchResult.error) {
        setCatalogState('failed')
        return
      }

      // Only owners (no branch of their own) in a shop with several branches must choose.
      const choices = staffBranchResult.data || branchResult.data.length < 2 ? [] : branchResult.data
      if (settingsResult.data) {
        setDiscountSettings({
          percents: settingsResult.data.discount_percents ?? [],
          reasons: settingsResult.data.discount_reasons ?? [],
          managersOnly: settingsResult.data.discounts_managers_only === true,
        })
        // An existing order's reason shows as itself when it is still one of the shop's
        // reasons, and as "Other" with its text when the owner has since removed it.
        if (existingReason) {
          const listed = (settingsResult.data.discount_reasons ?? []).includes(existingReason)
          setReason(listed ? existingReason : 'Other')
          setOtherReason(listed ? '' : existingReason)
        }
      }
      setServices(serviceResult.data)
      setAddons(addonResult.data)
      // Lines loaded from an existing order learn their service's current minimum weight.
      setSelectedServices(prev => Object.fromEntries(Object.entries(prev).map(([id, line]) => {
        const service = serviceResult.data.find(item => String(item.id) === id)
        return [id, isPerKg(line) && service ? { ...line, minimum_kg: service.minimum_kg } : line]
      })))
      setBranchChoices(choices)
      setBranchId(current => {
        if (choices.some(branch => branch.id === current)) return current
        const remembered = rememberedBranch()
        return choices.some(branch => branch.id === remembered) ? remembered : ''
      })
      setCatalogState('ready')
    }

    void loadCatalog()
    return () => controller.abort()
  }, [catalogVersion, isEditing, existingReason])

  useEffect(() => {
    if (!isEditing) nameRef.current?.focus()
  }, [isEditing])

  // ── Service helpers ──────────────────────────────────
  const toggleService = (service) => {
    if (isPerKg(service)) {
      // Per-kilo services are added once; the cashier then types the weight.
      setSelectedServices(prev => prev[service.id]
        ? prev
        : { ...prev, [service.id]: { ...service, quantity: 1, weightText: '' } })
      setFocusWeightId(service.id)
      setErrors(p => ({ ...p, services: null, weight: null }))
      return
    }
    setSelectedServices(prev => {
      if (prev[service.id]) {
        const qty = prev[service.id].quantity
        if (qty >= 8) return prev

        return {
          ...prev,
          [service.id]: {
            ...prev[service.id],
            quantity: qty + 1,
          },
        }
      }

      return {
        ...prev,
        [service.id]: {
          ...service,
          quantity: 1,
        },
      }
    })
  }

  const changeServiceQty = (id, delta) => {
    setSelectedServices(prev => {
      const item = prev[id]
      if (!item) return prev

      const qty = item.quantity + delta

      if (qty <= 0) {
        const copy = { ...prev }
        delete copy[id]
        return copy
      }

      return {
        ...prev,
        [id]: {
          ...item,
          quantity: Math.min(qty, 8),
        },
      }
    })
  }

  const setWeight = (id, text) => {
    setSelectedServices(prev => prev[id] ? { ...prev, [id]: { ...prev[id], weightText: text } } : prev)
    setErrors(p => ({ ...p, weight: null }))
  }

  const removeService = (id) => {
    setSelectedServices(prev => {
      const copy = { ...prev }
      delete copy[id]
      return copy
    })
  }

  const changePriceMode = (mode) => {
    setPriceMode(mode)
    if (mode === 'regular') {
      setReason('')
      setOtherReason('')
    }
    setErrors(p => ({ ...p, custom: null }))
  }

  // ── Addon helpers ─────────────────────────────────────
  const toggleAddon = (addon) => {
    setSelectedAddons(prev => {
      if (prev[addon.id]) {
        const qty = prev[addon.id].quantity
        if (qty >= 8) return prev

        return {
          ...prev,
          [addon.id]: {
            ...prev[addon.id],
            quantity: qty + 1,
          },
        }
      }

      return {
        ...prev,
        [addon.id]: {
          ...addon,
          quantity: 1,
        },
      }
    })
  }

  const changeAddonQty = (id, delta) => {
    setSelectedAddons(prev => {
      const item = prev[id]
      if (!item) return prev

      const qty = item.quantity + delta

      if (qty <= 0) {
        const copy = { ...prev }
        delete copy[id]
        return copy
      }

      return {
        ...prev,
        [id]: {
          ...item,
          quantity: Math.min(qty, 8),
        },
      }
    })
  }

  // ── Totals ────────────────────────────────────────────
  const serviceTotal = Object.values(selectedServices).reduce(
    (sum, i) => sum + lineTotal(i),
    0
  )

  const addonTotal = Object.values(selectedAddons).reduce(
    (sum, i) => sum + i.price * i.quantity,
    0
  )

  const total = Math.round((serviceTotal + addonTotal) * 100) / 100

  // A per-kilo line counts as one item, whatever it weighs.
  const serviceCount = Object.values(selectedServices).reduce(
    (sum, i) => sum + (isPerKg(i) ? 1 : i.quantity),
    0
  )

  const customOn = priceMode !== 'regular'
  const percentOff = priceMode.startsWith('pct:') ? Number(priceMode.slice(4)) : null
  const customAmount = priceMode === 'regular' ? null
    : priceMode === 'free' ? 0
      : percentOff ? Math.round(total * (100 - percentOff)) / 100
        : parseAmount(customText)
  const discountReason = reason === 'Other' ? otherReason.trim() : reason
  const charged = customOn && customAmount !== null ? customAmount : total
  const isFree = customOn && customAmount === 0

  const addonCount = Object.values(selectedAddons).reduce(
    (sum, i) => sum + i.quantity,
    0
  )

  const itemCount = serviceCount + addonCount

  const handleSubmit = async () => {
    if (submittingRef.current || catalogState !== 'ready') return
    const errors = {}

    if (!customerName.trim()) errors.name = 'Enter customer name'
    if (!serviceCount) errors.services = 'Select at least one service'
    if (branchChoices.length && !branchId) errors.branch = 'Choose the branch for this order'
    const missingWeight = Object.values(selectedServices).find(line => isPerKg(line) && !chargedQuantity(line))
    if (paidTotal !== null && Math.round(charged * 100) !== Math.round(paidTotal * 100)) {
      errors.submit = `This order is paid, so the total must stay ${peso(paidTotal)}. To change the price, close this and tap Undo payment first.`
    }
    if (isLate && orderDate > today) errors.orderDate = 'Choose today or an earlier day'
    if (!isEditing && pickupTime && pickupTime.slice(0, 10) < orderDate) errors.pickup = 'The pickup time is in the past. Choose a later time.'
    if (missingWeight) errors.weight = `Enter the weight for ${missingWeight.name}`
    if (customOn) {
      if (customAmount === null || customAmount < 0) errors.custom = 'Enter the amount to charge, or tap Free'
      else if (customAmount >= total) errors.custom = `The custom price must be less than ${peso(total)}`
      else if (!discountReason) errors.custom = 'Choose a reason for the custom price'
    }

    if (Object.keys(errors).length) {
      setErrors(errors)
      return
    }

    request.current ??= {
      p_request_id: crypto.randomUUID(),
      p_order_id: order?.id ?? null,
      p_customer_name: customerName.trim(),
      p_customer_phone: customerPhone.trim() || null,
      p_pickup_at: pickupTime ? new Date(`${pickupTime}:00+08:00`).toISOString() : null,
      p_notes: notes.trim() || null,
      p_items: Object.values(selectedServices).map(line => ({
        id: line.id,
        quantity: isPerKg(line) ? Math.round(parseAmount(line.weightText) * 100) / 100 : line.quantity,
      })),
      p_addons: Object.values(selectedAddons).map(({ id, quantity }) => ({ id, quantity })),
      p_payment_method: isFree ? null : paymentMethod || null,
      p_expected_total: Number(total.toFixed(2)),
      p_expected_updated_at: order?.updated_at ?? null,
      p_branch_id: branchChoices.length ? branchId : null,
      p_custom_total: customOn ? Math.round(customAmount * 100) / 100 : null,
      p_discount_reason: customOn ? discountReason : null,
      ...(isLate ? { p_order_date: orderDate } : {}),
      ...(paidEarlier && !isFree ? { p_paid_on: paidOn } : {}),
    }

    submittingRef.current = true
    setSubmitting(true)
    setErrors({})
    try {
      const { data: orderId, error, status } = await supabase.rpc('save_order', request.current)
      if (error) {
        if (isRejectedOrderWrite(error, status)) {
          request.current = null
          setRetryLocked(false)
          setErrors({ submit: orderActionError(error, 'Order was not saved. Check the details and try again.') })
        } else {
          setRetryLocked(true)
          setErrors({ submit: 'The save could not be confirmed. Retry this same order before entering it again.' })
        }
        return
      }

      if (branchChoices.length) rememberBranch(branchId)
      onCreated(orderId)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // Starting from a customer's page: fill in their details.
  useEffect(() => {
    if (!customerId || isEditing) return
    let active = true
    fetchCustomer(customerId).then(data => {
      if (!active || !data) return
      setCustomer(data)
      setCustomerName(data.name)
      setCustomerPhone(data.phone ?? '')
    }).catch(() => {})
    return () => { active = false }
  }, [customerId, isEditing])

  const suggestTerm = suggestFor === 'name' ? customerName.trim() : suggestFor === 'phone' ? customerPhone.trim() : ''
  useEffect(() => {
    if (suggestTerm.length < 2) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      searchCustomers(suggestTerm, { signal: controller.signal })
        .then(rows => setSuggestions({ term: suggestTerm, rows }))
        .catch(() => {})
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [suggestTerm])

  const shownSuggestions = suggestTerm.length >= 2 && suggestions.term === suggestTerm
    // Hide the list once what was typed is exactly the chosen customer.
    ? suggestions.rows.filter(row => row.id !== customer?.id)
    : []

  function chooseCustomer(row) {
    setCustomer(row)
    setCustomerName(row.name)
    setCustomerPhone(row.phone ?? '')
    setSuggestFor(null)
    setErrors(previous => ({ ...previous, name: null }))
  }

  // Typing a different name or number means this is no longer the chosen customer.
  function editCustomerField(field, value) {
    if (field === 'name') setCustomerName(value)
    else setCustomerPhone(value)
    setSuggestFor(field)
    if (customer && (field === 'name' ? value.trim() !== customer.name : value.trim() !== (customer.phone ?? ''))) setCustomer(null)
  }

  const suggestionList = (field) => suggestFor === field && shownSuggestions.length > 0 && (
    <ul
      role="listbox"
      aria-label="Saved customers"
      className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-control border border-line bg-surface shadow-raised"
    >
      {shownSuggestions.map(row => (
        <li key={row.id} role="option" aria-selected="false">
          <button
            type="button"
            onMouseDown={event => event.preventDefault()}
            onClick={() => chooseCustomer(row)}
            className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-puti active:bg-puti"
          >
            <UserRound size={18} aria-hidden="true" className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-uling">{row.name}</span>
              <span className="block truncate text-sm text-muted">{row.phone || 'No phone number'}</span>
            </span>
            <span className="num shrink-0 text-xs font-medium text-muted">
              {row.order_count} {row.order_count === 1 ? 'order' : 'orders'}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )

  const handleClose = () => {
    if (submittingRef.current || askLeave) return
    if (retryLocked) return setAskLeave('retry')
    if (dirty) return setAskLeave('unsaved')
    onClose()
  }

  // The phone's Back button closes the form the same way as the X (asking first if needed).
  useBackButton(true, handleClose)

  return (
   <div className="fixed inset-0 z-[60] flex flex-col bg-puti">

      {/* HEADER */}
      <header className="shrink-0 bg-surface border-b border-line px-2 md:px-[max(1.5rem,calc((100%-56rem)/2))] pt-[max(0.25rem,env(safe-area-inset-top))] pb-1 md:py-3.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label={isEditing ? 'Close edit order' : 'Close new order'}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-control text-muted hover:bg-puti active:bg-line disabled:opacity-50"
          >
            <X size={20} strokeWidth={2} />
          </button>

          <h2 className="flex-1 text-section text-uling">
            {isEditing ? 'Edit order' : 'New order'}
          </h2>

          {itemCount > 0 && (
            <span className="num shrink-0 rounded-full bg-puti px-2.5 py-1 text-xs font-semibold text-uling">
              {itemCount} item{itemCount > 1 ? 's' : ''}
            </span>
          )}
        </div>
      </header>

      {/* ONE SCROLLING PAGE: customer, services, summary, extras. Only header and footer stay put. */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">

      {/* CUSTOMER AND PICKUP */}
      <section className="bg-surface border-b border-line px-4 md:px-[max(1.5rem,calc((100%-56rem)/2))] py-4">
        <fieldset disabled={submitting || retryLocked} className="space-y-3">

          {branchChoices.length > 0 && (
            <div>
              <label
                htmlFor="order-branch"
                className="block mb-1.5 text-sm font-medium text-uling"
              >
                Branch
              </label>
              <select
                id="order-branch"
                value={branchId}
                onChange={e => {
                  setBranchId(e.target.value)
                  setErrors(p => ({ ...p, branch: null }))
                }}
                aria-invalid={errors.branch ? true : undefined}
                className={`block w-full h-12 rounded-control border bg-surface px-3.5 text-base text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink focus:ring-1 focus:ring-tina-ink ${errors.branch ? 'border-danger' : 'border-line'}`}
              >
                <option value="">Choose a branch</option>
                {branchChoices.map(branch => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
              {errors.branch && (
                <p className="mt-1.5 text-sm text-danger">
                  {errors.branch}
                </p>
              )}
            </div>
          )}

          {/* Customer */}
          <div className="relative">
            <label
              htmlFor="customer-name"
              className="block mb-1.5 text-sm font-medium text-uling"
            >
              Customer name
            </label>

            <input
              id="customer-name"
              ref={nameRef}
              type="text"
              autoComplete="off"
              value={customerName}
              placeholder="Type a name or phone to find a regular"
              maxLength={120}
              onChange={e => {
                editCustomerField('name', e.target.value)
                setErrors(p => ({ ...p, name: null }))
              }}
              onFocus={() => setSuggestFor('name')}
              onBlur={() => setSuggestFor(null)}
              role="combobox"
              aria-expanded={suggestFor === 'name' && shownSuggestions.length > 0}
              aria-autocomplete="list"
              aria-invalid={errors.name ? true : undefined}
              className={`block w-full h-12 rounded-control border bg-surface px-3.5 text-base text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink focus:ring-1 focus:ring-tina-ink ${errors.name ? 'border-danger' : 'border-line'}`}
            />

            {suggestionList('name')}

            {errors.name && (
              <p className="mt-1.5 text-sm text-danger">
                {errors.name}
              </p>
            )}

            {customer && (
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-muted">
                <span className="inline-flex items-center gap-1 rounded-full bg-tina-50 px-2 py-0.5 text-xs font-semibold text-tina-ink">
                  <UserRound size={12} aria-hidden="true" />
                  {customer.order_count > 0 ? `Regular · ${customer.order_count} ${customer.order_count === 1 ? 'order' : 'orders'}` : 'Saved customer'}
                </span>
                {customer.notes && <span className="min-w-0 truncate text-warning">{customer.notes}</span>}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="relative text-sm font-medium text-uling">
              Phone <span className="font-normal text-muted">(optional)</span>
              <input
                className="mt-1.5 block w-full h-12 rounded-control border bg-surface px-3.5 text-base text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink focus:ring-1 focus:ring-tina-ink border-line"
                type="tel"
                maxLength={40}
                value={customerPhone}
                autoComplete="off"
                inputMode="tel"
                placeholder="0917 123 4567"
                onChange={event => editCustomerField('phone', event.target.value)}
                onFocus={() => { setSuggestFor('phone'); setPhoneTouched(false) }}
                onBlur={() => { setSuggestFor(null); setPhoneTouched(true) }}
              />
              {suggestionList('phone')}
              {phoneTouched && phoneHint(customerPhone) && (
                <span role="status" className="mt-1.5 block text-sm font-normal text-warning">{phoneHint(customerPhone)}</span>
              )}
            </label>
            <fieldset className="text-sm font-medium text-uling">
              <legend className="mb-1.5">When will they pick it up? <span className="font-normal text-muted">(optional)</span></legend>
              <div className="flex flex-wrap gap-2">
                {pickupChoicesNow.map(choice => (
                  <button
                    key={choice.value}
                    type="button"
                    aria-pressed={!pickupOther && pickupTime === choice.value}
                    onClick={() => {
                      const same = !pickupOther && pickupTime === choice.value
                      setPickupOther(false)
                      setPickupTime(same ? '' : choice.value)
                      setErrors(p => ({ ...p, pickup: null }))
                    }}
                    className={`min-h-12 rounded-control border px-3 text-sm ${!pickupOther && pickupTime === choice.value ? 'border-tina-ink bg-tina-50 font-semibold text-tina-ink' : 'border-line bg-surface text-uling hover:bg-puti'}`}
                  >
                    {choice.label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={pickupOther}
                  onClick={() => setPickupOther(value => !value)}
                  className={`min-h-12 rounded-control border px-3 text-sm ${pickupOther ? 'border-tina-ink bg-tina-50 font-semibold text-tina-ink' : 'border-line bg-surface text-uling hover:bg-puti'}`}
                >
                  Other time
                </button>
              </div>
              {pickupOther && (
                <input
                  aria-label="Pickup date and time"
                  className={`mt-2 block w-full h-12 rounded-control border bg-surface px-3.5 text-base text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink focus:ring-1 focus:ring-tina-ink ${errors.pickup ? 'border-danger' : 'border-line'}`}
                  type="datetime-local"
                  min={isEditing ? undefined : `${orderDate}T00:00`}
                  value={pickupTime}
                  onChange={event => { setPickupTime(event.target.value); setErrors(p => ({ ...p, pickup: null })) }}
                />
              )}
              {errors.pickup && <p className="mt-1.5 text-sm font-normal text-danger">{errors.pickup}</p>}
            </fieldset>
          </div>

          {canBackdate && (
            <div>
              <label htmlFor="order-date" className="block mb-1.5 text-sm font-medium text-uling">
                Order date
              </label>
              <OrderDatePicker
                value={orderDate}
                today={today}
                invalid={Boolean(errors.orderDate)}
                onChange={key => {
                  setOrderDate(key)
                  // A payment cannot be dated before its order.
                  setPaidOn(day => (day !== null && day < key ? key : day))
                  setErrors(p => ({ ...p, orderDate: null }))
                }}
              />
              {errors.orderDate ? (
                <p className="mt-1.5 text-sm text-danger">{errors.orderDate}</p>
              ) : isLate && (
                <p className="mt-1.5 text-sm text-muted">
                  A payment taken now counts as today&apos;s sale.{' '}
                  <button type="button" className="font-semibold text-tina-ink underline" onClick={() => setOrderDate(today)}>
                    Use today
                  </button>
                </p>
              )}
            </div>
          )}
        </fieldset>
      </section>

      {/* SCROLLABLE CONTENT */}
      <main className="
        px-4
        md:px-[max(1.5rem,calc((100%-56rem)/2))]
        py-5
        space-y-5
        pb-8
      ">

        <fieldset
          disabled={submitting || retryLocked}
          inert={submitting || retryLocked ? true : undefined}
          className="min-w-0 space-y-5"
        >
        {catalogState === 'loading' && (
          <div role="status" aria-label="Loading services" className="space-y-3">
            <Skeleton className="h-6 w-24" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[112px] rounded-card" />)}
            </div>
          </div>
        )}
        {catalogState === 'failed' && (
          <Notice>
            Services could not be loaded. Check the connection, then{' '}
            <button type="button" className="min-h-12 font-semibold underline underline-offset-4" onClick={() => {
              setCatalogState('loading')
              setCatalogVersion(version => version + 1)
            }}>try again</button>.
          </Notice>
        )}
        {catalogState === 'ready' && services.length === 0 && (
          <p role="status" className="text-sm text-muted">Add at least one active service in the shop catalog to take orders.</p>
        )}

      {/* SERVICES */}
        {services.length > 0 && (
          <Section
            title="Services"
            error={errors.services}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">

              {services.map(s => (
                <ServiceTile
                  key={s.id}
                  service={s}
                  qty={selectedServices[s.id]?.quantity ?? 0}
                  onTap={() => toggleService(s)}
                />
              ))}
            </div>
          </Section>
        )}

        {/* ADD-ONS */}
        {addons.length > 0 && (
          <Section title="Add-ons">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {addons.map(a => (
                <ServiceTile
                  key={a.id}
                  service={a}
                  qty={selectedAddons[a.id]?.quantity ?? 0}
                  onTap={() => toggleAddon(a)}
                  onMinus={e => {
                    e.stopPropagation()
                    changeAddonQty(a.id, -1)
                  }}
                  onPlus={e => {
                    e.stopPropagation()
                    changeAddonQty(a.id, 1)
                  }}
                />
              ))}
            </div>
          </Section>
        )}

        {/* ORDER SUMMARY: quantities and weights, right below what was tapped */}
        {itemCount > 0 && (
          <Section title="Order summary" error={errors.weight}>
            <div className="space-y-1 rounded-card border border-line bg-surface px-4 py-2">
              {Object.values(selectedServices).map(item => (
                isPerKg(item) ? (
                  <WeightRow
                    key={item.id}
                    item={item}
                    autoFocus={focusWeightId === item.id}
                    onChange={text => setWeight(item.id, text)}
                    onRemove={() => removeService(item.id)}
                  />
                ) : (
                  <CartRow
                    key={item.id}
                    item={item}
                    onMinus={() => changeServiceQty(item.id, -1)}
                    onPlus={() => changeServiceQty(item.id, 1)}
                  />
                )
              ))}

              {addonCount > 0 && serviceCount > 0 && (
                <p className="pt-1 text-xs font-medium text-muted">
                  Add-ons
                </p>
              )}

              {Object.values(selectedAddons).map(item => (
                <CartRow
                  key={item.id}
                  item={item}
                  onMinus={() => changeAddonQty(item.id, -1)}
                  onPlus={() => changeAddonQty(item.id, 1)}
                />
              ))}
            </div>
          </Section>
        )}

        {/* NOTE AND PRICE: hidden until needed */}
        <div>
          <div className="flex flex-wrap gap-x-5">
            <button
              type="button"
              onClick={() => setShowNotes(p => !p)}
              aria-expanded={showNotes}
              className="flex min-h-12 items-center gap-2 rounded-md px-1 text-sm font-semibold text-uling hover:text-uling"
            >
              <NotebookPen size={16} aria-hidden="true" />
              <span>{showNotes ? 'Hide note' : 'Add note'}</span>
            </button>

            {serviceCount > 0 && (!discountSettings.managersOnly || role === 'manager' || startingDiscount) && (
              <button
                type="button"
                onClick={() => {
                  if (priceOpen) changePriceMode('regular')
                  setPriceOpen(open => !open)
                }}
                aria-expanded={priceOpen}
                aria-controls="price-options"
                className="flex min-h-12 items-center gap-2 rounded-md px-1 text-sm font-semibold text-uling hover:text-uling"
              >
                <BadgePercent size={16} aria-hidden="true" />
                <span>{priceOpen ? 'Use regular price' : 'Adjust price'}</span>
              </button>
            )}
          </div>

          {showNotes && (
            <textarea
              placeholder="For example: separate whites, no fabric softener"
              aria-label="Note for this order"
              value={notes}
              maxLength={2000}
              onChange={e => setNotes(e.target.value)}
              rows={3}
              className="mt-2 block min-h-[96px] w-full resize-none rounded-control border border-line bg-surface px-3.5 py-3 text-sm text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
            />
          )}
        </div>

        {priceOpen && serviceCount > 0 && (
          <div id="price-options" className="space-y-3 rounded-card border border-line bg-surface p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium text-uling">
                Price
                <select
                  id="order-price"
                  value={priceMode}
                  onChange={e => changePriceMode(e.target.value)}
                  className="mt-1.5 block h-12 w-full rounded-control border border-line bg-surface px-3 text-base text-uling outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
                >
                  <option value="regular">Regular price ({peso(total)})</option>
                  {discountSettings.percents.map(percent => (
                    <option key={percent} value={`pct:${percent}`}>
                      {percent}% off ({peso(Math.round(total * (100 - percent)) / 100)})
                    </option>
                  ))}
                  <option value="free">Free</option>
                  <option value="custom">Other amount…</option>
                </select>
              </label>

              {customOn && (
                <label className="block text-sm font-medium text-uling">
                  Reason
                  <select
                    id="discount-reason"
                    value={reason}
                    onChange={e => { setReason(e.target.value); setErrors(p => ({ ...p, custom: null })) }}
                    className={`mt-1.5 block h-12 w-full rounded-control border bg-surface px-3 text-base outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink ${reason ? 'text-uling' : 'text-muted'} ${errors.custom && !discountReason ? 'border-danger' : 'border-line'}`}
                  >
                    <option value="" disabled>Choose a reason</option>
                    {shopReasons.map(option => <option key={option} value={option}>{option}</option>)}
                    <option value="Other">Other…</option>
                  </select>
                </label>
              )}
            </div>

            {(priceMode === 'custom' || reason === 'Other') && (
              <div className="grid gap-3 sm:grid-cols-2">
                {priceMode === 'custom' ? (
                  <label className="block text-sm font-medium text-uling">
                    Amount to charge
                    <span className="mt-1.5 flex h-12 items-center rounded-control border border-line bg-surface focus-within:border-tina-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-tina-ink [&_input]:outline-none">
                      <span className="pl-3.5 text-sm text-muted" aria-hidden="true">₱</span>
                      <input
                        inputMode="decimal"
                        value={customText}
                        onChange={e => { setCustomText(e.target.value); setErrors(p => ({ ...p, custom: null })) }}
                        placeholder="0"
                        className="num h-full w-full bg-transparent px-2 text-base font-semibold text-uling outline-none"
                      />
                    </span>
                  </label>
                ) : <span className="hidden sm:block" />}
                {reason === 'Other' && (
                  <label className="block text-sm font-medium text-uling">
                    Other reason
                    <input
                      value={otherReason}
                      onChange={e => { setOtherReason(e.target.value); setErrors(p => ({ ...p, custom: null })) }}
                      maxLength={200}
                      placeholder="Type the reason"
                      className="mt-1.5 block h-12 w-full rounded-control border border-line bg-surface px-3.5 text-base text-uling placeholder:text-muted outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
                    />
                  </label>
                )}
              </div>
            )}

            {errors.custom && <p role="alert" className="text-sm text-danger">{errors.custom}</p>}
          </div>
        )}

        {!isEditing && !isFree && (
          <fieldset>
            <legend className="mb-3 text-section text-uling">Payment</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[{ value: '', label: 'Pay at pickup' }, ...PAYMENT_METHODS].map(method => (
                <label
                  key={method.value || 'later'}
                  className={`
                    flex min-h-12 cursor-pointer items-center justify-center rounded-control border px-2 text-sm font-semibold
                    has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-tina-ink has-[:focus-visible]:outline-offset-2
                    ${paymentMethod === method.value
                      ? 'border-tina-ink bg-banlaw text-uling'
                      : 'border-line bg-surface text-uling hover:bg-puti'}
                  `}
                >
                  <input
                    type="radio"
                    name="dropoff-payment"
                    value={method.value}
                    checked={paymentMethod === method.value}
                    onChange={() => setPaymentMethod(method.value)}
                    className="sr-only"
                  />
                  {method.label}
                </label>
              ))}
            </div>
            {canBackdate && paymentMethod && (
              paidOn === null ? (
                <button
                  type="button"
                  onClick={() => setPaidOn(orderDate)}
                  className="mt-2 inline-flex min-h-12 items-center text-sm font-semibold text-tina-ink hover:underline"
                >
                  Paid on another day?
                </button>
              ) : (
                <div className="mt-3">
                  <label htmlFor="paid-on" className="mb-1.5 block text-sm font-medium text-uling">
                    Payment date <span className="font-normal text-muted">(optional)</span>
                  </label>
                  <OrderDatePicker
                    id="paid-on"
                    label="Choose the payment date"
                    value={paidOn}
                    today={today}
                    min={orderDate}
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
        )}
        </fieldset>
      </main>
      </div>

      {/* STICKY BOTTOM CHECKOUT. Phones: one compact row, hidden while the keyboard is up so
          the field being typed in keeps the room. */}
      <footer className={`
        ${keyboardOpen ? 'max-md:hidden' : ''}
        shrink-0
        bg-surface
        border-t border-line
        px-4
        md:px-[max(1.5rem,calc((100%-56rem)/2))]
        pt-3
        pb-[max(0.75rem,env(safe-area-inset-bottom))]
      `}>

        {(errors.submit || errors.weight || errors.custom) && (
          <Notice className="mb-3">
            {errors.submit || errors.weight || errors.custom}
          </Notice>
        )}

        {paidTotal !== null && !errors.submit && (
          <p className="mb-2 text-sm text-muted">
            Paid order: the total stays {peso(paidTotal)}.
          </p>
        )}

        {!isEditing && (
          <label className="mb-1 flex min-h-10 w-fit cursor-pointer items-center gap-2.5 text-sm text-uling">
            <input
              type="checkbox"
              checked={printStub}
              onChange={event => {
                setPrintStub(event.target.checked)
                setAutoPrintStub(event.target.checked)
              }}
              className="h-5 w-5 accent-tina-ink"
            />
            <Printer size={16} aria-hidden="true" className="text-muted" />
            Print claim stub after creating
            <span className="sr-only">(remembered on this device)</span>
          </label>
        )}

        <div className="flex items-center gap-3 md:gap-4">

          <div className="min-w-0 flex-1">
            {customOn && customAmount !== null && customAmount < total ? (
              <>
                <p className="text-sm text-muted">
                  To pay <s className="num ml-1">{peso(total)}</s>
                </p>
                <p className="num truncate text-title text-uling md:text-money">
                  {isFree ? 'Free' : peso(charged)}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm text-muted">
                  Total{!itemCount && <span className="md:hidden"> · tap a service</span>}
                </p>
                <p className="num truncate text-title text-uling md:text-money">
                  {peso(total)}
                </p>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={
              submitting ||
              !serviceCount ||
              !customerName.trim() ||
              catalogState !== 'ready'
            }
            className={`${button('primary')} ${BUTTON.counter} shrink-0 max-sm:px-5 md:min-w-56`}
          >
            {submitting
              ? (isEditing ? 'Saving…' : 'Creating…')
              : retryLocked ? 'Retry save' : (isEditing ? 'Save changes' : 'Create order')}
          </button>
        </div>

        {!itemCount && (
          <p className="mt-2 text-sm text-muted max-md:hidden">
            Tap a service to add it.
          </p>
        )}
      </footer>

      <ConfirmModal
        isOpen={askLeave !== null}
        tone="danger"
        message={askLeave === 'retry' ? 'This order may already be saved' : 'Leave without saving?'}
        detail={askLeave === 'retry'
          ? 'Check the order list before typing it again, so it is not entered twice.'
          : 'What you typed for this order will be lost.'}
        cancelLabel={askLeave === 'retry' ? 'Stay here' : 'Keep typing'}
        confirmLabel={askLeave === 'retry' ? 'Close and check' : 'Leave'}
        onCancel={() => setAskLeave(null)}
        onConfirm={() => { setAskLeave(null); onClose() }}
      />
    </div>
  )
}

/* ── SUB-COMPONENTS ─────────────────────────────────── */

function Section({ title, error, children }) {
  return (
    <section>
      <div className="flex items-center gap-2 mb-3">
        <h3 className="text-section text-uling">
          {title}
        </h3>

        {error && (
          <p className="text-sm font-medium text-danger" role="alert">
            {error}
          </p>
        )}
      </div>

      {children}
    </section>
  )
}
//

/* ── SERVICE ICONS: one Lucide line icon per kind of service ── */

const SERVICE_ICONS = [
  ['fabric softener', Flower2],
  ['softener', Flower2],
  ['detergent', Droplet],
  ['bleach', Droplet],
  ['spin', Wind],
  ['dry', Wind],
  ['fold', Shirt],
  ['iron', Shirt],
  ['wash', WashingMachine],
]

function getServiceIcon(name) {
  const normalized = name.toLowerCase().trim()
  return SERVICE_ICONS.find(([key]) => normalized.includes(key))?.[1] ?? WashingMachine
}

function priceLabel(service) {
  if (!isPerKg(service)) return peso(service.price)
  return `${peso(service.price)} per kg${service.minimum_kg ? `, min ${formatKg(service.minimum_kg)}` : ''}`
}

function WeightRow({ item, autoFocus, onChange, onRemove }) {
  const inputRef = useRef(null)
  const weight = parseAmount(item.weightText)
  const charged = chargedQuantity(item)
  const minimumApplied = weight !== null && weight > 0 && charged > weight

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-1">
      <div className="min-w-[6rem] flex-1">
        <span className="block truncate text-sm text-uling">{item.name}</span>
        <span className="block text-xs text-muted">
          {peso(item.price)} per kg{minimumApplied ? `, charged as ${formatKg(charged)} minimum` : ''}
        </span>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${item.name}`}
          className="grid h-12 w-12 place-items-center rounded-control border border-line bg-surface text-uling hover:border-muted"
        >
          <X size={20} aria-hidden="true" />
        </button>
        <label className="flex h-12 items-center rounded-control border border-line bg-surface focus-within:border-tina-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-tina-ink [&_input]:outline-none">
          <span className="sr-only">Weight of {item.name} in kilos</span>
          <input
            ref={inputRef}
            inputMode="decimal"
            value={item.weightText}
            onChange={e => onChange(e.target.value)}
            placeholder="0.0"
            className="num h-full w-14 bg-transparent pl-2 text-right text-base font-semibold text-uling outline-none placeholder:font-normal placeholder:text-muted"
          />
          <span className="px-2 text-sm text-muted" aria-hidden="true">kg</span>
        </label>
        <span className="num w-20 text-right text-sm font-medium text-uling">
          {peso(lineTotal(item))}
        </span>
      </div>
    </div>
  )
}

function ServiceTile({
  service,
  qty,
  onTap,
}) {
  const isSelected = qty > 0

  return (
    <button
      type="button"
      onClick={onTap}
      aria-pressed={isSelected}
      aria-label={`${service.name}, ${priceLabel(service)}${isSelected ? (isPerKg(service) ? ', added' : `, ${qty} added`) : ''}`}
      className={`
        relative flex min-h-[112px] flex-col items-center justify-center gap-1.5 rounded-card border px-3 py-3
        text-center select-none transition-colors
        ${isSelected
          ? 'border-tina-ink bg-tina-50 ring-1 ring-tina-ink'
          : 'border-line bg-surface hover:border-muted active:bg-tina-50'}
      `}
    >
      {isSelected && (
        <span className="num absolute top-2 right-2 grid h-7 min-w-7 place-items-center rounded-full bg-tina px-1.5 text-xs font-semibold text-white" aria-hidden="true">
          {isPerKg(service) ? <Check size={16} strokeWidth={2} /> : qty}
        </span>
      )}

      {createElement(getServiceIcon(service.name), { size: 28, strokeWidth: 1.75, 'aria-hidden': true, className: isSelected ? 'text-tina-ink' : 'text-muted' })}

      <span className="text-base font-semibold leading-tight text-uling">{service.name}</span>
      <span className="num text-xs text-muted">{priceLabel(service)}</span>
    </button>
  )
}

function CartRow({ item, onMinus, onPlus }) {
  const stepper = 'grid h-12 w-12 place-items-center rounded-control border border-line bg-surface text-uling transition-colors hover:border-muted active:bg-puti disabled:opacity-40'
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-1">
      <span className="min-w-[6rem] flex-1 truncate text-sm text-uling">
        {item.name}
      </span>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={onMinus} aria-label={`Remove one ${item.name}`} className={stepper}>
          <Minus size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        <span className="num w-6 text-center text-sm font-semibold text-uling" aria-label={`${item.quantity} ${item.name}`}>
          {item.quantity}
        </span>
        <button type="button" onClick={onPlus} disabled={item.quantity >= 8} aria-label={`Add one ${item.name}`} className={stepper}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        <span className="num w-20 text-right text-sm font-medium text-uling">
          {peso(item.price * item.quantity)}
        </span>
      </div>
    </div>
  )
}
