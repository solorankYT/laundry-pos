import { supabase } from './supabase'

// Asks the send-sms Edge Function to send this shop's queued texts. Texts are queued by the
// database when an order becomes ready, so a failure here never loses one: it stays queued
// and goes out on the next call. Never throws.
export async function sendQueuedTexts() {
  try {
    const { data, error } = await supabase.functions.invoke('send-sms', { body: {} })
    if (error) {
      console.warn('Texts could not be sent yet:', error.message)
      return null
    }
    return data
  } catch (error) {
    console.warn('Texts could not be sent yet:', error)
    return null
  }
}

// Same rules as laundry_private.sms_segments in the database: 160 characters per text in the
// standard SMS alphabet (153 per part when longer), 70 (67 per part) when any other character
// such as ₱, an emoji or curly quotes is used.
const GSM = /^[A-Za-z0-9 \n\r@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,./:;<=>?¡ÄÖÑÜ§¿äöñüà-]*$/

export function smsCost(body) {
  const standard = GSM.test(body)
  const length = [...body].length
  const parts = standard
    ? (length <= 160 ? 1 : Math.ceil(length / 153))
    : (length <= 70 ? 1 : Math.ceil(length / 67))
  const unusual = standard ? [] : [...new Set([...body].filter(ch => !GSM.test(ch)))]
  return { length, parts, standard, unusual, perText: standard ? 160 : 70 }
}

// Fills in a template the same way the database does, for the preview.
export function renderSms(template, values) {
  return template
    .replaceAll('{shop}', values.shop)
    .replaceAll('{customer}', values.customer)
    .replaceAll('{claim}', values.claim)
    .replaceAll('{total}', values.total)
    .replaceAll('{branch}', values.branch)
    .replaceAll('₱', 'P')
}
