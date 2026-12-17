import { useState } from 'react'
import { ArrowDownUp, CalendarDays, ChevronDown, SlidersHorizontal, X } from 'lucide-react'
import { DATE_FILTERS, PAYMENT_FILTERS, SORTS } from './orderFilterOptions'

const SELECT = `
  h-12 appearance-none truncate rounded-full border bg-surface pl-9 pr-8 max-sm:pl-8 max-sm:pr-7 text-sm font-medium text-uling
  focus:outline-none focus:border-tina-ink focus:ring-1 focus:ring-tina-ink transition-colors cursor-pointer
`

// Payment chips plus date and sort pickers, shown under the status tabs.
export default function OrderFilters({ filters, unpaidCount, onChange, onClear }) {
  const active = Boolean(filters.payment || filters.date)
  // Phones: date and sort stay folded away until asked for, so the orders come first.
  const [showMore, setShowMore] = useState(Boolean(filters.date || filters.sort))
  const more = showMore ? '' : 'max-sm:hidden'

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2.5 md:px-6">
      <div role="group" aria-label="Filter by payment" className="flex w-full items-center gap-1 rounded-full bg-puti p-1 ring-1 ring-inset ring-line sm:w-auto">
        {PAYMENT_FILTERS.map(option => {
          const selected = filters.payment === option.key
          return (
            <button
              key={option.key || 'all'}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange({ pay: option.key })}
              className={`
                flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm sm:flex-none font-semibold transition-colors
                ${selected ? 'bg-surface text-uling shadow-sm ring-1 ring-line' : 'text-muted hover:text-uling'}
              `}
            >
              {option.key === 'unpaid' && <span className="size-2 rounded-full bg-danger" aria-hidden="true" />}
              {option.key === 'paid' && <span className="size-2 rounded-full bg-success" aria-hidden="true" />}
              {option.label}
              {option.key === 'unpaid' && unpaidCount > 0 && (
                <span className="num rounded-full bg-danger-bg px-1.5 text-xs text-danger">{unpaidCount}</span>
              )}
            </button>
          )
        })}
      </div>

      {!showMore && (
        <button
          type="button"
          onClick={() => setShowMore(true)}
          className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-sm font-semibold text-muted hover:text-uling sm:hidden"
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          Date and order
        </button>
      )}

      <label className={`relative min-w-0 flex-1 sm:flex-none ${more}`}>
        <span className="sr-only">Filter by date</span>
        <CalendarDays size={16} aria-hidden="true" className="pointer-events-none absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <select
          value={filters.date}
          onChange={e => onChange({ date: e.target.value })}
          className={`${SELECT} w-full ${filters.date ? 'border-tina-ink bg-tina-50 text-tina-ink' : 'border-line'}`}
        >
          {DATE_FILTERS.map(option => <option key={option.key || 'any'} value={option.key}>{option.label}</option>)}
        </select>
        <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-2.5 sm:right-3 top-1/2 -translate-y-1/2 text-muted" />
      </label>

      <label className={`relative min-w-0 flex-1 sm:flex-none ${more}`}>
        <span className="sr-only">Sort orders</span>
        <ArrowDownUp size={16} aria-hidden="true" className="pointer-events-none absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <select
          value={filters.sort}
          onChange={e => onChange({ sort: e.target.value })}
          className={`${SELECT} w-full border-line`}
        >
          {SORTS.map(option => <option key={option.key || 'newest'} value={option.key}>{option.label}</option>)}
        </select>
        <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-2.5 sm:right-3 top-1/2 -translate-y-1/2 text-muted" />
      </label>

      {active && (
        <button
          type="button"
          onClick={onClear}
          className="flex h-12 shrink-0 items-center gap-1 rounded-full px-3 max-sm:w-full max-sm:justify-center text-sm font-semibold text-tina-ink hover:bg-tina-50"
        >
          <X size={16} aria-hidden="true" />
          Clear filters
        </button>
      )}
    </div>
  )
}
