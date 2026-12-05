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
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-ink-200 p-3 text-left disabled:opacity-60"
    >
      <span>
        <span className="block text-[15px] font-semibold text-ink-900">{title}</span>
        {hint && <span className="block text-sm text-ink-600">{hint}</span>}
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-bluing-600' : 'bg-ink-300'}`} aria-hidden="true">
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[1.375rem]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  )
}

// A titled card on a page, with an optional action button on the right.
export function Section({ id, title, hint, action, children }) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-ink-200 bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 id={id} className="text-lg font-semibold text-ink-900">{title}</h2>
          {hint && <p className="mt-0.5 text-sm text-ink-600">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

// A number with a label, for the summary rows.
export function Stat({ label, value, detail, tone }) {
  const accent = { bad: 'border-l-4 border-l-red-400', good: 'border-l-4 border-l-green-400', warn: 'border-l-4 border-l-amber-400' }[tone] ?? ''
  return (
    <div className={`rounded-xl border border-ink-200 bg-surface px-4 py-3.5 ${accent}`}>
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-ink-900">{value}</p>
      {detail && <p className="mt-1 text-xs text-ink-500">{detail}</p>}
    </div>
  )
}

export function LoadError({ message, onRetry }) {
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
      {message}{' '}
      {onRetry && <button type="button" onClick={onRetry} className="font-semibold underline">Retry</button>}
    </p>
  )
}

export function FormError({ children }) {
  return children ? <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{children}</p> : null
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
        <p className="text-sm text-ink-600">{shopName} · monthly fee {peso(fee)}</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-ink-700">
            For the month of
            <input type="month" value={month} onChange={e => setMonth(e.target.value)} className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-ink-700">
            Amount (₱)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className={INPUT} />
          </label>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-ink-700">Paid by</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PAYMENT_METHODS.map(option => (
              <label key={option.value} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border px-2 text-sm font-semibold ${method === option.value ? 'border-bluing-500 bg-bluing-50 text-bluing-800' : 'border-ink-200 text-ink-700'}`}>
                <input type="radio" name="method" value={option.value} checked={method === option.value} onChange={() => setMethod(option.value)} className="sr-only" />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-medium text-ink-700">
          Date paid
          <input type="date" value={paidOn} max={today()} onChange={e => setPaidOn(e.target.value)} className={INPUT} />
        </label>
        <label className="block text-sm font-medium text-ink-700">
          Note <span className="font-normal text-ink-500">(optional)</span>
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
