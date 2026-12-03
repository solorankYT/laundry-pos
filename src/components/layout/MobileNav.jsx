import { createElement, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { CircleUserRound, KeyRound, LogOut, Plus, X, Users } from 'lucide-react'
import ThemeSwitcher from './ThemeSwitcher'

const ITEM_CLASS = 'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1'

export default function MobileNav({ items, email, shopName, staffLink, onSignOut, signingOut }) {
  const navigate = useNavigate()
  const [accountOpen, setAccountOpen] = useState(false)

  return (
    <>
      <div className="h-24 shrink-0 md:hidden" aria-hidden="true" />
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-2 md:hidden"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded-full border border-ink-200 bg-surface/95 p-1.5 shadow-lg backdrop-blur-xl">
          {items.map(({ path, label, icon }) => (
            <NavLink
              key={path}
              to={path}
              className={({ isActive }) =>
                `${ITEM_CLASS} ${isActive ? 'bg-ink-100 text-ink-900' : 'text-ink-500'}`
              }
            >
              {createElement(icon, { size: 18, 'aria-hidden': true })}
              <span className="max-w-full truncate text-[10px] font-semibold leading-none">{label}</span>
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={accountOpen}
            className={`${ITEM_CLASS} ${accountOpen ? 'bg-ink-100 text-ink-900' : 'text-ink-500'}`}
          >
            <CircleUserRound size={18} aria-hidden="true" />
            <span className="max-w-full truncate text-[10px] font-semibold leading-none">Account</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => navigate('/orders?action=new')}
          aria-label="Add order"
          className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-bluing-600 text-white shadow-lg"
        >
          <Plus size={24} aria-hidden="true" />
        </button>
      </nav>

      {accountOpen && (
        <AccountSheet
          email={email}
          shopName={shopName}
          staffLink={staffLink}
          signingOut={signingOut}
          onSignOut={onSignOut}
          onClose={() => setAccountOpen(false)}
        />
      )}
    </>
  )
}

function AccountSheet({ email, shopName, staffLink, signingOut, onSignOut, onClose }) {
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[70] md:hidden">
      <button type="button" aria-label="Close account menu" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/30" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-sheet-title"
        className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-surface px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="account-sheet-title" className="truncate text-base font-semibold text-ink-900">
              {shopName || 'Account'}
            </h2>
            {email && <p className="truncate text-sm text-ink-500">{email}</p>}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-ink-100 text-ink-600"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="mb-3">
          <p className="mb-1.5 text-sm font-medium text-ink-600">Appearance</p>
          <ThemeSwitcher />
        </div>
        <div className="space-y-1">
          {staffLink && (
            <Link
              to="/users"
              onClick={onClose}
              className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink-800 hover:bg-ink-100"
            >
              <Users size={18} aria-hidden="true" className="text-ink-500" />
              Staff
            </Link>
          )}
          <Link
            to="/change-password"
            onClick={onClose}
            className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink-800 hover:bg-ink-100"
          >
            <KeyRound size={18} aria-hidden="true" className="text-ink-500" />
            Change password
          </Link>
          <button
            type="button"
            onClick={onSignOut}
            disabled={signingOut}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <LogOut size={18} aria-hidden="true" />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </section>
    </div>
  )
}
