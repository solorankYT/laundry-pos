// Same rule as laundry_private.ph_mobile in the database: a Philippine mobile number as
// 639XXXXXXXXX, or null when it is not one. Accepts 0917 555 0101, +63 917 555 0101,
// 639175550101 and 9175550101.
export function phMobile(text) {
  const digits = String(text ?? '').replace(/\D/g, '')
  if (/^09\d{9}$/.test(digits)) return '63' + digits.slice(1)
  if (/^639\d{9}$/.test(digits)) return digits
  if (/^9\d{9}$/.test(digits)) return '63' + digits
  return null
}

// A gentle hint while someone types a phone number, or '' when it looks fine (or is empty).
export function phoneHint(text) {
  const digits = String(text ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (phMobile(text)) return ''
  if (digits.length < 11 && /^0?9/.test(digits)) return `${11 - digits.length - (digits.startsWith('0') ? 0 : 1)} more digits. Mobile numbers look like 0917 123 4567.`
  return 'This does not look like a mobile number, so no text can be sent. Mobile numbers look like 0917 123 4567.'
}
