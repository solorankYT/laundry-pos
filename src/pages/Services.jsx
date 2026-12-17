import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, GripVertical, Plus, X } from 'lucide-react'
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { supabase } from '../lib/supabase'
import { peso } from '../components/orders/orderData'
import { formatKg } from '../components/orders/pricing'
import { button } from '../components/orders/buttons'
import Sheet from '../components/settings/Sheet'
import { INPUT, saveError } from '../components/settings/forms'
import Skeleton from '../components/ui/Skeleton'
import EmptyState from '../components/ui/EmptyState'

function priceLabel(item, kind) {
  if (kind === 'addon' || item.pricing !== 'per_kg') return `${peso(item.price)}${kind === 'service' ? ' per load' : ''}`
  return `${peso(item.price)} per kg${item.minimum_kg ? `, min ${formatKg(item.minimum_kg)}` : ''}`
}

export default function Services() {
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
        <h1 className="text-title text-uling">Services</h1>
        <p className="mt-1 text-base text-muted">
          Prices, add-ons and discounts. Price changes apply to new orders only.
        </p>
      </header>

      {loadError && (
        <p role="alert" className="rounded-control bg-danger-bg p-4 text-base text-danger">
          {loadError}{' '}
          <button type="button" className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4" onClick={reload}>Try again</button>
        </p>
      )}

      {!data && !loadError && <div role="status" aria-label="Loading prices" className="space-y-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>}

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
    <section aria-labelledby={`${kind}-heading`} className="rounded-card border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2">
        <h2 id={`${kind}-heading`} className="text-section text-uling">{title}</h2>
        <button type="button" onClick={onAdd} className={button('secondary')}>
          <Plus size={20} aria-hidden="true" />
          {addLabel}
        </button>
      </div>

      {list.length > 1 && (
        <p className="flex items-center gap-1.5 px-5 pb-1 text-sm text-muted">
          <GripVertical size={20} aria-hidden="true" className="shrink-0" />
          <span>Drag to set the order cashiers see on new orders.</span>
          <span role="status" className="ml-auto font-semibold text-success">{saved ? 'Saved' : ''}</span>
        </p>
      )}
      {error && <p role="alert" className="mx-5 mb-2 rounded-control bg-danger-bg p-2.5 text-sm text-danger">{error}</p>}

      {list.length === 0 ? (
        <EmptyState message={emptyText} />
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
      className={`relative flex min-h-14 items-center rounded-control bg-surface ${
        isDragging ? 'z-10 shadow-raised ring-1 ring-line' : ''
      }`}
    >
      {sortable && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          aria-label={`Drag to reorder ${item.name}`}
          {...attributes}
          {...listeners}
          className={`grid h-14 w-12 shrink-0 touch-none place-items-center rounded-control text-muted hover:bg-puti hover:text-uling ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <GripVertical size={20} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={onEdit}
        className={`flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-control pr-3 text-left hover:bg-puti ${sortable ? 'pl-1' : 'pl-3'}`}
      >
        <ItemText item={item} kind={kind} />
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
      </button>
    </li>
  )
}

function ItemText({ item, kind }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
      <span className={`truncate text-sm font-medium ${item.is_active ? 'text-uling' : 'text-muted'}`}>{item.name}</span>
      <span className="text-sm text-muted">
        {item.is_active
          ? <span className="num">{priceLabel(item, kind)}</span>
          : <span className="rounded-full bg-puti px-2 py-0.5 text-xs font-semibold text-muted">Hidden</span>}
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
    ['Who can give them', settings?.discounts_managers_only ? 'Owners only' : 'Everyone'],
  ]
  return (
    <section aria-labelledby="discounts-heading" className="rounded-card border border-line bg-surface">
      <div className="px-5 pt-4 pb-1">
        <h2 id="discounts-heading" className="text-section text-uling">Discounts</h2>
        <p className="text-sm text-muted">What cashiers see under “Adjust price”. Free and Other amount are always there.</p>
      </div>
      <button type="button" onClick={onEdit} className="block w-full px-2 pb-2 text-left">
        <dl className="divide-y divide-line">
          {rows.map(([label, value]) => (
            <div key={label} className="flex min-h-14 items-center gap-3 rounded-control px-3 hover:bg-puti">
              <dt className="w-36 shrink-0 text-sm font-medium text-uling">{label}</dt>
              <dd className="min-w-0 flex-1 text-sm text-muted">{value}</dd>
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
            </div>
          ))}
        </dl>
        <span className="sr-only">Edit discounts</span>
      </button>
    </section>
  )
}

/* ── Editors ───────────────────────────────────────── */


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
        <label className="block text-sm font-medium text-uling">
          Name
          <input aria-label="Name" value={name} onChange={e => setName(e.target.value)} maxLength={120} autoComplete="off" className={INPUT} />
        </label>

        {isService && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-uling">Charged</legend>
            <div className="grid grid-cols-2 gap-2">
              {[['fixed', 'Per load'], ['per_kg', 'Per kg']].map(([value, label]) => (
                <label
                  key={value}
                  className={`flex min-h-12 cursor-pointer items-center justify-center rounded-control border text-sm font-semibold
                    has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-tina-ink has-[:focus-visible]:outline-offset-2
                    ${pricing === value ? 'border-tina-ink bg-banlaw text-uling' : 'border-line bg-surface text-uling hover:bg-puti'}`}
                >
                  <input type="radio" name="pricing" value={value} checked={pricing === value} onChange={() => setPricing(value)} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className={isService && pricing === 'per_kg' ? 'grid grid-cols-2 gap-3' : ''}>
          <label className="block text-sm font-medium text-uling">
            Price{unit}
            <span className="mt-1.5 flex h-12 items-center rounded-control border border-line bg-surface focus-within:border-tina-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-tina-ink [&_input]:outline-none">
              <span className="pl-3.5 text-sm text-muted" aria-hidden="true">₱</span>
              <input aria-label={`Price${unit}`} inputMode="decimal" value={priceText} onChange={e => setPriceText(e.target.value)} placeholder="0" className="num h-full w-full bg-transparent px-2 text-base font-semibold text-uling outline-none" />
            </span>
          </label>
          {isService && pricing === 'per_kg' && (
            <label className="block text-sm font-medium text-uling">
              Minimum <span className="font-normal text-muted">(optional)</span>
              <span className="mt-1.5 flex h-12 items-center rounded-control border border-line bg-surface focus-within:border-tina-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-tina-ink [&_input]:outline-none">
                <input aria-label="Minimum weight in kg (optional)" inputMode="decimal" value={minimumText} onChange={e => setMinimumText(e.target.value)} placeholder="None" className="num h-full w-full bg-transparent pl-3.5 text-base font-semibold text-uling outline-none placeholder:font-normal" />
                <span className="pr-3.5 text-sm text-muted" aria-hidden="true">kg</span>
              </span>
            </label>
          )}
        </div>

        {priceChanged && (
          <p className="rounded-control bg-puti px-3 py-2 text-sm text-uling">
            New orders will cost <b className="num">{peso(price)}{unit}</b> instead of <span className="num">{peso(item.price)}</span>. Orders already taken keep their price.
          </p>
        )}

        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm text-uling">
          <input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} className="h-5 w-5 accent-tina-ink" />
          Hide from new orders
        </label>

        {error && <p role="alert" className="rounded-control bg-danger-bg p-2.5 text-sm text-danger">{error}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="submit" disabled={busy} className={`flex-1 ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>

      {item && (
        <div className="mt-6 border-t border-line pt-4">
          {!confirmingDelete ? (
            <button type="button" onClick={() => setConfirmingDelete(true)} className="min-h-12 text-sm font-semibold text-danger underline decoration-danger/40 underline-offset-4">
              Delete this {noun}
            </button>
          ) : (
            <div className="space-y-3 rounded-control border border-danger/40 bg-danger-bg p-4">
              <p className="text-sm text-danger">
                Deleting removes <b>{item.name}</b> from this list and from new orders. Past orders and reports keep it.
                {' '}If you might offer it again, tick <b>Hide from new orders</b> instead.
              </p>
              <label className="block text-sm font-medium text-danger">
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
                  className="min-h-12 flex-1 rounded-control border border-line bg-surface px-3 text-sm font-semibold text-danger hover:bg-danger-bg disabled:opacity-40"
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

  const chip = 'inline-flex min-h-12 items-center gap-1 rounded-full border border-line bg-surface pl-3.5 pr-1 text-sm font-semibold text-uling'
  const removeChip = 'grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-puti'

  return (
    <Sheet title="Discounts" onClose={onClose} busy={busy}>
      <div className="space-y-6">
        <section>
          <h3 className="text-sm font-semibold text-uling">Quick options</h3>
          <p className="mb-2 text-sm text-muted">Up to 4. Free and Other amount are always offered.</p>
          <div className="flex flex-wrap gap-2">
            {percents.map(percent => (
              <span key={percent} className={chip}>
                {percent}% off
                <button type="button" aria-label={`Remove ${percent}% off`} onClick={() => setPercents(percents.filter(p => p !== percent))} className={removeChip}>
                  <X size={20} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          {percents.length < 4 && (
            <div className="mt-2 flex gap-2">
              <label className="flex h-12 flex-1 items-center rounded-control border border-line bg-surface focus-within:border-tina-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-tina-ink [&_input]:outline-none">
                <span className="sr-only">New quick discount, in percent</span>
                <input inputMode="numeric" value={newPercent} onChange={e => setNewPercent(e.target.value)} onKeyDown={e => e.key === 'Enter' && addPercent()} placeholder="15" className="num h-full w-full bg-transparent pl-3.5 text-sm text-uling outline-none" />
                <span className="whitespace-nowrap pr-3.5 text-sm text-muted" aria-hidden="true">% off</span>
              </label>
              <button type="button" onClick={addPercent} className={button('secondary')}>Add</button>
            </div>
          )}
        </section>

        <section>
          <h3 className="text-sm font-semibold text-uling">Reasons</h3>
          <p className="mb-2 text-sm text-muted">Up to 10. Cashiers can also choose Other and type a reason.</p>
          <div className="flex flex-wrap gap-2">
            {reasons.map(reason => (
              <span key={reason} className={chip}>
                {reason}
                <button type="button" aria-label={`Remove ${reason}`} onClick={() => setReasons(reasons.filter(r => r !== reason))} className={removeChip}>
                  <X size={20} aria-hidden="true" />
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
          <legend className="mb-2 text-sm font-semibold text-uling">Who can give discounts and free orders</legend>
          <div className="space-y-1">
            {[[false, 'Everyone', 'Staff and owners'], [true, 'Owners only', 'Staff do not see “Adjust price”']].map(([value, label, hint]) => (
              <label key={label} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-1">
                <input type="radio" name="who" checked={managersOnly === value} onChange={() => setManagersOnly(value)} className="h-5 w-5 accent-tina-ink" />
                <span>
                  <span className="block text-sm font-medium text-uling">{label}</span>
                  <span className="block text-sm text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {error && <p role="alert" className="rounded-control bg-danger-bg p-2.5 text-sm text-danger">{error}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="button" onClick={save} disabled={busy} className={`flex-1 ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Sheet>
  )
}
