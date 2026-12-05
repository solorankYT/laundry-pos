// Logic for the manage-staff Edge Function. Plain JavaScript with no Deno or Node specifics, so
// it runs in the Edge Function and in the Node tests (staff.test.js).
//
// Every permission check happens in the database (staff_admin_add, staff_admin_reset); this file
// only does the two steps that need Supabase's admin API: creating a login and setting a password.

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

// action: 'add' ({ email, name, role }) or 'reset' ({ userId }).
// callerId: the signed-in user, checked by the caller of this function.
// admin: a Supabase client with the secret (service role) key.
export async function handleStaffAction({ action, input, callerId, admin, makePassword = temporaryPassword }) {
  if (action === 'add') {
    const email = String(input?.email ?? '').trim().toLowerCase()
    const name = String(input?.name ?? '').trim()
    const role = input?.role
    if (!EMAIL.test(email) || email.length > 254) return fail(400, 'Enter a valid email address.')
    if (!name) return fail(400, 'Enter their name.')
    if (role !== 'manager' && role !== 'employee') return fail(400, 'Choose Owner or Staff.')

    const password = makePassword()
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (error || !data?.user) {
      if (error?.code === 'email_exists' || /already/i.test(error?.message ?? '')) {
        return fail(409, 'This email already has an account. Use a different email, or ask the app administrator.')
      }
      return fail(500, 'The account could not be created. Try again.')
    }

    const { error: addError } = await admin.rpc('staff_admin_add', {
      p_caller: callerId, p_user_id: data.user.id, p_display_name: name, p_role: role,
    })
    if (addError) {
      // Do not leave a login behind that belongs to no shop.
      await admin.auth.admin.deleteUser(data.user.id)
      return databaseFailure(addError, 'The account could not be added to your shop. Try again.')
    }
    return { status: 200, body: { email, password } }
  }

  if (action === 'reset') {
    const userId = String(input?.userId ?? '')
    if (!userId) return fail(400, 'Choose who gets a new password.')
    const { data: email, error } = await admin.rpc('staff_admin_reset', { p_caller: callerId, p_user_id: userId })
    if (error) return databaseFailure(error, 'The password could not be reset. Try again.')

    const password = makePassword()
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password })
    if (updateError) return fail(500, 'The new password could not be saved. Try again.')
    return { status: 200, body: { email, password } }
  }

  return fail(400, 'Unknown action.')
}
