// Tests for the send-sms logic, with a fake database and a fake SMS provider.
// Run with: npm run test:sms
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProvider, processQueue } from './sms.js'

function fakeAdmin(queued, { claimError, finishError } = {}) {
  const finished = []
  return {
    finished,
    async rpc(name, args) {
      if (name === 'sms_claim') {
        if (claimError) return { data: null, error: { message: claimError } }
        const batch = queued.filter(m => args.p_shop_id === m.shop_id).slice(0, args.p_limit)
        queued.splice(0, queued.length, ...queued.filter(m => !batch.includes(m)))
        return { data: batch, error: null }
      }
      if (name === 'sms_finish') {
        if (finishError) return { data: null, error: { message: finishError } }
        finished.push(args)
        return { data: null, error: null }
      }
      throw new Error(`unexpected rpc ${name}`)
    },
  }
}

const message = (id, phone = '639175550101', sender = null) =>
  ({ id, shop_id: 'shop-1', phone, body: `Text ${id}`, sender_name: sender })

test('test mode marks every queued text sent without contacting anyone', async () => {
  let fetched = false
  const provider = createProvider({}, () => { fetched = true })
  const admin = fakeAdmin([message('a'), message('b')])
  const result = await processQueue({ admin, shopId: 'shop-1', provider })
  assert.deepEqual(result, { sent: 2, failed: 0, mode: 'test' })
  assert.equal(fetched, false)
  assert.ok(admin.finished.every(f => f.p_sent && f.p_provider_id.startsWith('test-') && f.p_error === null))
})

test('only the calling shop\'s texts are sent', async () => {
  const other = { ...message('x'), shop_id: 'shop-2' }
  const admin = fakeAdmin([message('a'), other])
  const result = await processQueue({ admin, shopId: 'shop-1', provider: createProvider({ SMS_MODE: 'test' }) })
  assert.equal(result.sent, 1)
  assert.deepEqual(admin.finished.map(f => f.p_id), ['a'])
})

test('semaphore mode posts the expected form fields and records the message id', async () => {
  const requests = []
  const fetchImpl = async (url, init) => {
    requests.push({ url, method: init.method, form: Object.fromEntries(init.body) })
    return new Response(JSON.stringify([{ message_id: 98765, status: 'Queued' }]), { status: 200 })
  }
  const provider = createProvider({ SMS_MODE: 'semaphore', SEMAPHORE_API_KEY: 'key-123' }, fetchImpl)
  const admin = fakeAdmin([message('a', '639175550101', 'SUNSHINE'), message('b')])
  const result = await processQueue({ admin, shopId: 'shop-1', provider })

  assert.deepEqual(result, { sent: 2, failed: 0, mode: 'semaphore' })
  assert.equal(requests[0].url, 'https://api.semaphore.co/api/v4/messages')
  assert.equal(requests[0].method, 'POST')
  assert.deepEqual(requests[0].form, { apikey: 'key-123', number: '639175550101', message: 'Text a', sendername: 'SUNSHINE' })
  assert.equal('sendername' in requests[1].form, false, 'no sender name is sent when the shop has none')
  assert.equal(admin.finished[0].p_provider_id, '98765')
})

test('a refused text is recorded as failed with the reason, and the others still go out', async () => {
  let call = 0
  const fetchImpl = async () => {
    call += 1
    return call === 1
      ? new Response('{"number":["The number format is invalid."]}', { status: 422 })
      : new Response('[{"message_id":1}]', { status: 200 })
  }
  const provider = createProvider({ SMS_MODE: 'semaphore', SEMAPHORE_API_KEY: 'k' }, fetchImpl)
  const admin = fakeAdmin([message('a'), message('b')])
  const result = await processQueue({ admin, shopId: 'shop-1', provider })

  assert.deepEqual(result, { sent: 1, failed: 1, mode: 'semaphore' })
  assert.equal(admin.finished[0].p_sent, false)
  assert.match(admin.finished[0].p_error, /HTTP 422/)
  assert.equal(admin.finished[0].p_provider_id, null)
})

test('a network error is recorded as failed and does not leak the API key', async () => {
  const fetchImpl = async () => { throw new Error('connect ETIMEDOUT') }
  const provider = createProvider({ SMS_MODE: 'semaphore', SEMAPHORE_API_KEY: 'secret-key-999' }, fetchImpl)
  const admin = fakeAdmin([message('a')])
  await processQueue({ admin, shopId: 'shop-1', provider })
  assert.equal(admin.finished[0].p_sent, false)
  assert.match(admin.finished[0].p_error, /Could not reach the SMS provider/)
  assert.doesNotMatch(admin.finished[0].p_error, /secret-key-999/)
})

test('an unexpected success answer is not counted as sent', async () => {
  const provider = createProvider({ SMS_MODE: 'semaphore', SEMAPHORE_API_KEY: 'k' },
    async () => new Response('{"status":"ok"}', { status: 200 }))
  const admin = fakeAdmin([message('a')])
  const result = await processQueue({ admin, shopId: 'shop-1', provider })
  assert.equal(result.failed, 1)
  assert.match(admin.finished[0].p_error, /Unexpected answer/)
})

test('configuration mistakes stop with a clear message', () => {
  assert.throws(() => createProvider({ SMS_MODE: 'semaphore' }), /SEMAPHORE_API_KEY/)
  assert.throws(() => createProvider({ SMS_MODE: 'twilio' }), /Unknown SMS_MODE/)
})

test('database errors are reported, not swallowed', async () => {
  const provider = createProvider({})
  await assert.rejects(processQueue({ admin: fakeAdmin([], { claimError: 'permission denied' }), shopId: 'shop-1', provider }), /Could not read queued texts/)
  await assert.rejects(processQueue({ admin: fakeAdmin([message('a')], { finishError: 'boom' }), shopId: 'shop-1', provider }), /Could not record/)
})
