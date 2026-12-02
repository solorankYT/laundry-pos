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
        <p className="text-ink-500 text-sm">Checking your session…</p>
      </div>
    )
  }

  return (
    <div className="min-h-dvh flex items-center justify-center bg-linen p-4">
      <div className="w-full max-w-sm rounded-2xl border border-ink-200 bg-surface p-6 sm:p-8">
        <h1 className="mb-1 text-2xl font-bold text-ink-900">
          {import.meta.env.VITE_SHOP_NAME?.trim() || 'Laundry POS'}
        </h1>
        <p className="mb-6 text-sm text-ink-600">Staff sign-in</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="staff-email" className="block text-sm font-medium text-ink-800">Email</label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              id="staff-email"
              autoComplete="username"
              type="email"
              placeholder="email@example.com"
              required
              className="mt-1.5 block w-full h-12 rounded-[10px] border border-ink-200 bg-surface px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500"
            />
          </div>
          <div>
            <label htmlFor="staff-password" className="block text-sm font-medium text-ink-800">Password</label>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              id="staff-password"
              autoComplete="current-password"
              type="password"
              required
              className="mt-1.5 block w-full h-12 rounded-[10px] border border-ink-200 bg-surface px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none transition-colors focus:border-bluing-500"
            />
          </div>
          <p className="text-right text-sm">
            <Link to="/forgot-password" className="font-medium text-ink-700 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">Forgot password?</Link>
          </p>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="flex min-h-12 w-full items-center justify-center rounded-[10px] bg-bluing-600 px-4 text-[15px] font-semibold text-white transition-colors hover:bg-bluing-700 active:bg-bluing-800 disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}