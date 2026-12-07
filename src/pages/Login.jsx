import { useState, useEffect } from 'react'
import { useAuth } from '../hooks/useAuth'
import { Link, useNavigate } from 'react-router-dom'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { signIn, user, loading: authLoading } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (!authLoading && user) {
      navigate('/', { replace: true })
    }
  }, [user, authLoading, navigate])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await signIn(email, password)
      navigate('/', { replace: true })
    } catch (error) {
      setError(error?.code === 'invalid_credentials'
        ? 'Invalid email or password'
        : 'Could not sign in. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted text-sm">Checking your session…</p>
      </div>
    )
  }

  return (
    <div className="min-h-dvh flex items-center justify-center bg-puti p-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 sm:p-8">
        <h1 className="mb-1 text-2xl font-semibold text-uling">
          {import.meta.env.VITE_SHOP_NAME?.trim() || 'Laundry POS'}
        </h1>
        <p className="mb-6 text-sm text-muted">Staff sign-in</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="staff-email" className="block text-sm font-medium text-uling">Email</label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              id="staff-email"
              autoComplete="username"
              type="email"
              placeholder="email@example.com"
              required
              className="mt-1.5 block w-full h-12 rounded-control border border-line bg-surface px-3.5 text-sm text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink"
            />
          </div>
          <div>
            <label htmlFor="staff-password" className="block text-sm font-medium text-uling">Password</label>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              id="staff-password"
              autoComplete="current-password"
              type="password"
              required
              className="mt-1.5 block w-full h-12 rounded-control border border-line bg-surface px-3.5 text-sm text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink"
            />
          </div>
          <p className="text-right text-sm">
            <Link to="/forgot-password" className="font-medium text-uling underline decoration-line underline-offset-4 hover:decoration-uling">Forgot password?</Link>
          </p>
          {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="flex min-h-12 w-full items-center justify-center rounded-control bg-tina px-4 text-sm font-semibold text-white transition-colors hover:bg-tina-700 active:bg-tina-800 disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}