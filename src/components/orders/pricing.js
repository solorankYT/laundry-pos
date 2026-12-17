// Line pricing shared by the order form, order details and claim stub.
// Mirrors save_order: per-kilo lines charge at least the service's minimum weight.

export const DISCOUNT_REASONS = ['Suki / regular', 'Family or friend', 'Promo', 'Complaint']

export const isPerKg = (line) => line.pricing === 'per_kg'

const round2 = (value) => Math.round(value * 100) / 100

// Parses what someone typed as a weight or amount: "6.5", "6,5", " 7 ".
export function parseAmount(text) {
  const value = Number(String(text ?? '').trim().replace(',', '.'))
  return String(text ?? '').trim() !== '' && Number.isFinite(value) ? value : null
}

export function formatKg(value) {
  return `${Number(value).toLocaleString('en-PH', { maximumFractionDigits: 2 })} kg`
}

// The kilos or count actually charged for a line in the order form.
export function chargedQuantity(line) {
  if (!isPerKg(line)) return line.quantity
  const weight = parseAmount(line.weightText)
  if (weight === null || weight <= 0) return 0
  return Math.max(round2(weight), Number(line.minimum_kg) || 0)
}

// price × quantity in whole centavos, rounded half up like the database's round(…, 2).
// Plain floating point gets some of these wrong (₱0.50 × 2.01 kg is 1.005 → ₱1.00 instead of
// ₱1.01), which made the database reject the save with "The price changed".
export function moneyTimes(price, quantity) {
  const cents = Math.round(Number(price) * 100)
  const hundredths = Math.round(Number(quantity) * 100)
  return Math.round((cents * hundredths) / 100) / 100
}

export function lineTotal(line) {
  return moneyTimes(line.price, chargedQuantity(line))
}
