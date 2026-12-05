import { createElement, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight, Ellipsis, KeyRound, LogOut, Plus, X } from 'lucide-react'

const ITEM_CLASS = 'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1'

// Phone menu: the main pages, a More button for everything else (and the account), and + for a new order.
export default function MobileNav({ items, moreItems, email, shopName, onSignOut, signingOut, canAddOrder = true }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)
  const onMorePage = pathname === '/change-password' || moreItems.some(item => pathname.startsWith(item.path))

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
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-current={onMorePage ? 'page' : undefined}
            className={`${ITEM_CLASS} ${moreOpen || onMorePage ? 'bg-ink-100 text-ink-900' : 'text-ink-500'}`}
          >
            <Ellipsis size={18} aria-hidden="true" />
            <span className="max-w-full truncate text-[10px] font-semibold leading-none">More</span>
          </button>
        </div>
        {canAddOrder && (
          <button
            type="button"
            onClick={() => navigate('/orders?action=new')}
            aria-label="Add order"
            className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-bluing-600 text-white shadow-lg"
          >
            <Plus size={24} aria-hidden="true" />
          </button>
        )}
      </nav>

      {moreOpen && (
        <MoreSheet
          items={moreItems}
          pathname={pathname}
          email={email}
          shopName={shopName}
          signingOut={signingOut}
          onSignOut={onSignOut}
          onClose={() => setMoreOpen(false)}
        />
      )}
    </>
  )
}

const ROW_CLASS = 'flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-medium'

function MoreSheet({ items, pathname, email, shopName, signingOut, onSignOut, onClose }) {
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[70] md:hidden">
      <button type="button" aria-label="Close menu" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/30" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="more-sheet-title"
        className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-surface px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 id="more-sheet-title" className="text-base font-semibold text-ink-900">More</h2>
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

        <nav aria-label="More pages" className="space-y-1">
          {items.map(({ path, label, icon }) => {
            const active = pathname.startsWith(path)
            return (
              <Link
                key={path}
                to={path}
                onClick={onClose}
                aria-current={active ? 'page' : undefined}
                className={`${ROW_CLASS} ${active ? 'bg-ink-100 text-ink-900' : 'text-ink-800 hover:bg-ink-50'}`}
              >
                {createElement(icon, { size: 18, 'aria-hidden': true, className: 'shrink-0 text-ink-500' })}
                <span className="flex-1">{label}</span>
                <ChevronRight size={16} aria-hidden="true" className="text-ink-400" />
              </Link>
            )
          })}
        </nav>

        <div className="mt-3 border-t border-ink-100 pt-3">
          <p className="px-3 text-xs font-semibold uppercase tracking-wide text-ink-500">Account</p>
          <div className="px-3 pt-1 pb-2">
            {shopName && <p className="truncate text-sm font-medium text-ink-900">{shopName}</p>}
            {email && <p className="truncate text-sm text-ink-500">{email}</p>}
          </div>
          <div className="space-y-1">
            <Link
              to="/change-password"
              onClick={onClose}
              className={`${ROW_CLASS} text-ink-800 hover:bg-ink-50`}
            >
              <KeyRound size={18} aria-hidden="true" className="shrink-0 text-ink-500" />
              Change password
            </Link>
            <button
              type="button"
              onClick={onSignOut}
              disabled={signingOut}
              className={`${ROW_CLASS} w-full text-left text-red-600 hover:bg-red-50 disabled:opacity-50`}
            >
              <LogOut size={18} aria-hidden="true" className="shrink-0" />
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
