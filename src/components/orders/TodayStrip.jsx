import { peso } from './orderData'
import { WAITING_DAYS } from './orderCounts'

const TILES = [
  { key: 'pending', label: 'To do', long: 'To do', hint: 'Not ready yet' },
  { key: 'done', label: 'Ready', long: 'Ready for pickup', hint: 'Waiting for the customer' },
  { key: 'unpaid', label: 'Unpaid', long: 'Unpaid' },
  { key: 'waiting', label: `${WAITING_DAYS}+ days`, long: `Not picked up ${WAITING_DAYS}+ days`, hint: 'Call or text them' },
]

// Four numbers that also work as shortcuts: tapping one shows those orders.
export default function TodayStrip({ counts, active, onSelect }) {
  return (
    <div role="group" aria-label="Orders at a glance" className="grid grid-cols-4 gap-1.5 bg-surface px-3 pb-2 sm:gap-2 md:px-6">
      {TILES.map(tile => {
        const value = counts?.[tile.key]
        const pressed = active === tile.key
        const alert = tile.key === 'waiting' && value > 0
        const hint = tile.key === 'unpaid'
          ? (counts ? `${peso(counts.unpaidAmount)} to collect` : '')
          : tile.hint
        return (
          <button
            key={tile.key}
            type="button"
            aria-pressed={pressed}
            aria-label={`${tile.long}: ${value ?? 'loading'}${tile.key === 'unpaid' && counts ? `, ${peso(counts.unpaidAmount)} to collect` : ''}`}
            onClick={() => onSelect(pressed ? 'pending' : tile.key)}
            className={`min-w-0 rounded-xl border px-2 py-1.5 text-left transition-colors sm:px-3 sm:py-2 ${
              pressed
                ? `border-ink-900 ring-1 ring-ink-900 ${alert ? 'bg-amber-50 text-amber-900' : 'bg-surface text-ink-900'}`
                : alert
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500'
                  : 'border-ink-200 bg-surface text-ink-900 hover:border-ink-400'
            }`}
          >
            <span className={`block truncate text-[11px] font-semibold leading-tight sm:text-xs ${alert ? 'text-amber-900' : pressed ? 'text-ink-900' : 'text-ink-500'}`}>
              <span className="sm:hidden">{tile.label}</span>
              <span className="hidden sm:inline">{tile.long}</span>
            </span>
            <span className="figure block text-xl font-bold leading-tight sm:text-2xl" aria-hidden="true">
              {value ?? '–'}
            </span>
            {hint && (
              <span className={`hidden truncate text-xs lg:block ${alert ? 'text-amber-800' : 'text-ink-500'}`}>
                {hint}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
