import { useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowLeft, Check, ChevronRight, MinusCircle, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { BUTTON, button } from '../components/orders/buttons'
import Notice from '../components/ui/Notice'
import Skeleton from '../components/ui/Skeleton'
import EmptyState from '../components/ui/EmptyState'
import { peso } from '../components/orders/orderData'
import Sheet from '../components/settings/Sheet'
import { INPUT, saveError } from '../components/settings/forms'
import CashCount from '../components/cash/CashCount'
import { countPayload, emptyCount } from '../components/cash/cashMath'
import EndShift from '../components/cash/EndShift'
import { BIG_PRIMARY, BIG_SECONDARY } from '../components/cash/cashStyles'
import { Difference, ExplainDifference, Instructions, Line, MoneyField } from '../components/cash/CashParts'

const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' })
const when = (value) => `${day.format(new Date(value))}, ${time.format(new Date(value))}`

const CASH_OUT_REASONS = ['Detergent', 'Fabric softener', 'Plastic bags', 'Water', 'Load / fare']

// The cash drawer, as three steps staff follow every shift:
// 1. count the change at the start, 2. write down money taken out, 3. count and hand over at the end.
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
  const cashOuts = shift?.cash_outs ?? []
  const cashOutTotal = cashOuts.reduce((sum, item) => sum + Number(item.amount), 0)

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-title text-uling">Cash</h1>
        <p className="mt-1 text-lg text-muted">Do the steps below every shift. The app tells you what to do.</p>
      </header>

      {loadError ? (
        <Notice>
          {loadError}{' '}
          <button type="button" onClick={reload} className="min-h-12 font-semibold underline underline-offset-4">Try again</button>
        </Notice>
      ) : !drawer ? (
        <div role="status" aria-label="Loading the drawer" className="space-y-4">
          <Skeleton className="h-20" />
          <Skeleton className="h-44 rounded-card" />
        </div>
      ) : (
        <>
          <Steps current={needsStart ? 1 : 2} />

          {needsStart ? (
            <StartCheck expected={shift?.opening_expected ?? drawer.opening_expected} lastClosed={drawer.last_closed} onDone={reload} />
          ) : (
            <>
              <section aria-labelledby="shift-heading" className="rounded-card border-2 border-tina-ink bg-surface">
                <div className="border-b border-line p-5">
                  <StepLabel n={2}>While you work</StepLabel>
                  <h2 id="shift-heading" className="text-title text-uling">Your shift is open</h2>
                  <p className="mt-1 text-base text-muted">
                    Started {when(shift.opened_at)}. {shift.opening_checked_by || 'Someone'} counted {peso(shift.opening_counted)} at the start.
                  </p>
                </div>

                {owner && <div className="border-b border-line px-5 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">Payments so far</p>
                  <dl className="grid grid-cols-3 divide-x divide-line text-center">
                    {[['Cash', shift.payments.cash], ['GCash', shift.payments.gcash], ['Other', shift.payments.other]].map(([label, count]) => (
                      <div key={label} className="px-2 py-3">
                        <dt className="text-xs font-medium text-muted">{label}</dt>
                        <dd className="num text-section text-uling">{count}</dd>
                      </div>
                    ))}
                  </dl>
                </div>}

                <div className="space-y-3 p-5">
                  <div>
                    <h3 className="text-section text-uling">Did you take money from the drawer?</h3>
                    <p className="mt-1 text-base text-muted">
                      For example, to buy detergent. Tap the button <strong className="text-uling">right away</strong>, so the money adds up at the end.
                    </p>
                  </div>
                  <button type="button" onClick={() => setSheet({ kind: 'cash-out' })} className={`w-full ${BIG_SECONDARY}`}>
                    <MinusCircle size={24} aria-hidden="true" className="shrink-0" />
                    I took money from the drawer
                  </button>
                  {cashOuts.length > 0 && (
                    <div>
                      <ul className="divide-y divide-line">
                        {cashOuts.map(item => (
                          <CashOutRow key={item.id} item={item} canDelete={owner} onDeleted={reload} />
                        ))}
                      </ul>
                      <p className="flex justify-between border-t border-line pt-2 text-sm font-semibold text-uling">
                        <span>Total taken out</span>
                        <span className="num">{peso(cashOutTotal)}</span>
                      </p>
                    </div>
                  )}
                </div>
              </section>

              <section aria-labelledby="end-heading" className="rounded-card border border-line bg-surface p-5">
                <StepLabel n={3}>When your shift is over</StepLabel>
                <h2 id="end-heading" className="text-title text-uling">Going home?</h2>
                <p className="mt-1 text-base text-muted">Tap the button. The app will help you count the money, one step at a time.</p>
                <button type="button" onClick={() => setSheet({ kind: 'close', shift, changeFund: drawer.change_fund })} className={`mt-4 w-full ${BIG_PRIMARY}`}>
                  End my shift
                </button>
              </section>
            </>
          )}
        </>
      )}

      {owner && <OwnerCash version={version} onChanged={reload} changeFund={drawer?.change_fund} openSheet={setSheet} />}

      {sheet?.kind === 'cash-out' && <CashOut onClose={close} onSaved={reload} />}
      {/* The sheet keeps its own copy: after closing, the drawer reloads with no open shift. */}
      {sheet?.kind === 'close' && <EndShift shift={sheet.shift} changeFund={sheet.changeFund} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'receive' && <ReceiveCash shift={sheet.shift} onClose={close} onSaved={reload} />}
      {sheet?.kind === 'details' && <ShiftDetails shift={sheet.shift} onClose={close} />}
      {sheet?.kind === 'change-fund' && <ChangeFund amount={drawer?.change_fund} onClose={close} onSaved={reload} />}
    </div>
  )
}

const STEPS = ['Count the change', 'Work your shift', 'Count and hand over']

// Where the staff member is in their shift: done steps get a check, the current one is highlighted.
function Steps({ current }) {
  return (
    <ol aria-label="Shift steps" className="grid grid-cols-3 gap-2">
      {STEPS.map((label, i) => {
        const n = i + 1
        const done = n < current
        const now = n === current
        return (
          <li
            key={label}
            aria-current={now ? 'step' : undefined}
            className={`rounded-control border p-3 ${now ? 'border-tina-ink bg-tina-50' : 'border-line bg-surface'}`}
          >
            <span className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${done ? 'bg-success text-surface' : now ? 'bg-tina text-white' : 'bg-puti text-muted ring-1 ring-inset ring-line'}`}>
              {done ? <Check size={18} strokeWidth={3} aria-label="Done" /> : n}
            </span>
            <span className={`mt-1.5 block text-sm leading-tight ${now ? 'font-semibold text-uling' : 'text-muted'}`}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

function StepLabel({ n, children }) {
  return <p className="mb-0.5 text-sm font-semibold text-tina-ink">Step {n} · {children}</p>
}

function StartCheck({ expected, lastClosed, onDone }) {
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
    <section aria-labelledby="start-heading" className="space-y-4 rounded-card border-2 border-tina-ink bg-surface p-5">
      <div>
        <StepLabel n={1}>Before you start working</StepLabel>
        <h2 id="start-heading" className="text-title text-uling">Count the money in the drawer</h2>
        {lastClosed && <p className="mt-1 text-sm text-muted">The last shift was closed by {lastClosed.closed_by}, {when(lastClosed.closed_at)}.</p>}
      </div>

      <Instructions items={[
        'Open the cash drawer.',
        'Count all the money inside, bills and coins.',
      ]} />

      {different ? (
        <form
          className="space-y-3"
          onSubmit={e => { e.preventDefault(); if (amount !== '' && Number(amount) >= 0) confirm(Number(amount)) }}
        >
          <MoneyField
            label="How much did you count?"
            hint="That is OK. Type the amount you counted."
            value={amount}
            onChange={setAmount}
            autoFocus
          />
          <div className="grid gap-2">
            <button type="submit" disabled={busy || amount === ''} className={BIG_PRIMARY}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setDifferent(false)} disabled={busy} className={BIG_SECONDARY}>
              <ArrowLeft size={22} aria-hidden="true" /> Back
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="rounded-card bg-tina-50 p-4 text-center text-lg text-uling">
            Is it exactly<br /><strong className="num text-money-sm">{peso(expected)}?</strong>
          </p>
          <div className="grid gap-2">
            <button type="button" onClick={() => confirm(Number(expected))} disabled={busy} className={BIG_PRIMARY}>
              <Check size={22} aria-hidden="true" /> {busy ? 'Saving…' : `Yes, it is ${peso(expected)}`}
            </button>
            <button type="button" onClick={() => setDifferent(true)} disabled={busy} className={BIG_SECONDARY}>
              No, it is a different amount
            </button>
          </div>
        </>
      )}
      {error && <Notice>{error}</Notice>}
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
          <span className="block font-medium text-uling">{item.reason}</span>
          <span className="block text-muted">{item.recorded_by}, {time.format(new Date(item.recorded_at))}</span>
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
  const ready = Number(amount) > 0 && reason.trim()

  async function save(event) {
    event.preventDefault()
    if (!(Number(amount) > 0)) return setError('Type how much money you took.')
    if (!reason.trim()) return setError('Tap what you bought, or type it.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('record_cash_out', { p_amount: Number(amount), p_reason: reason.trim() })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
    onClose()
  }

  return (
    <Sheet title="Money taken from the drawer" onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-5" noValidate>
        <MoneyField label="1. How much money did you take?" value={amount} onChange={setAmount} autoFocus />
        <fieldset>
          <legend className="text-lg font-semibold text-uling">2. What did you buy?</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {CASH_OUT_REASONS.map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={reason === option}
                onClick={() => setReason(option)}
                className={`inline-flex min-h-14 items-center justify-center gap-1.5 rounded-control border-2 px-3 text-base font-medium ${reason === option ? 'border-tina-ink bg-banlaw text-uling' : 'border-line bg-surface text-uling hover:bg-puti'}`}
              >
                {reason === option && <Check size={16} strokeWidth={3} aria-hidden="true" />}
                {option}
              </button>
            ))}
          </div>
          <input aria-label="Something else? Type it here" value={CASH_OUT_REASONS.includes(reason) ? '' : reason} onChange={e => setReason(e.target.value)} maxLength={120} placeholder="Something else? Type it here" className={`${INPUT} h-14 text-lg`} />
        </fieldset>
        <Notice tone="info">
          <span className="text-base"><strong>Keep the receipt</strong> and give it to the owner.</span>
        </Notice>
        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className={`w-full ${BIG_PRIMARY}`}>
          {busy ? 'Saving…' : ready ? `Save ${peso(Number(amount))} for ${reason.trim()}` : 'Save'}
        </button>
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
