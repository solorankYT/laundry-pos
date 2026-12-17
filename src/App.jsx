import { lazy, Suspense, useState } from 'react'
import PageLoading from './components/ui/PageLoading'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import AppLayout from './components/layout/AppLayout'
import Login from './pages/Login'
import ChangePassword from './pages/ChangePassword'
import ForgotPassword from './pages/ForgotPassword'
// The counter's screen loads with the app; every other page loads the first time it is opened,
// so a cashier's phone does not download the dashboard, charts and admin pages up front.
import Orders from './pages/Orders'
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Staff = lazy(() => import('./pages/Staff'))
const Services = lazy(() => import('./pages/Services'))
const TextMessages = lazy(() => import('./pages/TextMessages'))
const Settings = lazy(() => import('./pages/Settings'))
const Cash = lazy(() => import('./pages/Cash'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Customers = lazy(() => import('./pages/Customers'))
const Customer = lazy(() => import('./pages/Customer'))
const Tenants = lazy(() => import('./pages/admin/Tenants'))
const Tenant = lazy(() => import('./pages/admin/Tenant'))
const Plans = lazy(() => import('./pages/admin/Plans'))
const Privacy = lazy(() => import('./pages/Privacy'))
const Terms = lazy(() => import('./pages/Terms'))
import { Splash } from './components/brand/Logo'
import { PremiumGate, Upgrade } from './components/plan/Premium'

function ProtectedRoute({ children }) {
  const { user, role, isAppAdmin, loading, error, passwordChangeRequired, retryAccess, signOut } = useAuth()
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)

  if (loading) {
    return <Splash label="Checking staff access" />
  }

  if (!user) return <Navigate to="/login" replace />

  // A temporary password or a reset link: choose a new password before using the POS.
  if (passwordChangeRequired) return <Navigate to="/change-password" replace />

  if (!role && !isAppAdmin) {
    async function leave() {
      setSigningOut(true)
      setSignOutError('')
      try {
        await signOut()
      } catch {
        setSignOutError('Could not sign out. Check your connection and try again.')
        setSigningOut(false)
      }
    }

    return (
      <main className="grid min-h-screen place-items-center p-4">
        <section className="max-w-md space-y-4 rounded-control border border-line bg-surface p-6">
          <h1 className="text-section">Staff access</h1>
          <p>{error
            ? 'Could not check staff access. Check your connection and retry.'
            : 'This account does not have active staff access. Ask the shop owner to turn it back on.'}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="rounded-control bg-tina-700 px-4 py-2 text-white" onClick={retryAccess}>
              Check again
            </button>
            <button type="button" className="rounded-control border px-4 py-2" onClick={leave} disabled={signingOut}>
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
          {signOutError && <p role="alert" className="text-danger">{signOutError}</p>}
        </section>
      </main>
    )
  }

  return children
}

// Shop pages need a staff account; an app admin without one goes to Tenants.
function StaffRoute({ children }) {
  const { role } = useAuth()
  return role ? children : <Navigate to="/tenants" replace />
}

function ManagerRoute({ children }) {
  const { role } = useAuth()
  if (!role) return <Navigate to="/tenants" replace />
  return role === 'manager' ? children : <Navigate to="/orders" replace />
}

// Pages for whoever runs the app for every shop (see laundry_private.app_admins).
function AppAdminRoute({ children }) {
  const { isAppAdmin } = useAuth()
  return isAppAdmin ? children : <Navigate to="/" replace />
}

function StaffHome() {
  const { role } = useAuth()
  if (!role) return <Navigate to="/tenants" replace />
  return <Navigate to={role === 'manager' ? '/dashboard' : '/orders'} replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/change-password" element={<ChangePassword />} />
        <Route path="/privacy" element={<Suspense fallback={<PageLoading />}><Privacy /></Suspense>} />
        <Route path="/terms" element={<Suspense fallback={<PageLoading />}><Terms /></Suspense>} />

        <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
          <Route index element={<StaffHome />} />
          <Route path="/orders" element={<StaffRoute><Orders /></StaffRoute>} />
          <Route path="/customers" element={<StaffRoute><Customers /></StaffRoute>} />
          <Route path="/customers/:id" element={<StaffRoute><Customer /></StaffRoute>} />
          <Route path="/services" element={<ManagerRoute><Services /></ManagerRoute>} />
          <Route path="/sms" element={<ManagerRoute><PremiumGate feature="/sms"><TextMessages /></PremiumGate></ManagerRoute>} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/cash" element={<StaffRoute><Cash /></StaffRoute>} />
          <Route path="/prices" element={<Navigate to="/services" replace />} />
          <Route path="/staff" element={<ManagerRoute><Staff /></ManagerRoute>} />
          <Route path="/users" element={<Navigate to="/staff" replace />} />
          <Route path="/dashboard" element={<ManagerRoute><Dashboard /></ManagerRoute>} />
          <Route path="/expenses" element={<ManagerRoute><PremiumGate feature="/expenses"><Expenses /></PremiumGate></ManagerRoute>} />
          <Route path="/upgrade" element={<StaffRoute><Upgrade /></StaffRoute>} />
          <Route path="/tenants" element={<AppAdminRoute><Tenants /></AppAdminRoute>} />
          <Route path="/tenants/:shopId" element={<AppAdminRoute><Tenant /></AppAdminRoute>} />
          <Route path="/plans" element={<AppAdminRoute><Plans /></AppAdminRoute>} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
