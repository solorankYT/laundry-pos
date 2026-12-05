import { Minus, Plus } from 'lucide-react'
import { peso } from '../orders/orderData'
import { BILLS, countTotal } from './cashMath'

const STEP = 'grid h-11 w-11 shrink-0 place-items-center rounded-[10px] border border-ink-200 bg-surface text-ink-700 hover:bg-ink-50 active:bg-ink-100 disabled:opacity-40'

// Count cash by bill type: how many of each bill, plus coins in pesos.
export default function CashCount({ value, onChange, disabled }) {
  const set = (key, next) => onChange({ ...value, [key]: next })

  return (
    <div className="space-y-2">
      {BILLS.map(bill => {
        const n = Number(value[bill]) || 0
        return (
          <div key={bill} className="flex items-center gap-2">
            <span className="figure w-16 shrink-0 text-[15px] font-semibold text-ink-900">₱{bill.toLocaleString('en-PH')}</span>
            <button type="button" onClick={() => set(bill, Math.max(0, n - 1))} disabled={disabled || n === 0} aria-label={`One less ₱${bill} bill`} className={STEP}>
              <Minus size={16} aria-hidden="true" />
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
              className="figure h-11 w-14 shrink-0 rounded-[10px] border border-ink-200 bg-surface text-center text-[16px] font-semibold text-ink-900 outline-none focus:border-bluing-500"
            />
            <button type="button" onClick={() => set(bill, n + 1)} disabled={disabled} aria-label={`One more ₱${bill} bill`} className={STEP}>
              <Plus size={16} aria-hidden="true" />
            </button>
            <span className="figure ml-auto text-right text-sm text-ink-600">{n ? peso(bill * n) : ''}</span>
          </div>
        )
      })}
      <label className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-[15px] font-semibold text-ink-900">Coins</span>
        <span className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" aria-hidden="true">₱</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Coins, total in pesos"
            value={value.coins}
            placeholder="0"
            onChange={e => set('coins', e.target.value.replace(/[^\d.]/g, '').slice(0, 8))}
            disabled={disabled}
            className="figure h-11 w-[8.5rem] rounded-[10px] border border-ink-200 bg-surface pl-7 pr-3 text-[16px] font-semibold text-ink-900 outline-none focus:border-bluing-500"
          />
        </span>
        <span className="ml-auto text-right text-xs text-ink-500">all coins together</span>
      </label>
      <p className="flex items-baseline justify-between border-t border-ink-200 pt-3">
        <span className="text-[15px] font-semibold text-ink-900">Total counted</span>
        <span className="figure text-2xl font-bold text-ink-900">{peso(countTotal(value))}</span>
      </p>
    </div>
  )
}
