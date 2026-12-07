import { useEffect } from 'react'
import { CheckCircle2 } from 'lucide-react'

// A brief confirmation at the bottom of the screen, for example after saving an order.
// It does not block work and goes away by itself.
export default function Toast({ message, detail, onDone, duration = 4000 }) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDone, duration)
    return () => clearTimeout(timer)
  }, [message, onDone, duration])

  if (!message) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-[95] flex justify-center px-4 md:bottom-6">
      <div role="status" className="toast-in pointer-events-auto flex max-w-md items-center gap-3 rounded-card bg-uling px-4 py-3 text-puti shadow-raised">
        <CheckCircle2 size={22} aria-hidden="true" className="shrink-0 text-success-bg" />
        <p className="text-sm">
          <span className="font-semibold">{message}</span>
          {detail && <span className="num"> {detail}</span>}
        </p>
      </div>
    </div>
  )
}
