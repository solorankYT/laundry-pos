import { Minus, Plus } from 'lucide-react'
import { peso } from '../orders/orderData'
import { BILLS, countTotal } from './cashMath'

const STEP = 'grid h-12 w-12 shrink-0 place-items-center rounded-control border border-line bg-surface text-uling hover:bg-puti active:bg-puti disabled:opacity-40'

// Count cash by bill type: how many of each bill, plus coins in pesos.
export default function CashCount({ value, onChange, disabled }) {
  const set = (key, next) => onChange({ ...value, [key]: next })

  return (
    <div className="space-y-2">
      {BILLS.map(bill => {
        const n = Number(value[bill]) || 0
        return (
          <div key={bill} className="flex items-center gap-2">
            <span className="num w-16 shrink-0 text-base font-semibold text-uling">₱{bill.toLocaleString('en-PH')}</span>
            <button type="button" onClick={() => set(bill, Math.max(0, n - 1))} disabled={disabled || n === 0} aria-label={`One less ₱${bill} bill`} className={STEP}>
              <Minus size={20} aria-hidden="true" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`Number of ₱${bill} bills`}
              value={value[bill] === 0 ? '' : value[bill]}
              placeholder="0"
              onChange={e => set(bill, e.target.value.replace(/\D/g, '').slice(0, 4))}
              onBlur={e => set(bill, Number(e.target.value) || 0)}
              disabled={disabled}
              className="num h-12 w-14 shrink-0 rounded-control border border-line bg-surface text-center text-base font-semibold text-uling outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
            />
            <button type="button" onClick={() => set(bill, n + 1)} disabled={disabled} aria-label={`One more ₱${bill} bill`} className={STEP}>
              <Plus size={20} aria-hidden="true" />
            </button>
            <span className="num ml-auto text-right text-sm text-muted">{n ? peso(bill * n) : ''}</span>
          </div>
        )
      })}
      <label className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-sm font-semibold text-uling">Coins</span>
        <span className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true">₱</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Coins, total in pesos"
            value={value.coins}
            placeholder="0"
            onChange={e => set('coins', e.target.value.replace(/[^\d.]/g, '').slice(0, 8))}
            disabled={disabled}
            className="num h-12 w-[8.5rem] rounded-control border border-line bg-surface pl-7 pr-3 text-base font-semibold text-uling outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink"
          />
        </span>
        <span className="ml-auto text-right text-xs text-muted">all coins together</span>
      </label>
      <p className="flex items-baseline justify-between border-t border-line pt-3">
        <span className="text-sm font-semibold text-uling">Total counted</span>
        <span className="num text-title text-uling">{peso(countTotal(value))}</span>
      </p>
    </div>
  )
}
