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
    <main className="min-h-dvh flex items-center justify-center bg-linen p-4">
      <section className="w-full max-w-sm rounded-2xl border border-ink-200 bg-surface p-6 sm:p-8">
        <h1 className="mb-2 text-2xl font-bold text-ink-900">Forgot password</h1>
        {sent ? (
          <p role="status" className="text-sm text-ink-600">
            If {email.trim()} has a staff account, a password reset link is on its way. Open it on this
            device to choose a new password. If nothing arrives in a few minutes, check your spam folder
            or ask your shop manager.
          </p>
        ) : (
          <>
            <p className="mb-6 text-sm text-ink-600">
              Enter your sign-in email and we will send you a link to choose a new password.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium text-ink-800">Email</label>
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoFocus
                  className="mt-1.5 block w-full h-12 rounded-[10px] border border-ink-200 bg-surface px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500"
                />
              </div>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <button
                type="submit"
                disabled={sending}
                className="flex min-h-12 w-full items-center justify-center rounded-[10px] bg-bluing-600 px-4 text-[15px] font-semibold text-white transition-colors hover:bg-bluing-700 active:bg-bluing-800 disabled:opacity-50"
              >
                {sending ? 'Sending…' : 'Send reset link'}
              </button>
            </form>
          </>
        )}
        <Link to="/login" className="mt-4 block text-sm font-medium text-ink-700 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">
          Back to sign in
        </Link>
      </section>
    </main>
  )
}
