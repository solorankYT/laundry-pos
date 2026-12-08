import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { AuthContext } from './useAuth'
import { planHasFeature } from '../lib/plan'

export default function AuthProvider({ children }) {
  const [staff, setStaff] = useState({
    user: null, role: null, shop: null, plan: null, isAppAdmin: false, mustChangePassword: false, loading: true, error: null,
  })
  // True after the user opens a password reset link, until they set a new password.
  const [recovering, setRecovering] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let revision = 0
    let pendingRoleCheck

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const current = ++revision
      clearTimeout(pendingRoleCheck)
      const user = session?.user ?? null

      if (event === 'PASSWORD_RECOVERY') setRecovering(true)

      if (!user) {
        setRecovering(false)
        setStaff({ user: null, role: null, shop: null, plan: null, isAppAdmin: false, mustChangePassword: false, loading: false, error: null })
        return
      }

      setStaff(previous => previous.user?.id === user.id && (previous.role || previous.isAppAdmin)
        ? previous
        : { user, role: null, shop: null, plan: null, isAppAdmin: false, mustChangePassword: false, loading: true, error: null })

      // Supabase dispatches auth events while holding its session lock.
      pendingRoleCheck = setTimeout(async () => {
        const [{ data, error }, shopResult, passwordResult, adminResult, planResult] = await Promise.all([
          supabase.rpc('get_staff_role'),
          // Row-level security returns only the signed-in staff member's shop.
          supabase.from('shops').select('id,name').maybeSingle(),
          supabase.rpc('must_change_password'),
          // The app admin (whoever runs this app for every shop). Fails harmlessly before the
          // app admin migration is installed, so staff sign-in never depends on it.
          supabase.rpc('is_app_admin'),
          // The shop's plan: Premium features and the free trial. Fails harmlessly for app admins
          // without a shop and before the free trial migration is installed.
          supabase.rpc('shop_plan'),
        ])
        if (current !== revision) return

        const role = data === 'employee' || data === 'manager' ? data : null
        setStaff({
          user,
          role,
          shop: shopResult.data ?? null,
          plan: planResult.data ?? null,
          isAppAdmin: adminResult.data === true,
          mustChangePassword: passwordResult.data === true,
          loading: false,
          error: error ?? shopResult.error ?? passwordResult.error,
        })
      }, 0)
    })

    return () => {
      revision++
      clearTimeout(pendingRoleCheck)
      subscription.unsubscribe()
    }
  }, [attempt])

  const signIn = async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
  }

  // Sets the signed-in user's new password and clears the temporary-password requirement.
  // Pass no password to retry only the second step after the password itself was saved.
  const changePassword = async (password) => {
    if (password) {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
    }
    const { error } = await supabase.rpc('mark_password_changed')
    if (error) {
      error.passwordUpdated = true
      throw error
    }
    setRecovering(false)
    setStaff(previous => ({ ...previous, mustChangePassword: false }))
    // The password update fired an auth event whose staff check may have read the old flag.
    // Re-subscribing discards that check and reads the cleared flag.
    setAttempt(attempt => attempt + 1)
  }

  // After the owner renames the shop: show the new name everywhere without signing in again.
  const refreshShop = async () => {
    const { data } = await supabase.from('shops').select('id,name').maybeSingle()
    if (data) setStaff(previous => ({ ...previous, shop: data }))
  }

  // After a login email changes: a new session carries the new email.
  const refreshUser = async () => {
    const { data } = await supabase.auth.refreshSession()
    if (data?.user) setStaff(previous => ({ ...previous, user: data.user }))
  }

  const signOut = async () => {
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) throw error
  }

  return (
    <AuthContext.Provider value={{
      ...staff,
      // Premium features: hasFeature('sms'), hasFeature('/expenses'). A free trial has Expenses only.
      hasFeature: (feature) => planHasFeature(staff.plan, feature),
      // A reset link or a temporary password: the user must set a new password first.
      passwordChangeRequired: recovering || staff.mustChangePassword,
      recovering,
      changePassword,
      refreshShop,
      refreshUser,
      retryAccess: () => setAttempt(attempt => attempt + 1),
      signIn,
      signOut,
      logout: signOut,
    }}>
      {children}
    </AuthContext.Provider>
  )
}
