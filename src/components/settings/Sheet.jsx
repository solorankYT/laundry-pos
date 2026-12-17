import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useBackButton } from '../../hooks/useBackButton'

// A panel for editing: slides up from the bottom on phones, centred on larger screens.
// Escape and the dimmed background close it, except while it is saving (busy), or with
// keepOpen, where only the close button does (so a stray tap cannot lose work in progress).
export default function Sheet({ title, onClose, children, busy, keepOpen }) {
  const closeRef = useRef(null)
  // The phone's Back button closes the sheet like Escape (not while saving or keepOpen).
  useBackButton(true, () => { if (!busy && !keepOpen) onClose() })
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape' && !busy && !keepOpen) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy, keepOpen])

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" tabIndex={-1} aria-label="Close" onClick={() => !busy && !keepOpen && onClose()} className="absolute inset-0 bg-scrim" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        className="sheet-in relative max-h-[92dvh] w-full overflow-y-auto rounded-t-sheet bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-raised sm:max-w-md sm:rounded-sheet"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="sheet-title" className="text-section text-uling">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} disabled={busy} aria-label="Close" className="-mr-2 grid h-12 w-12 shrink-0 place-items-center rounded-control text-muted hover:bg-puti">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
