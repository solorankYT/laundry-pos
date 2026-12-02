import { useEffect, useState, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { PAYMENT_METHODS, orderActionError, isRejectedOrderWrite, peso } from './orderData'
import {
  X,
  Zap,
  Plus,
  Minus,
  NotebookPen,
} from 'lucide-react'

function orderLines(rows, type) {
  const items = {}

  for (const row of rows ?? []) {
    const isService = type === 'service'
    const id = isService ? row.service_id : row.addon_id
    const quantity = Number(row.quantity)
    items[id] = {
      id,
      name: isService ? row.service_name : row.addon_name ?? row.addons?.name ?? 'Add-on',
      price: Number(isService ? row.price : row.unit_price),
      quantity: (items[id]?.quantity ?? 0) + quantity,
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

export default function NewOrderForm({ order, onClose, onCreated }) {
  const nameRef = useRef(null)
  const request = useRef(null)
  const submittingRef = useRef(false)
  const isEditing = !!order

  const [services, setServices] = useState([])
  const [addons, setAddons] = useState([])
  // Branches an owner can choose from. Empty when staff are tied to a branch, when the shop has
  // only one branch, or when editing: the database then picks the branch itself.
  const [branchChoices, setBranchChoices] = useState([])
  const [branchId, setBranchId] = useState('')
  const [catalogState, setCatalogState] = useState('loading')
  const [catalogVersion, setCatalogVersion] = useState(0)
  const [selectedServices, setSelectedServices] = useState(() => orderLines(order?.order_items, 'service'))
  const [selectedAddons, setSelectedAddons] = useState(() => orderLines(order?.order_addons, 'addon'))
  const [customerName, setCustomerName] = useState(order?.customer_name ?? '')
  const [customerPhone, setCustomerPhone] = useState(order?.customer_phone ?? '')
  const [pickupTime, setPickupTime] = useState(toManilaInput(order?.pickup_at))
  const [paymentMethod, setPaymentMethod] = useState('')
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [showNotes, setShowNotes] = useState(Boolean(order?.notes))
  const [submitting, setSubmitting] = useState(false)
  const [retryLocked, setRetryLocked] = useState(false)
  const [errors, setErrors] = useState({})

  useEffect(() => {
    const controller = new AbortController()

    async function loadCatalog() {
      const [serviceResult, addonResult, staffBranchResult, branchResult] = await Promise.all([
        supabase.from('services').select('id,name,price').eq('is_active', true).order('name').abortSignal(controller.signal),
        supabase.from('addons').select('id,name,price').eq('is_active', true).order('name').abortSignal(controller.signal),
        isEditing ? { data: null } : supabase.rpc('current_branch_id').abortSignal(controller.signal),
        isEditing ? { data: [] } : supabase.from('branches').select('id,name').eq('active', true).order('name').abortSignal(controller.signal),
      ])

      if (controller.signal.aborted) return
      if (serviceResult.error || addonResult.error || staffBranchResult.error || branchResult.error) {
        setCatalogState('failed')
        return
      }

      // Only owners (no branch of their own) in a shop with several branches must choose.
      const choices = staffBranchResult.data || branchResult.data.length < 2 ? [] : branchResult.data
      setServices(serviceResult.data)
      setAddons(addonResult.data)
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
  }, [catalogVersion, isEditing])

  useEffect(() => {
    if (!isEditing) nameRef.current?.focus()
  }, [isEditing])

  // ── Service helpers ──────────────────────────────────
  const toggleService = (service) => {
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

  // ── Full service preset ──────────────────────────────
  const applyPreset = () => {
    const keywords = ['wash', 'dry', 'fold']

    const bundle = new Map()
    for (const keyword of keywords) {
      const service = services.find(item => item.name.toLowerCase().includes(keyword))
      if (service) bundle.set(service.id, service)
    }

    setSelectedServices(prev => {
      const updated = { ...prev }

      for (const svc of bundle.values()) {

        if (updated[svc.id]) {
          updated[svc.id] = {
            ...updated[svc.id],
            quantity: Math.min(updated[svc.id].quantity + 1, 8),
          }
        } else {
          updated[svc.id] = {
            ...svc,
            quantity: 1,
          }
        }
      }

      return updated
    })
  }

  // ── Totals ────────────────────────────────────────────
  const serviceTotal = Object.values(selectedServices).reduce(
    (sum, i) => sum + i.price * i.quantity,
    0
  )

  const addonTotal = Object.values(selectedAddons).reduce(
    (sum, i) => sum + i.price * i.quantity,
    0
  )

  const total = serviceTotal + addonTotal

  const serviceCount = Object.values(selectedServices).reduce(
    (sum, i) => sum + i.quantity,
    0
  )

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
      p_items: Object.values(selectedServices).map(({ id, quantity }) => ({ id, quantity })),
      p_addons: Object.values(selectedAddons).map(({ id, quantity }) => ({ id, quantity })),
      p_payment_method: paymentMethod || null,
      p_expected_total: Number(total.toFixed(2)),
      p_expected_updated_at: order?.updated_at ?? null,
      p_branch_id: branchChoices.length ? branchId : null,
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

  const handleClose = () => {
    if (submittingRef.current) return
    if (retryLocked && !window.confirm('This order may have been saved. Close and check the order list before registering it again?')) return
    onClose()
  }

  return (
   <div className="fixed inset-0 z-[60] flex flex-col bg-linen">

      {/* HEADER */}
      <header className="shrink-0 bg-white border-b border-ink-200 px-4 md:px-[max(1.5rem,calc((100%-56rem)/2))] py-3.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label={isEditing ? 'Close edit order' : 'Close new order'}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] text-ink-600 hover:bg-ink-100 active:bg-ink-200 disabled:opacity-50"
          >
            <X size={20} strokeWidth={2} />
          </button>

          <h2 className="flex-1 text-lg font-semibold text-ink-900">
            {isEditing ? 'Edit order' : 'New order'}
          </h2>

          {itemCount > 0 && (
            <span className="figure shrink-0 rounded-full bg-ink-100 px-2.5 py-1 text-xs font-semibold text-ink-700">
              {itemCount} item{itemCount > 1 ? 's' : ''}
            </span>
          )}
        </div>
      </header>

      {/* CUSTOMER AND PICKUP */}
      <section className="shrink-0 bg-white border-b border-ink-200 px-4 md:px-[max(1.5rem,calc((100%-56rem)/2))] py-4">
        <fieldset disabled={submitting || retryLocked} className="space-y-3">

          {branchChoices.length > 0 && (
            <div>
              <label
                htmlFor="order-branch"
                className="block mb-1.5 text-sm font-medium text-ink-800"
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
                className={`block w-full h-12 rounded-[10px] border bg-white px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500 ${errors.branch ? 'border-red-500' : 'border-ink-200'}`}
              >
                <option value="">Choose a branch</option>
                {branchChoices.map(branch => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
              {errors.branch && (
                <p className="mt-1.5 text-sm text-red-700">
                  {errors.branch}
                </p>
              )}
            </div>
          )}

          {/* Customer */}
          <div>
            <label
              htmlFor="customer-name"
              className="block mb-1.5 text-sm font-medium text-ink-800"
            >
              Customer name
            </label>

            <input
              id="customer-name"
              ref={nameRef}
              type="text"
              autoComplete="off"
              value={customerName}
              maxLength={120}
              onChange={e => {
                setCustomerName(e.target.value)
                setErrors(p => ({ ...p, name: null }))
              }}
              aria-invalid={errors.name ? true : undefined}
              className={`block w-full h-12 rounded-[10px] border bg-white px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500 ${errors.name ? 'border-red-500' : 'border-ink-200'}`}
            />

            {errors.name && (
              <p className="mt-1.5 text-sm text-red-700">
                {errors.name}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium text-ink-800">
              Phone <span className="font-normal text-ink-500">(optional)</span>
              <input
                className="mt-1.5 block w-full h-12 rounded-[10px] border bg-white px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500 border-ink-200"
                type="tel"
                maxLength={40}
                value={customerPhone}
                onChange={event => setCustomerPhone(event.target.value)}
              />
            </label>
            <label className="text-sm font-medium text-ink-800">
              Pickup <span className="font-normal text-ink-500">(Manila time)</span>
              <input
                className="mt-1.5 block w-full h-12 rounded-[10px] border bg-white px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500 border-ink-200"
                type="datetime-local"
                value={pickupTime}
                onChange={event => setPickupTime(event.target.value)}
              />
            </label>
          </div>
        </fieldset>
      </section>

      {/* SCROLLABLE CONTENT */}
      <main className="
        flex-1
        min-h-0
        overflow-y-auto
        overscroll-contain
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
        {catalogState === 'loading' && <p role="status">Loading services…</p>}
        {catalogState === 'failed' && (
          <p role="alert" className="text-sm text-red-700">
            Services could not be loaded.{' '}
            <button type="button" className="underline" onClick={() => {
              setCatalogState('loading')
              setCatalogVersion(version => version + 1)
            }}>Retry</button>
          </p>
        )}
        {catalogState === 'ready' && services.length === 0 && (
          <p role="status" className="text-sm text-ink-600">Add at least one active service in the shop catalog to take orders.</p>
        )}

      {/* SERVICES */}
        {services.length > 0 && (
          <Section
            title="Services"
            error={errors.services}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">

              {/* QUICK PRESET */}
              <button
                type="button"
                onClick={applyPreset}
                className="flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-ink-300 px-3 py-3 text-center text-ink-700 transition-colors hover:border-ink-500 hover:text-ink-900 active:bg-ink-100"
              >
                <Zap size={20} aria-hidden="true" />
                <span className="text-sm font-semibold leading-tight">Wash, dry, fold</span>
                <span className="text-xs text-ink-500">Add all three</span>
              </button>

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

        {/* NOTES */}
        <div>
          <button
            type="button"
            onClick={() => setShowNotes(p => !p)}
            aria-expanded={showNotes}
            className="flex min-h-11 items-center gap-2 rounded-md px-1 text-sm font-semibold text-ink-700 hover:text-ink-900"
          >
            <NotebookPen size={16} aria-hidden="true" />
            <span>{showNotes ? 'Hide note' : 'Add note'}</span>
          </button>

          {showNotes && (
            <textarea
              placeholder="For example: separate whites, no fabric softener"
              aria-label="Note for this order"
              value={notes}
              maxLength={2000}
              onChange={e => setNotes(e.target.value)}
              rows={3}
              className="mt-2 block min-h-[96px] w-full resize-none rounded-[10px] border border-ink-200 bg-white px-3.5 py-3 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500"
            />
          )}
        </div>

        {!isEditing && (
          <fieldset>
            <legend className="mb-2 text-[15px] font-semibold text-ink-900">Payment</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[{ value: '', label: 'Pay at pickup' }, ...PAYMENT_METHODS].map(method => (
                <label
                  key={method.value || 'later'}
                  className={`
                    flex min-h-12 cursor-pointer items-center justify-center rounded-[10px] border px-2 text-sm font-semibold
                    has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-bluing-600 has-[:focus-visible]:outline-offset-2
                    ${paymentMethod === method.value
                      ? 'border-ink-900 bg-ink-900 text-white'
                      : 'border-ink-200 bg-white text-ink-800 hover:border-ink-300'}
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
          </fieldset>
        )}
        </fieldset>
      </main>

      {/* STICKY BOTTOM CHECKOUT */}
      <footer className="
        shrink-0
        bg-white
        border-t border-ink-200
        px-4
        md:px-[max(1.5rem,calc((100%-56rem)/2))]
        pt-4
        pb-[max(1rem,env(safe-area-inset-bottom))]
      ">

        {itemCount > 0 && (
          <div className="mb-4">
            <div className="
              max-h-40
              overflow-y-auto
              overscroll-contain
              space-y-2
              pr-0.5
            ">
              {Object.values(selectedServices).map(item => (
                <CartRow
                  key={item.id}
                  item={item}
                  onMinus={() => changeServiceQty(item.id, -1)}
                  onPlus={() => changeServiceQty(item.id, 1)}
                />
              ))}

              {addonCount > 0 && serviceCount > 0 && (
                <p className="pt-1 text-xs font-medium text-ink-500">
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
          </div>
        )}

        {errors.submit && (
          <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {errors.submit}
          </p>
        )}

        <div className="flex items-center gap-4">

          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink-500">
              Total
            </p>

            <p className="figure text-[28px] font-bold leading-none text-ink-900">
              {peso(total)}
            </p>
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
            className="flex min-h-[52px] items-center justify-center whitespace-nowrap rounded-[10px] bg-bluing-600 px-6 text-[15px] font-semibold text-white transition-colors hover:bg-bluing-700 active:bg-bluing-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting
              ? (isEditing ? 'Saving…' : 'Creating…')
              : retryLocked ? 'Retry save' : (isEditing ? 'Save changes' : 'Create order')}
          </button>
        </div>

        {!itemCount && (
          <p className="mt-2 text-sm text-ink-500">
            Tap a service to add it.
          </p>
        )}
      </footer>
    </div>
  )
}

/* ── SUB-COMPONENTS ─────────────────────────────────── */

function Section({ title, error, children }) {
  return (
    <section>
      <div className="flex items-center gap-2 mb-3">
        <h3 className="text-[15px] font-semibold text-ink-900">
          {title}
        </h3>

        {error && (
          <p className="text-sm font-medium text-red-700" role="alert">
            {error}
          </p>
        )}
      </div>

      {children}
    </section>
  )
}
//

/* ── SERVICE LOGOS ───────────────────────────────────── */

const SERVICE_LOGOS = {
  'fabric softener': '/logo/fabric.png',
  'spin dry': '/logo/spindry.png',
  detergent: '/logo/detergent.png',
  fabric: '/logo/fabric.png',
  spindry: '/logo/spindry.png',
  dry: '/logo/spindry.png',
  fold: '/logo/fold.png',
  wash: '/logo/wash.png',
}

function getServiceLogo(name) {
  const normalized = name.toLowerCase().trim()

  // Exact match first
  const exactMatch = SERVICE_LOGOS[normalized]
  if (exactMatch) return exactMatch

  // Otherwise, match the most specific/longest name first
  const match = Object.keys(SERVICE_LOGOS)
    .sort((a, b) => b.length - a.length)
    .find(key => normalized.includes(key))

  return match ? SERVICE_LOGOS[match] : null
}

function ServiceTile({
  service,
  qty,
  onTap,
}) {
  const isSelected = qty > 0
  const logo = getServiceLogo(service.name)

  return (
    <button
      type="button"
      onClick={onTap}
      aria-pressed={isSelected}
      aria-label={`${service.name}, ${peso(service.price)}${isSelected ? `, ${qty} added` : ''}`}
      className={`
        relative flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-3
        text-center select-none transition-colors
        ${isSelected
          ? 'border-ink-900 ring-1 ring-ink-900'
          : 'border-ink-200 hover:border-ink-400 active:bg-ink-50'}
      `}
    >
      {isSelected && (
        <span className="figure absolute top-2 right-2 grid h-6 min-w-6 place-items-center rounded-full bg-ink-900 px-1.5 text-xs font-bold text-white" aria-hidden="true">
          {qty}
        </span>
      )}

      {logo ? (
        <img src={logo} alt="" className="h-10 w-10 object-contain" />
      ) : (
        <span className="h-10 w-10" aria-hidden="true" />
      )}

      <span className="text-sm font-semibold leading-tight text-ink-900">{service.name}</span>
      <span className="figure text-[13px] text-ink-500">{peso(service.price)}</span>
    </button>
  )
}

function CartRow({ item, onMinus, onPlus }) {
  const stepper = 'grid h-10 w-10 place-items-center rounded-[10px] border border-ink-200 bg-white text-ink-700 transition-colors hover:border-ink-400 active:bg-ink-100 disabled:opacity-40'
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <span className="min-w-0 flex-1 truncate text-[15px] text-ink-900">
        {item.name}
      </span>

      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={onMinus} aria-label={`Remove one ${item.name}`} className={stepper}>
          <Minus size={15} strokeWidth={2.3} aria-hidden="true" />
        </button>
        <span className="figure w-6 text-center text-[15px] font-semibold text-ink-900" aria-label={`${item.quantity} ${item.name}`}>
          {item.quantity}
        </span>
        <button type="button" onClick={onPlus} disabled={item.quantity >= 8} aria-label={`Add one ${item.name}`} className={stepper}>
          <Plus size={15} strokeWidth={2.3} aria-hidden="true" />
        </button>
        <span className="figure w-20 text-right text-[15px] font-medium text-ink-700">
          {peso(item.price * item.quantity)}
        </span>
      </div>
    </div>
  )
}
