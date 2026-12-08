import { createElement, useEffect, useState, useSyncExternalStore } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { Banknote, Briefcase, House, KeyRound, Layers, List, LogOut, MessageSquare, Settings, Tag, Users, UsersRound, Wallet, WifiOff } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import MobileNav from './MobileNav'
import { Mark } from '../brand/Logo'
import Pill from '../ui/Pill'
import Notice from '../ui/Notice'
import UpdateBanner from './UpdateBanner'
import { PremiumLock, TrialBanner } from '../plan/Premium'
import { PREMIUM_FEATURES } from '../../lib/plan'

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
  const { user, role, shop, isAppAdmin, hasFeature, signOut } = useAuth()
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
      icon: House,
      admin: true,
    },
    {
      label: 'Orders',
      section: 'Counter',
      path: '/orders',
      icon: List,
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
      icon: Tag,
      admin: true,
      more: true,
    },
    {
      label: 'SMS',
      section: 'Shop setup',
      path: '/sms',
      icon: MessageSquare,
      admin: true,
      more: true,
    },
    {
      label: 'Staff',
      section: 'Shop setup',
      path: '/staff',
      icon: Users,
      admin: true,
      more: true,
    },
    {
      label: 'Tenants',
      section: 'App admin',
      path: '/tenants',
      icon: Briefcase,
      appAdmin: true,
    },
    {
      label: 'Plans',
      section: 'App admin',
      path: '/plans',
      icon: Layers,
      appAdmin: true,
      more: true,
    },
    {
      label: 'Settings',
      section: 'Shop setup',
      path: '/settings',
      icon: Settings,
      more: true,
    },
  ]

  const visibleNavItems = navItems.filter((item) => {
    if (item.appAdmin) return isAppAdmin
    if (item.admin) return role === 'manager'
    if (item.staff) return Boolean(role)
    return true
  }).map(item => ({
    ...item,
    // Premium pages stay in the menu with a lock; opening one shows how to upgrade.
    locked: PREMIUM_FEATURES.some(feature => feature.path === item.path) && !hasFeature(item.path),
  }))
  const title = shop?.name || (isAppAdmin ? 'App admin' : 'Labada')
  // The shop's own name is the app's name for its people; Labada stays in the background.
  useEffect(() => { document.title = title }, [title])
  const initials = title.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0].toUpperCase()).join('')
  // The sidebar groups pages under short headings so each is easy to find.
  const sections = ['Overview', 'Counter', 'Shop setup', 'App admin']
    .map(name => ({ name, items: visibleNavItems.filter(item => item.section === name) }))
    .filter(section => section.items.length > 0)
  const sideLink = ({ isActive }) =>
    `flex min-h-12 flex-col items-center justify-center gap-1 rounded-control px-1 py-2 text-xs leading-tight transition-colors lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-sm ${
      isActive
        ? 'bg-tina-50 font-semibold text-tina-ink'
        : 'font-medium text-muted hover:bg-puti hover:text-uling'
    }`

  return (
    <div className="h-dvh overflow-hidden bg-puti flex">

      {/* SIDEBAR */}
      <aside className="hidden md:flex flex-col *:shrink-0 shrink-0 md:w-[88px] lg:w-60 h-dvh sticky top-0 overflow-y-auto bg-surface border-r border-line px-2 py-4 lg:px-3">

        <div className="mb-4 flex min-h-12 items-center justify-center gap-3 px-1.5 lg:justify-start lg:px-3" title={title}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-control bg-tina text-base font-bold text-white" aria-hidden="true">
            {initials}
          </span>
          <span className="sr-only lg:not-sr-only lg:line-clamp-2 lg:text-base lg:font-semibold lg:leading-tight lg:text-uling">
            {title}
          </span>
        </div>

        <nav className="flex flex-col" aria-label="Main">
          {sections.map(({ name, items }, index) => (
            <div key={name} className={index > 0 ? 'mt-2 border-t border-line pt-2 lg:mt-4 lg:border-0 lg:pt-0' : ''}>
              <p className="hidden px-3 pb-1 text-xs font-semibold text-muted lg:block">{name}</p>
              <div className="flex flex-col gap-0.5">
                {items.map(({ label, path, icon, locked }) => (
                  <NavLink key={path} to={path} className={sideLink}>
                    {createElement(icon, { size: 20, className: 'shrink-0', 'aria-hidden': true })}
                    <span className="flex max-w-full items-center gap-1 truncate lg:flex-1">
                      <span className="truncate">{label}</span>
                      {locked && <PremiumLock className="lg:ml-auto" />}
                    </span>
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
              <KeyRound size={20} className="shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate"><span className="lg:hidden">Password</span><span className="hidden lg:inline">Change password</span></span>
            </NavLink>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="flex w-full flex-col items-center justify-center gap-1 min-h-12 rounded-control px-1 py-2 text-xs font-medium leading-tight text-muted transition-colors hover:bg-danger-bg hover:text-danger disabled:opacity-50 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-sm"
            >
              <LogOut size={20} className="shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>

          <p className="mt-3 flex items-center justify-center gap-1.5 px-3 text-xs text-muted lg:justify-start" title="Powered by Labada">
            <Mark size={14} className="shrink-0 text-muted" />
            <span className="hidden lg:inline">Powered by Labada</span>
          </p>
        </div>
      </aside>

      {/* MAIN */}
      <div className="flex-1 flex flex-col min-w-0 h-dvh overflow-hidden">
        <UpdateBanner />
        <TrialBanner />
        {!online && (
          // A small, calm pill that never blocks the screen. Orders are not saved while
          // offline, so it points staff to the paper log.
          <div className="pointer-events-none fixed inset-x-0 top-[max(0.5rem,env(safe-area-inset-top))] z-[85] flex justify-center px-4" role="status">
            <Pill tone="warning" icon={WifiOff} size="md" className="shadow-raised">
              Offline · use the paper log
            </Pill>
          </div>
        )}
        {/* PAGE CONTENT */}
        {/* relative: hidden screen-reader tables (position: absolute) stay inside the scroll area
            instead of stretching the whole page below the last card. */}
        <main className="relative flex-1 overflow-y-auto flex flex-col">
          {signOutError && <Notice className="m-3">{signOutError}</Notice>}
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