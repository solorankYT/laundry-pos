import { supabase } from './supabase'

// Role names in the database and how the app shows them.
export const ROLES = [
  { value: 'employee', label: 'Staff', hint: 'Orders only: takes orders and payments, marks laundry ready and released.' },
  { value: 'manager', label: 'Owner', hint: 'Everything, including the dashboard, prices, texts, staff and voiding orders.' },
]

export const roleLabel = (role) => (role === 'manager' ? 'Owner' : 'Staff')

// Calls the manage-staff Edge Function ({ action: 'add', email, name, role } or
// { action: 'reset', userId }). Resolves to { data: { email, password } } or { error: message }.
export async function manageStaff(body) {
  const offline = 'The server could not be reached. Check the connection and try again.'
  try {
    const { data, error } = await supabase.functions.invoke('manage-staff', { body })
    if (!error) return { data }
    try {
      const payload = await error.context?.json()
      if (payload?.error) return { error: payload.error }
    } catch {
      // not a JSON answer
    }
    return { error: offline }
  } catch {
    return { error: offline }
  }
}

// Staff of a shop with several branches must have one before saving.
export function needsBranch(role, value, branches) {
  return role === 'employee' && branches.filter(branch => branch.active !== false).length > 1 && !value
}
