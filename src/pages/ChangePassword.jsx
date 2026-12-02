import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'

const MIN_LENGTH = 8

// A reset link that failed (expired or already used) comes back with the error in the URL hash.
function resetLinkError() {
  const params = new URLSearchParams(window.location.hash.slice(1))
  return Boolean(params.get('error_code') || params.get('error'))
}

function passwordError(error) {
  switch (error?.code) {
    case 'same_password':
      return 'Choose a password different from your current one.'
    case 'weak_password':
      return error.message || 'Choose a stronger password.'
    case 'reauthentication_needed':
    case 'session_expired':
    case 'session_not_found':
      return 'Your session has expired. Sign out, sign in again, then change your password.'
    default:
      return 'Could not change your password. Check your connection and try again.'
  }
}

export default function ChangePassword() {
  const { user, loading, recovering, mustChangePassword, changePassword, signOut } = useAuth()
  const navigate = useNavigate()
  const [linkFailed] = useState(resetLinkError)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  // The new password was saved but the follow-up step failed; retry only that step.
  const [passwordSaved, setPasswordSaved] = useState(false)
  const [done, setDone] = useState(false)

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-ink-500 text-sm" role="status">Checking your session…</p>
      </div>
    )
  }

  if (!user) {
    if (!linkFailed) return <Navigate to="/login" replace />
    return (
      <Card title="Reset link expired">
        <p className="text-sm text-ink-600">
          This password reset link has expired or was already used. Request a new one.
        </p>
        <Link to="/forgot-password" className="mt-6 flex min-h-12 w-full items-center justify-center rounded-[10px] bg-bluing-600 px-4 text-[15px] font-semibold text-white transition-colors hover:bg-bluing-700 active:bg-bluing-800 disabled:opacity-50">
          Request a new link
        </Link>
      </Card>
    )
  }

  const required = recovering || mustChangePassword

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    if (!passwordSaved) {
      if (password.length < MIN_LENGTH) {
        setError(`Use at least ${MIN_LENGTH} characters.`)
        return
      }
      if (password !== confirm) {
        setError('The two passwords do not match.')
        return
      }
    }

    setSaving(true)
    try {
      await changePassword(passwordSaved ? null : password)
      if (required) {
        navigate('/', { replace: true })
      } else {
        setDone(true)
      }
    } catch (error) {
      if (error?.passwordUpdated) {
        setPasswordSaved(true)
        setError('Your new password was saved, but the app could not confirm it. Check your connection and press Continue.')
      } else {
        setError(passwordError(error))
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleSignOut() {
    try {
      await signOut()
    } catch {
      setError('Could not sign out. Check your connection and try again.')
    }
  }

  if (done) {
    return (
      <Card title="Password changed">
        <p className="text-sm text-ink-600">Use your new password the next time you sign in.</p>
        <Link to="/" className="mt-6 flex min-h-12 w-full items-center justify-center rounded-[10px] bg-bluing-600 px-4 text-[15px] font-semibold text-white transition-colors hover:bg-bluing-700 active:bg-bluing-800 disabled:opacity-50">
          Back to the POS
        </Link>
      </Card>
    )
  }

  return (
    <Card title={required ? 'Set a new password' : 'Change password'}>
      <p className="mb-6 text-sm text-ink-600">
        {mustChangePassword && !recovering
          ? 'You signed in with a temporary password. Choose your own password to continue.'
          : `Choose a new password for ${user.email}.`}
      </p>
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Lets password managers save the new password under the right account. */}
        <input type="email" autoComplete="username" value={user.email ?? ''} readOnly hidden />
        {!passwordSaved && (
          <>
            <div>
              <label htmlFor="new-password" className="block text-sm font-medium text-ink-800">New password</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                minLength={MIN_LENGTH}
                required
                autoFocus
                className="mt-1.5 block w-full h-12 rounded-[10px] border border-ink-200 bg-surface px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500"
              />
              <p className="mt-1 text-xs text-ink-500">At least {MIN_LENGTH} characters.</p>
            </div>
            <div>
              <label htmlFor="confirm-password" className="block text-sm font-medium text-ink-800">Confirm new password</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                required
                className="mt-1.5 block w-full h-12 rounded-[10px] border border-ink-200 bg-surface px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500"
              />
            </div>
          </>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={saving}
          className="flex min-h-12 w-full items-center justify-center rounded-[10px] bg-bluing-600 px-4 text-[15px] font-semibold text-white transition-colors hover:bg-bluing-700 active:bg-bluing-800 disabled:opacity-50"
        >
          {saving ? 'Saving…' : passwordSaved ? 'Continue' : 'Save password'}
        </button>
      </form>
      {required ? (
        <button type="button" onClick={handleSignOut} className="mt-4 w-full text-sm font-medium text-ink-700 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">
          Sign out
        </button>
      ) : (
        <Link to="/" className="mt-4 block text-sm font-medium text-ink-700 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">
          Cancel
        </Link>
      )}
    </Card>
  )
}

function Card({ title, children }) {
  return (
    <main className="min-h-dvh flex items-center justify-center bg-linen p-4">
      <section className="w-full max-w-sm rounded-2xl border border-ink-200 bg-surface p-6 sm:p-8">
        <h1 className="mb-2 text-2xl font-bold text-ink-900">{title}</h1>
        {children}
      </section>
    </main>
  )
}
