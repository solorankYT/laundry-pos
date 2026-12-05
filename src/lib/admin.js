import { businessDateKey } from './dateRanges'

// Helpers for the app admin pages (Tenants, a tenant's page, Plans).

const PESO = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 })
export const peso = (value) => PESO.format(Number(value) || 0)

const MONTH = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const SHORT_DATE = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })

// '2026-12-01' → 'December 2026'
export const monthLabel = (period) => (period ? MONTH.format(new Date(`${period.slice(0, 7)}-01T00:00:00Z`)) : '')
export const shortDate = (value) => (value ? SHORT_DATE.format(new Date(value.length === 10 ? `${value}T12:00:00+08:00` : value)) : '')

// Today and this month in Philippine time, as 'YYYY-MM-DD' and 'YYYY-MM'.
export const today = () => businessDateKey(new Date())
export const thisMonth = () => today().slice(0, 7)

export const PAYMENT_METHODS = [
  { value: 'gcash', label: 'GCash' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
]
export const methodLabel = (value) => PAYMENT_METHODS.find(method => method.value === value)?.label ?? value

// This month's billing status for a tenant row from admin_tenants().
export function billingStatus(tenant) {
  if (!tenant.active) return 'suspended'
  if (tenant.paid_this_month) return 'paid'
  if (Number(tenant.monthly_fee) <= 0) return 'free'
  return 'unpaid'
}

export const STATUS = {
  paid: { label: 'Paid', className: 'bg-green-50 text-green-800' },
  unpaid: { label: 'Not paid', className: 'bg-red-50 text-red-700' },
  free: { label: 'No fee', className: 'bg-ink-100 text-ink-600' },
  suspended: { label: 'Suspended', className: 'bg-amber-50 text-amber-900' },
}

// "Last order 3 days ago", from a timestamp.
export function sinceLabel(value) {
  if (!value) return 'No orders yet'
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days} days ago`
  return shortDate(value)
}
