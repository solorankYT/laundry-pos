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
        ? 'Too many reset requests. Wait a few minutes and try again, or ask your shop owner.'
        : 'Could not send the reset link. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <main className="min-h-dvh flex items-center justify-center bg-puti p-4">
      <section className="w-full max-w-sm rounded-card border border-line bg-surface p-6 sm:p-8">
        <h1 className="mb-2 text-title text-uling">Forgot password</h1>
        {sent ? (
          <p role="status" className="text-sm text-muted">
            If {email.trim()} has a staff account, a password reset link is on its way. Open it on this
            device to choose a new password. If nothing arrives in a few minutes, check your spam folder
            or ask your shop owner.
          </p>
        ) : (
          <>
            <p className="mb-6 text-sm text-muted">
              Enter your sign-in email and we will send you a link to choose a new password.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium text-uling">Email</label>
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoFocus
                  className="mt-1.5 block w-full h-12 rounded-control border border-line bg-surface px-3.5 text-sm text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink"
                />
              </div>
              {error && <p role="alert" className="rounded-control bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
              <button
                type="submit"
                disabled={sending}
                className="flex min-h-12 w-full items-center justify-center rounded-control bg-tina px-4 text-sm font-semibold text-white transition-colors hover:bg-tina-700 active:bg-tina-800 disabled:opacity-50"
              >
                {sending ? 'Sending…' : 'Send reset link'}
              </button>
            </form>
          </>
        )}
        <Link to="/login" className="mt-4 flex min-h-12 items-center justify-center text-sm font-medium text-tina-ink underline decoration-tina-200 underline-offset-4 hover:decoration-tina-ink">
          Back to sign in
        </Link>
      </section>
    </main>
  )
}
