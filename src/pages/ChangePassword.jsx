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
        <p className="text-gray-400 text-sm" role="status">Checking session...</p>
      </div>
    )
  }

  if (!user) {
    if (!linkFailed) return <Navigate to="/login" replace />
    return (
      <Card title="Reset link expired">
        <p className="text-sm text-stone-600">
          This password reset link has expired or was already used. Request a new one.
        </p>
        <Link to="/forgot-password" className="mt-6 block w-full rounded-md bg-blue-600 py-2 px-4 text-center text-white hover:bg-blue-700">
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
        <p className="text-sm text-stone-600">Use your new password the next time you sign in.</p>
        <Link to="/" className="mt-6 block w-full rounded-md bg-blue-600 py-2 px-4 text-center text-white hover:bg-blue-700">
          Back to the POS
        </Link>
      </Card>
    )
  }

  return (
    <Card title={required ? 'Set a new password' : 'Change password'}>
      <p className="mb-6 text-sm text-stone-600">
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
              <label htmlFor="new-password" className="block text-sm font-medium text-gray-700">New password</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                minLength={MIN_LENGTH}
                required
                autoFocus
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500"
              />
              <p className="mt-1 text-xs text-stone-500">At least {MIN_LENGTH} characters.</p>
            </div>
            <div>
              <label htmlFor="confirm-password" className="block text-sm font-medium text-gray-700">Confirm new password</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                required
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          </>
        )}
        {error && <p role="alert" className="text-red-500 text-sm">{error}</p>}
        <button
          type="submit"
          disabled={saving}
          className="w-full py-2 px-4 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          {saving ? 'Saving...' : passwordSaved ? 'Continue' : 'Save password'}
        </button>
      </form>
      {required ? (
        <button type="button" onClick={handleSignOut} className="mt-4 w-full text-center text-sm text-stone-600 underline">
          Sign out
        </button>
      ) : (
        <Link to="/" className="mt-4 block text-center text-sm text-stone-600 underline">
          Cancel
        </Link>
      )}
    </Card>
  )
}

function Card({ title, children }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
      <section className="bg-white p-8 rounded shadow-md w-full max-w-md">
        <h1 className="mb-2 text-center text-2xl font-bold">{title}</h1>
        {children}
      </section>
    </main>
  )
}
