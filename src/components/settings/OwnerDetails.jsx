import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { manageStaff } from '../../lib/staff'
import { useAuth } from '../../hooks/useAuth'
import { button } from '../orders/buttons'
import Notice from '../ui/Notice'
import Skeleton from '../ui/Skeleton'
import { INPUT, saveError } from './forms'

// The shop's name: shown at the top of the app and printed on claim stubs. Owners only.
export function ShopName() {
  const { shop, refreshShop } = useAuth()
  const [name, setName] = useState(shop?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const changed = name.trim() !== (shop?.name ?? '')

  async function save(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter your shop’s name.')
    setBusy(true)
    setError('')
    setSaved('')
    const { error: failure } = await supabase.rpc('save_shop_name', { p_name: name.trim() })
    if (failure) {
      setBusy(false)
      return setError(saveError(failure))
    }
    await refreshShop()
    setBusy(false)
    setName(name.trim())
    setSaved('Shop name saved')
  }

  return (
    <section aria-labelledby="shop-name-heading" className="rounded-card border border-line bg-surface p-5">
      <h2 id="shop-name-heading" className="text-section text-uling">Your shop</h2>
      <p className="mt-0.5 text-sm text-muted">Shown at the top of the app for you and your staff, and printed on claim stubs.</p>
      <form onSubmit={save} className="mt-4 space-y-3">
        <label className="block text-sm font-medium text-uling">
          Shop name
          <input value={name} maxLength={120} onChange={e => { setName(e.target.value); setSaved('') }} placeholder="For example: Sunshine Laundry" className={INPUT} />
        </label>
        {error && <Notice>{error}</Notice>}
        {saved && <Notice tone="success">{saved}</Notice>}
        <button type="submit" disabled={busy || !changed} className={button('primary')}>{busy ? 'Saving…' : 'Save shop name'}</button>
      </form>
    </section>
  )
}

// The owner's own name and sign-in email. Changing the email needs the current password.
export function MyAccount() {
  const { user, refreshUser } = useAuth()
  const [me, setMe] = useState(undefined)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState(user?.email ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  useEffect(() => {
    let active = true
    supabase.rpc('staff_list').then(({ data, error: failure }) => {
      if (!active) return
      const mine = data?.find(person => person.is_me)
      if (failure || !mine) return setLoadError('Your details could not be loaded. Check the connection and reload.')
      setMe(mine)
      setName(mine.display_name)
    })
    return () => { active = false }
  }, [])

  const nameChanged = me && name.trim() !== me.display_name
  const emailChanged = email.trim().toLowerCase() !== (user?.email ?? '').toLowerCase()

  async function save(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter your name.')
    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.')
    if (emailChanged && !password) return setError('Enter your current password to change your email.')
    setBusy(true)
    setError('')
    setSaved('')

    if (nameChanged) {
      const { error: failure } = await supabase.rpc('save_staff', {
        p_user_id: me.user_id, p_display_name: name.trim(), p_role: me.role, p_active: me.active,
      })
      if (failure) {
        setBusy(false)
        return setError(saveError(failure))
      }
      setMe(current => ({ ...current, display_name: name.trim() }))
    }

    if (emailChanged) {
      const { error: failure } = await manageStaff({ action: 'change-email', email: email.trim(), password })
      if (failure) {
        setBusy(false)
        return setError(nameChanged ? `Your name was saved, but not your email: ${failure}` : failure)
      }
      await refreshUser()
      setPassword('')
      setEmail(email.trim().toLowerCase())
    }

    setBusy(false)
    setSaved(emailChanged ? `Saved. Sign in with ${email.trim().toLowerCase()} from now on.` : 'Saved')
  }

  return (
    <section aria-labelledby="account-heading" className="rounded-card border border-line bg-surface p-5">
      <h2 id="account-heading" className="text-section text-uling">Your account</h2>
      <p className="mt-0.5 text-sm text-muted">Your name, as staff see it in order history, and the email you sign in with.</p>
      {loadError ? (
        <Notice className="mt-4">{loadError}</Notice>
      ) : me === undefined ? (
        <Skeleton className="mt-4 h-40 rounded-control" />
      ) : (
        <form onSubmit={save} className="mt-4 space-y-3" noValidate>
          <label className="block text-sm font-medium text-uling">
            Your name
            <input value={name} maxLength={100} onChange={e => { setName(e.target.value); setSaved('') }} autoComplete="name" className={INPUT} />
          </label>
          <label className="block text-sm font-medium text-uling">
            Sign-in email
            <input type="email" value={email} maxLength={254} onChange={e => { setEmail(e.target.value); setSaved('') }} autoComplete="email" className={INPUT} />
          </label>
          {emailChanged && (
            <label className="block text-sm font-medium text-uling">
              Current password
              <span className="block text-sm font-normal text-muted">To keep your account safe, enter your password to change your email.</span>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" className={INPUT} />
            </label>
          )}
          {error && <Notice>{error}</Notice>}
          {saved && <Notice tone="success">{saved}</Notice>}
          <button type="submit" disabled={busy || !(nameChanged || emailChanged)} className={button('primary')}>{busy ? 'Saving…' : 'Save'}</button>
        </form>
      )}
    </section>
  )
}
