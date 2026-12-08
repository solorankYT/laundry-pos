import { useCallback, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight, Plus, Search } from 'lucide-react'
import { useRpc } from '../../hooks/useRpc'
import { button } from '../../components/orders/buttons'
import Sheet from '../../components/settings/Sheet'
import { INPUT } from '../../components/settings/forms'
import { TemporaryPassword } from '../../components/settings/StaffParts'
import { FormError, LoadError, RecordPaymentSheet, Stat, StatusBadge } from '../../components/admin/AdminParts'
import { billingStatus, monthLabel, peso, sinceLabel, thisMonth, trialLabel } from '../../lib/admin'
import { manageStaff } from '../../lib/staff'
import Skeleton from '../../components/ui/Skeleton'

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unpaid', label: 'Not paid' },
  { key: 'paid', label: 'Paid' },
  { key: 'free', label: 'No fee' },
  { key: 'suspended', label: 'Suspended' },
]

// The app admin's home: every shop, what it pays, and whether this month is paid.
export default function Tenants() {
  const { data: tenants, error, reload } = useRpc('admin_tenants')
  const deleted = useLocation().state // { deletedShop, loginsLeft } after deleting a shop
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [paying, setPaying] = useState(null)
  const [adding, setAdding] = useState(false)
  const closePaying = useCallback(() => setPaying(null), [])
  const closeAdding = useCallback(() => setAdding(false), [])

  const summary = useMemo(() => summarize(tenants ?? []), [tenants])
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase()
    return (tenants ?? []).filter(tenant =>
      (filter === 'all' || billingStatus(tenant) === filter) &&
      (!words || [tenant.name, tenant.owners, tenant.owner_emails, tenant.contact_name, tenant.contact_phone]
        .some(value => value?.toLowerCase().includes(words))))
  }, [tenants, filter, query])

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-title text-uling">Tenants</h1>
          <p className="mt-1 text-base text-muted">Every shop using the app, and who has paid for {monthLabel(thisMonth())}.</p>
        </div>
        <button type="button" onClick={() => setAdding(true)} className={button('primary')}>
          <Plus size={20} aria-hidden="true" />
          Add tenant
        </button>
      </header>

      {deleted?.deletedShop && (
        <p role="status" className="rounded-control bg-success-bg px-4 py-3 text-sm text-success">
          {deleted.deletedShop} was deleted.
          {deleted.loginsLeft > 0 && ` ${deleted.loginsLeft} staff login${deleted.loginsLeft === 1 ? '' : 's'} could not be removed; they belong to no shop and can see nothing.`}
        </p>
      )}
      {error && <LoadError message={error} onRetry={reload} />}
      {tenants === undefined && !error && <div role="status" aria-label="Loading tenants" className="space-y-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>}

      {tenants && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Active shops" value={summary.active} detail={summary.suspended ? `${summary.suspended} suspended` : 'None suspended'} />
            <Stat label="Expected this month" value={peso(summary.expected)} detail={`${summary.paying} shop${summary.paying === 1 ? '' : 's'} with a fee`} />
            <Stat label="Collected this month" value={peso(summary.collected)} detail={`${summary.paidCount} of ${summary.paying} paid`} tone={summary.paying && summary.paidCount === summary.paying ? 'good' : undefined} />
            <Stat
              label="Not paid yet"
              value={peso(summary.outstanding)}
              detail={summary.unpaidCount ? `${summary.unpaidCount} shop${summary.unpaidCount === 1 ? '' : 's'} this month${summary.owedOlder ? ` · ${peso(summary.owedOlder)} from earlier months` : ''}` : 'Everyone has paid'}
              tone={summary.unpaidCount ? 'bad' : 'good'}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div role="tablist" aria-label="Show" className="flex flex-wrap gap-1 rounded-control bg-puti p-1">
              {FILTERS.map(option => {
                const count = option.key === 'all' ? tenants.length : tenants.filter(t => billingStatus(t) === option.key).length
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="tab"
                    aria-selected={filter === option.key}
                    onClick={() => setFilter(option.key)}
                    className={`min-h-12 rounded-control px-3 text-sm font-semibold ${filter === option.key ? 'bg-surface text-tina-ink ring-1 ring-line' : 'text-muted hover:text-uling'}`}
                  >
                    {option.label} <span className="font-normal text-muted">{count}</span>
                  </button>
                )
              })}
            </div>
            <label className="relative min-w-[14rem] flex-1">
              <span className="sr-only">Search shops</span>
              <Search size={20} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search shop, owner or phone"
                className="h-12 w-full rounded-control border border-line bg-surface pr-3 pl-9 text-sm text-uling outline-none placeholder:text-muted focus:border-tina-ink"
              />
            </label>
          </div>

          {shown.length === 0 ? (
            <p className="rounded-card border border-dashed border-line p-8 text-center text-muted">
              {tenants.length === 0 ? 'No shops yet. Add your first tenant.' : 'No shops match.'}
            </p>
          ) : (
            <TenantList tenants={shown} onPay={setPaying} />
          )}
        </>
      )}

      {paying && (
        <RecordPaymentSheet
          shopId={paying.shop_id}
          shopName={paying.name}
          fee={paying.monthly_fee}
          onClose={closePaying}
          onSaved={reload}
        />
      )}
      {adding && <AddTenant onClose={closeAdding} onAdded={reload} />}
    </div>
  )
}

function summarize(tenants) {
  const result = { active: 0, suspended: 0, expected: 0, paying: 0, collected: 0, paidCount: 0, outstanding: 0, unpaidCount: 0, owedOlder: 0 }
  for (const tenant of tenants) {
    const fee = Number(tenant.monthly_fee) || 0
    if (!tenant.active) {
      result.suspended++
    } else {
      result.active++
    }
    if (tenant.paid_this_month) {
      result.collected += Number(tenant.paid_amount) || 0
      if (tenant.active && fee > 0) result.paidCount++
    }
    if (tenant.active && fee > 0) {
      result.paying++
      result.expected += fee
      if (!tenant.paid_this_month) {
        result.unpaidCount++
        result.outstanding += fee
      }
    }
    // Earlier months still unpaid (this month is counted above).
    const older = (tenant.unpaid_months || 0) - (tenant.paid_this_month || fee <= 0 ? 0 : 1)
    if (older > 0) result.owedOlder += older * fee
  }
  return result
}

function PaymentCell({ tenant, onPay }) {
  const status = billingStatus(tenant)
  const older = (tenant.unpaid_months || 0) - (status === 'unpaid' ? 1 : 0)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge status={status} />
      {status === 'unpaid' && (
        <button type="button" onClick={() => onPay(tenant)} className="inline-flex min-h-12 items-center text-sm font-semibold text-tina-ink hover:underline">
          Mark paid
        </button>
      )}
      {older > 0 && <span className="text-xs font-medium text-danger">+{older} earlier month{older > 1 ? 's' : ''} unpaid</span>}
    </div>
  )
}

function textsLabel(tenant) {
  if (!tenant.sms_enabled || tenant.sms_limit === 0) return 'Texts off'
  return `${tenant.sms_used} / ${tenant.sms_limit} texts`
}

function TenantList({ tenants, onPay }) {
  const navigate = useNavigate()
  return (
    <>
      {/* Wide screens: a table */}
      <div className="hidden overflow-hidden rounded-card border border-line bg-surface lg:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-puti text-xs font-semibold text-muted">
            <tr>
              <th scope="col" className="px-4 py-2.5">Shop</th>
              <th scope="col" className="px-4 py-2.5">Plan</th>
              <th scope="col" className="px-4 py-2.5">{monthLabel(thisMonth())}</th>
              <th scope="col" className="px-4 py-2.5 text-right">Orders this month</th>
              <th scope="col" className="px-4 py-2.5">Setup</th>
              <th scope="col" className="px-4 py-2.5"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {tenants.map(tenant => (
              <tr
                key={tenant.shop_id}
                onClick={event => { if (!event.target.closest('button,a')) navigate(`/tenants/${tenant.shop_id}`) }}
                className="cursor-pointer align-top hover:bg-puti"
              >
                <td className="px-4 py-3">
                  <Link to={`/tenants/${tenant.shop_id}`} className="inline-flex min-h-12 items-center font-semibold text-uling hover:underline">{tenant.name}</Link>
                  <p className="truncate text-muted">{tenant.owners || 'No owner'}{tenant.contact_phone ? ` · ${tenant.contact_phone}` : ''}</p>
                  <p className="text-xs text-muted">Last order: {sinceLabel(tenant.last_order_at)}</p>
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium text-uling">{tenant.plan_name || 'Custom'}</p>
                  {tenant.trial_ends_on && <p className="text-muted">{trialLabel(tenant.trial_ends_on)}</p>}
                  <p className="text-muted tabular-nums">{Number(tenant.monthly_fee) > 0 ? `${peso(tenant.monthly_fee)}/mo` : 'No fee'}</p>
                </td>
                <td className="px-4 py-3"><PaymentCell tenant={tenant} onPay={onPay} /></td>
                <td className="px-4 py-3 text-right tabular-nums">
                  <p className="font-medium text-uling">{tenant.orders_this_month}</p>
                  <p className="text-muted">{peso(tenant.sales_this_month)}</p>
                </td>
                <td className="px-4 py-3 text-muted">
                  <p>{tenant.branches} branch{tenant.branches === 1 ? '' : 'es'} · {tenant.active_staff} staff</p>
                  <p>{textsLabel(tenant)}</p>
                </td>
                <td className="px-2 py-3 text-muted"><ChevronRight size={18} aria-hidden="true" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones and tablets: cards */}
      <ul className="space-y-3 lg:hidden">
        {tenants.map(tenant => (
          <li key={tenant.shop_id} className="rounded-card border border-line bg-surface">
            <Link to={`/tenants/${tenant.shop_id}`} className="flex items-start gap-3 px-4 pt-3.5 pb-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-uling">{tenant.name}</span>
                <span className="block truncate text-sm text-muted">{tenant.owners || 'No owner'}</span>
              </span>
              <span className="shrink-0 text-right text-sm">
                <span className="block font-medium text-uling">{tenant.plan_name || 'Custom'}</span>
                {tenant.trial_ends_on && <span className="block text-muted">{trialLabel(tenant.trial_ends_on)}</span>}
                <span className="block text-muted tabular-nums">{Number(tenant.monthly_fee) > 0 ? `${peso(tenant.monthly_fee)}/mo` : 'No fee'}</span>
              </span>
              <ChevronRight size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
            </Link>
            <div className="space-y-2 px-4 pb-3.5">
              <PaymentCell tenant={tenant} onPay={onPay} />
              <p className="text-xs text-muted">
                {tenant.orders_this_month} orders this month · {tenant.branches} branch{tenant.branches === 1 ? '' : 'es'} · {tenant.active_staff} staff · {textsLabel(tenant)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

// Creates a shop, its first branch and the owner's login, then shows the owner's temporary password.
function AddTenant({ onClose, onAdded }) {
  const navigate = useNavigate()
  const { data: plans } = useRpc('admin_plans')
  const activePlans = (plans ?? []).filter(plan => plan.active)
  const [form, setForm] = useState({ shopName: '', branchName: 'Main branch', ownerName: '', email: '', planId: '', monthlyFee: '0' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const set = (field) => (event) => setForm(previous => ({ ...previous, [field]: event.target.value }))

  function choosePlan(event) {
    const planId = event.target.value
    const plan = activePlans.find(p => String(p.id) === planId)
    setForm(previous => ({ ...previous, planId, monthlyFee: plan ? String(Number(plan.monthly_price)) : previous.monthlyFee }))
  }

  async function submit(event) {
    event.preventDefault()
    if (!form.shopName.trim()) return setError('Enter the shop name.')
    if (!form.branchName.trim()) return setError('Enter the first branch’s name.')
    if (!form.ownerName.trim()) return setError('Enter the owner’s name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setError('Enter a valid email address for the owner.')
    const fee = Number(form.monthlyFee)
    if (form.monthlyFee === '' || !Number.isFinite(fee) || fee < 0) return setError('Enter the monthly fee, or 0 for none.')
    setBusy(true)
    setError('')
    const { data, error: failure } = await manageStaff({
      action: 'tenant-create',
      shopName: form.shopName.trim(),
      branchName: form.branchName.trim(),
      ownerName: form.ownerName.trim(),
      email: form.email.trim(),
      planId: form.planId ? Number(form.planId) : null,
      monthlyFee: fee,
    })
    setBusy(false)
    if (failure) return setError(failure)
    setResult(data)
    onAdded()
  }

  if (result) {
    return (
      <Sheet title={`${form.shopName.trim()} added`} onClose={onClose}>
        <TemporaryPassword
          name={form.ownerName.trim()}
          result={result}
          onDone={() => { onClose(); if (result.shopId) navigate(`/tenants/${result.shopId}`) }}
        />
      </Sheet>
    )
  }

  return (
    <Sheet title="Add tenant" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-uling">
          Shop name
          <input value={form.shopName} onChange={set('shopName')} maxLength={120} autoComplete="off" placeholder="Sunshine Laundry" className={INPUT} />
        </label>
        <label className="block text-sm font-medium text-uling">
          First branch
          <input value={form.branchName} onChange={set('branchName')} maxLength={120} autoComplete="off" placeholder="Sampaloc" className={INPUT} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-uling">
            Owner’s name
            <input value={form.ownerName} onChange={set('ownerName')} maxLength={100} autoComplete="off" placeholder="Aling Nena" className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-uling">
            Owner’s email
            <input type="email" inputMode="email" value={form.email} onChange={set('email')} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="nena@gmail.com" className={INPUT} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-uling">
            Plan
            <select value={form.planId} onChange={choosePlan} className={INPUT}>
              <option value="">Custom price</option>
              {activePlans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {plan.trial_days ? `${plan.trial_days}-day free trial` : peso(plan.monthly_price)}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-uling">
            Monthly fee (₱)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={form.monthlyFee} onChange={set('monthlyFee')} className={INPUT} />
          </label>
        </div>
        <p className="text-xs text-muted">Billing starts this month. The owner then adds their own staff and prices in the app.</p>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>
          {busy ? 'Creating…' : 'Create shop and owner login'}
        </button>
      </form>
    </Sheet>
  )
}
