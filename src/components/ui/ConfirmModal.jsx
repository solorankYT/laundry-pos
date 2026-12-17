import { useEffect, useRef } from 'react'
import { button } from '../orders/buttons'

// A confirmation sheet. Use tone="danger" for voiding or deleting: the confirm button
// then shows danger text, and Cancel gets the focus so a stray tap does nothing.
export default function ConfirmModal({
  isOpen,
  message,
  detail,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  onConfirm,
  onCancel,
}) {
  const confirmRef = useRef(null)
  const cancelRef = useRef(null)
  const danger = tone === 'danger'

  useEffect(() => {
    if (!isOpen) return
    ;(danger ? cancelRef : confirmRef).current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onCancel, danger])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-scrim sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-message"
        className="sheet-in w-full rounded-t-sheet bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-raised sm:max-w-sm sm:rounded-sheet"
        onClick={e => e.stopPropagation()}
      >
        <p id="confirm-message" className="text-section text-uling">
          {message}
        </p>
        {detail && <p className="mt-1 text-sm text-muted">{detail}</p>}

        <div className="mt-6 flex gap-3">
          <button ref={cancelRef} type="button" onClick={onCancel} className={`flex-1 ${button('secondary')}`}>
            {cancelLabel}
          </button>
          <button ref={confirmRef} type="button" onClick={onConfirm} className={`flex-1 ${button(danger ? 'danger' : 'primary')}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
