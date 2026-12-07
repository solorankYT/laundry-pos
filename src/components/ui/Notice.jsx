import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react'

const TONES = {
  danger: ['bg-danger-bg text-danger', AlertCircle, 'alert'],
  warning: ['bg-warning-bg text-warning', TriangleAlert, 'status'],
  success: ['bg-success-bg text-success', CheckCircle2, 'status'],
  info: ['bg-tina-50 text-uling', Info, 'status'],
}

// A message in the page: errors say what went wrong in plain words and what to do next.
export default function Notice({ tone = 'danger', children, className = '' }) {
  const [style, Icon, role] = TONES[tone]
  return (
    <div role={role} className={`flex items-start gap-2.5 rounded-control px-3.5 py-3 text-sm ${style} ${className}`}>
      <Icon size={20} strokeWidth={2} aria-hidden="true" className="mt-px shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
