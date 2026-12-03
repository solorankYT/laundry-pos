import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, GripVertical, Plus, X } from 'lucide-react'
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { supabase } from '../lib/supabase'
import { peso } from '../components/orders/orderData'
import { formatKg } from '../components/orders/pricing'
import { button } from '../components/orders/buttons'
import { useAuth } from '../hooks/useAuth'
import { renderSms, smsCost } from '../lib/sms'

// Errors the database explains in plain words; anything else gets a general message.
function saveError(error) {
  return ['22023', '42501', 'P0002'].includes(error?.code)
    ? error.message
    : 'The change could not be saved. Check the connection and try again.'
}

function priceLabel(item, kind) {
  if (kind === 'addon' || item.pricing !== 'per_kg') return `${peso(item.price)}${kind === 'service' ? ' per load' : ''}`
  return `${peso(item.price)} per kg${item.minimum_kg ? `, min ${formatKg(item.minimum_kg)}` : ''}`
}

export default function Prices() {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState(null) // { kind, item } — item null when adding
  const [editingDiscounts, setEditingDiscounts] = useState(false)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion(value => value + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      supabase.from('services').select('id,name,price,pricing,minimum_kg,is_active,sort_order')
        .is('deleted_at', null).order('sort_order').order('name').abortSignal(controller.signal),
      supabase.from('addons').select('id,name,price,is_active,sort_order')
        .is('deleted_at', null).order('sort_order').order('name').abortSignal(controller.signal),
      supabase.from('shops').select('discount_percents,discount_reasons,discounts_managers_only')
        .maybeSingle().abortSignal(controller.signal),
    ]).then(([services, addons, shop]) => {
      if (controller.signal.aborted) return
      if (services.error || addons.error || shop.error) {
        setLoadError('Prices could not be loaded. Check the connection and try again.')
        return
      }
      setLoadError('')
      setData({ services: services.data, addons: addons.data, discounts: shop.data })
    })
    return () => controller.abort()
  }, [version])

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-3xl font-bold text-ink-900">Settings</h1>
        <p className="mt-1 text-base text-ink-600">
          Prices, discounts and text messages. Price changes apply to new orders only.
        </p>
      </header>

      {loadError && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-base text-red-800">
          {loadError}{' '}
          <button type="button" className="font-semibold underline" onClick={reload}>Try again</button>
        </p>
      )}

      {!data && !loadError && <p role="status" className="text-base text-ink-500">Loading prices…</p>}

      {data && (
        <>
          <CatalogCard
            kind="service"
            title="Services"
            addLabel="Add service"
            emptyText="No services yet. Add the first one so cashiers can take orders."
            items={data.services}
            onEdit={item => setEditing({ kind: 'service', item })}
            onAdd={() => setEditing({ kind: 'service', item: null })}
            onMoved={reload}
          />
          <CatalogCard
            kind="addon"
            title="Add-ons"
            addLabel="Add add-on"
            emptyText="No add-ons yet."
            items={data.addons}
            onEdit={item => setEditing({ kind: 'addon', item })}
            onAdd={() => setEditing({ kind: 'addon', item: null })}
            onMoved={reload}
          />
          <DiscountsCard settings={data.discounts} onEdit={() => setEditingDiscounts(true)} />
          <TextMessagesCard />
        </>
      )}

      {editing && (
        <ItemEditor
          kind={editing.kind}
          item={editing.item}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload() }}
        />
      )}
      {editingDiscounts && data && (
        <DiscountEditor
          settings={data.discounts}
          onClose={() => setEditingDiscounts(false)}
          onSaved={() => { setEditingDiscounts(false); reload() }}
        />
      )}
    </div>
  )
}

function CatalogCard({ kind, title, addLabel, emptyText, items, onEdit, onAdd, onMoved }) {
  // While a new order is saving, show it straight away; drop it once fresh items arrive.
  const [override, setOverride] = useState(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const list = override && override.base === items ? override.list : items
  const sensors = useSensors(
    // Mouse and touch: a small move starts the drag, so a tap on the handle does nothing.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const nameOf = id => list.find(item => item.id === id)?.name ?? 'Item'
  const positionOf = id => list.findIndex(item => item.id === id) + 1

  async function handleDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const from = list.findIndex(item => item.id === active.id)
    const to = list.findIndex(item => item.id === over.id)
    const next = arrayMove(list, from, to)
    setOverride({ base: items, list: next })
    setError('')
    setSaved(false)
    const { error } = await supabase.rpc('reorder_catalog', { p_kind: kind, p_ids: next.map(item => item.id) })
    if (error) {
      setOverride(null)
      setError(saveError(error))
      return
    }
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
    onMoved()
  }

  return (
    <section aria-labelledby={`${kind}-heading`} className="rounded-2xl border border-ink-200 bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2">
        <h2 id={`${kind}-heading`} className="text-lg font-semibold text-ink-900">{title}</h2>
        <button type="button" onClick={onAdd} className={button('secondary')}>
          <Plus size={16} aria-hidden="true" />
          {addLabel}
        </button>
      </div>

      {list.length > 1 && (
        <p className="flex items-center gap-1.5 px-5 pb-1 text-sm text-ink-600">
          <GripVertical size={15} aria-hidden="true" className="shrink-0" />
          <span>Drag to set the order cashiers see on new orders.</span>
          <span role="status" className="ml-auto font-semibold text-green-700">{saved ? 'Saved' : ''}</span>
        </p>
      )}
      {error && <p role="alert" className="mx-5 mb-2 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

      {list.length === 0 ? (
        <p className="px-5 pb-5 pt-1 text-[15px] text-ink-500">{emptyText}</p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
          accessibility={{
            screenReaderInstructions: {
              draggable: 'To move this item, press Space, then use the up and down arrow keys. Press Space again to drop it, or Escape to cancel.',
            },
            announcements: {
              onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}. It is number ${positionOf(active.id)} of ${list.length}.`,
              onDragOver: ({ active, over }) => over ? `${nameOf(active.id)} is now at number ${positionOf(over.id)} of ${list.length}.` : `${nameOf(active.id)} is outside the list.`,
              onDragEnd: ({ active, over }) => over ? `${nameOf(active.id)} dropped at number ${positionOf(over.id)} of ${list.length}.` : `${nameOf(active.id)} dropped.`,
              onDragCancel: ({ active }) => `Moving cancelled. ${nameOf(active.id)} is back in its place.`,
            },
          }}
        >
          <SortableContext items={list.map(item => item.id)} strategy={verticalListSortingStrategy}>
            <ul className="space-y-1 px-2 pb-2">
              {list.map(item => (
                <SortableRow key={item.id} item={item} kind={kind} sortable={list.length > 1} onEdit={() => onEdit(item)} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </section>
  )
}

function SortableRow({ item, kind, sortable, onEdit }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`relative flex min-h-14 items-center rounded-xl bg-surface ${
        isDragging ? 'z-10 shadow-lg ring-1 ring-ink-200' : ''
      }`}
    >
      {sortable && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          aria-label={`Drag to reorder ${item.name}`}
          {...attributes}
          {...listeners}
          className={`grid h-14 w-11 shrink-0 touch-none place-items-center rounded-xl text-ink-500 hover:bg-ink-50 hover:text-ink-900 ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <GripVertical size={20} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={onEdit}
        className={`flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl pr-3 text-left hover:bg-ink-50 ${sortable ? 'pl-1' : 'pl-3'}`}
      >
        <ItemText item={item} kind={kind} />
        <ChevronRight size={18} className="shrink-0 text-ink-500" aria-hidden="true" />
      </button>
    </li>
  )
}

function ItemText({ item, kind }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
      <span className={`truncate text-[15px] font-medium ${item.is_active ? 'text-ink-900' : 'text-ink-500'}`}>{item.name}</span>
      <span className="text-sm text-ink-600">
        {item.is_active
          ? <span className="figure">{priceLabel(item, kind)}</span>
          : <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-600">Hidden</span>}
      </span>
    </span>
  )
}

function DiscountsCard({ settings, onEdit }) {
  const percents = settings?.discount_percents ?? []
  const reasons = settings?.discount_reasons ?? []
  const rows = [
    ['Quick options', percents.length ? percents.map(p => `${p}% off`).join(', ') : 'None'],
    ['Reasons', reasons.length ? reasons.join(', ') : 'None (cashiers type a reason)'],
    ['Who can give them', settings?.discounts_managers_only ? 'Managers only' : 'Everyone'],
  ]
  return (
    <section aria-labelledby="discounts-heading" className="rounded-2xl border border-ink-200 bg-surface">
      <div className="px-5 pt-4 pb-1">
        <h2 id="discounts-heading" className="text-lg font-semibold text-ink-900">Discounts</h2>
        <p className="text-sm text-ink-600">What cashiers see under “Adjust price”. Free and Other amount are always there.</p>
      </div>
      <button type="button" onClick={onEdit} className="block w-full px-2 pb-2 text-left">
        <dl className="divide-y divide-ink-100">
          {rows.map(([label, value]) => (
            <div key={label} className="flex min-h-14 items-center gap-3 rounded-xl px-3 hover:bg-ink-50">
              <dt className="w-36 shrink-0 text-[15px] font-medium text-ink-900">{label}</dt>
              <dd className="min-w-0 flex-1 text-sm text-ink-600">{value}</dd>
              <ChevronRight size={18} className="shrink-0 text-ink-500" aria-hidden="true" />
            </div>
          ))}
        </dl>
        <span className="sr-only">Edit discounts</span>
      </button>
    </section>
  )
}

/* ── Editors ───────────────────────────────────────── */

function Sheet({ title, onClose, children, busy }) {
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" tabIndex={-1} aria-label="Close" onClick={() => !busy && onClose()} className="absolute inset-0 bg-black/50" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="sheet-title" className="text-lg font-semibold text-ink-900">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} disabled={busy} aria-label="Close" className="grid h-11 w-11 place-items-center rounded-[10px] text-ink-600 hover:bg-ink-100">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

const INPUT = 'mt-1.5 block h-12 w-full rounded-[10px] border border-ink-200 bg-surface px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none focus:border-bluing-500'

function ItemEditor({ kind, item, onClose, onSaved }) {
  const isService = kind === 'service'
  const noun = isService ? 'service' : 'add-on'
  const [name, setName] = useState(item?.name ?? '')
  const [pricing, setPricing] = useState(item?.pricing ?? 'fixed')
  const [priceText, setPriceText] = useState(item ? String(Number(item.price)) : '')
  const [minimumText, setMinimumText] = useState(item?.minimum_kg ? String(Number(item.minimum_kg)) : '')
  const [hidden, setHidden] = useState(item ? !item.is_active : false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [confirmName, setConfirmName] = useState('')

  const price = priceText.trim() === '' ? null : Number(priceText.replace(',', '.'))
  const minimum = minimumText.trim() === '' ? null : Number(minimumText.replace(',', '.'))
  const priceChanged = item && price !== null && Number.isFinite(price) && price !== Number(item.price)
  const unit = isService && pricing === 'per_kg' ? ' per kg' : ''

  async function save(event) {
    event.preventDefault()
    setError('')
    if (!name.trim()) return setError(`Enter a name for the ${noun}.`)
    if (price === null || !Number.isFinite(price) || price < 0 || (isService && price === 0)) {
      return setError(isService ? 'Enter a price above zero.' : 'Enter a price of zero or more.')
    }
    if (isService && pricing === 'per_kg' && minimum !== null && (!Number.isFinite(minimum) || minimum <= 0)) {
      return setError('Enter a minimum above zero, or leave it empty.')
    }
    setBusy(true)
    const { error } = isService
      ? await supabase.rpc('save_service', {
        p_id: item?.id ?? null, p_name: name.trim(), p_price: price, p_pricing: pricing,
        p_minimum_kg: pricing === 'per_kg' ? minimum : null, p_active: !hidden,
      })
      : await supabase.rpc('save_addon', { p_id: item?.id ?? null, p_name: name.trim(), p_price: price, p_active: !hidden })
    setBusy(false)
    if (error) setError(saveError(error))
    else onSaved()
  }

  async function remove() {
    setBusy(true)
    setError('')
    const { error } = await supabase.rpc('delete_catalog_item', { p_kind: kind, p_id: item.id, p_confirm_name: confirmName })
    setBusy(false)
    if (error) setError(saveError(error))
    else onSaved()
  }

  return (
    <Sheet title={item ? `Edit ${noun}` : `Add ${noun}`} onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-4">
        <label className="block text-sm font-medium text-ink-800">
          Name
          <input aria-label="Name" value={name} onChange={e => setName(e.target.value)} maxLength={120} autoComplete="off" className={INPUT} />
        </label>

        {isService && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-ink-800">Charged</legend>
            <div className="grid grid-cols-2 gap-2">
              {[['fixed', 'Per load'], ['per_kg', 'Per kg']].map(([value, label]) => (
                <label
                  key={value}
                  className={`flex min-h-12 cursor-pointer items-center justify-center rounded-[10px] border text-sm font-semibold
                    has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-bluing-600 has-[:focus-visible]:outline-offset-2
                    ${pricing === value ? 'border-ink-900 bg-ink-900 text-ink-50' : 'border-ink-200 bg-surface text-ink-800 hover:border-ink-300'}`}
                >
                  <input type="radio" name="pricing" value={value} checked={pricing === value} onChange={() => setPricing(value)} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className={isService && pricing === 'per_kg' ? 'grid grid-cols-2 gap-3' : ''}>
          <label className="block text-sm font-medium text-ink-800">
            Price{unit}
            <span className="mt-1.5 flex h-12 items-center rounded-[10px] border border-ink-200 bg-surface focus-within:border-bluing-500 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-bluing-600 [&_input]:outline-none">
              <span className="pl-3.5 text-[15px] text-ink-500" aria-hidden="true">₱</span>
              <input aria-label={`Price${unit}`} inputMode="decimal" value={priceText} onChange={e => setPriceText(e.target.value)} placeholder="0" className="figure h-full w-full bg-transparent px-2 text-[17px] font-semibold text-ink-900 outline-none" />
            </span>
          </label>
          {isService && pricing === 'per_kg' && (
            <label className="block text-sm font-medium text-ink-800">
              Minimum <span className="font-normal text-ink-500">(optional)</span>
              <span className="mt-1.5 flex h-12 items-center rounded-[10px] border border-ink-200 bg-surface focus-within:border-bluing-500 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-bluing-600 [&_input]:outline-none">
                <input aria-label="Minimum weight in kg (optional)" inputMode="decimal" value={minimumText} onChange={e => setMinimumText(e.target.value)} placeholder="None" className="figure h-full w-full bg-transparent pl-3.5 text-[17px] font-semibold text-ink-900 outline-none placeholder:font-normal" />
                <span className="pr-3.5 text-sm text-ink-500" aria-hidden="true">kg</span>
              </span>
            </label>
          )}
        </div>

        {priceChanged && (
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-700">
            New orders will cost <b className="figure">{peso(price)}{unit}</b> instead of <span className="figure">{peso(item.price)}</span>. Orders already taken keep their price.
          </p>
        )}

        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink-900">
          <input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} className="h-5 w-5 accent-bluing-600" />
          Hide from new orders
        </label>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="submit" disabled={busy} className={`flex-1 ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>

      {item && (
        <div className="mt-6 border-t border-ink-100 pt-4">
          {!confirmingDelete ? (
            <button type="button" onClick={() => setConfirmingDelete(true)} className="min-h-11 text-sm font-semibold text-red-700 underline decoration-red-200 underline-offset-4">
              Delete this {noun}
            </button>
          ) : (
            <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
              <p className="text-sm text-red-900">
                Deleting removes <b>{item.name}</b> from this list and from new orders. Past orders and reports keep it.
                {' '}If you might offer it again, tick <b>Hide from new orders</b> instead.
              </p>
              <label className="block text-sm font-medium text-red-900">
                To confirm, type <b>{item.name}</b>
                <input aria-label={`Type ${item.name} to confirm`} value={confirmName} onChange={e => setConfirmName(e.target.value)} autoComplete="off" className={INPUT} />
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setConfirmingDelete(false); setConfirmName('') }} disabled={busy} className={`flex-1 ${button('secondary')}`}>
                  Keep it
                </button>
                <button
                  type="button"
                  onClick={remove}
                  disabled={busy || confirmName.trim() !== item.name.trim()}
                  className="min-h-11 flex-1 rounded-[10px] bg-red-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {busy ? 'Deleting…' : `Delete ${noun}`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}

function DiscountEditor({ settings, onClose, onSaved }) {
  const [percents, setPercents] = useState(settings?.discount_percents ?? [])
  const [reasons, setReasons] = useState(settings?.discount_reasons ?? [])
  const [managersOnly, setManagersOnly] = useState(settings?.discounts_managers_only === true)
  const [newPercent, setNewPercent] = useState('')
  const [newReason, setNewReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function addPercent() {
    const value = Number(newPercent)
    if (!Number.isInteger(value) || value < 1 || value > 99) return setError('Enter a whole number from 1 to 99.')
    if (percents.includes(value)) return setError(`${value}% off is already there.`)
    setError('')
    setPercents([...percents, value].sort((a, b) => a - b))
    setNewPercent('')
  }

  function addReason() {
    const value = newReason.trim()
    if (!value) return
    if (reasons.some(reason => reason.toLowerCase() === value.toLowerCase())) return setError(`“${value}” is already there.`)
    setError('')
    setReasons([...reasons, value])
    setNewReason('')
  }

  async function save() {
    setBusy(true)
    setError('')
    const { error } = await supabase.rpc('save_discount_settings', {
      p_percents: percents, p_reasons: reasons, p_managers_only: managersOnly,
    })
    setBusy(false)
    if (error) setError(saveError(error))
    else onSaved()
  }

  const chip = 'inline-flex min-h-11 items-center gap-1 rounded-full border border-ink-200 bg-surface pl-3.5 pr-1 text-sm font-semibold text-ink-800'
  const removeChip = 'grid h-9 w-9 place-items-center rounded-full text-ink-600 hover:bg-ink-100'

  return (
    <Sheet title="Discounts" onClose={onClose} busy={busy}>
      <div className="space-y-6">
        <section>
          <h3 className="text-[15px] font-semibold text-ink-900">Quick options</h3>
          <p className="mb-2 text-sm text-ink-600">Up to 4. Free and Other amount are always offered.</p>
          <div className="flex flex-wrap gap-2">
            {percents.map(percent => (
              <span key={percent} className={chip}>
                {percent}% off
                <button type="button" aria-label={`Remove ${percent}% off`} onClick={() => setPercents(percents.filter(p => p !== percent))} className={removeChip}>
                  <X size={15} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          {percents.length < 4 && (
            <div className="mt-2 flex gap-2">
              <label className="flex h-12 flex-1 items-center rounded-[10px] border border-ink-200 bg-surface focus-within:border-bluing-500 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-bluing-600 [&_input]:outline-none">
                <span className="sr-only">New quick discount, in percent</span>
                <input inputMode="numeric" value={newPercent} onChange={e => setNewPercent(e.target.value)} onKeyDown={e => e.key === 'Enter' && addPercent()} placeholder="15" className="figure h-full w-full bg-transparent pl-3.5 text-[15px] text-ink-900 outline-none" />
                <span className="whitespace-nowrap pr-3.5 text-sm text-ink-500" aria-hidden="true">% off</span>
              </label>
              <button type="button" onClick={addPercent} className={button('secondary')}>Add</button>
            </div>
          )}
        </section>

        <section>
          <h3 className="text-[15px] font-semibold text-ink-900">Reasons</h3>
          <p className="mb-2 text-sm text-ink-600">Up to 10. Cashiers can also choose Other and type a reason.</p>
          <div className="flex flex-wrap gap-2">
            {reasons.map(reason => (
              <span key={reason} className={chip}>
                {reason}
                <button type="button" aria-label={`Remove ${reason}`} onClick={() => setReasons(reasons.filter(r => r !== reason))} className={removeChip}>
                  <X size={15} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          {reasons.length < 10 && (
            <div className="mt-2 flex gap-2">
              <input aria-label="New reason" value={newReason} onChange={e => setNewReason(e.target.value)} onKeyDown={e => e.key === 'Enter' && addReason()} maxLength={60} placeholder="For example: Senior citizen" className={`${INPUT} mt-0 flex-1`} />
              <button type="button" onClick={addReason} className={button('secondary')}>Add</button>
            </div>
          )}
        </section>

        <fieldset>
          <legend className="mb-2 text-[15px] font-semibold text-ink-900">Who can give discounts and free orders</legend>
          <div className="space-y-1">
            {[[false, 'Everyone', 'Cashiers and managers'], [true, 'Managers only', 'Cashiers do not see “Adjust price”']].map(([value, label, hint]) => (
              <label key={label} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-1">
                <input type="radio" name="who" checked={managersOnly === value} onChange={() => setManagersOnly(value)} className="h-5 w-5 accent-bluing-600" />
                <span>
                  <span className="block text-[15px] font-medium text-ink-900">{label}</span>
                  <span className="block text-sm text-ink-600">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="button" onClick={save} disabled={busy} className={`flex-1 ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Sheet>
  )
}

/* ── Text messages ─────────────────────────────────── */

const PLACEHOLDERS = [
  ['{customer}', 'Customer name'],
  ['{claim}', 'Claim number'],
  ['{total}', 'Total'],
  ['{shop}', 'Shop name'],
  ['{branch}', 'Branch'],
]

function useSampleValues() {
  const { shop } = useAuth()
  return { shop: shop?.name || 'Your Laundry', customer: 'Maria Santos', claim: 'L-121', total: 'P290.00', branch: 'Main branch' }
}

function TextMessagesCard() {
  const sample = useSampleValues()
  const [overview, setOverview] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    supabase.rpc('sms_overview').maybeSingle().then(({ data, error }) => {
      if (active) setOverview(error ? null : data)
    })
    return () => { active = false }
  }, [version])

  if (overview === undefined) return null
  if (overview === null) {
    return (
      <section aria-labelledby="sms-heading" className="rounded-2xl border border-ink-200 bg-surface p-5">
        <h2 id="sms-heading" className="text-lg font-semibold text-ink-900">Text messages</h2>
        <p className="mt-1 text-[15px] text-ink-600">Text messages are not set up yet. Ask the app administrator to turn them on.</p>
      </section>
    )
  }

  const preview = renderSms(overview.template, sample)
  const cost = smsCost(preview)
  const used = overview.used_this_month
  const limit = overview.monthly_limit

  async function toggle() {
    setBusy(true)
    setError('')
    const { error } = await supabase.rpc('save_sms_settings', { p_enabled: !overview.enabled, p_template: overview.template })
    setBusy(false)
    if (error) setError(saveError(error))
    else setVersion(value => value + 1)
  }

  return (
    <section aria-labelledby="sms-heading" className="rounded-2xl border border-ink-200 bg-surface">
      <div className="px-5 pt-4">
        <h2 id="sms-heading" className="text-lg font-semibold text-ink-900">Text messages</h2>
        <p className="text-sm text-ink-600">Customers get a text when their laundry is marked ready.</p>
      </div>

      <div className="space-y-4 p-5">
        <button
          type="button"
          role="switch"
          aria-checked={overview.enabled}
          onClick={toggle}
          disabled={busy}
          className="flex w-full items-center justify-between gap-4 text-left disabled:opacity-60"
        >
          <span className="text-[15px] font-medium text-ink-900">Text customers when their laundry is ready</span>
          <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${overview.enabled ? 'bg-bluing-600' : 'bg-ink-300'}`} aria-hidden="true">
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${overview.enabled ? 'translate-x-[1.375rem]' : 'translate-x-0.5'}`} />
          </span>
        </button>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

        <div className={overview.enabled ? '' : 'opacity-60'}>
          <p className="mb-1.5 text-sm font-medium text-ink-800">What customers receive</p>
          <p className="rounded-2xl rounded-bl-md bg-ink-100 px-4 py-3 text-[15px] leading-snug text-ink-900">{preview}</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-500">{cost.length} characters, {cost.parts} {cost.parts === 1 ? 'text' : 'texts'} per customer</p>
            <button type="button" onClick={() => setEditing(true)} className={button('secondary')}>Edit message</button>
          </div>
        </div>

        <div>
          <p className="text-sm text-ink-700">
            This month: <b className="figure">{used}</b> of <span className="figure">{limit}</span> texts used
          </p>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            <div className={`h-full rounded-full ${used >= limit ? 'bg-red-600' : 'bg-bluing-600'}`} style={{ width: `${Math.min(100, limit ? (used / limit) * 100 : 100)}%` }} />
          </div>
          {used >= limit && <p className="mt-1.5 text-sm text-red-700">The limit is reached, so no more texts go out this month. Ask the app administrator to raise it.</p>}
        </div>
      </div>

      {editing && (
        <MessageEditor
          overview={overview}
          sample={sample}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); setVersion(value => value + 1) }}
        />
      )}
    </section>
  )
}

function MessageEditor({ overview, sample, onClose, onSaved }) {
  const [template, setTemplate] = useState(overview.template)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const areaRef = useRef(null)
  const preview = renderSms(template, sample)
  const cost = smsCost(preview)

  function insert(token) {
    const area = areaRef.current
    const start = area?.selectionStart ?? template.length
    const end = area?.selectionEnd ?? template.length
    const next = template.slice(0, start) + token + template.slice(end)
    setTemplate(next)
    requestAnimationFrame(() => {
      area?.focus()
      area?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  async function save() {
    setError('')
    if (!template.includes('{claim}')) return setError('Keep the claim number in the message so customers know which order is ready.')
    setBusy(true)
    const { error } = await supabase.rpc('save_sms_settings', { p_enabled: overview.enabled, p_template: template })
    setBusy(false)
    if (error) setError(saveError(error))
    else onSaved()
  }

  return (
    <Sheet title="Edit text message" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <label className="block text-sm font-medium text-ink-800">
          Message
          <textarea
            ref={areaRef}
            aria-label="Message"
            value={template}
            onChange={e => setTemplate(e.target.value)}
            maxLength={320}
            rows={4}
            className="mt-1.5 block w-full resize-none rounded-[10px] border border-ink-200 bg-surface px-3.5 py-3 text-[15px] leading-snug text-ink-900 outline-none focus:border-bluing-500"
          />
        </label>

        <div>
          <p className="mb-1.5 text-sm text-ink-600">Tap to add details that change for each order:</p>
          <div className="flex flex-wrap gap-2">
            {PLACEHOLDERS.map(([token, label]) => (
              <button key={token} type="button" onClick={() => insert(token)} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-ink-200 bg-surface px-3 text-sm font-semibold text-ink-800 hover:border-ink-300">
                <Plus size={14} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-ink-800">Preview</p>
          <p className="rounded-2xl rounded-bl-md bg-ink-100 px-4 py-3 text-[15px] leading-snug text-ink-900">{preview || ' '}</p>
          <p className={`mt-1.5 text-sm ${cost.parts > 1 ? 'text-amber-800' : 'text-ink-500'}`}>
            {cost.length} of {cost.perText} characters, {cost.parts} {cost.parts === 1 ? 'text' : 'texts'} per customer
            {cost.parts > 1 && '. Each customer will cost more than one text.'}
          </p>
          {!cost.standard && (
            <p className="mt-1 text-sm text-amber-800">
              These characters make each text hold only 70 characters: {cost.unusual.join(' ')}. Plain letters and numbers keep it at 160.
            </p>
          )}
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="button" onClick={save} disabled={busy} className={`flex-1 ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Sheet>
  )
}
