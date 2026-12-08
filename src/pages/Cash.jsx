import { useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, ChevronRight, MinusCircle, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { BUTTON, button } from '../components/orders/buttons'
import Notice from '../components/ui/Notice'
import Skeleton from '../components/ui/Skeleton'
import EmptyState from '../components/ui/EmptyState'
import ShiftBalance from '../components/cash/ShiftBalance'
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
        <h1 className="text-title text-uling">Cash</h1>
        <p className="mt-1 text-base text-muted">The cash drawer for this shift.</p>
      </header>

      {loadError ? (
        <Notice>
          {loadError}{' '}
          <button type="button" onClick={reload} className="min-h-12 font-semibold underline underline-offset-4">Try again</button>
        </Notice>
      ) : !drawer ? (
        <div role="status" aria-label="Loading the drawer" className="space-y-4">
          <Skeleton className="h-44 rounded-card" />
          <Skeleton className="h-14" />
        </div>
      ) : (
        <>
          {needsStart && <StartCheck expected={shift?.opening_expected ?? drawer.opening_expected} onDone={reload} />}

          <section aria-labelledby="shift-heading" className="rounded-card border border-line bg-surface">
            <div className="border-b border-line p-5">
              <h2 id="shift-heading" className="text-section text-uling">This shift</h2>
              {shift ? (
                <p className="mt-0.5 text-sm text-muted">
                  Started {when(shift.opened_at)}
                  {shift.opening_counted != null && <> · {shift.opening_checked_by || 'Someone'} found {peso(shift.opening_counted)} in the drawer</>}
                </p>
              ) : (
                <p className="mt-0.5 text-sm text-muted">
                  No shift open.{drawer.last_closed && <> Last closed {when(drawer.last_closed.closed_at)} by {drawer.last_closed.closed_by}.</>}
                </p>
              )}
            </div>

            {shift && (
              <dl className="grid grid-cols-3 divide-x divide-line border-b border-line text-center">
                {[['Cash', shift.payments.cash], ['GCash', shift.payments.gcash], ['Other', shift.payments.other]].map(([label, count]) => (
                  <div key={label} className="px-2 py-3">
                    <dt className="text-xs font-medium text-muted">{label} payments</dt>
                    <dd className="num text-section text-uling">{count}</dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="p-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-uling">Cash taken out</h3>
                <button type="button" onClick={() => setSheet({ kind: 'cash-out' })} className={button('secondary')}>
                  <MinusCircle size={20} aria-hidden="true" />
                  Take cash out
                </button>
              </div>
              {shift?.cash_outs?.length ? (
                <ul className="mt-3 divide-y divide-line">
                  {shift.cash_outs.map(item => (
                    <CashOutRow key={item.id} item={item} canDelete={owner} onDeleted={reload} />
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted">Record any cash you take from the drawer, such as for detergent, right when you take it.</p>
              )}
            </div>
          </section>

          {shift && (
            <button type="button" onClick={() => setSheet({ kind: 'close', shift, changeFund: drawer.change_fund })} className={`w-full ${button('primary')} ${BUTTON.counter}`}>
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
    <section aria-labelledby="start-heading" className="rounded-card border border-tina-200 bg-tina-50 p-5">
      <h2 id="start-heading" className="text-section text-uling">Start of shift</h2>
      <p className="mt-1 text-base text-uling">
        Count the change in the drawer. Is it <strong className="num">{peso(expected)}</strong>?
      </p>
      {different ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={e => { e.preventDefault(); if (amount !== '' && Number(amount) >= 0) confirm(Number(amount)) }}
        >
          <label className="block text-sm font-medium text-uling">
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
      {error && <Notice className="mt-3">{error}</Notice>}
    </section>
  )
}

// One cash out of the open shift. Owners can delete one recorded by mistake.
function CashOutRow({ item, canDelete, onDeleted }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('delete_cash_out', { p_id: item.id })
    setBusy(false)
    if (failure) {
      setError(['22023', 'P0002', '42501'].includes(failure.code) ? failure.message : 'The cash out could not be deleted. Try again.')
      return
    }
    setConfirming(false)
    onDeleted()
  }

  return (
    <li className="py-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="font-medium text-uling">{item.reason}</span>
          <span className="text-muted"> · {item.recorded_by}, {time.format(new Date(item.recorded_at))}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span className="num font-semibold text-uling">{peso(item.amount)}</span>
          {canDelete && !confirming && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              aria-label={`Delete cash out: ${item.reason}, ${peso(item.amount)}`}
              className="grid h-12 w-12 place-items-center rounded-control text-muted hover:bg-danger-bg hover:text-danger"
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          )}
        </span>
      </div>
      {confirming && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          <span className="text-uling">Delete this cash out? Expected cash goes up by <span className="num">{peso(item.amount)}</span>.</span>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={button('secondary')}>Keep</button>
          <button type="button" onClick={remove} disabled={busy} className={button('danger')}>{busy ? 'Deleting…' : 'Delete'}</button>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </li>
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
        <label className="block text-sm font-medium text-uling">
          Amount
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" className={INPUT} />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-uling">What for</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {CASH_OUT_REASONS.map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={reason === option}
                onClick={() => setReason(option)}
                className={`min-h-12 rounded-full border px-4 text-sm font-medium ${reason === option ? 'border-tina-ink bg-banlaw text-uling' : 'border-line bg-surface text-uling hover:bg-puti'}`}
              >
                {option}
              </button>
            ))}
          </div>
          <input aria-label="Or type what it was for" value={reason} onChange={e => setReason(e.target.value)} maxLength={120} placeholder="Or type what it was for" className={INPUT} />
        </fieldset>
        <p className="text-sm text-muted">Keep the receipt. This is subtracted from what the drawer should hold.</p>
        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}

function Difference({ amount }) {
  return <ShiftBalance amount={amount} />
}

function Line({ label, value, strong }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? 'border-t border-line pt-2.5 font-semibold text-uling' : 'text-uling'}`}>
      <dt className="text-sm">{label}</dt>
      <dd className="num text-sm">{value}</dd>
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
      <label className="block text-sm font-medium text-uling">
        What happened?
        <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={300} rows={2} placeholder="For example: gave ₱50 too much change" className={`${INPUT} h-auto py-2.5`} />
      </label>
      {error && <Notice>{error}</Notice>}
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
          <dl className="rounded-card border border-line p-4">
            <Line label="Change at start" value={peso(result.opening)} />
            <Line label={`+ Cash payments (${result.cash_count})`} value={peso(result.cash_sales)} />
            <Line label="− Cash taken out" value={peso(result.cash_out_total)} />
            <Line label="Should be in the drawer" value={peso(result.expected)} strong />
            <Line label="You counted" value={peso(result.counted)} />
            <div className="flex items-baseline justify-between pt-1">
              <dt className="text-sm text-uling">Difference</dt>
              <dd className="text-sm"><Difference amount={result.difference} /></dd>
            </div>
          </dl>

          {mustExplain && <ExplainDifference shiftId={result.shift_id} kind="count" onSaved={() => setExplained(true)} />}

          {!mustExplain && (
            <>
              <div className="rounded-card bg-tina-50 p-4 text-uling">
                <p className="text-sm font-medium">Put this in an envelope for the owner</p>
                <p className="num mt-1 text-money-sm">{peso(result.to_remit)}</p>
                <p className="mt-1 text-sm">Leave {peso(result.left_in_drawer)} in the drawer for change.</p>
              </div>
              {(Number(result.gcash_sales) > 0 || Number(result.other_sales) > 0) && (
                <p className="text-sm text-uling">
                  Not in the drawer:{' '}
                  {Number(result.gcash_sales) > 0 && <>GCash <strong className="num">{peso(result.gcash_sales)}</strong> ({result.gcash_count}). </>}
                  {Number(result.other_sales) > 0 && <>Other <strong className="num">{peso(result.other_sales)}</strong> ({result.other_count}). </>}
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
        <p className="text-sm text-muted">Count everything in the drawer, including the change. The app shows what it should be after you finish.</p>
        <CashCount value={count} onChange={setCount} disabled={busy} />
        <label className="block text-sm font-medium text-uling">
          Leave in the drawer for change
          <input inputMode="decimal" value={leave} onChange={e => setLeave(e.target.value.replace(/[^\d.]/g, ''))} className={INPUT} />
        </label>
        {error && <Notice>{error}</Notice>}
        <p className="text-sm text-muted">The count can’t be changed after this.</p>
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
      <section aria-labelledby="receive-heading" className="rounded-card border border-line bg-surface p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="receive-heading" className="text-section text-uling">Cash to receive</h2>
          {waiting.length > 0 && <span className="num text-section text-uling">{peso(waitingTotal)}</span>}
        </div>
        {error ? (
          <Notice className="mt-3">{error} <button type="button" onClick={onChanged} className="min-h-12 font-semibold underline underline-offset-4">Try again</button></Notice>
        ) : !history ? (
          <div role="status" aria-label="Loading" className="mt-3"><Skeleton className="h-16" /></div>
        ) : waiting.length === 0 ? (
          <p className="mt-1 text-sm text-muted">Nothing waiting. Envelopes from closed shifts show up here until you count them.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {waiting.map(shift => (
              <li key={shift.id}>
                <button type="button" onClick={() => openSheet({ kind: 'receive', shift })} className="flex min-h-12 w-full items-center gap-3 rounded-control border border-line px-4 py-3 text-left hover:bg-puti">
                  <ArrowDownToLine size={20} aria-hidden="true" className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-uling">From {shift.closed_by}</span>
                    <span className="block text-sm text-muted">Closed {when(shift.closed_at)}</span>
                  </span>
                  <span className="num shrink-0 text-sm font-semibold text-uling">{peso(shift.to_remit)}</span>
                  <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="history-heading" className="rounded-card border border-line bg-surface">
        <div className="flex items-baseline justify-between gap-3 p-5 pb-3">
          <h2 id="history-heading" className="text-section text-uling">Past shifts</h2>
          <button type="button" onClick={() => openSheet({ kind: 'change-fund' })} className="min-h-12 text-sm font-semibold text-tina-ink underline decoration-tina-200 underline-offset-4">
            Change fund {changeFund != null && peso(changeFund)}
          </button>
        </div>
        {history?.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {history.map(shift => (
              <li key={shift.id}>
                <button type="button" onClick={() => openSheet({ kind: 'details', shift })} className="flex min-h-12 w-full items-center gap-3 px-5 py-3 text-left hover:bg-puti">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-uling">{when(shift.closed_at)}</span>
                    <span className="block text-sm text-muted">
                      {shift.closed_by} · {shift.received_at ? `received ${peso(shift.received_amount)}` : 'not received yet'}
                      {shift.received_at && Math.abs(Number(shift.received_amount) - Number(shift.to_remit)) >= 0.005 && (
                        <span className={Number(shift.received_amount) < Number(shift.to_remit) ? 'font-medium text-danger' : 'font-medium text-warning'}> (envelope {Number(shift.received_amount) < Number(shift.to_remit) ? 'short' : 'over'} {peso(Math.abs(Number(shift.received_amount) - Number(shift.to_remit)))})</span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm"><Difference amount={shift.difference} /></span>
                  <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        ) : history ? (
          <EmptyState message="No closed shifts yet." />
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
          <dl className="rounded-card border border-line p-4">
            <Line label={`${shift.closed_by} put in the envelope`} value={peso(result.to_remit)} />
            <Line label="You counted" value={peso(result.received)} />
            <div className="flex items-baseline justify-between pt-1">
              <dt className="text-sm text-uling">Difference</dt>
              <dd className="text-sm"><Difference amount={result.difference} /></dd>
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
        <p className="text-sm text-muted">
          Closed {when(shift.closed_at)}. Should hold <strong className="num text-uling">{peso(shift.to_remit)}</strong>. Count what is inside.
        </p>
        <CashCount value={count} onChange={setCount} disabled={busy} />
        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Received'}</button>
      </form>
    </Sheet>
  )
}

function ShiftDetails({ shift, onClose }) {
  return (
    <Sheet title={`Shift closed ${when(shift.closed_at)}`} onClose={onClose}>
      <div className="space-y-4">
        <dl className="rounded-card border border-line p-4">
          <Line label={`Change at start${shift.opening_checked_by ? ` (checked by ${shift.opening_checked_by})` : ''}`} value={peso(shift.opening)} />
          {shift.opening_counted != null && Number(shift.opening_counted) !== Number(shift.opening_expected) && (
            <p className="pb-1 text-xs text-warning">Expected {peso(shift.opening_expected)} at the start.</p>
          )}
          <Line label="+ Cash payments" value={peso(shift.cash_sales)} />
          <Line label="− Cash taken out" value={peso(shift.cash_out_total)} />
          <Line label="Should be in the drawer" value={peso(shift.expected)} strong />
          <Line label={`Counted by ${shift.closed_by}`} value={peso(shift.counted)} />
          <div className="flex items-baseline justify-between pt-1">
            <dt className="text-sm text-uling">Difference</dt>
            <dd className="text-sm"><Difference amount={shift.difference} /></dd>
          </div>
          {shift.difference_note && <p className="mt-1 rounded-control bg-puti p-2.5 text-sm text-uling">“{shift.difference_note}”</p>}
        </dl>

        {shift.cash_outs.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-uling">Cash taken out</h3>
            <ul className="mt-1 text-sm text-uling">
              {shift.cash_outs.map((item, i) => (
                <li key={i} className="flex justify-between gap-3 py-1"><span>{item.reason} · {item.recorded_by}</span><span className="num">{peso(item.amount)}</span></li>
              ))}
            </ul>
          </div>
        )}

        <dl className="rounded-card border border-line p-4">
          <Line label="Left for change" value={peso(shift.left_in_drawer)} />
          <Line label="Envelope" value={peso(shift.to_remit)} />
          <Line label={shift.received_at ? `Received by ${shift.received_by}` : 'Not received yet'} value={shift.received_at ? peso(shift.received_amount) : '—'} />
          {shift.received_note && <p className="mt-1 rounded-control bg-puti p-2.5 text-sm text-uling">“{shift.received_note}”</p>}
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
        <p className="text-sm text-muted">The cash that stays in the drawer for change. Staff leave this much when they close a shift.</p>
        <label className="block text-sm font-medium text-uling">
          Amount
          <input inputMode="decimal" value={value} onChange={e => setValue(e.target.value.replace(/[^\d.]/g, ''))} className={INPUT} />
        </label>
        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  )
}
