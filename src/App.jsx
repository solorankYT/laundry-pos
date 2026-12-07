import { useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import AppLayout from './components/layout/AppLayout'
import Login from './pages/Login'
import ChangePassword from './pages/ChangePassword'
import ForgotPassword from './pages/ForgotPassword'
import Orders from './pages/Orders'
import Dashboard from './pages/Dashboard'
import Staff from './pages/Staff'
import Services from './pages/Services'
import TextMessages from './pages/TextMessages'
import Settings from './pages/Settings'
import Cash from './pages/Cash'
import Expenses from './pages/Expenses'
import Customers from './pages/Customers'
import Customer from './pages/Customer'
import Tenants from './pages/admin/Tenants'
import Tenant from './pages/admin/Tenant'
import Plans from './pages/admin/Plans'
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
