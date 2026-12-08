import { useState } from 'react'
import { Check, CircleCheck, TrendingDown, TrendingUp } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { BIG_PRIMARY } from './cashStyles'
import Notice from '../ui/Notice'
import ShiftBalance from './ShiftBalance'
import { peso } from '../orders/orderData'
import { INPUT, saveError } from '../settings/forms'

const pesoInput = (text) => text.replace(/[^\d.]/g, '')

// A numbered instruction list in big, plain words.
export function Instructions({ items }) {
  return (
    <ol className="space-y-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3 text-lg text-uling">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-tina text-base font-bold text-white" aria-hidden="true">{i + 1}</span>
          <span className="pt-0.5">{item}</span>
        </li>
      ))}
    </ol>
  )
}

export function MoneyField({ label, hint, value, onChange, autoFocus }) {
  return (
    <label className="block">
      <span className="block text-lg font-semibold text-uling">{label}</span>
      {hint && <span className="block text-base text-muted">{hint}</span>}
      <span className="relative mt-2 block">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-title text-muted" aria-hidden="true">₱</span>
        <input
          inputMode="decimal"
          value={value}
          onChange={e => onChange(pesoInput(e.target.value))}
          autoFocus={autoFocus}
          placeholder="0"
          className="num h-16 w-full rounded-control border-2 border-line bg-surface pl-11 pr-4 text-title text-uling placeholder:text-muted outline-none focus:border-tina-ink"
        />
      </span>
    </label>
  )
}

export function Difference({ amount }) {
  return <ShiftBalance amount={amount} />
}

export function Line({ label, value, strong }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? 'border-t border-line pt-2.5 font-semibold text-uling' : 'text-uling'}`}>
      <dt className="text-sm">{label}</dt>
      <dd className="num text-sm">{value}</dd>
    </div>
  )
}

// A big, plain-words result of a count: correct, short or over.
export function BalanceBanner({ difference }) {
  const value = Number(difference)
  const [tone, Icon, title, detail] = Math.abs(value) < 0.005
    ? ['bg-success-bg text-success', CircleCheck, 'The money is correct', 'What you counted matches what should be in the drawer.']
    : value < 0
      ? ['bg-danger-bg text-danger', TrendingDown, `${peso(Math.abs(value))} is missing`, `There is ${peso(Math.abs(value))} less money than there should be.`]
      : ['bg-warning-bg text-warning', TrendingUp, `${peso(value)} extra`, `There is ${peso(value)} more money than there should be.`]
  return (
    <div role="status" className={`flex items-start gap-3 rounded-card p-4 ${tone}`}>
      <Icon size={32} strokeWidth={2} aria-hidden="true" className="shrink-0" />
      <div>
        <p className="text-section">{title}</p>
        <p className="mt-0.5 text-base">{detail}</p>
      </div>
    </div>
  )
}

// A required reason when a count does not match. Written once.
// Common reasons are one tap; typing more is optional.
export function ExplainDifference({ shiftId, kind, reasons = [], onSaved }) {
  const [picked, setPicked] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const text = [picked, note.trim()].filter(Boolean).join('. ')

  async function save() {
    if (!text) return setError(reasons.length ? 'Tap a reason, or write what happened.' : 'Write what happened.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('explain_cash_difference', { p_shift_id: shiftId, p_kind: kind, p_note: text.slice(0, 300) })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="text-lg font-semibold text-uling">Why do you think this happened?</p>
        <p className="text-base text-muted">{reasons.length ? 'Tap the closest answer. It is OK if you do not know.' : 'Write it in your own words.'}</p>
      </div>
      {reasons.length > 0 && (
        <div className="grid gap-2">
          {reasons.map(reason => (
            <button
              key={reason}
              type="button"
              aria-pressed={picked === reason}
              onClick={() => { setPicked(picked === reason ? '' : reason); setError('') }}
              className={`flex min-h-14 items-center gap-3 rounded-control border-2 px-4 text-left text-base font-medium text-uling ${picked === reason ? 'border-tina-ink bg-banlaw' : 'border-line bg-surface hover:bg-puti'}`}
            >
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${picked === reason ? 'border-tina bg-tina text-white' : 'border-line'}`} aria-hidden="true">
                {picked === reason && <Check size={14} strokeWidth={3} />}
              </span>
              {reason}
            </button>
          ))}
        </div>
      )}
      <label className="block">
        <span className="block text-base font-medium text-uling">{reasons.length ? 'Anything else? (you can skip this)' : 'What happened?'}</span>
        <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={250} rows={2} placeholder="For example: gave ₱50 too much change" className={`${INPUT} h-auto py-2.5`} />
      </label>
      {error && <Notice>{error}</Notice>}
      <button type="button" onClick={save} disabled={busy} className={`w-full ${BIG_PRIMARY}`}>{busy ? 'Saving…' : 'Save and continue'}</button>
    </div>
  )
}
