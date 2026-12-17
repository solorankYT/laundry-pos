// Logic for the manage-staff Edge Function. Plain JavaScript with no Deno or Node specifics, so
// it runs in the Edge Function and in the Node tests (staff.test.js).
//
// Every permission check happens in the database (staff_admin_add, staff_admin_reset,
// staff_admin_delete and the app admin versions); this file only does the steps that need
// Supabase's admin API: creating, changing and deleting logins.

const LETTERS = 'abcdefghjkmnpqrstuvwxyz' // no i, l or o: easy to read out loud
const DIGITS = '23456789' // no 0 or 1

// A temporary password that is easy to read and type, such as "kmrt-4829-pfwz".
export function temporaryPassword(randomValues = (array) => crypto.getRandomValues(array)) {
  const random = randomValues(new Uint32Array(12))
  const pick = (chars, i) => chars[random[i] % chars.length]
  const group = (chars, start) => Array.from({ length: 4 }, (_, i) => pick(chars, start + i)).join('')
  return `${group(LETTERS, 0)}-${group(DIGITS, 4)}-${group(LETTERS, 8)}`
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Database errors whose message is written for the owner to read.
const READABLE = new Set(['22023', '42501', 'P0002'])

function fail(status, error) {
  return { status, body: { error } }
}

function databaseFailure(error, fallback) {
  if (READABLE.has(error?.code)) return fail(error.code === '42501' ? 403 : 400, error.message)
  return fail(500, fallback)
}

// Creates a confirmed login with a temporary password, then runs attach(userId) to put it on a
// shop. If attaching fails, the login is deleted so no login is left that belongs to no shop.
async function createLogin({ email, admin, makePassword, attach, fallback }) {
  const password = makePassword()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error || !data?.user) {
    if (error?.code === 'email_exists' || /already/i.test(error?.message ?? '')) {
      return fail(409, 'This email already has an account. Use a different email, or ask the app administrator.')
    }
    return fail(500, 'The account could not be created. Try again.')
  }

  const { error: attachError } = await attach(data.user.id)
  if (attachError) {
    await admin.auth.admin.deleteUser(data.user.id)
    return databaseFailure(attachError, fallback)
  }
  return { status: 200, body: { email, password } }
}

// Checks the database first (check() returns { data: email, error }), then sets a new password.
async function resetPassword({ userId, admin, makePassword, check }) {
  if (!userId) return fail(400, 'Choose who gets a new password.')
  const { data: email, error } = await check()
  if (error) return databaseFailure(error, 'The password could not be reset. Try again.')

  const password = makePassword()
  const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password })
  if (updateError) return fail(500, 'The new password could not be saved. Try again.')
  return { status: 200, body: { email, password } }
}

// Checks the database first (check() returns { data: email, error }), then deletes the login. Its
// staff profile goes with it.
async function deleteLogin({ userId, admin, check }) {
  if (!userId) return fail(400, 'Choose whose account to delete.')
  const { data: email, error } = await check()
  if (error) return databaseFailure(error, 'The account could not be deleted. Try again.')

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId)
  if (deleteError) return fail(500, 'The account could not be deleted. Try again.')
  return { status: 200, body: { email } }
}

function cleanEmail(value) {
  const email = String(value ?? '').trim().toLowerCase()
  return EMAIL.test(email) && email.length <= 254 ? email : null
}

const isRole = (role) => role === 'manager' || role === 'employee'

// Owner actions: 'add' ({ email, name, role, branchId }) and 'reset' ({ userId }) for the caller's own shop.
// App admin actions: 'tenant-create' ({ shopName, branchName, ownerName, email, planId, monthlyFee }),
// 'tenant-add-staff' ({ shopId, email, name, role, branchId }) and 'tenant-reset' ({ userId }) for any shop.
// Deleting: 'delete' ({ userId }) for owners and 'tenant-delete-staff' ({ userId }) for the app admin
// remove a staff login that was never used; 'tenant-delete' ({ shopId, confirmName }) removes a
// whole shop and its staff logins (app admin only).
// Changing an email: 'change-email' ({ email, password }) changes the owner's own login email and
// needs their current password; with { userId, email } an owner changes the email of someone on
// their staff (no password: they can already give that person a new one).
// callerId: the signed-in user, checked by the caller of this function.
// admin: a Supabase client with the secret (service role) key.
// verifyPassword(email, password): resolves true when the password is right for that login.
export async function handleStaffAction({ action, input, callerId, admin, makePassword = temporaryPassword, verifyPassword }) {
  if (action === 'change-email') {
    const userId = String(input?.userId ?? '') || callerId
    const self = userId === callerId
    const email = cleanEmail(input?.email)
    if (!email) return fail(400, 'Enter a valid email address.')

    const { data: current, error } = await admin.rpc('staff_admin_email_check', { p_caller: callerId, p_user_id: userId })
    if (error) return databaseFailure(error, 'The email could not be changed. Try again.')
    if (current === email) return { status: 200, body: { email } }

    if (self) {
      const password = String(input?.password ?? '')
      if (!password) return fail(400, 'Enter your current password.')
      if (!verifyPassword || !(await verifyPassword(current, password))) return fail(403, 'That password is not right.')
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(userId, { email, email_confirm: true })
    if (updateError) {
      if (updateError.code === 'email_exists' || /already/i.test(updateError.message ?? '')) {
        return fail(409, 'This email already has an account. Use a different email.')
      }
      return fail(500, 'The email could not be changed. Try again.')
    }
    return { status: 200, body: { email } }
  }

  if (action === 'add' || action === 'tenant-add-staff') {
    const email = cleanEmail(input?.email)
    const name = String(input?.name ?? '').trim()
    const role = input?.role
    const shopId = String(input?.shopId ?? '')
    // The branch they work at; the database requires one for staff of a shop with several branches.
    const branchId = input?.branchId ? String(input.branchId) : null
    if (!email) return fail(400, 'Enter a valid email address.')
    if (!name) return fail(400, 'Enter their name.')
    if (!isRole(role)) return fail(400, 'Choose Owner or Staff.')
    if (action === 'tenant-add-staff' && !shopId) return fail(400, 'Choose the shop.')

    return createLogin({
      email, admin, makePassword,
      fallback: 'The account could not be added to the shop. Try again.',
      attach: (userId) => action === 'add'
        ? admin.rpc('staff_admin_add', {
          p_caller: callerId, p_user_id: userId, p_display_name: name, p_role: role, p_branch_id: branchId,
        })
        : admin.rpc('app_admin_add_staff', {
          p_caller: callerId, p_shop_id: shopId, p_user_id: userId, p_display_name: name, p_role: role,
          p_branch_id: branchId,
        }),
    })
  }

  if (action === 'tenant-create') {
    const email = cleanEmail(input?.email)
    const shopName = String(input?.shopName ?? '').trim()
    const branchName = String(input?.branchName ?? '').trim()
    const ownerName = String(input?.ownerName ?? '').trim()
    const planId = input?.planId == null || input.planId === '' ? null : Number(input.planId)
    const monthlyFee = Number(input?.monthlyFee)
    if (!shopName) return fail(400, 'Enter the shop name.')
    if (!branchName) return fail(400, 'Enter the first branch’s name.')
    if (!ownerName) return fail(400, 'Enter the owner’s name.')
    if (!email) return fail(400, 'Enter a valid email address for the owner.')
    if (planId !== null && !Number.isInteger(planId)) return fail(400, 'Choose a plan.')
    if (!Number.isFinite(monthlyFee) || monthlyFee < 0) return fail(400, 'Enter the monthly fee.')

    let shopId = null
    const result = await createLogin({
      email, admin, makePassword,
      fallback: 'The shop could not be created. Try again.',
      attach: async (userId) => {
        const answer = await admin.rpc('app_admin_create_tenant', {
          p_caller: callerId, p_user_id: userId, p_shop_name: shopName, p_branch_name: branchName,
          p_owner_name: ownerName, p_plan_id: planId, p_monthly_fee: monthlyFee,
        })
        shopId = answer.data ?? null
        return answer
      },
    })
    if (result.status === 200) result.body.shopId = shopId
    return result
  }

  if (action === 'reset' || action === 'tenant-reset') {
    const userId = String(input?.userId ?? '')
    return resetPassword({
      userId, admin, makePassword,
      check: () => admin.rpc(action === 'reset' ? 'staff_admin_reset' : 'app_admin_reset',
        { p_caller: callerId, p_user_id: userId }),
    })
  }

  if (action === 'delete' || action === 'tenant-delete-staff') {
    const userId = String(input?.userId ?? '')
    return deleteLogin({
      userId, admin,
      check: () => admin.rpc(action === 'delete' ? 'staff_admin_delete' : 'app_admin_delete_staff',
        { p_caller: callerId, p_user_id: userId }),
    })
  }

  if (action === 'tenant-delete') {
    const shopId = String(input?.shopId ?? '')
    const confirmName = String(input?.confirmName ?? '')
    if (!shopId) return fail(400, 'Choose the shop.')
    const { data: logins, error } = await admin.rpc('app_admin_delete_tenant', {
      p_caller: callerId, p_shop_id: shopId, p_confirm_name: confirmName,
    })
    if (error) return databaseFailure(error, 'The shop could not be deleted. Try again.')

    // The shop is gone. A login left behind belongs to no shop and can see nothing.
    let loginsLeft = 0
    for (const userId of logins ?? []) {
      const { error: deleteError } = await admin.auth.admin.deleteUser(userId)
      if (deleteError) loginsLeft += 1
    }
    return { status: 200, body: { deleted: true, loginsLeft } }
  }

  return fail(400, 'Unknown action.')
}
