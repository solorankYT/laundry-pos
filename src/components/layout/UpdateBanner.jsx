import { useRegisterSW } from 'virtual:pwa-register/react'
import { RefreshCw } from 'lucide-react'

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
    <div role="status" className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-bluing-700 px-4 py-2 text-sm text-white">
      <span>A new version of the app is ready.</span>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] bg-white px-3 font-semibold text-bluing-800 hover:bg-bluing-50"
      >
        <RefreshCw size={15} aria-hidden="true" />
        Reload now
      </button>
    </div>
  )
}
