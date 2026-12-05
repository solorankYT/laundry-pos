// Counting cash by bill type.
export const BILLS = [1000, 500, 200, 100, 50, 20]

export function emptyCount() {
  return { 1000: 0, 500: 0, 200: 0, 100: 0, 50: 0, 20: 0, coins: '' }
}

export function countTotal(count) {
  return BILLS.reduce((sum, bill) => sum + bill * (Number(count[bill]) || 0), 0) + (Number(count.coins) || 0)
}

// What the database receives: {"1000": 2, ..., "coins": 45.5}
export function countPayload(count) {
  const payload = {}
  for (const bill of BILLS) payload[String(bill)] = Math.max(0, Math.trunc(Number(count[bill]) || 0))
  payload.coins = Math.max(0, Math.round((Number(count.coins) || 0) * 100) / 100)
  return payload
}
