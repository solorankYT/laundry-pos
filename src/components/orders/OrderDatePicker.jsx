import { useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

// "Today", "Yesterday", then the weekday and date (with the year when it is not this year).
function orderDayLabel(key, today) {
  if (key === today) return 'Today'
  if (key === dayjs(today).subtract(1, 'day').format('YYYY-MM-DD')) return 'Yesterday'
  return dayjs(key).format(dayjs(key).year() === dayjs(today).year() ? 'ddd, MMM D' : 'ddd, MMM D, YYYY')
}

// Date field with its own calendar, so future days are disabled on every device
// (phone browsers' built-in date pickers do not all respect a maximum date). `min` optionally
// disables days before it too, for example a payment before its order's day.
export default function OrderDatePicker({ value, today, onChange, invalid, min, id = 'order-date', label = 'Choose the order date' }) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => dayjs(value).startOf('month'))
  const rootRef = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = event => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const toggle = () => {
    if (!open) setMonth(dayjs(value).startOf('month'))
    setOpen(o => !o)
  }
  const choose = key => {
    onChange(key)
    setOpen(false)
  }

  const thisMonth = dayjs(today).startOf('month')
  const atThisMonth = !month.isBefore(thisMonth, 'month')
  const atFirstMonth = Boolean(min) && !month.isAfter(dayjs(min).startOf('month'), 'month')
  const unavailable = key => key > today || (min && key < min)
  const cells = [
    ...Array(month.day()).fill(null),
    ...Array.from({ length: month.daysInMonth() }, (_, i) => month.date(i + 1).format('YYYY-MM-DD')),
  ]
  const yesterday = dayjs(today).subtract(1, 'day').format('YYYY-MM-DD')

  return (
    <div ref={rootRef} className="relative sm:w-1/2">
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid ? true : undefined}
        onClick={toggle}
        className={`flex h-12 w-full items-center gap-2 rounded-control border bg-surface px-3.5 text-left text-base text-uling outline-none transition-colors focus:border-tina-ink focus:ring-1 focus:ring-tina-ink ${invalid ? 'border-danger' : 'border-line'}`}
      >
        <CalendarDays size={18} className="text-muted" aria-hidden="true" />
        {orderDayLabel(value, today)}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={label}
          className="absolute left-0 top-full z-20 mt-1 w-full min-w-72 rounded-control border border-line bg-surface p-3 shadow-raised"
        >
          <div className="mb-2 flex gap-2">
            {[{ key: today, label: 'Today' }, { key: yesterday, label: 'Yesterday' }].filter(day => !unavailable(day.key)).map(day => (
              <button
                key={day.key}
                type="button"
                onClick={() => choose(day.key)}
                className={`h-12 flex-1 rounded-control border text-sm font-semibold ${value === day.key ? 'border-tina-ink bg-tina-50 text-tina-ink' : 'border-line text-uling hover:bg-puti'}`}
              >
                {day.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              disabled={atFirstMonth}
              onClick={() => setMonth(m => m.subtract(1, 'month'))}
              className="grid size-12 place-items-center rounded-control text-uling hover:bg-puti disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <p className="text-sm font-semibold text-uling" aria-live="polite">{month.format('MMMM YYYY')}</p>
            <button
              type="button"
              aria-label="Next month"
              disabled={atThisMonth}
              onClick={() => setMonth(m => m.add(1, 'month'))}
              className="grid size-12 place-items-center rounded-control text-uling hover:bg-puti disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-1 grid grid-cols-7 text-center text-xs text-muted">
            {WEEKDAYS.map(d => <span key={d} className="py-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((key, i) => {
              if (!key) return <span key={`blank-${i}`} />
              const future = unavailable(key)
              const selected = key === value
              return (
                <button
                  key={key}
                  type="button"
                  disabled={future}
                  aria-pressed={selected}
                  aria-label={dayjs(key).format('dddd, MMMM D, YYYY') + (future ? ' (not available)' : '')}
                  onClick={() => choose(key)}
                  className={`h-11 rounded-control text-sm tabular-nums ${
                    selected ? 'bg-tina font-semibold text-white'
                      : future ? 'cursor-not-allowed text-muted opacity-40'
                        : key === today ? 'font-semibold text-tina-ink hover:bg-puti'
                          : 'text-uling hover:bg-puti'
                  }`}
                >
                  {dayjs(key).date()}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
