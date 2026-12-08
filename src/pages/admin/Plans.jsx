import { useCallback, useState } from 'react'
import { ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useRpc } from '../../hooks/useRpc'
import { supabase } from '../../lib/supabase'
import { button } from '../../components/orders/buttons'
import Sheet from '../../components/settings/Sheet'
import { INPUT, saveError } from '../../components/settings/forms'
import { FormError, LoadError, Switch } from '../../components/admin/AdminParts'
import { peso, planFeatures } from '../../lib/admin'
import Skeleton from '../../components/ui/Skeleton'

// The plans you offer shops: a monthly price, how many texts it includes (0 locks SMS), whether
// it includes Expenses, whether it is a free trial, and the one plan highlighted for shops.
export default function Plans() {
  const { data: plans, error, reload } = useRpc('admin_plans')
  const [editing, setEditing] = useState(null) // a plan, or 'new'
  const close = useCallback(() => setEditing(null), [])

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-title text-uling">Plans</h1>
          <p className="mt-1 text-base text-muted">Your prices. Choosing a plan for a shop fills in its fee and text limit. Shops see what their plan leaves out locked, with the plans to upgrade to.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={button('primary')}>
          <Plus size={20} aria-hidden="true" />
          Add plan
        </button>
      </header>

      {error && <LoadError message={error} onRetry={reload} />}
      {plans === undefined && !error && <div role="status" aria-label="Loading plans" className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>}
      {plans && (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {plans.length === 0 && <li className="px-5 py-4 text-sm text-muted">No plans yet.</li>}
          {plans.map(plan => (
            <li key={plan.id}>
              <button type="button" onClick={() => setEditing(plan)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-puti">
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-semibold ${plan.active ? 'text-uling' : 'text-muted'}`}>
                    {plan.name}{plan.featured && <span className="ml-2 rounded-full bg-tina-50 px-2 py-0.5 text-xs font-semibold text-tina-ink">Highlighted</span>}{!plan.active && <span className="font-normal"> · hidden</span>}
                  </span>
                  <span className="block text-sm text-muted">
                    {planFeatures(plan)}
                    {plan.description ? ` · ${plan.description}` : ''}
                  </span>
                  <span className="block text-xs text-muted">{plan.shops} shop{plan.shops === 1 ? '' : 's'} on this plan</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-uling">{peso(plan.monthly_price)}<span className="font-normal text-muted">/mo</span></span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-muted" />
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
  const [expenses, setExpenses] = useState(plan?.expenses ?? false)
  const [featured, setFeatured] = useState(plan?.featured ?? false)
  const [trial, setTrial] = useState(Boolean(plan?.trial_days))
  const [trialDays, setTrialDays] = useState(plan?.trial_days ? String(plan.trial_days) : '14')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function remove() {
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('admin_delete_plan', { p_plan_id: plan.id })
    setBusy(false)
    if (failure) {
      setConfirmDelete(false)
      return setError(saveError(failure))
    }
    onSaved()
    onClose()
  }

  async function submit(event) {
    event.preventDefault()
    const amount = Number(price)
    const limit = Number(texts)
    if (!name.trim()) return setError('Enter the plan name.')
    if (price === '' || !Number.isFinite(amount) || amount < 0) return setError('Enter the monthly price.')
    if (!Number.isInteger(limit) || limit < 0 || limit > 100000) return setError('Enter texts per month from 0 to 100,000.')
    const days = Number(trialDays)
    if (trial && (!Number.isInteger(days) || days < 1 || days > 365)) return setError('Enter a trial length from 1 to 365 days.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('admin_save_plan', {
      p_id: plan?.id ?? null, p_name: name.trim(), p_monthly_price: amount, p_sms_monthly_limit: limit,
      p_description: description, p_active: active, p_expenses: expenses, p_trial_days: trial ? days : null,
      p_featured: featured && !trial,
    })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
    onClose()
  }

  return (
    <Sheet title={plan ? 'Edit plan' : 'Add plan'} onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-uling">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Standard" className={INPUT} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-uling">
            Price a month (₱)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-uling">
            Texts a month
            <input type="number" inputMode="numeric" min="0" step="1" value={texts} onChange={e => setTexts(e.target.value)} className={INPUT} />
          </label>
        </div>
        <label className="block text-sm font-medium text-uling">
          What’s included <span className="font-normal text-muted">(optional)</span>
          <input value={description} onChange={e => setDescription(e.target.value)} maxLength={300} placeholder="POS for one branch with ready-for-pickup texts" className={INPUT} />
        </label>
        <Switch
          checked={expenses}
          onChange={setExpenses}
          title="Expenses"
          hint={expenses ? 'Shops on this plan can track expenses and see their profit.' : 'Expenses is locked for shops on this plan. They see how to upgrade.'}
        />
        <p className="-mt-2 text-sm text-muted">{Number(texts) > 0 ? 'Includes SMS, up to the texts a month above.' : 'No texts: SMS is locked for shops on this plan.'}</p>
        <Switch
          checked={trial}
          onChange={setTrial}
          title="Free trial"
          hint={trial ? 'Starts the day you put a shop on this plan. When it ends the shop keeps the POS but loses SMS and Expenses until you change its plan.' : 'A regular plan that does not end.'}
        />
        {trial && (
          <label className="block text-sm font-medium text-uling">
            Trial length (days)
            <input type="number" inputMode="numeric" min="1" max="365" step="1" value={trialDays} onChange={e => setTrialDays(e.target.value)} className={INPUT} />
          </label>
        )}
        {!trial && (
          <Switch
            checked={featured}
            onChange={setFeatured}
            title="Highlight this plan"
            hint={featured ? 'Shown as “Most popular” on the upgrade page. Highlighting it takes the highlight off any other plan.' : 'Shown like the other plans.'}
          />
        )}
        <Switch
          checked={active}
          onChange={setActive}
          title="Offer this plan"
          hint={active ? 'Shown when you add a shop or change its plan.' : 'Hidden from new choices. Shops already on it keep it.'}
        />
        {plan?.shops > 0 && (
          <p className="rounded-control bg-warning-bg p-2.5 text-sm text-warning">
            The {plan.shops} shop{plan.shops === 1 ? '' : 's'} on this plan keep paying their current fee. Change a shop’s fee on its own page.
          </p>
        )}
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : plan ? 'Save' : 'Add plan'}</button>
      </form>
      {plan && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-sm font-semibold text-uling">Delete this plan</h3>
          {plan.shops > 0 ? (
            <p className="mt-1 text-sm text-muted">Shops are on this plan. Move them to another plan first, or turn off “Offer this plan”.</p>
          ) : confirmDelete ? (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-danger">Delete the {plan.name} plan for good?</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy} className={`flex-1 ${button('secondary')}`}>Keep</button>
                <button type="button" onClick={remove} disabled={busy} className={`flex-1 ${button('danger')}`}>{busy ? 'Deleting…' : 'Delete plan'}</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className={`mt-3 w-full ${button('danger')}`}>
              <Trash2 size={20} aria-hidden="true" />
              Delete plan
            </button>
          )}
        </div>
      )}
    </Sheet>
  )
}
