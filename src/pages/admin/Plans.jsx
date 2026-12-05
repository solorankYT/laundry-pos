import { useCallback, useState } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { useRpc } from '../../hooks/useRpc'
import { supabase } from '../../lib/supabase'
import { button } from '../../components/orders/buttons'
import Sheet from '../../components/settings/Sheet'
import { INPUT, saveError } from '../../components/settings/forms'
import { FormError, LoadError, Switch } from '../../components/admin/AdminParts'
import { peso } from '../../lib/admin'

// The plans you offer shops: a monthly price and how many texts it includes.
export default function Plans() {
  const { data: plans, error, reload } = useRpc('admin_plans')
  const [editing, setEditing] = useState(null) // a plan, or 'new'
  const close = useCallback(() => setEditing(null), [])

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-ink-900">Plans</h1>
          <p className="mt-1 text-base text-ink-600">Your prices. Choosing a plan for a shop fills in its fee and text limit.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={button('primary')}>
          <Plus size={17} aria-hidden="true" />
          Add plan
        </button>
      </header>

      {error && <LoadError message={error} onRetry={reload} />}
      {plans === undefined && !error && <p role="status" className="text-sm text-ink-600">Loading plans…</p>}
      {plans && (
        <ul className="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-surface">
          {plans.length === 0 && <li className="px-5 py-4 text-sm text-ink-600">No plans yet.</li>}
          {plans.map(plan => (
            <li key={plan.id}>
              <button type="button" onClick={() => setEditing(plan)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-ink-50">
                <span className="min-w-0 flex-1">
                  <span className={`block text-[15px] font-semibold ${plan.active ? 'text-ink-900' : 'text-ink-500'}`}>
                    {plan.name}{!plan.active && <span className="font-normal"> · hidden</span>}
                  </span>
                  <span className="block text-sm text-ink-500">
                    {plan.sms_monthly_limit > 0 ? `${plan.sms_monthly_limit} texts a month` : 'No texts'}
                    {plan.description ? ` · ${plan.description}` : ''}
                  </span>
                  <span className="block text-xs text-ink-500">{plan.shops} shop{plan.shops === 1 ? '' : 's'} on this plan</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-ink-900">{peso(plan.monthly_price)}<span className="font-normal text-ink-500">/mo</span></span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-400" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && <EditPlan plan={editing === 'new' ? null : editing} onClose={close} onSaved={reload} />}
    </div>
  )
}

function EditPlan({ plan, onClose, onSaved }) {
  const [name, setName] = useState(plan?.name ?? '')
  const [price, setPrice] = useState(plan ? String(Number(plan.monthly_price)) : '')
  const [texts, setTexts] = useState(plan ? String(plan.sms_monthly_limit) : '0')
  const [description, setDescription] = useState(plan?.description ?? '')
  const [active, setActive] = useState(plan?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    const amount = Number(price)
    const limit = Number(texts)
    if (!name.trim()) return setError('Enter the plan name.')
    if (price === '' || !Number.isFinite(amount) || amount < 0) return setError('Enter the monthly price.')
    if (!Number.isInteger(limit) || limit < 0 || limit > 100000) return setError('Enter texts per month from 0 to 100,000.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('admin_save_plan', {
      p_id: plan?.id ?? null, p_name: name.trim(), p_monthly_price: amount, p_sms_monthly_limit: limit,
      p_description: description, p_active: active,
    })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
    onClose()
  }

  return (
    <Sheet title={plan ? 'Edit plan' : 'Add plan'} onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-ink-700">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Standard" className={INPUT} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-ink-700">
            Price a month (₱)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-ink-700">
            Texts a month
            <input type="number" inputMode="numeric" min="0" step="1" value={texts} onChange={e => setTexts(e.target.value)} className={INPUT} />
          </label>
        </div>
        <label className="block text-sm font-medium text-ink-700">
          What’s included <span className="font-normal text-ink-500">(optional)</span>
          <input value={description} onChange={e => setDescription(e.target.value)} maxLength={300} placeholder="POS for one branch with ready-for-pickup texts" className={INPUT} />
        </label>
        <Switch
          checked={active}
          onChange={setActive}
          title="Offer this plan"
          hint={active ? 'Shown when you add a shop or change its plan.' : 'Hidden from new choices. Shops already on it keep it.'}
        />
        {plan?.shops > 0 && (
          <p className="rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">
            The {plan.shops} shop{plan.shops === 1 ? '' : 's'} on this plan keep paying their current fee. Change a shop’s fee on its own page.
          </p>
        )}
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : plan ? 'Save' : 'Add plan'}</button>
      </form>
    </Sheet>
  )
}
