// Run with: npm run test:staff
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleStaffAction, temporaryPassword } from './staff.js'

function fakeAdmin({ createError, rpcError, updateError } = {}) {
  const calls = []
  return {
    calls,
    auth: {
      admin: {
        async createUser(options) {
          calls.push(['createUser', options.email, options.email_confirm])
          return createError ? { data: { user: null }, error: createError } : { data: { user: { id: 'new-user' } }, error: null }
        },
        async deleteUser(id) {
          calls.push(['deleteUser', id])
          return { error: null }
        },
        async updateUserById(id, attributes) {
          calls.push(['updateUserById', id, attributes.password])
          return { error: updateError ?? null }
        },
      },
    },
    async rpc(name, args) {
      calls.push(['rpc', name, args])
      if (rpcError) return { data: null, error: rpcError }
      return { data: name === 'staff_admin_reset' ? 'joy@example.test' : 'shop-1', error: null }
    },
  }
}

const makePassword = () => 'abcd-2345-efgh'

test('temporary passwords are readable and vary', () => {
  const first = temporaryPassword()
  assert.match(first, /^[a-hj-km-np-z]{4}-[2-9]{4}-[a-hj-km-np-z]{4}$/)
  const seen = new Set(Array.from({ length: 50 }, () => temporaryPassword()))
  assert.ok(seen.size > 45)
})

test('adding staff creates a confirmed login, adds it to the shop and returns the password', async () => {
  const admin = fakeAdmin()
  const result = await handleStaffAction({
    action: 'add', input: { email: ' Joy@Example.TEST ', name: ' Ate Joy ', role: 'employee' },
    callerId: 'owner-1', admin, makePassword,
  })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { email: 'joy@example.test', password: 'abcd-2345-efgh' })
  assert.deepEqual(admin.calls[0], ['createUser', 'joy@example.test', true])
  assert.deepEqual(admin.calls[1], ['rpc', 'staff_admin_add',
    { p_caller: 'owner-1', p_user_id: 'new-user', p_display_name: 'Ate Joy', p_role: 'employee' }])
})

test('bad input is refused before anything is created', async () => {
  for (const input of [
    { email: 'not-an-email', name: 'Joy', role: 'employee' },
    { email: 'joy@example.test', name: '  ', role: 'employee' },
    { email: 'joy@example.test', name: 'Joy', role: 'admin' },
  ]) {
    const admin = fakeAdmin()
    const result = await handleStaffAction({ action: 'add', input, callerId: 'owner-1', admin, makePassword })
    assert.equal(result.status, 400)
    assert.equal(admin.calls.length, 0)
  }
})

test('an email that already has a login gets a clear message', async () => {
  const admin = fakeAdmin({ createError: { code: 'email_exists', message: 'A user with this email address has already been registered' } })
  const result = await handleStaffAction({
    action: 'add', input: { email: 'joy@example.test', name: 'Joy', role: 'employee' }, callerId: 'owner-1', admin, makePassword,
  })
  assert.equal(result.status, 409)
  assert.match(result.body.error, /already has an account/)
})

test('a caller who is not an owner leaves no login behind', async () => {
  const admin = fakeAdmin({ rpcError: { code: '42501', message: 'Only an owner can manage staff.' } })
  const result = await handleStaffAction({
    action: 'add', input: { email: 'joy@example.test', name: 'Joy', role: 'employee' }, callerId: 'staff-1', admin, makePassword,
  })
  assert.equal(result.status, 403)
  assert.equal(result.body.error, 'Only an owner can manage staff.')
  assert.deepEqual(admin.calls.at(-1), ['deleteUser', 'new-user'])
})

test('unexpected database errors are not shown to the owner', async () => {
  const admin = fakeAdmin({ rpcError: { code: 'XX000', message: 'internal detail' } })
  const result = await handleStaffAction({
    action: 'add', input: { email: 'joy@example.test', name: 'Joy', role: 'employee' }, callerId: 'owner-1', admin, makePassword,
  })
  assert.equal(result.status, 500)
  assert.doesNotMatch(result.body.error, /internal detail/)
})

test('reset checks in the database first, then sets the new password', async () => {
  const admin = fakeAdmin()
  const result = await handleStaffAction({ action: 'reset', input: { userId: 'staff-2' }, callerId: 'owner-1', admin, makePassword })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { email: 'joy@example.test', password: 'abcd-2345-efgh' })
  assert.deepEqual(admin.calls, [
    ['rpc', 'staff_admin_reset', { p_caller: 'owner-1', p_user_id: 'staff-2' }],
    ['updateUserById', 'staff-2', 'abcd-2345-efgh'],
  ])
})

test('a refused reset never touches the password', async () => {
  const admin = fakeAdmin({ rpcError: { code: 'P0002', message: 'This person is not on your staff.' } })
  const result = await handleStaffAction({ action: 'reset', input: { userId: 'other' }, callerId: 'owner-1', admin, makePassword })
  assert.equal(result.status, 400)
  assert.equal(result.body.error, 'This person is not on your staff.')
  assert.equal(admin.calls.some(call => call[0] === 'updateUserById'), false)
})

test('unknown actions are refused', async () => {
  const result = await handleStaffAction({ action: 'delete', input: {}, callerId: 'owner-1', admin: fakeAdmin(), makePassword })
  assert.equal(result.status, 400)
})
