import { createElement, useState, useSyncExternalStore } from 'react'
import { FiHome, FiList, FiUsers, FiLogOut, FiKey, FiSettings, FiTag, FiMessageSquare, FiBriefcase, FiLayers } from 'react-icons/fi'
import { NavLink, Outlet } from 'react-router-dom'
import { Banknote, Wallet } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import MobileNav from './MobileNav'

function subscribeToConnection(onChange) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

const isOnline = () => navigator.onLine

export default function AppLayout() {
  const online = useSyncExternalStore(subscribeToConnection, isOnline)
  const { user, role, shop, isAppAdmin, signOut } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError('')
    try {
      await signOut()
    } catch {
      setSignOutError('Could not sign out. Check your connection and try again.')
      setSigningOut(false)
    }
  }

  const navItems = [
    {
      label: 'Dashboard',
      path: '/dashboard',
      icon: FiHome,
      admin: true,
    },
    {
      label: 'Orders',
      path: '/orders',
      icon: FiList,
      staff: true,
    },
    {
      label: 'Expenses',
      path: '/expenses',
      icon: Wallet,
      admin: true,
    },
    {
      label: 'Cash',
      path: '/cash',
      icon: Banknote,
      staff: true,
      // Staff close the drawer every shift, so it sits on their phone bar; owners find it in More.
      more: role === 'manager',
    },
    {
      label: 'Services',
      path: '/services',
      icon: FiTag,
      admin: true,
      more: true,
    },
    {
      label: 'SMS',
      path: '/sms',
      icon: FiMessageSquare,
      admin: true,
      more: true,
    },
    {
      label: 'Staff',
      path: '/staff',
      icon: FiUsers,
      admin: true,
      more: true,
    },
    {
      label: 'Tenants',
      path: '/tenants',
      icon: FiBriefcase,
      appAdmin: true,
    },
    {
      label: 'Plans',
      path: '/plans',
      icon: FiLayers,
      appAdmin: true,
      more: true,
    },
    {
      label: 'Settings',
      path: '/settings',
      icon: FiSettings,
      more: true,
    },
  ]

  const visibleNavItems = navItems.filter((item) => {
    if (item.appAdmin) return isAppAdmin
    if (item.admin) return role === 'manager'
    if (item.staff) return Boolean(role)
    return true
  })
  const title = shop?.name || (isAppAdmin ? 'App admin' : 'Laundry POS')

  return (
    <div className="min-h-screen bg-linen flex">

      {/* SIDEBAR */}
      <aside className="hidden md:flex flex-col shrink-0 md:w-[72px] lg:w-60 h-screen sticky top-0 bg-surface border-r border-ink-200 px-3 py-4">

        <div className="mb-6 flex h-10 items-center gap-2.5 px-1.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-900 text-sm font-bold text-ink-50" aria-hidden="true">
            {(title.trim()[0] || 'L').toUpperCase()}
          </span>

          <span className="hidden lg:block truncate text-[15px] font-semibold text-ink-900">
            {title}
          </span>
        </div>

        <nav className="flex flex-col gap-1" aria-label="Main">
          {visibleNavItems.map(({ label, path, icon }) => (
            <NavLink
              key={path}
              to={path}
              title={label}
              aria-label={label}
              className={({ isActive }) =>
                `flex h-11 items-center gap-3 rounded-[10px] px-3.5 text-sm transition-colors md:justify-center lg:justify-start ${
                  isActive
                    ? 'bg-ink-100 font-semibold text-ink-900'
                    : 'font-medium text-ink-500 hover:bg-ink-50 hover:text-ink-900'
                }`
              }
            >
              {createElement(icon, { size: 18, className: 'shrink-0', 'aria-hidden': true })}

              <span className="hidden lg:inline">
                {label}
              </span>
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto border-t border-ink-100 pt-3">
          <p className="hidden lg:block truncate px-1.5 pb-1 text-xs text-ink-500">
            {user?.email}
          </p>

          <NavLink
            to="/change-password"
            title="Change password"
            aria-label="Change password"
            className={({ isActive }) => `flex h-11 w-full items-center gap-3 rounded-[10px] px-3.5 text-sm transition-colors md:justify-center lg:justify-start ${isActive ? 'bg-ink-100 font-semibold text-ink-900' : 'font-medium text-ink-500 hover:bg-ink-50 hover:text-ink-900'}`}
          >
            <FiKey size={18} className="shrink-0" aria-hidden="true" />

            <span className="hidden lg:inline">
              Change password
            </span>
          </NavLink>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-11 w-full items-center gap-3 rounded-[10px] px-3.5 text-sm font-medium text-ink-500 transition-colors hover:bg-red-50 hover:text-red-700 md:justify-center lg:justify-start disabled:opacity-50"
          >
            <FiLogOut size={18} className="shrink-0" aria-hidden="true" />

            <span className="hidden lg:inline">
              {signingOut ? 'Signing out…' : 'Sign out'}
            </span>
          </button>
        </div>
      </aside>

      {/* MAIN */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        {!online && (
          <p className="shrink-0 bg-amber-100 px-4 py-2 text-sm text-amber-900" role="status">
            You’re offline. Use the paper log until the connection returns.
          </p>
        )}
        {/* PAGE CONTENT */}
        <main className="flex-1 overflow-y-auto flex flex-col">
          {signOutError && <p className="bg-red-50 px-4 py-2 text-sm text-red-800" role="alert">{signOutError}</p>}
          <div className="flex-1">
            <Outlet />
          </div>

          {/* MOBILE NAV */}
          <MobileNav
            items={visibleNavItems.filter(item => !item.more)}
            moreItems={visibleNavItems.filter(item => item.more)}
            email={user?.email}
            shopName={title}
            canAddOrder={Boolean(role)}
            onSignOut={handleSignOut}
            signingOut={signingOut}
          />
        </main>
      </div>
    </div>
  )
}