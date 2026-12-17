import { useEffect } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { WaterMark } from '../brand/Logo'

// A brief confirmation at the bottom of the screen, for example after saving an order.
// It does not block work and goes away by itself. With fill, the washer-door mark
// fills with water instead of the check, for the moment an order is saved.
// With action ({ label, onClick }), it shows a big button such as Undo and stays a little longer.
export default function Toast({ message, detail, fill = false, action, onDone, duration }) {
  const shownFor = duration ?? (action ? 8000 : 4000)
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDone, shownFor)
    return () => clearTimeout(timer)
  }, [message, detail, onDone, shownFor])

  if (!message) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-[95] flex justify-center px-4 md:bottom-6">
      <div role="status" className="toast-in pointer-events-auto flex max-w-md items-center gap-3 rounded-card bg-uling py-2 pr-2 pl-4 text-puti shadow-raised">
        {fill
          ? <WaterMark key={detail} size={24} fill className="shrink-0 text-banlaw" />
          : <CheckCircle2 size={22} aria-hidden="true" className="shrink-0 text-success-bg" />}
        <p className="py-1 text-sm">
          <span className="font-semibold">{message}</span>
          {detail && <span className="num"> {detail}</span>}
        </p>
        {action && (
          <button
            type="button"
            onClick={() => { action.onClick(); onDone() }}
            className="ml-1 min-h-12 shrink-0 rounded-control bg-puti/15 px-4 text-base font-bold text-puti hover:bg-puti/25 active:bg-puti/30"
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  )
}
