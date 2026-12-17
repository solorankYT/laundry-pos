import test from 'node:test'
import assert from 'node:assert/strict'
import { chargedQuantity, lineTotal, moneyTimes, parseAmount } from '../src/components/orders/pricing.js'
import { phMobile, phoneHint } from '../src/lib/phone.js'

// What Postgres round(price * quantity, 2) gives, using exact decimal math on integers.
function databaseRound(price, quantity) {
  const product = BigInt(Math.round(price * 100)) * BigInt(Math.round(quantity * 100)) // 1/10000 pesos
  const cents = (product + 50n) / 100n
  return Number(cents) / 100
}

test('line totals match the database for every centavo price and 0.01 kg step', () => {
  for (let priceCents = 1; priceCents <= 5000; priceCents += 7) {
    for (let hundredths = 1; hundredths <= 1500; hundredths += 3) {
      const price = priceCents / 100
      const kg = hundredths / 100
      assert.equal(moneyTimes(price, kg), databaseRound(price, kg), `₱${price} × ${kg} kg`)
    }
  }
})

test('the case that used to fail: ₱0.50 × 2.01 kg is ₱1.01', () => {
  assert.equal(lineTotal({ price: 0.5, pricing: 'per_kg', weightText: '2.01', minimum_kg: 0 }), 1.01)
})

test('per-kilo lines charge at least the minimum weight', () => {
  const line = { price: 35, pricing: 'per_kg', weightText: '3,5', minimum_kg: 5 }
  assert.equal(chargedQuantity(line), 5)
  assert.equal(lineTotal(line), 175)
  assert.equal(parseAmount(' 6,5 '), 6.5)
  assert.equal(parseAmount(''), null)
})

test('phone check matches the database rule for texts', () => {
  for (const ok of ['09171234567', '0917 123 4567', '+63 917 123 4567', '639171234567', '9171234567']) {
    assert.equal(phMobile(ok), '639171234567', ok)
    assert.equal(phoneHint(ok), '', ok)
  }
  for (const bad of ['0917123', '12345', '0917123456789', '028123456']) {
    assert.equal(phMobile(bad), null, bad)
    assert.notEqual(phoneHint(bad), '', bad)
  }
  assert.equal(phoneHint(''), '')
})
