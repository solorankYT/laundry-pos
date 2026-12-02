import { useEffect, useRef } from 'react'

export default function ConfirmModal({
  isOpen,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
}) {
  const confirmRef = useRef(null)

  useEffect(() => {
    if (!isOpen) return
    confirmRef.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onCancel])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:items-center sm:pb-4"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-message"
        className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <p id="confirm-message" className="mb-5 text-base font-semibold text-ink-900">
          {message}
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 flex-1 rounded-[10px] border border-ink-200 bg-surface text-sm font-semibold text-ink-800 transition-colors hover:border-ink-300 hover:bg-ink-50"
          >
            Cancel
          </button>

          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className="min-h-11 flex-1 rounded-[10px] bg-bluing-600 text-sm font-semibold text-white transition-colors hover:bg-bluing-700 active:bg-bluing-800"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
