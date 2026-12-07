import { createElement, useState, useSyncExternalStore } from 'react'
import { FiHome, FiList, FiUsers, FiLogOut, FiKey, FiSettings, FiTag, FiMessageSquare, FiBriefcase, FiLayers } from 'react-icons/fi'
import { NavLink, Outlet } from 'react-router-dom'
import { Banknote, UsersRound, Wallet } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import MobileNav from './MobileNav'
import UpdateBanner from './UpdateBanner'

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
      section: 'Overview',
      path: '/dashboard',
      icon: FiHome,
      admin: true,
    },
    {
      label: 'Orders',
      section: 'Counter',
      path: '/orders',
      icon: FiList,
      staff: true,
    },
    {
      label: 'Expenses',
      section: 'Overview',
      path: '/expenses',
      icon: Wallet,
      admin: true,
    },
    {
      label: 'Customers',
      section: 'Counter',
      path: '/customers',
      icon: UsersRound,
      staff: true,
      // Owners already have a full phone bar; they find it in More.
      more: role === 'manager',
    },
    {
      label: 'Cash',
      section: 'Counter',
      path: '/cash',
      icon: Banknote,
      staff: true,
      // Staff close the drawer every shift, so it sits on their phone bar; owners find it in More.
      more: role === 'manager',
    },
    {
      label: 'Services',
      section: 'Shop setup',
      path: '/services',
      icon: FiTag,
      admin: true,
      more: true,
    },
    {
      label: 'SMS',
      section: 'Shop setup',
      path: '/sms',
      icon: FiMessageSquare,
      admin: true,
      more: true,
    },
    {
      label: 'Staff',
      section: 'Shop setup',
      path: '/staff',
      icon: FiUsers,
      admin: true,
      more: true,
    },
    {
      label: 'Tenants',
      section: 'App admin',
      path: '/tenants',
      icon: FiBriefcase,
      appAdmin: true,
    },
    {
      label: 'Plans',
      section: 'App admin',
      path: '/plans',
      icon: FiLayers,
      appAdmin: true,
      more: true,
    },
    {
      label: 'Settings',
      section: 'Shop setup',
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
  // The sidebar groups pages under short headings so each is easy to find.
  const sections = ['Overview', 'Counter', 'Shop setup', 'App admin']
    .map(name => ({ name, items: visibleNavItems.filter(item => item.section === name) }))
    .filter(section => section.items.length > 0)
  const sideLink = ({ isActive }) =>
    `flex flex-col items-center justify-center gap-1 rounded-control px-1 py-2 text-xs leading-tight transition-colors lg:h-10 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-sm ${
      isActive
        ? 'bg-puti font-semibold text-uling'
        : 'font-medium text-muted hover:bg-puti hover:text-uling'
    }`

  return (
    <div className="h-dvh overflow-hidden bg-puti flex">

      {/* SIDEBAR */}
      <aside className="hidden md:flex flex-col shrink-0 md:w-[88px] lg:w-60 h-dvh sticky top-0 overflow-y-auto bg-surface border-r border-line px-2 py-4 lg:px-3">

        <div className="mb-4 flex h-10 items-center justify-center gap-2.5 px-1.5 lg:justify-start">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-uling text-sm font-semibold text-puti" aria-hidden="true">
            {(title.trim()[0] || 'L').toUpperCase()}
          </span>

          <span className="hidden lg:block truncate text-sm font-semibold text-uling">
            {title}
          </span>
        </div>

        <nav className="flex flex-col" aria-label="Main">
          {sections.map(({ name, items }, index) => (
            <div key={name} className={index > 0 ? 'mt-2 border-t border-line pt-2 lg:mt-4 lg:border-0 lg:pt-0' : ''}>
              <p className="hidden px-3 pb-1 text-xs font-semibold text-muted lg:block">{name}</p>
              <div className="flex flex-col gap-0.5">
                {items.map(({ label, path, icon }) => (
                  <NavLink key={path} to={path} className={sideLink}>
                    {createElement(icon, { size: 18, className: 'shrink-0', 'aria-hidden': true })}
                    <span className="max-w-full truncate">{label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="mt-auto border-t border-line pt-3">
          <p className="hidden lg:block truncate px-3 pb-1 text-xs text-muted">
            {user?.email}
          </p>

          <div className="flex flex-col gap-0.5">
            <NavLink to="/change-password" className={sideLink}>
              <FiKey size={18} className="shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate"><span className="lg:hidden">Password</span><span className="hidden lg:inline">Change password</span></span>
            </NavLink>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="flex w-full flex-col items-center justify-center gap-1 rounded-control px-1 py-2 text-xs font-medium leading-tight text-muted transition-colors hover:bg-danger-bg hover:text-danger disabled:opacity-50 lg:h-10 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-sm"
            >
              <FiLogOut size={18} className="shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN */}
      <div className="flex-1 flex flex-col min-w-0 h-dvh overflow-hidden">
        <UpdateBanner />
        {!online && (
          <p className="shrink-0 bg-warning-bg px-4 py-2 text-sm text-warning" role="status">
            You’re offline. Use the paper log until the connection returns.
          </p>
        )}
        {/* PAGE CONTENT */}
        {/* relative: hidden screen-reader tables (position: absolute) stay inside the scroll area
            instead of stretching the whole page below the last card. */}
        <main className="relative flex-1 overflow-y-auto flex flex-col">
          {signOutError && <p className="bg-danger-bg px-4 py-2 text-sm text-danger" role="alert">{signOutError}</p>}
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