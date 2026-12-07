import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { button } from '../orders/buttons'
import Sheet from '../settings/Sheet'
import { INPUT, saveError } from '../settings/forms'
import { PAYMENT_METHODS, STATUS, monthLabel, peso, thisMonth, today } from '../../lib/admin'

// Pieces shared by the app admin pages.

export function StatusBadge({ status, children }) {
  const { label, className } = STATUS[status] ?? STATUS.free
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${className}`}>
      {children ?? label}
    </span>
  )
}

// An on/off switch with a title and a line of explanation.
export function Switch({ checked, onChange, title, hint, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className="flex w-full items-center justify-between gap-4 rounded-control border border-line p-3 text-left disabled:opacity-60"
    >
      <span>
        <span className="block text-sm font-semibold text-uling">{title}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-tina' : 'bg-line'}`} aria-hidden="true">
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-surface shadow transition-transform ${checked ? 'translate-x-[1.375rem]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  )
}

// A titled card on a page, with an optional action button on the right.
export function Section({ id, title, hint, action, children }) {
  return (
    <section aria-labelledby={id} className="rounded-card border border-line bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 id={id} className="text-section text-uling">{title}</h2>
          {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

// A number with a label, for the summary rows.
export function Stat({ label, value, detail, tone }) {
  const accent = { bad: 'border-l-4 border-l-danger', good: 'border-l-4 border-l-success', warn: 'border-l-4 border-l-warning' }[tone] ?? ''
  return (
    <div className={`rounded-control border border-line bg-surface px-4 py-3.5 ${accent}`}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-title tabular-nums text-uling">{value}</p>
      {detail && <p className="mt-1 text-xs text-muted">{detail}</p>}
    </div>
  )
}

export function LoadError({ message, onRetry }) {
  return (
    <p role="alert" className="rounded-control bg-danger-bg px-4 py-3 text-sm text-danger">
      {message}{' '}
      {onRetry && <button type="button" onClick={onRetry} className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4">Try again</button>}
    </p>
  )
}

export function FormError({ children }) {
  return children ? <p role="alert" className="rounded-control bg-danger-bg p-2.5 text-sm text-danger">{children}</p> : null
}

// Records one month's subscription payment for a shop.
export function RecordPaymentSheet({ shopId, shopName, fee, period, onClose, onSaved }) {
  const [month, setMonth] = useState((period ?? thisMonth()).slice(0, 7))
  const [amount, setAmount] = useState(String(Number(fee) || ''))
  const [method, setMethod] = useState('gcash')
  const [paidOn, setPaidOn] = useState(today())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    const value = Number(amount)
    if (!/^\d{4}-\d{2}$/.test(month)) return setError('Choose the month this payment is for.')
    if (amount === '' || !Number.isFinite(value) || value < 0) return setError('Enter the amount paid.')
    if (!paidOn) return setError('Enter the date they paid.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('admin_record_payment', {
      p_shop_id: shopId, p_period: `${month}-01`, p_amount: value, p_method: method, p_paid_on: paidOn, p_note: note,
    })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
    onClose()
  }

  return (
    <Sheet title="Record payment" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-muted">{shopName} · monthly fee {peso(fee)}</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-uling">
            For the month of
            <input type="month" value={month} onChange={e => setMonth(e.target.value)} className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-uling">
            Amount (₱)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className={INPUT} />
          </label>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-uling">Paid by</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PAYMENT_METHODS.map(option => (
              <label key={option.value} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-control border px-2 text-sm font-semibold ${method === option.value ? 'border-tina-ink bg-tina-50 text-tina-ink' : 'border-line text-uling'}`}>
                <input type="radio" name="method" value={option.value} checked={method === option.value} onChange={() => setMethod(option.value)} className="sr-only" />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-medium text-uling">
          Date paid
          <input type="date" value={paidOn} max={today()} onChange={e => setPaidOn(e.target.value)} className={INPUT} />
        </label>
        <label className="block text-sm font-medium text-uling">
          Note <span className="font-normal text-muted">(optional)</span>
          <input value={note} onChange={e => setNote(e.target.value)} maxLength={200} placeholder="GCash ref no. 1234" className={INPUT} />
        </label>
        <FormError>{error}</FormError>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>
          {busy ? 'Saving…' : `Mark ${month ? monthLabel(`${month}-01`) : 'month'} as paid`}
        </button>
      </form>
    </Sheet>
  )
}
