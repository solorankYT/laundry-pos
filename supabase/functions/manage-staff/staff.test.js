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
      return { data: name.endsWith('_reset') ? 'joy@example.test' : 'shop-1', error: null }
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
    action: 'add', input: { email: ' Joy@Example.TEST ', name: ' Ate Joy ', role: 'employee', branchId: 'branch-2' },
    callerId: 'owner-1', admin, makePassword,
  })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { email: 'joy@example.test', password: 'abcd-2345-efgh' })
  assert.deepEqual(admin.calls[0], ['createUser', 'joy@example.test', true])
  assert.deepEqual(admin.calls[1], ['rpc', 'staff_admin_add',
    { p_caller: 'owner-1', p_user_id: 'new-user', p_display_name: 'Ate Joy', p_role: 'employee', p_branch_id: 'branch-2' }])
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

test('the app admin creates a shop with its owner and gets the owner’s temporary password', async () => {
  const admin = fakeAdmin()
  const result = await handleStaffAction({
    action: 'tenant-create',
    input: { shopName: ' Sunshine ', branchName: ' Sampaloc ', ownerName: ' Aling Nena ', email: 'Nena@Example.test', planId: '2', monthlyFee: '999' },
    callerId: 'admin-1', admin, makePassword,
  })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { email: 'nena@example.test', password: 'abcd-2345-efgh', shopId: 'shop-1' })
  assert.deepEqual(admin.calls[1], ['rpc', 'app_admin_create_tenant', {
    p_caller: 'admin-1', p_user_id: 'new-user', p_shop_name: 'Sunshine', p_branch_name: 'Sampaloc',
    p_owner_name: 'Aling Nena', p_plan_id: 2, p_monthly_fee: 999,
  }])
})

test('a custom price needs no plan, and bad shop details create nothing', async () => {
  const admin = fakeAdmin()
  const result = await handleStaffAction({
    action: 'tenant-create',
    input: { shopName: 'Sunshine', branchName: 'Main', ownerName: 'Nena', email: 'nena@example.test', planId: null, monthlyFee: 0 },
    callerId: 'admin-1', admin, makePassword,
  })
  assert.equal(result.status, 200)
  assert.equal(admin.calls[1][2].p_plan_id, null)

  for (const input of [
    { shopName: ' ', branchName: 'Main', ownerName: 'Nena', email: 'nena@example.test', monthlyFee: 0 },
    { shopName: 'Sunshine', branchName: '', ownerName: 'Nena', email: 'nena@example.test', monthlyFee: 0 },
    { shopName: 'Sunshine', branchName: 'Main', ownerName: 'Nena', email: 'nope', monthlyFee: 0 },
    { shopName: 'Sunshine', branchName: 'Main', ownerName: 'Nena', email: 'nena@example.test', monthlyFee: -5 },
    { shopName: 'Sunshine', branchName: 'Main', ownerName: 'Nena', email: 'nena@example.test', monthlyFee: 0, planId: 'x' },
  ]) {
    const refused = fakeAdmin()
    const answer = await handleStaffAction({ action: 'tenant-create', input, callerId: 'admin-1', admin: refused, makePassword })
    assert.equal(answer.status, 400)
    assert.equal(refused.calls.length, 0)
  }
})

test('someone who is not the app admin cannot create a shop and leaves no login behind', async () => {
  const admin = fakeAdmin({ rpcError: { code: '42501', message: 'Only the app administrator can do this.' } })
  const result = await handleStaffAction({
    action: 'tenant-create',
    input: { shopName: 'Sunshine', branchName: 'Main', ownerName: 'Nena', email: 'nena@example.test', monthlyFee: 0 },
    callerId: 'owner-1', admin, makePassword,
  })
  assert.equal(result.status, 403)
  assert.deepEqual(admin.calls.at(-1), ['deleteUser', 'new-user'])
})

test('the app admin adds staff to a chosen shop and resets anyone’s password', async () => {
  const admin = fakeAdmin()
  const added = await handleStaffAction({
    action: 'tenant-add-staff', input: { shopId: 'shop-9', email: 'ben@example.test', name: 'Kuya Ben', role: 'employee' },
    callerId: 'admin-1', admin, makePassword,
  })
  assert.equal(added.status, 200)
  assert.deepEqual(admin.calls[1], ['rpc', 'app_admin_add_staff',
    { p_caller: 'admin-1', p_shop_id: 'shop-9', p_user_id: 'new-user', p_display_name: 'Kuya Ben', p_role: 'employee', p_branch_id: null }])

  const missingShop = await handleStaffAction({
    action: 'tenant-add-staff', input: { email: 'ben@example.test', name: 'Kuya Ben', role: 'employee' },
    callerId: 'admin-1', admin: fakeAdmin(), makePassword,
  })
  assert.equal(missingShop.status, 400)

  const resetAdmin = fakeAdmin()
  const reset = await handleStaffAction({ action: 'tenant-reset', input: { userId: 'joy' }, callerId: 'admin-1', admin: resetAdmin, makePassword })
  assert.equal(reset.status, 200)
  assert.deepEqual(reset.body, { email: 'joy@example.test', password: 'abcd-2345-efgh' })
  assert.deepEqual(resetAdmin.calls, [
    ['rpc', 'app_admin_reset', { p_caller: 'admin-1', p_user_id: 'joy' }],
    ['updateUserById', 'joy', 'abcd-2345-efgh'],
  ])
})

test('deleting a staff account checks the database first, then removes the login', async () => {
  const admin = fakeAdmin()
  admin.rpc = async (name, args) => {
    admin.calls.push(['rpc', name, args])
    return { data: 'typo@example.test', error: null }
  }
  const result = await handleStaffAction({ action: 'delete', input: { userId: 'staff-9' }, callerId: 'owner-1', admin })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { email: 'typo@example.test' })
  assert.deepEqual(admin.calls, [
    ['rpc', 'staff_admin_delete', { p_caller: 'owner-1', p_user_id: 'staff-9' }],
    ['deleteUser', 'staff-9'],
  ])
})

test('a staff account the database keeps is not deleted', async () => {
  const admin = fakeAdmin({ rpcError: { code: '22023', message: 'This account has orders, payments or cash records, so it stays on them. Turn it off instead.' } })
  const result = await handleStaffAction({ action: 'tenant-delete-staff', input: { userId: 'staff-9' }, callerId: 'admin-1', admin })
  assert.equal(result.status, 400)
  assert.match(result.body.error, /Turn it off instead/)
  assert.equal(admin.calls[0][1], 'app_admin_delete_staff')
  assert.ok(!admin.calls.some(call => call[0] === 'deleteUser'))
})

test('deleting a shop removes its logins after the database deletes the shop', async () => {
  const admin = fakeAdmin()
  admin.rpc = async (name, args) => {
    admin.calls.push(['rpc', name, args])
    return { data: ['owner-a', 'staff-b'], error: null }
  }
  const result = await handleStaffAction({
    action: 'tenant-delete', input: { shopId: 'shop-1', confirmName: 'Test Shop' }, callerId: 'admin-1', admin,
  })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { deleted: true, loginsLeft: 0 })
  assert.deepEqual(admin.calls, [
    ['rpc', 'app_admin_delete_tenant', { p_caller: 'admin-1', p_shop_id: 'shop-1', p_confirm_name: 'Test Shop' }],
    ['deleteUser', 'owner-a'],
    ['deleteUser', 'staff-b'],
  ])
})

test('a shop is not deleted by a caller the database refuses', async () => {
  const admin = fakeAdmin({ rpcError: { code: '42501', message: 'Only the app administrator can do this.' } })
  const result = await handleStaffAction({
    action: 'tenant-delete', input: { shopId: 'shop-1', confirmName: 'Test Shop' }, callerId: 'owner-1', admin,
  })
  assert.equal(result.status, 403)
  assert.ok(!admin.calls.some(call => call[0] === 'deleteUser'))
})

function emailAdmin({ rpcError, updateError, current = 'old@example.test' } = {}) {
  const calls = []
  return {
    calls,
    auth: { admin: { async updateUserById(id, attributes) { calls.push(['updateUserById', id, attributes]); return { error: updateError ?? null } } } },
    async rpc(name, args) { calls.push(['rpc', name, args]); return rpcError ? { data: null, error: rpcError } : { data: current, error: null } },
  }
}

test('an owner changes their own email only with the right password', async () => {
  const checked = []
  const verifyPassword = async (email, password) => { checked.push([email, password]); return password === 'right' }

  const wrong = emailAdmin()
  const refused = await handleStaffAction({ action: 'change-email', input: { email: 'new@example.test', password: 'nope' }, callerId: 'owner-1', admin: wrong, verifyPassword })
  assert.equal(refused.status, 403)
  assert.ok(!wrong.calls.some(call => call[0] === 'updateUserById'))

  const missing = await handleStaffAction({ action: 'change-email', input: { email: 'new@example.test' }, callerId: 'owner-1', admin: emailAdmin(), verifyPassword })
  assert.equal(missing.status, 400)

  const admin = emailAdmin()
  const result = await handleStaffAction({ action: 'change-email', input: { email: ' New@Example.TEST ', password: 'right' }, callerId: 'owner-1', admin, verifyPassword })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { email: 'new@example.test' })
  assert.deepEqual(admin.calls[0], ['rpc', 'staff_admin_email_check', { p_caller: 'owner-1', p_user_id: 'owner-1' }])
  assert.deepEqual(admin.calls[1], ['updateUserById', 'owner-1', { email: 'new@example.test', email_confirm: true }])
  assert.deepEqual(checked.at(-1), ['old@example.test', 'right'])
})

test('an owner changes a staff member’s email without a password, after the database check', async () => {
  const admin = emailAdmin()
  const result = await handleStaffAction({ action: 'change-email', input: { userId: 'staff-2', email: 'joy@example.test' }, callerId: 'owner-1', admin })
  assert.equal(result.status, 200)
  assert.deepEqual(admin.calls[1], ['updateUserById', 'staff-2', { email: 'joy@example.test', email_confirm: true }])
})

test('changing an email is refused for non-owners, bad emails and emails in use', async () => {
  const notOwner = emailAdmin({ rpcError: { code: '42501', message: 'Only an owner can manage staff.' } })
  const refused = await handleStaffAction({ action: 'change-email', input: { userId: 'staff-2', email: 'joy@example.test' }, callerId: 'staff-9', admin: notOwner })
  assert.equal(refused.status, 403)
  assert.equal(notOwner.calls.length, 1)

  const bad = await handleStaffAction({ action: 'change-email', input: { userId: 'staff-2', email: 'nope' }, callerId: 'owner-1', admin: emailAdmin() })
  assert.equal(bad.status, 400)

  const taken = await handleStaffAction({ action: 'change-email', input: { userId: 'staff-2', email: 'joy@example.test' }, callerId: 'owner-1', admin: emailAdmin({ updateError: { code: 'email_exists', message: 'already registered' } }) })
  assert.equal(taken.status, 409)
})
