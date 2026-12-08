import { Minus, Plus } from 'lucide-react'
import { peso } from '../orders/orderData'
import { BILLS, countTotal } from './cashMath'

const STEP = 'grid h-12 w-12 shrink-0 place-items-center rounded-control border border-line bg-surface text-uling hover:bg-puti active:bg-puti disabled:opacity-40'

// The colour of each peso bill, so staff can match the row to the bill in their hand.
const BILL_COLOUR = {
  1000: '#3B7DD8',
  500: '#E8C33A',
  200: '#3FA36B',
  100: '#8E6BB8',
  50: '#D2453F',
  20: '#E8873A',
}

// Count cash by bill type: how many of each bill, plus all the coins added up in pesos.
export default function CashCount({ value, onChange, disabled }) {
  const set = (key, next) => onChange({ ...value, [key]: next })

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted" aria-hidden="true">
        <span className="w-[4.5rem] shrink-0">Bill</span>
        <span className="w-[10.25rem] shrink-0 text-center">How many?</span>
        <span className="ml-auto">Amount</span>
      </div>
      {BILLS.map(bill => {
        const n = Number(value[bill]) || 0
        return (
          <div key={bill} className={`flex items-center gap-1.5 rounded-control p-1 ${n ? 'bg-tina-50' : ''}`}>
            <span className="flex w-[4.5rem] shrink-0 items-center gap-1.5">
              <span className="h-8 w-2 shrink-0 rounded-sm" style={{ background: BILL_COLOUR[bill] }} aria-hidden="true" />
              <span className="num text-base font-semibold text-uling">₱{bill.toLocaleString('en-PH')}</span>
            </span>
            <button type="button" onClick={() => set(bill, Math.max(0, n - 1))} disabled={disabled || n === 0} aria-label={`One less ₱${bill} bill`} className={STEP}>
              <Minus size={20} aria-hidden="true" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`How many ₱${bill} bills`}
              value={value[bill] === 0 ? '' : value[bill]}
              placeholder="0"
              onChange={e => set(bill, e.target.value.replace(/\D/g, '').slice(0, 4))}
              onBlur={e => set(bill, Number(e.target.value) || 0)}
              onFocus={e => e.target.select()}
              disabled={disabled}
              className="num h-12 w-14 shrink-0 rounded-control border border-line bg-surface text-center text-lg font-semibold text-uling outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
            />
            <button type="button" onClick={() => set(bill, n + 1)} disabled={disabled} aria-label={`One more ₱${bill} bill`} className={STEP}>
              <Plus size={20} aria-hidden="true" />
            </button>
            <span className={`num ml-auto text-right text-sm ${n ? 'font-semibold text-uling' : 'text-muted'}`}>{peso(bill * n)}</span>
          </div>
        )
      })}
      <div className="rounded-control p-1">
        <label className="flex items-center gap-1.5">
          <span className="w-[4.5rem] shrink-0 text-base font-semibold text-uling">Coins</span>
          <span className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true">₱</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label="All coins added up, in pesos"
              value={value.coins}
              placeholder="0"
              onChange={e => set('coins', e.target.value.replace(/[^\d.]/g, '').slice(0, 8))}
              disabled={disabled}
              className="num h-12 w-[10.25rem] rounded-control border border-line bg-surface pl-7 pr-3 text-lg font-semibold text-uling outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
            />
          </span>
        </label>
        <p className="mt-1 pl-[4.875rem] text-xs text-muted">Add up all the coins and type the total in pesos.</p>
      </div>
      <p className="flex items-baseline justify-between rounded-card bg-puti px-4 py-3">
        <span className="text-base font-semibold text-uling">Total money counted</span>
        <span className="num text-title text-uling">{peso(countTotal(value))}</span>
      </p>
    </div>
  )
}
