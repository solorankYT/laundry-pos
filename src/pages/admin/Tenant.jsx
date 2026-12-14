import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Pencil, Plus, RotateCcw, Trash2, UserPlus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useRpc } from '../../hooks/useRpc'
import { button } from '../../components/orders/buttons'
import Sheet from '../../components/settings/Sheet'
import { INPUT, saveError } from '../../components/settings/forms'
import { DeleteStaffAccount, RolePicker, TemporaryPassword } from '../../components/settings/StaffParts'
import { FormError, LoadError, RecordPaymentSheet, Section, Stat, StatusBadge, Switch } from '../../components/admin/AdminParts'
import { methodLabel, monthLabel, peso, planFeatures, shortDate, sinceLabel, trialLabel } from '../../lib/admin'
import { manageStaff, roleLabel } from '../../lib/staff'
import Skeleton from '../../components/ui/Skeleton'

const ROW = 'flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-puti'

// One tenant: billing, the services they get from the app, and their settings, branches and staff.
export default function Tenant() {
  const { shopId } = useParams()
  const { data: shop, error, reload } = useRpc('admin_tenant', { p_shop_id: shopId })
  const [sheet, setSheet] = useState(null) // { kind, item }
  const close = useCallback(() => setSheet(null), [])
  const open = (kind, item) => () => setSheet({ kind, item })

  if (error && !shop) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6 lg:p-8">
        <BackLink />
        <LoadError message={error} onRetry={reload} />
      </div>
    )
  }
  if (!shop) return <div role="status" aria-label="Loading shop" className="space-y-4 p-8"><Skeleton className="h-10 w-64" /><Skeleton className="h-40 rounded-card" /></div>

  const fee = Number(shop.monthly_fee)
  const paidThisMonth = shop.payments.some(payment => payment.period === shop.this_month)
  const status = !shop.active ? 'suspended' : paidThisMonth ? 'paid' : fee > 0 ? 'unpaid' : 'free'
  const owners = shop.staff.filter(person => person.role === 'manager' && person.active)
  const openBranches = shop.branches.filter(branch => branch.active)
  const activeStaff = shop.staff.filter(person => person.active)
  const branchName = (id) => shop.branches.find(branch => branch.id === id)?.name
  const smsOn = shop.sms.enabled && shop.sms.monthly_limit > 0

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <BackLink />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-title text-uling">{shop.name}</h1>
            <StatusBadge status={shop.active ? 'paid' : 'suspended'}>{shop.active ? 'Active' : 'Suspended'}</StatusBadge>
          </div>
          <p className="mt-1 text-sm text-muted">
            {owners.map(owner => owner.display_name).join(', ') || 'No active owner'}
            {shop.contact_phone ? ` · ${shop.contact_phone}` : ''} · customer since {shortDate(shop.created_at)}
          </p>
        </div>
        <button type="button" onClick={open('details')} className={button('secondary')}>
          <Pencil size={20} aria-hidden="true" />
          Edit shop
        </button>
      </header>
      {error && <LoadError message={error} onRetry={reload} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={monthLabel(shop.this_month)}
          value={status === 'paid' ? 'Paid' : status === 'unpaid' ? 'Not paid' : status === 'free' ? 'No fee' : 'Suspended'}
          detail={shop.unpaid_months > 0 ? `${shop.unpaid_months} month${shop.unpaid_months > 1 ? 's' : ''} unpaid · ${peso(shop.unpaid_months * fee)}` : 'Nothing owed'}
          tone={shop.unpaid_months > 0 ? 'bad' : status === 'paid' ? 'good' : undefined}
        />
        <Stat label="Monthly fee" value={fee > 0 ? peso(fee) : 'None'} detail={[
          shop.plan_name ? `${shop.plan_name} plan` : 'Custom price',
          trialLabel(shop.trial_ends_on),
          shop.premium ? 'Premium' : 'No Premium',
        ].filter(Boolean).join(' · ')} />
        <Stat label="Last used" value={sinceLabel(shop.usage.last_order_at)} detail="When they last took an order" />
        <Stat label="Texts this month" value={smsOn ? `${shop.sms.used_this_month} / ${shop.sms.monthly_limit}` : 'Off'} detail={smsOn ? 'Used / monthly limit' : 'Not sending texts'} />
      </div>

      <Section
        id="billing-heading"
        title="Subscription and payments"
        hint={fee > 0 ? `${peso(fee)} a month, billed from ${monthLabel(shop.billing_start)}.` : 'This shop pays nothing. Set a fee to start tracking payments.'}
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={open('subscription')} className={button('secondary')}>Change plan</button>
            <button type="button" onClick={open('payment')} className={button('primary')}>Record payment</button>
          </div>
        }
      >
        {shop.payments.length === 0 ? (
          <p className="border-t border-line px-5 py-4 text-sm text-muted">No payments recorded yet.</p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {shop.payments.map(payment => (
              <li key={payment.id} className="flex items-center gap-3 px-5 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-uling">{monthLabel(payment.period)}</span>
                  <span className="block truncate text-sm text-muted">
                    {methodLabel(payment.method)} on {shortDate(payment.paid_on)}{payment.note ? ` · ${payment.note}` : ''}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-uling">{peso(payment.amount)}</span>
                <button type="button" onClick={open('remove-payment', payment)} aria-label={`Remove payment for ${monthLabel(payment.period)}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-control text-muted hover:bg-danger-bg hover:text-danger">
                  <Trash2 size={20} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="services-heading" title="Services they get" hint="What this shop can use in the app, and what you can change for them.">
        <ul className="divide-y divide-line border-t border-line">
          <FeatureRow
            title="Point of sale"
            status={shop.active ? 'On' : 'Suspended'}
            on={shop.active}
            detail="Orders, payments and claim stubs"
            onEdit={open('details')}
            editLabel="Turn on or off"
          />
          <FeatureRow
            title="Branches"
            status={`${openBranches.length} open`}
            on
            detail={openBranches.map(branch => branch.name).join(', ') || 'No open branch'}
            href="#branches-heading"
            editLabel="Manage"
          />
          <FeatureRow
            title="Staff logins"
            status={`${activeStaff.length} active`}
            on
            detail={`${owners.length} owner${owners.length === 1 ? '' : 's'}, ${activeStaff.length - owners.length} staff`}
            href="#staff-heading"
            editLabel="Manage"
          />
          <FeatureRow
            title="Text messages (SMS)"
            status={smsOn ? 'On' : 'Off'}
            on={smsOn}
            detail={`${shop.sms.used_this_month} of ${shop.sms.monthly_limit} texts used this month · sender ${shop.sms.sender_name || 'default'}`}
            onEdit={open('sms')}
            editLabel="Change"
          />
          <FeatureRow
            title="Discounts"
            status={shop.discounts.owners_only ? 'Owners only' : 'All staff'}
            on
            detail={`${(shop.discounts.percents ?? []).map(p => `${p}%`).join(', ') || 'Custom amounts only'} · the owner changes these on their Services page`}
          />
          <FeatureRow
            title="Price list"
            status={`${shop.services.filter(s => s.active).length} services`}
            on
            detail={`${shop.addons.filter(a => a.active).length} add-ons · the owner changes these on their Services page`}
            href="#prices-heading"
            editLabel="View"
          />
        </ul>
      </Section>

      <Section
        id="branches-heading"
        title="Branches"
        action={<button type="button" onClick={open('branch')} className={button('secondary')}><Plus size={20} aria-hidden="true" />Add branch</button>}
      >
        <ul className="divide-y divide-line border-t border-line">
          {shop.branches.map(branch => (
            <li key={branch.id}>
              <button type="button" onClick={open('branch', branch)} className={ROW}>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-semibold ${branch.active ? 'text-uling' : 'text-muted'}`}>{branch.name}</span>
                  <span className="block text-sm text-muted">{branch.active ? `${branch.staff} staff assigned` : 'Closed'}</span>
                </span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="staff-heading"
        title="Staff"
        hint="Everyone who can sign in to this shop."
        action={<button type="button" onClick={open('add-staff')} className={button('secondary')}><UserPlus size={20} aria-hidden="true" />Add staff</button>}
      >
        <ul className="divide-y divide-line border-t border-line">
          {shop.staff.length === 0 && <li className="px-5 py-4 text-sm text-muted">No one can sign in yet.</li>}
          {shop.staff.map(person => (
            <li key={person.user_id}>
              <button type="button" onClick={open('staff', person)} className={ROW}>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm font-semibold ${person.active ? 'text-uling' : 'text-muted'}`}>{person.display_name}</span>
                  <span className="block truncate text-sm text-muted">{person.email}</span>
                  <span className="block text-xs text-muted">
                    {!person.active ? 'Turned off' : person.must_change_password ? 'Still using a temporary password' : person.last_sign_in_at ? `Last signed in ${shortDate(person.last_sign_in_at)}` : 'Never signed in'}
                  </span>
                </span>
                <span className="shrink-0 text-right text-sm">
                  <span className="block font-medium text-uling">{roleLabel(person.role)}</span>
                  <span className="block text-muted">{branchName(person.branch_id) || 'All branches'}</span>
                </span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="prices-heading" title="Price list" hint="Read only. The owner edits prices on their Services page.">
        <PriceList services={shop.services} addons={shop.addons} />
      </Section>

      {shop.notes && (
        <Section id="notes-heading" title="Your notes" action={<button type="button" onClick={open('details')} className={button('quiet')}>Edit</button>}>
          <p className="border-t border-line px-5 py-4 text-sm whitespace-pre-wrap text-uling">{shop.notes}</p>
        </Section>
      )}

      <Section
        id="reset-heading"
        title="Reset data"
        hint="Start the shop fresh while keeping it: choose what to clear, such as test orders. Prices, branches, staff, settings and billing stay."
        action={
          <button type="button" onClick={open('reset-shop')} className={button('secondary')}>
            <RotateCcw size={20} aria-hidden="true" />
            Reset data
          </button>
        }
      />

      <Section
        id="delete-heading"
        title="Delete this shop"
        hint="For a test shop or one made by mistake. Deletes its orders, payments, cash, customers, prices, branches and staff logins for good. To stop a real customer, suspend the shop instead."
        action={
          <button type="button" onClick={open('delete-shop')} className={button('danger')}>
            <Trash2 size={20} aria-hidden="true" />
            Delete shop
          </button>
        }
      />

      {sheet?.kind === 'details' && <EditDetails shop={shop} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'subscription' && <EditSubscription shop={shop} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'payment' && (
        <RecordPaymentSheet shopId={shop.id} shopName={shop.name} fee={fee} period={firstUnpaid(shop)} onClose={close} onSaved={reload} />
      )}
      {sheet?.kind === 'remove-payment' && <RemovePayment payment={sheet.item} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'sms' && <EditSms shop={shop} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'branch' && <EditBranch shopId={shop.id} branch={sheet.item} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'staff' && <EditStaff person={sheet.item} branches={shop.branches} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'add-staff' && <AddStaff shopId={shop.id} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'reset-shop' && <ResetShop shop={shop} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'delete-shop' && <DeleteShop shop={shop} onClose={close} />}
    </div>
  )
}

// The oldest unpaid month, so "Record payment" starts there.
function firstUnpaid(shop) {
  if (Number(shop.monthly_fee) <= 0) return shop.this_month
  const paid = new Set(shop.payments.map(payment => payment.period))
  const [year, month] = shop.billing_start.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, 1))
  const last = shop.this_month
  for (let i = 0; i < 120; i++) {
    const period = date.toISOString().slice(0, 10)
    if (period > last) break
    if (!paid.has(period)) return period
    date.setUTCMonth(date.getUTCMonth() + 1)
  }
  return shop.this_month
}

function BackLink() {
  return (
    <Link to="/tenants" className="inline-flex min-h-12 items-center gap-1.5 text-sm font-semibold text-muted hover:text-uling">
      <ArrowLeft size={20} aria-hidden="true" />
      All tenants
    </Link>
  )
}

function FeatureRow({ title, status, on, detail, onEdit, href, editLabel }) {
  const action = onEdit
    ? <button type="button" onClick={onEdit} className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-tina-ink hover:underline">{editLabel}</button>
    : href
      ? <a href={href} className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-tina-ink hover:underline">{editLabel}</a>
      : null
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${on ? 'bg-success' : 'bg-line'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-uling">
          {title} <span className="font-normal text-muted">· {status}</span>
        </span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
      {action}
    </li>
  )
}

function PriceList({ services, addons }) {
  if (services.length === 0 && addons.length === 0) {
    return <p className="border-t border-line px-5 py-4 text-sm text-muted">No prices yet. The owner adds them on their Services page.</p>
  }
  const rows = [
    ...services.map(item => ({ ...item, kind: 'Service' })),
    ...addons.map(item => ({ ...item, kind: 'Add-on', pricing: 'fixed' })),
  ]
  return (
    <ul className="divide-y divide-line border-t border-line">
      {rows.map(item => (
        <li key={`${item.kind}-${item.name}`} className="flex items-center gap-3 px-5 py-2.5 text-sm">
          <span className={`min-w-0 flex-1 truncate ${item.active ? 'text-uling' : 'text-muted line-through'}`}>
            {item.name} <span className="text-muted no-underline">· {item.kind}</span>
          </span>
          <span className="shrink-0 tabular-nums text-uling">
            {peso(item.price)}{item.pricing === 'per_kg' ? `/kg${item.minimum_kg ? `, min ${Number(item.minimum_kg)} kg` : ''}` : ''}
          </span>
        </li>
      ))}
    </ul>
  )
}

/* ── Sheets ─────────────────────────────────────────── */

function useSave(onSaved, onClose) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(name, args) {
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc(name, args)
    setBusy(false)
    if (failure) {
      setError(saveError(failure))
      return false
    }
    onSaved()
    onClose()
    return true
  }
  return { busy, error, setError, save }
}

function EditDetails({ shop, onClose, onSaved }) {
  const [name, setName] = useState(shop.name)
  const [active, setActive] = useState(shop.active)
  const [contactName, setContactName] = useState(shop.contact_name ?? '')
  const [contactPhone, setContactPhone] = useState(shop.contact_phone ?? '')
  const [notes, setNotes] = useState(shop.notes ?? '')
  const { busy, error, setError, save } = useSave(onSaved, onClose)

  function submit(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter the shop name.')
    save('admin_save_tenant', {
      p_shop_id: shop.id, p_name: name.trim(), p_active: active,
      p_contact_name: contactName, p_contact_phone: contactPhone, p_notes: notes,
    })
  }

  return (
    <Sheet title="Edit shop" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-uling">
          Shop name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={120} className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-muted">Shown in their app and on claim stubs.</span>
        </label>
        <Switch
          checked={active}
          onChange={setActive}
          title="Can use the app"
          hint={active ? 'Turn off to suspend the shop, for example when they stop paying. Nothing is deleted.' : 'Suspended: no one in this shop can see or change anything until you turn it back on.'}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-uling">
            Contact person
            <input value={contactName} onChange={e => setContactName(e.target.value)} maxLength={100} className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-uling">
            Contact number
            <input type="tel" value={contactPhone} onChange={e => setContactPhone(e.target.value)} maxLength={40} className={INPUT} />
          </label>
        </div>
        <label className="block text-sm font-medium text-uling">
          Notes for you
          <textarea value={notes} onChange={e => setNotes(e.target.value)} maxLength={2000} rows={3} placeholder="Pays every 15th by GCash" className={`${INPUT} h-auto py-2.5`} />
          <span className="mt-1 block text-xs font-normal text-muted">Only you see these. The shop never does.</span>
        </label>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}

function EditSubscription({ shop, onClose, onSaved }) {
  const { data: plans } = useRpc('admin_plans')
  const [planId, setPlanId] = useState(shop.plan_id ? String(shop.plan_id) : '')
  const [fee, setFee] = useState(String(Number(shop.monthly_fee)))
  const [start, setStart] = useState(shop.billing_start.slice(0, 7))
  const [applySms, setApplySms] = useState(true)
  const { busy, error, setError, save } = useSave(onSaved, onClose)
  const choices = (plans ?? []).filter(plan => plan.active || String(plan.id) === planId)
  const chosen = choices.find(plan => String(plan.id) === planId)
  const smsChanges = chosen && chosen.sms_monthly_limit !== shop.sms.monthly_limit

  function choosePlan(value) {
    setPlanId(value)
    const plan = choices.find(p => String(p.id) === value)
    if (plan) setFee(String(Number(plan.monthly_price)))
  }

  async function submit(event) {
    event.preventDefault()
    const value = Number(fee)
    if (fee === '' || !Number.isFinite(value) || value < 0) return setError('Enter the monthly fee, or 0 for none.')
    if (!/^\d{4}-\d{2}$/.test(start)) return setError('Choose the first month to bill.')
    if (smsChanges && applySms) {
      const { error: failure } = await supabase.rpc('admin_save_sms', {
        p_shop_id: shop.id, p_enabled: chosen.sms_monthly_limit > 0 && shop.sms.enabled,
        p_monthly_limit: chosen.sms_monthly_limit, p_sender_name: shop.sms.sender_name,
      })
      if (failure) return setError(saveError(failure))
    }
    save('admin_save_subscription', {
      p_shop_id: shop.id, p_plan_id: planId ? Number(planId) : null, p_monthly_fee: value, p_billing_start: `${start}-01`,
    })
  }

  return (
    <Sheet title="Plan and fee" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium text-uling">Plan</legend>
          {[{ id: '', name: 'Custom price', description: 'Set any fee for this shop.' }, ...choices].map(plan => (
            <label key={plan.id} className={`flex cursor-pointer items-start gap-3 rounded-control border p-3 ${planId === String(plan.id) ? 'border-tina-ink bg-tina-50' : 'border-line'}`}>
              <input type="radio" name="plan" checked={planId === String(plan.id)} onChange={() => choosePlan(String(plan.id))} className="mt-0.5 h-5 w-5 shrink-0 accent-tina-ink" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-uling">
                  {plan.name}{plan.monthly_price !== undefined && <span className="font-normal text-muted"> · {peso(plan.monthly_price)}/mo</span>}
                </span>
                {plan.monthly_price !== undefined && <span className="block text-sm text-muted">{planFeatures(plan)}</span>}
                {plan.description && <span className="block text-sm text-muted">{plan.description}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-uling">
            Monthly fee (₱)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={fee} onChange={e => setFee(e.target.value)} className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-uling">
            Bill from
            <input type="month" value={start} onChange={e => setStart(e.target.value)} className={INPUT} />
          </label>
        </div>
        <p className="text-xs text-muted">You can give this shop a different fee from the plan’s price. Months before “Bill from” never count as unpaid.</p>
        {chosen?.trial_days && (
          <p className="rounded-control bg-tina-50 p-2.5 text-sm text-uling">
            {String(shop.plan_id) === planId && shop.trial_ends_on
              ? `${trialLabel(shop.trial_ends_on)}. Saving keeps the same end date.`
              : `The free trial starts today and lasts ${chosen.trial_days} days.`}
          </p>
        )}
        {smsChanges && (
          <label className="flex items-start gap-3 text-sm text-uling">
            <input type="checkbox" checked={applySms} onChange={e => setApplySms(e.target.checked)} className="mt-0.5 h-5 w-5 accent-tina-ink" />
            Also change their text limit from {shop.sms.monthly_limit} to {chosen.sms_monthly_limit} texts a month
          </label>
        )}
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}

function RemovePayment({ payment, onClose, onSaved }) {
  const { busy, error, save } = useSave(onSaved, onClose)
  return (
    <Sheet title="Remove payment?" onClose={onClose} busy={busy}>
      <p className="text-sm text-uling">
        {monthLabel(payment.period)} · {peso(payment.amount)} by {methodLabel(payment.method)}. The month shows as not paid again.
      </p>
      <div className="mt-4 space-y-3">
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="button" onClick={() => save('admin_delete_payment', { p_payment_id: payment.id })} disabled={busy} className={`flex-1 ${button('danger')}`}>
            {busy ? 'Removing…' : 'Remove'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

function EditSms({ shop, onClose, onSaved }) {
  const [enabled, setEnabled] = useState(shop.sms.enabled)
  const [limit, setLimit] = useState(String(shop.sms.monthly_limit))
  const [sender, setSender] = useState(shop.sms.sender_name ?? '')
  const { busy, error, setError, save } = useSave(onSaved, onClose)

  function submit(event) {
    event.preventDefault()
    const value = Number(limit)
    if (!Number.isInteger(value) || value < 0 || value > 100000) return setError('Enter a monthly text limit from 0 to 100,000.')
    save('admin_save_sms', { p_shop_id: shop.id, p_enabled: enabled, p_monthly_limit: value, p_sender_name: sender })
  }

  return (
    <Sheet title="Text messages" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Switch
          checked={enabled}
          onChange={setEnabled}
          title="Send texts"
          hint="Texts customers when their laundry is ready. The owner can also turn this on or off and edit the message on their SMS page."
        />
        <label className="block text-sm font-medium text-uling">
          Texts per month
          <input type="number" inputMode="numeric" min="0" max="100000" step="1" value={limit} onChange={e => setLimit(e.target.value)} className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-muted">{shop.sms.used_this_month} used this month. 0 stops all texts. Long messages count as more than one.</span>
        </label>
        <label className="block text-sm font-medium text-uling">
          Sender name <span className="font-normal text-muted">(optional)</span>
          <input value={sender} onChange={e => setSender(e.target.value.toUpperCase())} maxLength={11} placeholder="SUNSHINE" className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-muted">Only a name your SMS provider has approved. Leave empty for the default sender.</span>
        </label>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}

function EditBranch({ shopId, branch, onClose, onSaved }) {
  const [name, setName] = useState(branch?.name ?? '')
  const [active, setActive] = useState(branch?.active ?? true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { busy, error, setError, save } = useSave(onSaved, onClose)

  function submit(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter the branch name.')
    save('admin_save_branch', { p_shop_id: shopId, p_branch_id: branch?.id ?? null, p_name: name.trim(), p_active: active })
  }

  return (
    <Sheet title={branch ? 'Edit branch' : 'Add branch'} onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-uling">
          Branch name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={120} placeholder="Sta. Mesa" className={INPUT} />
        </label>
        {branch && (
          <Switch
            checked={active}
            onChange={setActive}
            title="Open"
            hint={active ? 'Close a branch that shut down. Its past orders stay in reports.' : 'Closed: new orders cannot be saved to it.'}
          />
        )}
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : branch ? 'Save' : 'Add branch'}</button>
      </form>
      {branch && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-sm font-semibold text-uling">Added by mistake?</h3>
          {confirmDelete ? (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-danger">Delete the {branch.name} branch for good?</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy} className={`flex-1 ${button('secondary')}`}>Keep</button>
                <button type="button" onClick={() => save('admin_delete_branch', { p_branch_id: branch.id })} disabled={busy} className={`flex-1 ${button('danger')}`}>
                  {busy ? 'Deleting…' : 'Delete branch'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">Delete a branch with no orders, cash or staff. One that was used stays in reports: close it instead.</p>
              <button type="button" onClick={() => setConfirmDelete(true)} className={`mt-3 w-full ${button('danger')}`}>
                <Trash2 size={20} aria-hidden="true" />
                Delete branch
              </button>
            </>
          )}
        </div>
      )}
    </Sheet>
  )
}

function BranchPicker({ value, onChange, branches }) {
  return (
    <label className="block text-sm font-medium text-uling">
      Branch
      <select value={value} onChange={e => onChange(e.target.value)} className={INPUT}>
        <option value="">All branches</option>
        {branches.filter(branch => branch.active || branch.id === value).map(branch => (
          <option key={branch.id} value={branch.id} disabled={!branch.active}>{branch.name}{branch.active ? '' : ' (closed)'}</option>
        ))}
      </select>
      <span className="mt-1 block text-xs font-normal text-muted">Staff with one branch only see that branch’s orders.</span>
    </label>
  )
}

function EditStaff({ person, branches, onClose, onSaved }) {
  const [name, setName] = useState(person.display_name)
  const [role, setRole] = useState(person.role)
  const [active, setActive] = useState(person.active)
  const [branchId, setBranchId] = useState(person.branch_id ?? '')
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [result, setResult] = useState(null)
  const { busy, error, setError, save } = useSave(onSaved, onClose)

  function submit(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter their name.')
    save('admin_save_staff', {
      p_user_id: person.user_id, p_display_name: name.trim(), p_role: role, p_active: active, p_branch_id: branchId || null,
    })
  }

  async function reset() {
    setResetting(true)
    setError('')
    const { data, error: failure } = await manageStaff({ action: 'tenant-reset', userId: person.user_id })
    setResetting(false)
    setConfirmReset(false)
    if (failure) return setError(failure)
    setResult(data)
    onSaved()
  }

  if (result) {
    return (
      <Sheet title="New temporary password" onClose={onClose}>
        <TemporaryPassword name={person.display_name} result={result} onDone={onClose} />
      </Sheet>
    )
  }

  return (
    <Sheet title={person.display_name} onClose={onClose} busy={busy || resetting}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="break-all text-sm text-muted">{person.email}</p>
        <label className="block text-sm font-medium text-uling">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} className={INPUT} />
        </label>
        <RolePicker value={role} onChange={setRole} />
        <BranchPicker value={branchId} onChange={setBranchId} branches={branches} />
        <Switch
          checked={active}
          onChange={setActive}
          title="Can sign in"
          hint={active ? 'Turn off when someone leaves. Their name stays on past orders.' : 'Turned off: they cannot see or change anything.'}
        />
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy || resetting} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>

      {person.active && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-sm font-semibold text-uling">Forgot their password?</h3>
          {confirmReset ? (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-uling">Their current password stops working right away. Continue?</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmReset(false)} disabled={resetting} className={`flex-1 ${button('secondary')}`}>Cancel</button>
                <button type="button" onClick={reset} disabled={resetting} className={`flex-1 ${button('primary')}`}>{resetting ? 'Resetting…' : 'Yes, reset'}</button>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">Give them a new temporary password. They choose their own at next sign-in.</p>
              <button type="button" onClick={() => setConfirmReset(true)} className={`mt-3 w-full ${button('secondary')}`}>Give a new temporary password</button>
            </>
          )}
        </div>
      )}
      <DeleteStaffAccount person={person} action="tenant-delete-staff" onDeleted={() => { onSaved(); onClose() }} />
    </Sheet>
  )
}

function AddStaff({ shopId, onClose, onSaved }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('employee')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter their name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.')
    setBusy(true)
    setError('')
    const { data, error: failure } = await manageStaff({ action: 'tenant-add-staff', shopId, name: name.trim(), email: email.trim(), role })
    setBusy(false)
    if (failure) return setError(failure)
    setResult(data)
    onSaved()
  }

  if (result) {
    return (
      <Sheet title="Staff added" onClose={onClose}>
        <TemporaryPassword name={name.trim()} result={result} onDone={onClose} />
      </Sheet>
    )
  }

  return (
    <Sheet title="Add staff" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-uling">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoComplete="off" placeholder="Ate Joy" className={INPUT} />
        </label>
        <label className="block text-sm font-medium text-uling">
          Email
          <input type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="joy@gmail.com" className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-muted">They sign in with this. Nothing is sent to it.</span>
        </label>
        <RolePicker value={role} onChange={setRole} />
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Adding…' : 'Add and get a temporary password'}</button>
      </form>
    </Sheet>
  )
}

// Deletes the whole shop and its staff logins. The shop's name must be typed to confirm.
const RESET_PARTS = [
  { value: 'orders', title: 'Orders and payments', hint: 'Every order with its payments, history and texts. Sales reports start from zero.' },
  { value: 'numbers', title: 'Claim numbers', hint: 'The next order is L-1 again. Needs the orders reset too.' },
  { value: 'customers', title: 'Customers', hint: 'Saved customers and their notes. Orders that stay keep the name and phone.' },
  { value: 'cash', title: 'Cash drawer', hint: 'All shifts, counts and cash taken out. The next payment opens a new shift.' },
  { value: 'expenses', title: 'Expenses', hint: 'Every expense recorded.' },
]

const RESET_COUNTS = { orders: 'orders', customers: 'customers', cash_shifts: 'cash shifts', expenses: 'expenses' }

// Clears the parts of a shop's data the admin picks, after typing the shop's name.
function ResetShop({ shop, onClose, onSaved }) {
  const [parts, setParts] = useState(['orders', 'numbers'])
  const [confirmName, setConfirmName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)
  const matches = confirmName.trim() === shop.name.trim()
  const numbersBlocked = !parts.includes('orders') && shop.usage.orders_total > 0

  function toggle(value, on) {
    setError('')
    setParts(current => {
      let next = on ? [...current, value] : current.filter(part => part !== value)
      // Claim numbers only start again when the orders go too.
      if (value === 'orders' && !on && shop.usage.orders_total > 0) next = next.filter(part => part !== 'numbers')
      return next
    })
  }

  async function submit(event) {
    event.preventDefault()
    if (parts.length === 0) return setError('Choose what to reset.')
    if (!matches) return setError('Type the shop name exactly as shown.')
    setBusy(true)
    setError('')
    const { data, error: failure } = await supabase.rpc('admin_reset_tenant', {
      p_shop_id: shop.id, p_parts: parts, p_confirm_name: confirmName.trim(),
    })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    setDone({ counts: data ?? {}, numbers: parts.includes('numbers') })
    onSaved()
  }

  if (done) {
    const removed = Object.entries(RESET_COUNTS)
      .filter(([key]) => key in done.counts)
      .map(([key, label]) => `${done.counts[key]} ${label}`)
    return (
      <Sheet title="Data reset" onClose={onClose}>
        <p role="status" className="text-sm text-uling">
          {removed.length ? `Removed ${removed.join(', ')}.` : 'Done.'}
          {done.numbers ? ' The next order is L-1.' : ''}
        </p>
        <button type="button" onClick={onClose} className={`mt-4 w-full ${button('primary')}`}>Done</button>
      </Sheet>
    )
  }

  return (
    <Sheet title="Reset data?" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium text-uling">What to clear from {shop.name}</legend>
          {RESET_PARTS.map(part => {
            const disabled = part.value === 'numbers' && numbersBlocked
            const checked = parts.includes(part.value) && !disabled
            return (
              <label key={part.value} className={`flex items-start gap-3 rounded-control border p-3 ${checked ? 'border-danger bg-danger-bg' : 'border-line'} ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={e => toggle(part.value, e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-danger"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-uling">
                    {part.title}
                    {part.value === 'orders' && <span className="font-normal text-muted"> · {shop.usage.orders_total} orders</span>}
                  </span>
                  <span className="block text-sm text-muted">{part.hint}</span>
                </span>
              </label>
            )
          })}
        </fieldset>
        <p className="text-sm text-uling">This cannot be undone.</p>
        <label className="block text-sm font-medium text-uling">
          Type <span className="font-semibold">{shop.name}</span> to confirm
          <input value={confirmName} onChange={e => setConfirmName(e.target.value)} autoComplete="off" spellCheck={false} className={INPUT} />
        </label>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="submit" disabled={busy || !matches || parts.length === 0} className={`flex-1 ${button('danger')}`}>
            {busy ? 'Resetting…' : 'Reset'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

function DeleteShop({ shop, onClose }) {
  const navigate = useNavigate()
  const [confirmName, setConfirmName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const matches = confirmName.trim() === shop.name.trim()

  async function submit(event) {
    event.preventDefault()
    if (!matches) return setError('Type the shop name exactly as shown.')
    setBusy(true)
    setError('')
    const { data, error: failure } = await manageStaff({ action: 'tenant-delete', shopId: shop.id, confirmName: confirmName.trim() })
    setBusy(false)
    if (failure) return setError(failure)
    navigate('/tenants', { replace: true, state: { deletedShop: shop.name, loginsLeft: data?.loginsLeft ?? 0 } })
  }

  return (
    <Sheet title="Delete shop?" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-uling">
          This deletes <b>{shop.name}</b> for good: {shop.usage.orders_total} orders with their payments, the cash drawer,
          customers, prices, {shop.branches.length} branch{shop.branches.length === 1 ? '' : 'es'}, billing and {shop.staff.length} staff
          login{shop.staff.length === 1 ? '' : 's'}. It cannot be undone.
        </p>
        <label className="block text-sm font-medium text-uling">
          Type <span className="font-semibold">{shop.name}</span> to confirm
          <input value={confirmName} onChange={e => setConfirmName(e.target.value)} autoComplete="off" spellCheck={false} className={INPUT} />
        </label>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="submit" disabled={busy || !matches} className={`flex-1 ${button('danger')}`}>
            {busy ? 'Deleting…' : 'Delete shop'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
