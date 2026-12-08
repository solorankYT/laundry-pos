import { useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowLeft, Check, ChevronRight, CircleCheck, MinusCircle, Trash2, TrendingDown, TrendingUp } from 'lucide-react'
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
import { BILLS, countPayload, countTotal, emptyCount } from '../components/cash/cashMath'

const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' })
const when = (value) => `${day.format(new Date(value))}, ${time.format(new Date(value))}`

const CASH_OUT_REASONS = ['Detergent', 'Fabric softener', 'Plastic bags', 'Water', 'Load / fare']
const pesoInput = (text) => text.replace(/[^\d.]/g, '')
const MONEY_INPUT = 'num h-14 w-full rounded-control border border-line bg-surface pl-9 pr-3.5 text-title text-uling placeholder:text-muted outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink'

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
        <p className="mt-1 text-base text-muted">Follow the steps below every shift. The app tells you what to do next.</p>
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
                  <h2 id="shift-heading" className="text-section text-uling">Your shift is open</h2>
                  <p className="mt-0.5 text-sm text-muted">
                    Started {when(shift.opened_at)}. {shift.opening_checked_by || 'Someone'} counted {peso(shift.opening_counted)} at the start.
                  </p>
                </div>

                <div className="border-b border-line px-5 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">Payments so far</p>
                  <dl className="grid grid-cols-3 divide-x divide-line text-center">
                    {[['Cash', shift.payments.cash], ['GCash', shift.payments.gcash], ['Other', shift.payments.other]].map(([label, count]) => (
                      <div key={label} className="px-2 py-3">
                        <dt className="text-xs font-medium text-muted">{label}</dt>
                        <dd className="num text-section text-uling">{count}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="space-y-3 p-5">
                  <div>
                    <h3 className="text-base font-semibold text-uling">Did you take money from the drawer?</h3>
                    <p className="mt-0.5 text-sm text-muted">
                      For example, to buy detergent or plastic bags. Write it down <strong className="text-uling">right away</strong> so the count at the end is correct.
                    </p>
                  </div>
                  <button type="button" onClick={() => setSheet({ kind: 'cash-out' })} className={`w-full ${button('secondary')}`}>
                    <MinusCircle size={20} aria-hidden="true" />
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
                <h2 id="end-heading" className="text-section text-uling">Count the money and hand it over</h2>
                <p className="mt-1 text-sm text-muted">Tap the button when you are going home. The app will guide you one step at a time.</p>
                <button type="button" onClick={() => setSheet({ kind: 'close', shift, changeFund: drawer.change_fund })} className={`mt-4 w-full ${button('primary')} ${BUTTON.counter}`}>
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
      {sheet?.kind === 'close' && <CloseShift shift={sheet.shift} changeFund={sheet.changeFund} onClose={close} onSaved={reload} />}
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

// A numbered instruction list in big, plain words.
function Instructions({ items }) {
  return (
    <ol className="space-y-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3 text-base text-uling">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-tina text-sm font-bold text-white" aria-hidden="true">{i + 1}</span>
          <span className="pt-0.5">{item}</span>
        </li>
      ))}
    </ol>
  )
}

function MoneyField({ label, hint, value, onChange, autoFocus }) {
  return (
    <label className="block">
      <span className="block text-base font-semibold text-uling">{label}</span>
      {hint && <span className="block text-sm text-muted">{hint}</span>}
      <span className="relative mt-1.5 block">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-section text-muted" aria-hidden="true">₱</span>
        <input inputMode="decimal" value={value} onChange={e => onChange(pesoInput(e.target.value))} autoFocus={autoFocus} placeholder="0" className={MONEY_INPUT} />
      </span>
    </label>
  )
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
        <h2 id="start-heading" className="text-section text-uling">Count the change in the drawer</h2>
        {lastClosed && <p className="mt-0.5 text-sm text-muted">The last shift was closed by {lastClosed.closed_by}, {when(lastClosed.closed_at)}.</p>}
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
            hint="That is OK. Type the amount you really counted. The owner will see it."
            value={amount}
            onChange={setAmount}
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setDifferent(false)} disabled={busy} className={`${button('secondary')} ${BUTTON.counter}`}>
              <ArrowLeft size={20} aria-hidden="true" /> Back
            </button>
            <button type="submit" disabled={busy || amount === ''} className={`${button('primary')} ${BUTTON.counter}`}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="rounded-card bg-tina-50 p-4 text-center text-lg text-uling">
            Is it exactly <strong className="num text-title">{peso(expected)}</strong>?
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => confirm(Number(expected))} disabled={busy} className={`${button('primary')} ${BUTTON.counter}`}>
              <Check size={20} aria-hidden="true" /> {busy ? 'Saving…' : `Yes, it is ${peso(expected)}`}
            </button>
            <button type="button" onClick={() => setDifferent(true)} disabled={busy} className={`${button('secondary')} ${BUTTON.counter}`}>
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
        <MoneyField label="1. How much did you take?" value={amount} onChange={setAmount} autoFocus />
        <fieldset>
          <legend className="text-base font-semibold text-uling">2. What did you buy?</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {CASH_OUT_REASONS.map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={reason === option}
                onClick={() => setReason(option)}
                className={`inline-flex min-h-12 items-center gap-1.5 rounded-full border px-4 text-sm font-medium ${reason === option ? 'border-tina-ink bg-banlaw text-uling' : 'border-line bg-surface text-uling hover:bg-puti'}`}
              >
                {reason === option && <Check size={16} strokeWidth={3} aria-hidden="true" />}
                {option}
              </button>
            ))}
          </div>
          <input aria-label="Something else? Type it here" value={reason} onChange={e => setReason(e.target.value)} maxLength={120} placeholder="Something else? Type it here" className={INPUT} />
        </fieldset>
        <Notice tone="info">
          <strong>Keep the receipt</strong> and give it to the owner.
        </Notice>
        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')} ${BUTTON.counter}`}>
          {busy ? 'Saving…' : ready ? `Save ${peso(Number(amount))} for ${reason.trim()}` : 'Save'}
        </button>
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

// A big, plain-words result of a count: correct, short or over.
function BalanceBanner({ difference }) {
  const value = Number(difference)
  const [tone, Icon, title, detail] = Math.abs(value) < 0.005
    ? ['bg-success-bg text-success', CircleCheck, 'The money is correct', 'What you counted matches what should be in the drawer.']
    : value < 0
      ? ['bg-danger-bg text-danger', TrendingDown, `Short by ${peso(Math.abs(value))}`, `There is ${peso(Math.abs(value))} less than there should be.`]
      : ['bg-warning-bg text-warning', TrendingUp, `Over by ${peso(value)}`, `There is ${peso(value)} more than there should be.`]
  return (
    <div role="status" className={`flex items-start gap-3 rounded-card p-4 ${tone}`}>
      <Icon size={28} strokeWidth={2} aria-hidden="true" className="shrink-0" />
      <div>
        <p className="text-section">{title}</p>
        <p className="mt-0.5 text-sm">{detail}</p>
      </div>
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
      <label className="block">
        <span className="block text-base font-semibold text-uling">What happened?</span>
        <span className="block text-sm text-muted">Write it in your own words. You need to do this before you can finish.</span>
        <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={300} rows={3} placeholder="For example: gave ₱50 too much change, or forgot to write down money for detergent" className={`${INPUT} h-auto py-2.5`} />
      </label>
      {error && <Notice>{error}</Notice>}
      <button type="button" onClick={save} disabled={busy} className={`w-full ${button('primary')} ${BUTTON.counter}`}>{busy ? 'Saving…' : 'Save and continue'}</button>
    </div>
  )
}

function WizardStep({ n, of, title, children }) {
  return (
    <div className="space-y-4">
      <div>
        <div className="flex gap-1.5" aria-hidden="true">
          {Array.from({ length: of }, (_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i < n ? 'bg-tina' : 'bg-line'}`} />
          ))}
        </div>
        <p className="mt-3 text-sm font-semibold text-tina-ink">Step {n} of {of}</p>
        <h3 className="text-section text-uling">{title}</h3>
      </div>
      {children}
    </div>
  )
}

// End of shift, one step at a time: take the money out, count it, check, then see what goes in the envelope.
function CloseShift({ shift, changeFund, onClose, onSaved }) {
  const fund = Number(changeFund ?? 0)
  const [step, setStep] = useState('prepare')
  const [count, setCount] = useState(emptyCount)
  const [leave, setLeave] = useState('')
  const [editLeave, setEditLeave] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [explained, setExplained] = useState(false)
  const total = countTotal(count)
  const keep = editLeave ? (leave === '' ? NaN : Number(leave)) : Math.min(fund, total)
  const leaveOk = keep >= 0 && keep <= total

  async function submit() {
    if (!(total > 0)) return setError('Count the money first.')
    if (!leaveOk) return setError(`The change to leave must be between ₱0 and ${peso(total)}.`)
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
    const toRemit = Number(result.to_remit)
    return (
      <Sheet title="Shift closed" onClose={onClose} busy={mustExplain}>
        <div className="space-y-5">
          <BalanceBanner difference={result.difference} />

          {mustExplain ? (
            <ExplainDifference shiftId={result.shift_id} kind="count" onSaved={() => setExplained(true)} />
          ) : (
            <div className="space-y-3">
              <h3 className="text-section text-uling">What to do now</h3>
              <Instructions items={[
                toRemit > 0
                  ? <>Put <strong className="num">{peso(toRemit)}</strong> in an envelope.</>
                  : <>Nothing goes in the envelope this time.</>,
                <>Leave <strong className="num">{peso(result.left_in_drawer)}</strong> in the drawer for change.</>,
                toRemit > 0 ? 'Give the envelope to the owner.' : 'You are done. Thank you!',
              ]} />
              {(Number(result.gcash_sales) > 0 || Number(result.other_sales) > 0) && (
                <p className="rounded-control bg-puti p-3 text-sm text-uling">
                  GCash and other payments are not in the drawer, so they are not in the envelope.{' '}
                  {Number(result.gcash_sales) > 0 && <>GCash: <strong className="num">{peso(result.gcash_sales)}</strong> ({result.gcash_count}). </>}
                  {Number(result.other_sales) > 0 && <>Other: <strong className="num">{peso(result.other_sales)}</strong> ({result.other_count}). </>}
                  The owner checks these.
                </p>
              )}
            </div>
          )}

          <details open={off} className="rounded-card border border-line p-4">
            <summary className="min-h-6 cursor-pointer text-sm font-semibold text-uling">How the app got this</summary>
            <dl className="mt-2">
              <Line label="Change at the start" value={peso(result.opening)} />
              <Line label={`+ Cash payments (${result.cash_count})`} value={peso(result.cash_sales)} />
              <Line label="− Money taken out" value={peso(result.cash_out_total)} />
              <Line label="Should be in the drawer" value={peso(result.expected)} strong />
              <Line label="You counted" value={peso(result.counted)} />
              <div className="flex items-baseline justify-between pt-1">
                <dt className="text-sm text-uling">Difference</dt>
                <dd className="text-sm"><Difference amount={result.difference} /></dd>
              </div>
            </dl>
          </details>

          {!mustExplain && <button type="button" onClick={onClose} className={`w-full ${button('primary')} ${BUTTON.counter}`}>Done</button>}
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet title="End my shift" onClose={onClose} busy={busy}>
      {step === 'prepare' && (
        <WizardStep n={1} of={3} title="Take out all the money">
          <Instructions items={[
            <>Take <strong>all</strong> the money out of the drawer, including the change.</>,
            <>Sort the bills into piles: {BILLS.map(bill => `₱${bill.toLocaleString('en-PH')}`).join(', ')}.</>,
            'Put all the coins together.',
          ]} />
          <Notice tone="info">Count only the real money in the drawer. Do not count GCash.</Notice>
          <button type="button" onClick={() => setStep('count')} className={`w-full ${button('primary')} ${BUTTON.counter}`}>
            I am ready, start counting
          </button>
        </WizardStep>
      )}

      {step === 'count' && (
        <WizardStep n={2} of={3} title="Count each pile">
          <p className="text-base text-uling">For each bill, type how many you have, or tap <strong>+</strong> once for every bill.</p>
          <CashCount value={count} onChange={next => { setCount(next); setError('') }} disabled={busy} />
          {error && <Notice>{error}</Notice>}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={() => setStep('prepare')} className={`${button('secondary')} ${BUTTON.counter}`}>
              <ArrowLeft size={20} aria-hidden="true" /> Back
            </button>
            <button
              type="button"
              onClick={() => { if (!(total > 0)) return setError('Count the money first. Type how many of each bill you have.'); setError(''); setStep('confirm') }}
              className={`${button('primary')} ${BUTTON.counter}`}
            >
              Next
            </button>
          </div>
        </WizardStep>
      )}

      {step === 'confirm' && (
        <WizardStep n={3} of={3} title="Check and finish">
          <div className="divide-y divide-line overflow-hidden rounded-card border border-line">
            <div className="flex items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm text-muted">You counted</p>
                <p className="num text-title text-uling">{peso(total)}</p>
              </div>
              <button type="button" onClick={() => setStep('count')} disabled={busy} className="min-h-12 text-sm font-semibold text-tina-ink underline underline-offset-4">Count again</button>
            </div>
            <div className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-muted">Leave in the drawer for change</p>
                  <p className="num text-section text-uling">{leaveOk ? peso(keep) : '—'}</p>
                </div>
                {!editLeave && (
                  <button type="button" onClick={() => { setEditLeave(true); setLeave(String(keep)) }} disabled={busy} className="min-h-12 text-sm font-semibold text-tina-ink underline underline-offset-4">Change</button>
                )}
              </div>
              {editLeave && (
                <div className="mt-2">
                  <MoneyField label="How much will you leave?" hint={`Usually ${peso(fund)}. Change it only if the owner told you to.`} value={leave} onChange={value => { setLeave(value); setError('') }} autoFocus />
                </div>
              )}
            </div>
            <div className="bg-tina-50 p-4">
              <p className="text-sm font-medium text-uling">Put in the envelope for the owner</p>
              <p className="num text-title text-uling">{leaveOk ? peso(total - keep) : '—'}</p>
            </div>
          </div>
          <Notice tone="warning">Check the numbers. After you tap Finish, the count can’t be changed.</Notice>
          {error && <Notice>{error}</Notice>}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={() => setStep('count')} disabled={busy} className={`${button('secondary')} ${BUTTON.counter}`}>
              <ArrowLeft size={20} aria-hidden="true" /> Back
            </button>
            <button type="button" onClick={submit} disabled={busy || !leaveOk} className={`${button('primary')} ${BUTTON.counter}`}>
              {busy ? 'Closing the shift…' : 'Finish'}
            </button>
          </div>
        </WizardStep>
      )}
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
