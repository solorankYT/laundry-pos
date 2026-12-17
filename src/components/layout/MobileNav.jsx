import { createElement, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight, Ellipsis, KeyRound, LogOut, Plus, X } from 'lucide-react'
import { useBackButton } from '../../hooks/useBackButton'
import { PremiumLock } from '../plan/Premium'

const ITEM_CLASS = 'flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-0.5'

// Phone menu: the main pages, a More button for everything else (and the account), and + for a new order.
export default function MobileNav({ items, moreItems, email, shopName, onSignOut, signingOut, canAddOrder = true }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)
  const onMorePage = pathname === '/change-password' || moreItems.some(item => pathname.startsWith(item.path))

  return (
    <>
      <div className="h-[calc(6.5rem+env(safe-area-inset-bottom))] shrink-0 md:hidden" aria-hidden="true" />
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-2 md:hidden"
      >
        <div className="flex min-w-0 flex-1 items-center gap-0.5 rounded-full border border-line bg-surface p-1 shadow-raised">
          {items.map(({ path, label, shortLabel, icon }) => (
            <NavLink
              key={path}
              to={path}
              className={({ isActive }) =>
                `${ITEM_CLASS} ${isActive ? 'bg-tina-50 text-tina-ink' : 'text-muted'}`
              }
            >
              {createElement(icon, { size: 20, 'aria-hidden': true })}
              <span className="max-w-full truncate text-[11px] font-medium leading-none tracking-tight min-[400px]:text-xs">{shortLabel ?? label}</span>
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-current={onMorePage ? 'page' : undefined}
            className={`${ITEM_CLASS} ${moreOpen || onMorePage ? 'bg-tina-50 text-tina-ink' : 'text-muted'}`}
          >
            <Ellipsis size={20} aria-hidden="true" />
            <span className="max-w-full truncate text-[11px] font-medium leading-none tracking-tight min-[400px]:text-xs">More</span>
          </button>
        </div>
        {canAddOrder && (
          <button
            type="button"
            onClick={() => navigate('/orders?action=new')}
            className="flex h-14 min-w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-full bg-tina px-3 text-white shadow-raised"
          >
            <Plus size={24} aria-hidden="true" />
            <span className="text-[11px] font-semibold leading-none">New order</span>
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

const ROW_CLASS = 'flex min-h-12 items-center gap-3 rounded-control px-3 text-sm font-medium'

function MoreSheet({ items, pathname, email, shopName, signingOut, onSignOut, onClose }) {
  const closeRef = useRef(null)
  useBackButton(true, onClose)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[70] md:hidden">
      <button type="button" aria-label="Close menu" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-scrim" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="more-sheet-title"
        className="sheet-in absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-sheet bg-surface px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-raised"
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 id="more-sheet-title" className="text-section text-uling">More</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-control bg-puti text-muted"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="More pages" className="space-y-1">
          {items.map(({ path, label, icon, locked }) => {
            const active = pathname.startsWith(path)
            return (
              <Link
                key={path}
                to={path}
                onClick={onClose}
                aria-current={active ? 'page' : undefined}
                className={`${ROW_CLASS} ${active ? 'bg-tina-50 text-tina-ink' : 'text-uling hover:bg-puti'}`}
              >
                {createElement(icon, { size: 18, 'aria-hidden': true, className: 'shrink-0 text-muted' })}
                <span className="flex-1">{label}</span>
                {locked && <PremiumLock />}
                <ChevronRight size={16} aria-hidden="true" className="text-muted" />
              </Link>
            )
          })}
        </nav>

        <div className="mt-3 border-t border-line pt-3">
          <p className="px-3 text-xs font-semibold text-muted">Account</p>
          <div className="px-3 pt-1 pb-2">
            {shopName && <p className="truncate text-sm font-medium text-uling">{shopName}</p>}
            {email && <p className="truncate text-sm text-muted">{email}</p>}
                    </div>
          <div className="space-y-1">
            <Link
              to="/change-password"
              onClick={onClose}
              className={`${ROW_CLASS} text-uling hover:bg-puti`}
            >
              <KeyRound size={18} aria-hidden="true" className="shrink-0 text-muted" />
              Change password
            </Link>
            <button
              type="button"
              onClick={onSignOut}
              disabled={signingOut}
              className={`${ROW_CLASS} w-full text-left text-danger hover:bg-danger-bg disabled:opacity-50`}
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
