import { useState } from 'react'
import { ArrowLeft, Check, Minus, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import Notice from '../ui/Notice'
import Sheet from '../settings/Sheet'
import { saveError } from '../settings/forms'
import { peso } from '../orders/orderData'
import { BILLS, countPayload } from './cashMath'
import { BIG_PRIMARY, BIG_SECONDARY } from './cashStyles'
import { BalanceBanner, Difference, ExplainDifference, Instructions, Line, MoneyField } from './CashParts'

// Each bill's colour, so the screen looks like the bill in the staff member's hand.
const BILL_LOOK = {
  1000: { background: '#3B7DD8', color: '#FFFFFF' },
  500: { background: '#E8C33A', color: '#101218' },
  200: { background: '#2F8F5B', color: '#FFFFFF' },
  100: { background: '#8E6BB8', color: '#FFFFFF' },
  50: { background: '#C93C36', color: '#FFFFFF' },
  20: { background: '#E8873A', color: '#101218' },
}

// Coins are counted by kind too, so nobody has to add them up in their head.
const COINS = [
  { key: 'c20', value: 20, label: '₱20 coin' },
  { key: 'c10', value: 10, label: '₱10 coin' },
  { key: 'c5', value: 5, label: '₱5 coin' },
  { key: 'c1', value: 1, label: '₱1 coin' },
  { key: 'c025', value: 0.25, label: '25 sentimo' },
]

const SHORT_REASONS = [
  'I gave too much change',
  'I took money out but did not write it down',
  'A customer did not pay the full amount',
  'I made a mistake counting',
  'I don’t know',
]
const OVER_REASONS = [
  'I gave too little change',
  'A customer paid but it was not put in the app',
  'I made a mistake counting',
  'I don’t know',
]

// The screens, in order: get ready, one screen per bill, coins, then check.
const SCREENS = ['prepare', ...BILLS.map(bill => `bill-${bill}`), 'coins', 'review']

const fmt = (bill) => `₱${bill.toLocaleString('en-PH')}`
const howMany = (n) => Math.max(0, Math.trunc(Number(n) || 0))

// End of shift, one question per screen, in big plain words. After closing it says
// exactly what goes in the envelope and what stays in the drawer.
export default function EndShift({ shift, changeFund, onClose, onSaved }) {
  const fund = Number(changeFund ?? 0)
  const [screen, setScreen] = useState('prepare')
  const [fixing, setFixing] = useState(false)
  const [bills, setBills] = useState(() => Object.fromEntries(BILLS.map(bill => [bill, 0])))
  const [coins, setCoins] = useState(() => Object.fromEntries(COINS.map(coin => [coin.key, 0])))
  const [editLeave, setEditLeave] = useState(false)
  const [leave, setLeave] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [explained, setExplained] = useState(false)

  const coinTotal = Math.round(COINS.reduce((sum, coin) => sum + coin.value * howMany(coins[coin.key]), 0) * 100) / 100
  const billTotal = BILLS.reduce((sum, bill) => sum + bill * howMany(bills[bill]), 0)
  const total = billTotal + coinTotal
  const keep = editLeave ? (leave === '' ? NaN : Number(leave)) : Math.min(fund, total)
  const leaveOk = keep >= 0 && keep <= total
  const started = total > 0 || screen !== 'prepare'

  const position = SCREENS.indexOf(screen)
  const go = (next) => { setError(''); setScreen(next) }
  const next = () => go(fixing ? 'review' : SCREENS[position + 1])
  const back = () => go(fixing ? 'review' : SCREENS[position - 1])
  const fix = (target) => { setFixing(true); go(target) }

  async function submit() {
    if (!(total > 0)) return setError('You have not counted any money yet.')
    if (!leaveOk) return setError(`The change to leave must be between ₱0 and ${peso(total)}.`)
    setBusy(true)
    setError('')
    const { data, error: failure } = await supabase.rpc('close_shift', {
      p_shift_id: shift.id, p_denominations: countPayload({ ...bills, coins: coinTotal }), p_left_in_drawer: keep,
    })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    setResult(data)
    onSaved()
  }

  if (result) return <Finished result={result} explained={explained} onExplained={() => setExplained(true)} onClose={onClose} />

  return (
    <Sheet title="End my shift" onClose={onClose} busy={busy} keepOpen={started}>
      <Progress position={position} screen={screen} />

      {screen === 'prepare' && (
        <div className="space-y-5">
          <h3 className="text-title text-uling">Get the money ready</h3>
          <Instructions items={[
            <>Take <strong>all</strong> the money out of the drawer.</>,
            'Make a pile for each kind of bill.',
            'Put all the coins together.',
          ]} />
          <Notice tone="info"><span className="text-base">Only count real money. Do not count GCash.</span></Notice>
          <button type="button" onClick={next} className={`w-full ${BIG_PRIMARY}`}>I am ready</button>
        </div>
      )}

      {screen.startsWith('bill-') && (() => {
        const bill = Number(screen.slice(5))
        const n = howMany(bills[bill])
        return (
          <div className="space-y-5 text-center">
            <BillPicture bill={bill} />
            <h3 className="text-title text-uling">How many {fmt(bill)} bills?</h3>
            <BigStepper
              label={`${fmt(bill)} bills`}
              value={bills[bill]}
              onChange={value => setBills(current => ({ ...current, [bill]: value }))}
            />
            <p className="min-h-7 text-lg text-uling" aria-live="polite">
              {n > 0 && <>{n} × {fmt(bill)} = <strong className="num">{peso(n * bill)}</strong></>}
            </p>
            <div className="grid gap-2">
              <button type="button" onClick={next} className={BIG_PRIMARY}>
                {fixing ? 'Done' : n > 0 ? 'Next' : `I have no ${fmt(bill)} bills`}
              </button>
              <button type="button" onClick={back} className={BIG_SECONDARY}>
                <ArrowLeft size={22} aria-hidden="true" /> Back
              </button>
            </div>
          </div>
        )
      })()}

      {screen === 'coins' && (
        <div className="space-y-4">
          <h3 className="text-title text-uling">How many coins of each kind?</h3>
          <p className="text-base text-muted">Tap + for each coin, or type the number. Skip the ones you don’t have.</p>
          <ul className="space-y-2">
            {COINS.map(coin => (
              <li key={coin.key} className="flex items-center gap-2">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-2 border-line bg-puti text-xs font-bold text-uling" aria-hidden="true">
                  {coin.value >= 1 ? `₱${coin.value}` : '25¢'}
                </span>
                <span className="min-w-0 flex-1 text-base font-semibold text-uling">{coin.label}</span>
                <SmallStepper
                  label={coin.label}
                  value={coins[coin.key]}
                  onChange={value => setCoins(current => ({ ...current, [coin.key]: value }))}
                />
              </li>
            ))}
          </ul>
          <p className="flex items-baseline justify-between rounded-card bg-puti px-4 py-3">
            <span className="text-lg font-semibold text-uling">All coins</span>
            <span className="num text-title text-uling">{peso(coinTotal)}</span>
          </p>
          <div className="grid gap-2">
            <button type="button" onClick={next} className={BIG_PRIMARY}>{fixing ? 'Done' : coinTotal > 0 ? 'Next' : 'I have no coins'}</button>
            <button type="button" onClick={back} className={BIG_SECONDARY}><ArrowLeft size={22} aria-hidden="true" /> Back</button>
          </div>
        </div>
      )}

      {screen === 'review' && (
        <div className="space-y-4">
          <h3 className="text-title text-uling">Is this right?</h3>
          <ul className="divide-y divide-line rounded-card border border-line">
            {BILLS.filter(bill => howMany(bills[bill]) > 0).map(bill => (
              <ReviewRow key={bill} label={`${howMany(bills[bill])} × ${fmt(bill)}`} amount={bill * howMany(bills[bill])} swatch={BILL_LOOK[bill].background} onFix={() => fix(`bill-${bill}`)} />
            ))}
            {coinTotal > 0 && <ReviewRow label="Coins" amount={coinTotal} onFix={() => fix('coins')} />}
            {total === 0 && <li className="p-4 text-base text-muted">You did not count any money.</li>}
          </ul>
          <p className="rounded-card bg-tina-50 px-4 py-4 text-center">
            <span className="block text-lg font-semibold text-uling">Total money</span>
            <span className="num text-money-sm text-uling">{peso(total)}</span>
          </p>
          {total === 0 ? (
            <button type="button" onClick={() => { setFixing(false); go(SCREENS[1]) }} className={`w-full ${BIG_PRIMARY}`}>Count again</button>
          ) : (
            <>
              <div className="rounded-card border border-line p-4">
                <p className="text-base text-uling">Leave <strong className="num">{leaveOk ? peso(keep) : '—'}</strong> in the drawer for change.</p>
                {editLeave ? (
                  <div className="mt-3">
                    <MoneyField label="How much will you leave?" hint={`Usually ${peso(fund)}.`} value={leave} onChange={value => { setLeave(value); setError('') }} autoFocus />
                  </div>
                ) : (
                  <button type="button" onClick={() => { setEditLeave(true); setLeave(String(keep)) }} className="mt-1 min-h-12 text-sm font-semibold text-tina-ink underline underline-offset-4">
                    The owner told me to leave a different amount
                  </button>
                )}
              </div>
              <Notice tone="warning"><span className="text-base">After you tap the blue button, the count can’t be changed.</span></Notice>
              {error && <Notice>{error}</Notice>}
              <div className="grid gap-2">
                <button type="button" onClick={submit} disabled={busy || !leaveOk} className={BIG_PRIMARY}>
                  {busy ? 'Closing your shift…' : <><Check size={22} aria-hidden="true" /> Yes, this is right</>}
                </button>
                <button type="button" onClick={() => { setFixing(false); go(SCREENS[1]) }} disabled={busy} className={BIG_SECONDARY}>No, count again</button>
              </div>
            </>
          )}
        </div>
      )}
    </Sheet>
  )
}

function Progress({ position, screen }) {
  const label = screen === 'prepare' ? 'Get ready'
    : screen === 'coins' ? 'Counting coins'
      : screen === 'review' ? 'Last step'
        : `Counting bills: ${position} of ${BILLS.length}`
  return (
    <div className="mb-5">
      <div className="h-2.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <div className="h-full rounded-full bg-tina transition-all" style={{ width: `${((position + 1) / SCREENS.length) * 100}%` }} />
      </div>
      <p className="mt-2 text-base font-semibold text-tina-ink">{label}</p>
    </div>
  )
}

function BillPicture({ bill }) {
  const look = BILL_LOOK[bill]
  return (
    <div className="mx-auto flex h-24 w-56 items-center justify-center rounded-lg shadow-raised ring-4 ring-inset ring-white/30" style={look} aria-hidden="true">
      <span className="num text-money-sm">{fmt(bill)}</span>
    </div>
  )
}

function BigStepper({ label, value, onChange }) {
  const n = howMany(value)
  const STEP = 'grid h-20 w-20 shrink-0 place-items-center rounded-card border-2 border-line bg-surface text-uling hover:bg-puti active:bg-tina-50 disabled:opacity-30'
  return (
    <div className="flex items-center justify-center gap-3">
      <button type="button" onClick={() => onChange(Math.max(0, n - 1))} disabled={n === 0} aria-label={`One less: ${label}`} className={STEP}>
        <Minus size={32} aria-hidden="true" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={`How many ${label}`}
        value={value === 0 ? '' : value}
        placeholder="0"
        onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
        onBlur={e => onChange(Number(e.target.value) || 0)}
        onFocus={e => e.target.select()}
        className="num h-20 w-24 rounded-card border-2 border-line bg-surface text-center text-money-sm text-uling outline-none placeholder:text-muted focus:border-tina-ink"
      />
      <button type="button" onClick={() => onChange(n + 1)} aria-label={`One more: ${label}`} className={STEP}>
        <Plus size={32} aria-hidden="true" />
      </button>
    </div>
  )
}

function SmallStepper({ label, value, onChange }) {
  const n = howMany(value)
  const STEP = 'grid h-12 w-12 shrink-0 place-items-center rounded-control border-2 border-line bg-surface text-uling hover:bg-puti disabled:opacity-30'
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <button type="button" onClick={() => onChange(Math.max(0, n - 1))} disabled={n === 0} aria-label={`One less ${label}`} className={STEP}>
        <Minus size={20} aria-hidden="true" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={`How many: ${label}`}
        value={value === 0 ? '' : value}
        placeholder="0"
        onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
        onBlur={e => onChange(Number(e.target.value) || 0)}
        onFocus={e => e.target.select()}
        className="num h-12 w-14 rounded-control border-2 border-line bg-surface text-center text-lg font-semibold text-uling outline-none placeholder:text-muted focus:border-tina-ink"
      />
      <button type="button" onClick={() => onChange(n + 1)} aria-label={`One more ${label}`} className={STEP}>
        <Plus size={20} aria-hidden="true" />
      </button>
    </span>
  )
}

function ReviewRow({ label, amount, swatch, onFix }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      {swatch ? <span className="h-7 w-2 shrink-0 rounded-sm" style={{ background: swatch }} aria-hidden="true" /> : <span className="w-2 shrink-0" />}
      <span className="num min-w-0 flex-1 text-base text-uling">{label}</span>
      <span className="num text-base font-semibold text-uling">{peso(amount)}</span>
      <button type="button" onClick={onFix} aria-label={`Fix: ${label}`} className="min-h-12 px-2 text-sm font-semibold text-tina-ink underline underline-offset-4">Fix</button>
    </li>
  )
}

function Finished({ result, explained, onExplained, onClose }) {
  const value = Number(result.difference)
  const off = Math.abs(value) >= 0.005
  const mustExplain = off && !explained
  const toRemit = Number(result.to_remit)

  return (
    <Sheet title="Shift closed" onClose={onClose} busy={mustExplain}>
      <div className="space-y-5">
        {off ? (
          <BalanceBanner difference={result.difference} />
        ) : (
          <div className="flex flex-col items-center gap-2 py-2 text-center">
            <span className="grid h-20 w-20 place-items-center rounded-full bg-success text-surface" aria-hidden="true">
              <Check size={44} strokeWidth={3} />
            </span>
            <p className="text-title text-uling">Good job!</p>
            <p className="text-lg text-uling">The money is correct.</p>
          </div>
        )}

        {mustExplain ? (
          <ExplainDifference shiftId={result.shift_id} kind="count" reasons={value < 0 ? SHORT_REASONS : OVER_REASONS} onSaved={onExplained} />
        ) : (
          <div className="space-y-4">
            <h3 className="text-section text-uling">Now do this:</h3>
            <Instructions items={[
              toRemit > 0
                ? <>Put <strong className="num">{peso(toRemit)}</strong> in an envelope.</>
                : <>Nothing goes in the envelope today.</>,
              <>Put <strong className="num">{peso(result.left_in_drawer)}</strong> back in the drawer for change.</>,
              ...(toRemit > 0 ? ['Give the envelope to the owner.'] : []),
            ]} />
            {(Number(result.gcash_sales) > 0 || Number(result.other_sales) > 0) && (
              <p className="rounded-control bg-puti p-3 text-base text-uling">
                GCash is not in the drawer, so it does not go in the envelope. The owner checks it.
              </p>
            )}
            <button type="button" onClick={onClose} className={`w-full ${BIG_PRIMARY}`}>I am finished</button>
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
            {Number(result.gcash_sales) > 0 && <Line label={`GCash (${result.gcash_count}), not in the drawer`} value={peso(result.gcash_sales)} />}
            {Number(result.other_sales) > 0 && <Line label={`Other (${result.other_count}), not in the drawer`} value={peso(result.other_sales)} />}
          </dl>
        </details>
      </div>
    </Sheet>
  )
}
