import { dayKeyMidnight, shiftDay, todayKey } from '../../lib/dateRanges'

export const PAYMENT_FILTERS = [
  { key: '', label: 'All' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'paid', label: 'Paid' },
]

export const DATE_FILTERS = [
  { key: '', label: 'Any date', days: null },
  { key: 'today', label: 'Today', days: 1 },
  { key: '7d', label: 'Last 7 days', days: 7 },
  { key: '30d', label: 'Last 30 days', days: 30 },
]

export const SORTS = [
  { key: '', label: 'Newest first' },
  { key: 'oldest', label: 'Oldest first' },
]

// Reads the order filters from the address bar, falling back to the defaults for unknown values.
export function readOrderFilters(params) {
  const pick = (list, value) => (list.some(item => item.key === value) ? value : '')
  return {
    payment: pick(PAYMENT_FILTERS, params.get('pay')),
    date: pick(DATE_FILTERS, params.get('date')),
    sort: pick(SORTS, params.get('sort')),
  }
}

// The first moment (Manila time) that the date filter keeps, or null for any date.
export function dateFilterStart(key) {
  const days = DATE_FILTERS.find(item => item.key === key)?.days
  if (!days) return null
  return dayKeyMidnight(shiftDay(todayKey(), -(days - 1))).toISOString()
}

// Adds the payment and date filters to an orders query.
export function applyOrderFilters(query, { payment, date }) {
  let next = query
  // Voided orders were never paid, but there is nothing left to collect on them.
  if (payment === 'unpaid') next = next.eq('payment_status', false).neq('status', 'cancelled')
  else if (payment === 'paid') next = next.eq('payment_status', true)
  const since = dateFilterStart(date)
  if (since) next = next.gte('created_at', since)
  return next
}
