import { useState } from 'react'
import { Check, ChevronRight, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import Notice from '../ui/Notice'
import Sheet from '../settings/Sheet'
import { INPUT, saveError } from '../settings/forms'
import { peso } from '../orders/orderData'
import { button } from '../orders/buttons'
import { BIG_PRIMARY, BIG_SECONDARY } from './cashStyles'
import { MoneyField } from './CashParts'
import { KINDS, moneyOutLabel } from './moneyOutKinds'

const REASONS = ['Detergent', 'Fabric softener', 'Plastic bags', 'Water', 'Load / fare']
const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })

// One entry of money taken out. Tapping it opens the fix screen when the person may change it.
export function MoneyOutRow({ item, onFix }) {
  const { Icon } = KINDS[item.kind] ?? KINDS.expense
  const body = (
    <>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-puti text-muted" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-medium text-uling">{moneyOutLabel(item)}</span>
        <span className="block truncate text-sm text-muted">
          {item.recorded_by}, {time.format(new Date(item.recorded_at))}{item.edited_at && ' · fixed'}
        </span>
      </span>
      <span className="num shrink-0 text-base font-semibold text-uling">{peso(item.amount)}</span>
    </>
  )
  if (!item.can_fix || !onFix) return <li className="flex min-h-14 items-center gap-3 py-2">{body}</li>
  return (
    <li>
      <button
        type="button"
        onClick={() => onFix(item)}
        aria-label={`Fix or delete: ${moneyOutLabel(item)}, ${peso(item.amount)}`}
        className="-mx-2 flex min-h-14 w-[calc(100%+1rem)] items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-puti active:bg-tina-50"
      >
        {body}
        <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-muted" />
      </button>
    </li>
  )
}

// New entry or fixing one (item). Two kinds: something bought, or a salary paid to a person.
// Fixing also offers Delete. The kind can be switched if the wrong button was tapped.
export function MoneyOutSheet({ kind: startKind = 'expense', item, people = [], me, onClose, onSaved, onDeleted }) {
  const editing = Boolean(item)
  const [kind, setKind] = useState(item?.kind ?? startKind)
  const [amount, setAmount] = useState(item ? String(Number(item.amount)) : '')
  const [reason, setReason] = useState(item?.kind === 'expense' ? item.reason : '')
  // A salary is usually the person's own: start with them picked.
  const [paidTo, setPaidTo] = useState(item?.paid_to ?? (people.some(p => p.id === me) ? me : ''))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Someone paid earlier who is no longer on the list still shows, so a fix keeps them.
  const choices = item?.paid_to && !people.some(p => p.id === item.paid_to)
    ? [...people, { id: item.paid_to, name: item.paid_to_name ?? 'Someone' }]
    : people
  const who = choices.find(p => p.id === paidTo)?.name
  const value = Number(amount)
  const what = kind === 'salary' ? (who ? `salary for ${who}` : '') : reason.trim()
  const ready = value > 0 && what

  async function save(event) {
    event.preventDefault()
    if (kind === 'salary' && !paidTo) return setError('Tap who got the salary.')
    if (!(value > 0)) return setError('Type how much money was taken.')
    if (kind === 'expense' && !reason.trim()) return setError('Tap what you bought, or type it.')
    setBusy(true)
    setError('')
    const fields = { p_amount: value, p_reason: kind === 'salary' ? null : reason.trim(), p_kind: kind, p_paid_to: kind === 'salary' ? paidTo : null }
    const { data, error: failure } = editing
      ? await supabase.rpc('update_cash_out', { p_id: item.id, ...fields })
      : await supabase.rpc('record_cash_out', fields)
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved({ id: editing ? item.id : data, amount: value, what: kind === 'salary' ? `Salary · ${who}` : reason.trim(), edited: editing })
  }

  async function remove() {
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('delete_cash_out', { p_id: item.id })
    setBusy(false)
    if (failure && failure.code !== 'P0002') return setError(saveError(failure))
    onDeleted({ amount: Number(item.amount), what: moneyOutLabel(item) })
  }

  const amountField = (n) => (
    <MoneyField label={`${n}. How much?`} value={amount} onChange={value => { setAmount(value); setError('') }} autoFocus={!editing && kind === 'expense'} />
  )

  return (
    <Sheet title={editing ? 'Fix this' : 'Money from the drawer'} onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-5" noValidate>
        <div role="radiogroup" aria-label="What was the money for?" className="grid grid-cols-2 gap-1 rounded-control bg-puti p-1">
          {Object.entries(KINDS).map(([key, option]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={kind === key}
              onClick={() => { setKind(key); setError('') }}
              className={`inline-flex min-h-12 items-center justify-center gap-1.5 rounded-control px-2 text-sm font-semibold whitespace-nowrap ${kind === key ? 'bg-surface text-uling shadow-raised' : 'text-muted'}`}
            >
              <option.Icon size={20} aria-hidden="true" /> {option.label}
            </button>
          ))}
        </div>

        {kind === 'expense' ? (
          <>
            {amountField(1)}
            <fieldset>
              <legend className="text-lg font-semibold text-uling">2. What did you buy?</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {REASONS.map(option => (
                  <Choice key={option} picked={reason === option} onClick={() => { setReason(option); setError('') }}>{option}</Choice>
                ))}
              </div>
              <input aria-label="Something else? Type it here" value={REASONS.includes(reason) ? '' : reason} onChange={e => setReason(e.target.value)} maxLength={120} placeholder="Something else? Type it here" className={`${INPUT} h-14 text-lg`} />
            </fieldset>
          </>
        ) : (
          <>
            <fieldset>
              <legend className="text-lg font-semibold text-uling">1. Who got the salary?</legend>
              {choices.length ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {choices.map(person => (
                    <Choice key={person.id} picked={paidTo === person.id} onClick={() => { setPaidTo(person.id); setError('') }}>
                      {person.name}{person.id === me && ' (me)'}
                    </Choice>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-base text-muted">No staff yet. The owner adds staff on the Staff page.</p>
              )}
            </fieldset>
            {amountField(2)}
          </>
        )}

        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className={`w-full ${BIG_PRIMARY}`}>
          {busy && !confirmDelete ? 'Saving…' : editing ? 'Save changes' : ready ? `Save ${peso(value)} · ${what}` : 'Save'}
        </button>

        {editing && (confirmDelete ? (
          <div className="space-y-2 rounded-card bg-danger-bg p-4">
            <p className="text-base font-semibold text-danger">Delete {peso(item.amount)} · {moneyOutLabel(item)}?</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy} autoFocus className={BIG_SECONDARY}>Keep it</button>
              <button type="button" onClick={remove} disabled={busy} className={`${button('danger')} min-h-16 text-lg!`}>{busy ? 'Deleting…' : 'Delete'}</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} disabled={busy} className={`w-full ${button('danger')} min-h-14 text-base!`}>
            <Trash2 size={20} aria-hidden="true" /> Delete this
          </button>
        ))}
      </form>
    </Sheet>
  )
}

function Choice({ picked, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onClick}
      className={`inline-flex min-h-14 items-center justify-center gap-1.5 rounded-control border-2 px-3 text-base font-medium ${picked ? 'border-tina-ink bg-banlaw text-uling' : 'border-line bg-surface text-uling hover:bg-puti'}`}
    >
      {picked && <Check size={16} strokeWidth={3} aria-hidden="true" />}
      {children}
    </button>
  )
}

// The start-of-shift count, fixed.
export function FixStartSheet({ shift, onClose, onSaved }) {
  const [amount, setAmount] = useState(String(Number(shift.opening_counted)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event) {
    event.preventDefault()
    if (amount === '' || !(Number(amount) >= 0)) return setError('Type the amount you counted.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('fix_start_count', { p_shift_id: shift.id, p_counted: Number(amount) })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved(Number(amount))
  }

  return (
    <Sheet title="Fix the start count" onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <MoneyField label="How much was in the drawer at the start?" value={amount} onChange={value => { setAmount(value); setError('') }} autoFocus />
        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className={`w-full ${BIG_PRIMARY}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}
