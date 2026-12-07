// Premium features: shops on a plan without Premium (or whose free trial has ended) see an
// upgrade message instead of these pages. The database checks the same thing
// (laundry_private.has_premium). Add a page here to make it Premium.
export const PREMIUM_FEATURES = [
  { path: '/sms', name: 'SMS', detail: 'Text customers automatically when their laundry is ready.' },
  { path: '/expenses', name: 'Expenses', detail: 'Track rent, salaries and bills, and see your profit.' },
]
