import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

// A panel for editing: slides up from the bottom on phones, centred on larger screens.
// Escape and the dimmed background close it, except while it is saving (busy).
export default function Sheet({ title, onClose, children, busy }) {
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" tabIndex={-1} aria-label="Close" onClick={() => !busy && onClose()} className="absolute inset-0 bg-black/50" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="sheet-title" className="text-lg font-semibold text-ink-900">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} disabled={busy} aria-label="Close" className="grid h-11 w-11 place-items-center rounded-[10px] text-ink-600 hover:bg-ink-100">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
