// Sending logic for the send-sms Edge Function. Plain JavaScript with no Deno or Node
// specifics, so it runs in the Edge Function and in the Node tests (sms.test.js).

// SMS_MODE decides what happens to a text:
//   test      - nothing is sent; the text is marked sent with a "test-" id (the default)
//   semaphore - sent through Semaphore (https://semaphore.co), using SEMAPHORE_API_KEY
export function createProvider(env, fetchImpl = fetch) {
  const mode = String(env.SMS_MODE ?? 'test').trim().toLowerCase()

  if (mode === 'test') {
    return {
      name: 'test',
      async send() {
        return { ok: true, providerId: `test-${Date.now().toString(36)}` }
      },
    }
  }

  if (mode === 'semaphore') {
    const apiKey = env.SEMAPHORE_API_KEY
    if (!apiKey) throw new Error('SMS_MODE is semaphore but the SEMAPHORE_API_KEY secret is not set.')
    return {
      name: 'semaphore',
      // Semaphore's send endpoint takes form fields: apikey, number, message and an optional
      // sendername (an approved sender name). Check these against Semaphore's current API
      // documentation before going live.
      async send({ to, body, senderName }) {
        const form = new URLSearchParams({ apikey: apiKey, number: to, message: body })
        if (senderName) form.set('sendername', senderName)
        let response
        try {
          response = await fetchImpl('https://api.semaphore.co/api/v4/messages', { method: 'POST', body: form })
        } catch (error) {
          return { ok: false, error: `Could not reach the SMS provider: ${error.message}` }
        }
        const text = await response.text()
        let data
        try { data = JSON.parse(text) } catch { data = null }
        if (!response.ok) {
          return { ok: false, error: `SMS provider refused the text (HTTP ${response.status}): ${text.slice(0, 200)}` }
        }
        const first = Array.isArray(data) ? data[0] : data
        if (first && first.message_id != null) return { ok: true, providerId: String(first.message_id) }
        return { ok: false, error: `Unexpected answer from the SMS provider: ${text.slice(0, 200)}` }
      },
    }
  }

  throw new Error(`Unknown SMS_MODE "${mode}". Use test or semaphore.`)
}

// Sends this shop's queued texts. `admin` is a Supabase client with the secret (service role)
// key; it only calls the sms_claim and sms_finish database functions.
export async function processQueue({ admin, shopId, provider, limit = 20 }) {
  const { data: claimed, error } = await admin.rpc('sms_claim', { p_shop_id: shopId, p_limit: limit })
  if (error) throw new Error(`Could not read queued texts: ${error.message}`)

  let sent = 0
  let failed = 0
  for (const message of claimed ?? []) {
    let outcome
    try {
      outcome = await provider.send({ to: message.phone, body: message.body, senderName: message.sender_name })
    } catch (sendError) {
      outcome = { ok: false, error: String(sendError?.message ?? sendError) }
    }
    const { error: finishError } = await admin.rpc('sms_finish', {
      p_id: message.id,
      p_sent: outcome.ok,
      p_provider_id: outcome.ok ? outcome.providerId ?? null : null,
      p_error: outcome.ok ? null : outcome.error,
    })
    if (finishError) throw new Error(`Could not record a text's result: ${finishError.message}`)
    if (outcome.ok) sent += 1
    else failed += 1
  }
  return { sent, failed, mode: provider.name }
}
