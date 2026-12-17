import { useRegisterSW } from 'virtual:pwa-register/react'
import { RefreshCw } from 'lucide-react'
import { button } from '../orders/buttons'

const CHECK_EVERY = 30 * 60 * 1000

// Tablets stay open all day. Check for a new version now and then, and when one is ready,
// offer a reload instead of doing it by surprise in the middle of an order.
export default function UpdateBanner() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => { if (navigator.onLine) registration.update().catch(() => {}) }
      setInterval(check, CHECK_EVERY)
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
    },
  })

  if (!needRefresh) return null
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-tina-200 bg-tina-50 px-4 py-2 text-sm text-uling">
      <span>A new version of the app is ready. Tap Reload when you are not typing an order.</span>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className={button('secondary')}
      >
        <RefreshCw size={20} aria-hidden="true" />
        Reload
      </button>
    </div>
  )
}
