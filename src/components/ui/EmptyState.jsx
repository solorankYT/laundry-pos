import { Mark } from '../brand/Logo'

// Nothing to show yet: the mark in Banlaw, one short line, and at most one action.
export default function EmptyState({ message, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center gap-3 px-6 py-10 text-center ${className}`}>
      <Mark size={48} className="text-tina-200" />
      <p className="text-base text-muted">{message}</p>
      {action}
    </div>
  )
}
