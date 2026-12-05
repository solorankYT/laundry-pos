import { useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, ChevronRight, MinusCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { button } from '../components/orders/buttons'
import { peso } from '../components/orders/orderData'
import Sheet from '../components/settings/Sheet'
import { INPUT, saveError } from '../components/settings/forms'
import CashCount from '../components/cash/CashCount'
import { countPayload, countTotal, emptyCount } from '../components/cash/cashMath'

const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' })
const when = (value) => `${day.format(new Date(value))}, ${time.format(new Date(value))}`

const CASH_OUT_REASONS = ['Detergent', 'Fabric softener', 'Plastic bags', 'Water', 'Load / fare']

// The cash drawer: start-of-shift check, cash taken out, and the end-of-shift count.
// Owners also receive the envelopes and see past shifts.
export default function Cash() {
  const { role } = useAuth()
  const owner = role === 'manager'
  const [drawer, setDrawer] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [version, setVersion] = useState(0)
  const [sheet, setSheet] = useState(null)
  const reload = useCallback(() => setVersion(value => value + 1), [])
  const close = useCallback(() => setSheet(null), [])

  useEffect(() => {
    let active = true
    supabase.rpc('cash_drawer').then(({ data, error }) => {
      if (!active) return
      if (error) setLoadError(error.code === '22023' ? error.message : 'The drawer could not be loaded. Check the connection and try again.')
      else { setLoadError(''); setDrawer(data) }
    })
    return () => { active = false }
  }, [version])

  const shift = drawer?.shift
  const needsStart = drawer && (!shift || shift.opening_counted == null)

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-3xl font-bold text-ink-900">Cash</h1>
        <p className="mt-1 text-base text-ink-600">The cash drawer for this shift.</p>
      </header>

      {loadError ? (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {loadError}{' '}
          <button type="button" onClick={reload} className="font-semibold underline">Retry</button>
        </p>
      ) : !drawer ? (
        <p role="status" className="text-sm text-ink-600">Loading the drawer…</p>
      ) : (
        <>
          {needsStart && <StartCheck expected={shift?.opening_expected ?? drawer.opening_expected} onDone={reload} />}

          <section aria-labelledby="shift-heading" className="rounded-2xl border border-ink-200 bg-surface">
            <div className="border-b border-ink-100 p-5">
              <h2 id="shift-heading" className="text-lg font-semibold text-ink-900">This shift</h2>
              {shift ? (
                <p className="mt-0.5 text-sm text-ink-600">
                  Started {when(shift.opened_at)}
                  {shift.opening_counted != null && <> · {shift.opening_checked_by || 'Someone'} found {peso(shift.opening_counted)} in the drawer</>}
                </p>
              ) : (
                <p className="mt-0.5 text-sm text-ink-600">
                  No shift open.{drawer.last_closed && <> Last closed {when(drawer.last_closed.closed_at)} by {drawer.last_closed.closed_by}.</>}
                </p>
              )}
            </div>

            {shift && (
              <dl className="grid grid-cols-3 divide-x divide-ink-100 border-b border-ink-100 text-center">
                {[['Cash', shift.payments.cash], ['GCash', shift.payments.gcash], ['Other', shift.payments.other]].map(([label, count]) => (
                  <div key={label} className="px-2 py-3">
                    <dt className="text-xs font-medium text-ink-500">{label} payments</dt>
                    <dd className="figure text-xl font-bold text-ink-900">{count}</dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="p-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[15px] font-semibold text-ink-900">Cash taken out</h3>
                <button type="button" onClick={() => setSheet({ kind: 'cash-out' })} className={button('secondary')}>
                  <MinusCircle size={16} aria-hidden="true" />
                  Take cash out
                </button>
              </div>
              {shift?.cash_outs?.length ? (
                <ul className="mt-3 divide-y divide-ink-100">
                  {shift.cash_outs.map(item => (
                    <li key={item.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="font-medium text-ink-900">{item.reason}</span>
                        <span className="text-ink-500"> · {item.recorded_by}, {time.format(new Date(item.recorded_at))}</span>
                      </span>
                      <span className="figure shrink-0 font-semibold text-ink-900">{peso(item.amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-ink-500">Record any cash you take from the drawer, such as for detergent, right when you take it.</p>
              )}
            </div>
          </section>

          {shift && (
            <button type="button" onClick={() => setSheet({ kind: 'close', shift, changeFund: drawer.change_fund })} className={`w-full ${button('primary')} min-h-12 text-[15px]`}>
              End shift and count the cash
            </button>
          )}
        </>
      )}

      {owner && <OwnerCash version={version} onChanged={reload} changeFund={drawer?.change_fund} openSheet={setSheet} />}

      {sheet?.kind === 'cash-out' && <CashOut onClose={close} onSaved={reload} />}
      {/* The sheet keeps its own copy: after closing, the drawer reloads with no open shift. */}
      {sheet?.kind === 'close' && <CloseShift shift={sheet.shift} changeFund={sheet.changeFund} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'receive' && <ReceiveCash shift={sheet.shift} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'details' && <ShiftDetails shift={sheet.shift} onClose={close} />}
      {sheet?.kind === 'change-fund' && <ChangeFund amount={drawer?.change_fund} onClose={close} onSaved={reload} />}
    </div>
  )
}

function StartCheck({ expected, onDone }) {
  const [different, setDifferent] = useState(false)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function confirm(value) {
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('start_shift', { p_counted: value })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onDone()
  }

  return (
    <section aria-labelledby="start-heading" className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
      <h2 id="start-heading" className="text-lg font-semibold text-amber-900">Start of shift</h2>
      <p className="mt-1 text-[15px] text-amber-900">
        Count the change in the drawer. Is it <strong className="figure">{peso(expected)}</strong>?
      </p>
      {different ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={e => { e.preventDefault(); if (amount !== '' && Number(amount) >= 0) confirm(Number(amount)) }}
        >
          <label className="block text-sm font-medium text-amber-900">
            Cash in the drawer
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} autoFocus className={`${INPUT} w-40`} placeholder="0" />
          </label>
          <button type="submit" disabled={busy || amount === ''} className={button('primary')}>Confirm</button>
          <button type="button" onClick={() => setDifferent(false)} disabled={busy} className={button('secondary')}>Back</button>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => confirm(Number(expected))} disabled={busy} className={button('primary')}>
            Yes, {peso(expected)}
          </button>
          <button type="button" onClick={() => setDifferent(true)} disabled={busy} className={button('secondary')}>
            No, it’s different
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </section>
  )
}

function CashOut({ onClose, onSaved }) {
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event) {
    event.preventDefault()
    if (!(Number(amount) > 0)) return setError('Enter the amount taken out.')
    if (!reason.trim()) return setError('Say what the cash was for.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('record_cash_out', { p_amount: Number(amount), p_reason: reason.trim() })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
    onClose()
  }

  return (
    <Sheet title="Take cash out" onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-ink-700">
          Amount
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" className={INPUT} />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-ink-700">What for</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {CASH_OUT_REASONS.map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={reason === option}
                onClick={() => setReason(option)}
                className={`min-h-10 rounded-full border px-3.5 text-sm font-medium ${reason === option ? 'border-bluing-500 bg-bluing-50 text-bluing-800' : 'border-ink-200 text-ink-700 hover:bg-ink-50'}`}
              >
                {option}
              </button>
            ))}
          </div>
          <input aria-label="Or type what it was for" value={reason} onChange={e => setReason(e.target.value)} maxLength={120} placeholder="Or type what it was for" className={INPUT} />
        </fieldset>
        <p className="text-sm text-ink-600">Keep the receipt. This is subtracted from what the drawer should hold.</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}

function Difference({ amount }) {
  const value = Number(amount)
  if (Math.abs(value) < 0.005) return <span className="font-semibold text-green-700">Matches</span>
  return (
    <span className={`font-semibold ${value < 0 ? 'text-red-700' : 'text-amber-800'}`}>
      {peso(Math.abs(value))} {value < 0 ? 'short' : 'over'}
    </span>
  )
}

function Line({ label, value, strong }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? 'border-t border-ink-200 pt-2.5 font-semibold text-ink-900' : 'text-ink-700'}`}>
      <dt className="text-sm">{label}</dt>
      <dd className="figure text-[15px]">{value}</dd>
    </div>
  )
}

// A required reason when the count does not match. Written once.
function ExplainDifference({ shiftId, kind, onSaved }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (!note.trim()) return setError('Write what happened.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('explain_cash_difference', { p_shift_id: shiftId, p_kind: kind, p_note: note.trim() })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
  }
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-ink-700">
        What happened?
        <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={300} rows={2} placeholder="For example: gave ₱50 too much change" className={`${INPUT} h-auto py-2.5`} />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="button" onClick={save} disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save reason'}</button>
    </div>
  )
}

function CloseShift({ shift, changeFund, onClose, onSaved }) {
  const [count, setCount] = useState(emptyCount)
  const [leave, setLeave] = useState(String(Number(changeFund ?? 0)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [explained, setExplained] = useState(false)
  const total = countTotal(count)

  async function submit(event) {
    event.preventDefault()
    const keep = Number(leave)
    if (!(total > 0)) return setError('Count the cash first.')
    if (!(keep >= 0) || keep > total) return setError('The change to leave must be between zero and what you counted.')
    setBusy(true)
    setError('')
    const { data, error: failure } = await supabase.rpc('close_shift', {
      p_shift_id: shift.id, p_denominations: countPayload(count), p_left_in_drawer: keep,
    })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    setResult(data)
    onSaved()
  }

  if (result) {
    const off = Math.abs(Number(result.difference)) >= 0.005
    const mustExplain = off && !explained
    return (
      <Sheet title="Shift closed" onClose={onClose} busy={mustExplain}>
        <div className="space-y-4">
          <dl className="rounded-xl border border-ink-200 p-4">
            <Line label="Change at start" value={peso(result.opening)} />
            <Line label={`+ Cash payments (${result.cash_count})`} value={peso(result.cash_sales)} />
            <Line label="− Cash taken out" value={peso(result.cash_out_total)} />
            <Line label="Should be in the drawer" value={peso(result.expected)} strong />
            <Line label="You counted" value={peso(result.counted)} />
            <div className="flex items-baseline justify-between pt-1">
              <dt className="text-sm text-ink-700">Difference</dt>
              <dd className="text-[15px]"><Difference amount={result.difference} /></dd>
            </div>
          </dl>

          {mustExplain && <ExplainDifference shiftId={result.shift_id} kind="count" onSaved={() => setExplained(true)} />}

          {!mustExplain && (
            <>
              <div className="rounded-xl bg-bluing-50 p-4 text-bluing-900">
                <p className="text-sm font-medium">Put this in an envelope for the owner</p>
                <p className="figure text-3xl font-bold">{peso(result.to_remit)}</p>
                <p className="mt-1 text-sm">Leave {peso(result.left_in_drawer)} in the drawer for change.</p>
              </div>
              {(Number(result.gcash_sales) > 0 || Number(result.other_sales) > 0) && (
                <p className="text-sm text-ink-700">
                  Not in the drawer:{' '}
                  {Number(result.gcash_sales) > 0 && <>GCash <strong className="figure">{peso(result.gcash_sales)}</strong> ({result.gcash_count}). </>}
                  {Number(result.other_sales) > 0 && <>Other <strong className="figure">{peso(result.other_sales)}</strong> ({result.other_count}). </>}
                  The owner checks these in their own app.
                </p>
              )}
              <button type="button" onClick={onClose} className={`w-full ${button('primary')}`}>Done</button>
            </>
          )}
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet title="Count the cash" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-ink-600">Count everything in the drawer, including the change. The app shows what it should be after you finish.</p>
        <CashCount value={count} onChange={setCount} disabled={busy} />
        <label className="block text-sm font-medium text-ink-700">
          Leave in the drawer for change
          <input inputMode="decimal" value={leave} onChange={e => setLeave(e.target.value.replace(/[^\d.]/g, ''))} className={INPUT} />
        </label>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        <p className="text-sm text-ink-600">The count can’t be changed after this.</p>
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Closing…' : 'Done counting'}</button>
      </form>
    </Sheet>
  )
}

function OwnerCash({ version, onChanged, changeFund, openSheet }) {
  const [history, setHistory] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    supabase.rpc('cash_history', { p_limit: 30 }).then(({ data, error: failure }) => {
      if (!active) return
      if (failure) setError('Past shifts could not be loaded.')
      else { setError(''); setHistory(data) }
    })
    return () => { active = false }
  }, [version])

  const waiting = history?.filter(shift => !shift.received_at) ?? []
  const waitingTotal = waiting.reduce((sum, shift) => sum + Number(shift.to_remit), 0)

  return (
    <>
      <section aria-labelledby="receive-heading" className="rounded-2xl border border-ink-200 bg-surface p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="receive-heading" className="text-lg font-semibold text-ink-900">Cash to receive</h2>
          {waiting.length > 0 && <span className="figure text-lg font-bold text-ink-900">{peso(waitingTotal)}</span>}
        </div>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-red-700">{error} <button type="button" onClick={onChanged} className="font-semibold underline">Retry</button></p>
        ) : !history ? (
          <p role="status" className="mt-2 text-sm text-ink-600">Loading…</p>
        ) : waiting.length === 0 ? (
          <p className="mt-1 text-sm text-ink-600">Nothing waiting. Envelopes from closed shifts show up here until you count them.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {waiting.map(shift => (
              <li key={shift.id}>
                <button type="button" onClick={() => openSheet({ kind: 'receive', shift })} className="flex w-full items-center gap-3 rounded-xl border border-ink-200 px-4 py-3 text-left hover:bg-ink-50">
                  <ArrowDownToLine size={18} aria-hidden="true" className="shrink-0 text-ink-500" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-ink-900">From {shift.closed_by}</span>
                    <span className="block text-sm text-ink-500">Closed {when(shift.closed_at)}</span>
                  </span>
                  <span className="figure shrink-0 text-[15px] font-bold text-ink-900">{peso(shift.to_remit)}</span>
                  <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-400" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="history-heading" className="rounded-2xl border border-ink-200 bg-surface">
        <div className="flex items-baseline justify-between gap-3 p-5 pb-3">
          <h2 id="history-heading" className="text-lg font-semibold text-ink-900">Past shifts</h2>
          <button type="button" onClick={() => openSheet({ kind: 'change-fund' })} className="text-sm font-semibold text-ink-900 underline decoration-ink-300 underline-offset-4">
            Change fund {changeFund != null && peso(changeFund)}
          </button>
        </div>
        {history?.length ? (
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {history.map(shift => (
              <li key={shift.id}>
                <button type="button" onClick={() => openSheet({ kind: 'details', shift })} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-ink-50">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-ink-900">{when(shift.closed_at)}</span>
                    <span className="block text-sm text-ink-500">
                      {shift.closed_by} · {shift.received_at ? `received ${peso(shift.received_amount)}` : 'not received yet'}
                      {shift.received_at && Math.abs(Number(shift.received_amount) - Number(shift.to_remit)) >= 0.005 && (
                        <span className="text-red-700"> (envelope {Number(shift.received_amount) < Number(shift.to_remit) ? 'short' : 'over'} {peso(Math.abs(Number(shift.received_amount) - Number(shift.to_remit)))})</span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm"><Difference amount={shift.difference} /></span>
                  <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-400" />
                </button>
              </li>
            ))}
          </ul>
        ) : history ? (
          <p className="px-5 pb-5 text-sm text-ink-600">No closed shifts yet.</p>
        ) : null}
      </section>
    </>
  )
}

function ReceiveCash({ shift, onClose, onSaved }) {
  const [count, setCount] = useState(emptyCount)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [explained, setExplained] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const { data, error: failure } = await supabase.rpc('receive_cash', { p_shift_id: shift.id, p_denominations: countPayload(count) })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    setResult(data)
    onSaved()
  }

  if (result) {
    const mustExplain = Math.abs(Number(result.difference)) >= 0.005 && !explained
    return (
      <Sheet title="Cash received" onClose={onClose} busy={mustExplain}>
        <div className="space-y-4">
          <dl className="rounded-xl border border-ink-200 p-4">
            <Line label={`${shift.closed_by} put in the envelope`} value={peso(result.to_remit)} />
            <Line label="You counted" value={peso(result.received)} />
            <div className="flex items-baseline justify-between pt-1">
              <dt className="text-sm text-ink-700">Difference</dt>
              <dd className="text-[15px]"><Difference amount={result.difference} /></dd>
            </div>
          </dl>
          {mustExplain
            ? <ExplainDifference shiftId={shift.id} kind="receive" onSaved={() => { setExplained(true); onSaved() }} />
            : <button type="button" onClick={onClose} className={`w-full ${button('primary')}`}>Done</button>}
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet title={`Envelope from ${shift.closed_by}`} onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-ink-600">
          Closed {when(shift.closed_at)}. Should hold <strong className="figure text-ink-900">{peso(shift.to_remit)}</strong>. Count what is inside.
        </p>
        <CashCount value={count} onChange={setCount} disabled={busy} />
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Received'}</button>
      </form>
    </Sheet>
  )
}

function ShiftDetails({ shift, onClose }) {
  return (
    <Sheet title={`Shift closed ${when(shift.closed_at)}`} onClose={onClose}>
      <div className="space-y-4">
        <dl className="rounded-xl border border-ink-200 p-4">
          <Line label={`Change at start${shift.opening_checked_by ? ` (checked by ${shift.opening_checked_by})` : ''}`} value={peso(shift.opening)} />
          {shift.opening_counted != null && Number(shift.opening_counted) !== Number(shift.opening_expected) && (
            <p className="pb-1 text-xs text-amber-800">Expected {peso(shift.opening_expected)} at the start.</p>
          )}
          <Line label="+ Cash payments" value={peso(shift.cash_sales)} />
          <Line label="− Cash taken out" value={peso(shift.cash_out_total)} />
          <Line label="Should be in the drawer" value={peso(shift.expected)} strong />
          <Line label={`Counted by ${shift.closed_by}`} value={peso(shift.counted)} />
          <div className="flex items-baseline justify-between pt-1">
            <dt className="text-sm text-ink-700">Difference</dt>
            <dd className="text-[15px]"><Difference amount={shift.difference} /></dd>
          </div>
          {shift.difference_note && <p className="mt-1 rounded-lg bg-ink-50 p-2.5 text-sm text-ink-700">“{shift.difference_note}”</p>}
        </dl>

        {shift.cash_outs.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-ink-900">Cash taken out</h3>
            <ul className="mt-1 text-sm text-ink-700">
              {shift.cash_outs.map((item, i) => (
                <li key={i} className="flex justify-between gap-3 py-1"><span>{item.reason} · {item.recorded_by}</span><span className="figure">{peso(item.amount)}</span></li>
              ))}
            </ul>
          </div>
        )}

        <dl className="rounded-xl border border-ink-200 p-4">
          <Line label="Left for change" value={peso(shift.left_in_drawer)} />
          <Line label="Envelope" value={peso(shift.to_remit)} />
          <Line label={shift.received_at ? `Received by ${shift.received_by}` : 'Not received yet'} value={shift.received_at ? peso(shift.received_amount) : '—'} />
          {shift.received_note && <p className="mt-1 rounded-lg bg-ink-50 p-2.5 text-sm text-ink-700">“{shift.received_note}”</p>}
          <Line label="GCash (check in your GCash app)" value={peso(shift.gcash_sales)} />
          {Number(shift.other_sales) > 0 && <Line label="Other payments" value={peso(shift.other_sales)} />}
        </dl>
      </div>
    </Sheet>
  )
}

function ChangeFund({ amount, onClose, onSaved }) {
  const [value, setValue] = useState(String(Number(amount ?? 1000)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event) {
    event.preventDefault()
    if (value === '' || !(Number(value) >= 0)) return setError('Enter the change fund in pesos.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('save_change_fund', { p_amount: Number(value) })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
    onClose()
  }
  return (
    <Sheet title="Change fund" onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <p className="text-sm text-ink-600">The cash that stays in the drawer for change. Staff leave this much when they close a shift.</p>
        <label className="block text-sm font-medium text-ink-700">
          Amount
          <input inputMode="decimal" value={value} onChange={e => setValue(e.target.value.replace(/[^\d.]/g, ''))} className={INPUT} />
        </label>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}
