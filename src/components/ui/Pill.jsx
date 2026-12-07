import { createElement } from 'react'

const TONES = {
  success: 'bg-success-bg text-success',
  danger: 'bg-danger-bg text-danger',
  warning: 'bg-warning-bg text-warning',
  neutral: 'bg-puti text-muted ring-1 ring-inset ring-line',
  selected: 'bg-banlaw text-uling',
}

// A short status label. Status colours always come with words and an icon, never colour alone.
export default function Pill({ tone = 'neutral', icon, size = 'sm', className = '', children }) {
  const sizing = size === 'md' ? 'min-h-7 gap-1.5 px-2.5 text-sm' : 'min-h-6 gap-1 px-2 text-xs'
  return (
    <span className={`inline-flex items-center rounded-full font-semibold whitespace-nowrap ${sizing} ${TONES[tone]} ${className}`}>
      {icon && createElement(icon, { size: size === 'md' ? 16 : 14, strokeWidth: 2, 'aria-hidden': true, className: 'shrink-0' })}
      {children}
    </span>
  )
}
