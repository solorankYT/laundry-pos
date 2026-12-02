import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSending(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/change-password`,
      })
      if (error) throw error
      setSent(true)
    } catch (error) {
      setError(error?.status === 429 || error?.code === 'over_email_send_rate_limit'
        ? 'Too many reset requests. Wait a few minutes and try again, or ask your shop manager.'
        : 'Could not send the reset link. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
      <section className="bg-white p-8 rounded shadow-md w-full max-w-md">
        <h1 className="mb-2 text-center text-2xl font-bold">Forgot password</h1>
        {sent ? (
          <p role="status" className="text-sm text-stone-600">
            If {email.trim()} has a staff account, a password reset link is on its way. Open it on this
            device to choose a new password. If nothing arrives in a few minutes, check your spam folder
            or ask your shop manager.
          </p>
        ) : (
          <>
            <p className="mb-6 text-sm text-stone-600">
              Enter your sign-in email and we will send you a link to choose a new password.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium text-gray-700">Email</label>
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoFocus
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
              {error && <p role="alert" className="text-red-500 text-sm">{error}</p>}
              <button
                type="submit"
                disabled={sending}
                className="w-full py-2 px-4 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                {sending ? 'Sending...' : 'Send reset link'}
              </button>
            </form>
          </>
        )}
        <Link to="/login" className="mt-4 block text-center text-sm text-stone-600 underline">
          Back to sign in
        </Link>
      </section>
    </main>
  )
}
