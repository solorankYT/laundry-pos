// Plan features: shops whose plan leaves one out (or whose free trial has ended) see an upgrade
// message instead of its page. A plan includes SMS when it has texts, and Expenses when its
// Expenses switch is on. The database checks the same thing (laundry_private.has_feature).
// Add a page here, and to has_feature, to make it Premium.
export const PREMIUM_FEATURES = [
  { key: 'sms', path: '/sms', name: 'SMS', detail: 'Text customers automatically when their laundry is ready.' },
  { key: 'expenses', path: '/expenses', name: 'Expenses', detail: 'Track rent, salaries and bills, and see your profit.' },
]

// Whether a shop's plan (from shop_plan()) includes a Premium feature, by key or page path.
// Unknown plan: yes, and the database decides.
export function planHasFeature(plan, feature) {
  const key = PREMIUM_FEATURES.find(item => item.key === feature || item.path === feature)?.key
  if (!key) return true
  if (!plan) return true
  if (plan.features) return plan.features[key] !== false
  return plan.premium !== false
}
