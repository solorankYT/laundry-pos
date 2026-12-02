import { createElement } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme'

const OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'auto', label: 'Auto', icon: Monitor },
]

// compact: icons only, for the narrow tablet sidebar.
export default function ThemeSwitcher({ compact = false }) {
  const [theme, setTheme] = useTheme()

  return (
    <div role="radiogroup" aria-label="Appearance" className={`flex rounded-[10px] bg-ink-100 p-1 ${compact ? 'flex-col' : ''}`}>
      {OPTIONS.map(({ value, label, icon }) => {
        const selected = theme === value
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={compact ? `${label} appearance` : undefined}
            title={value === 'auto' ? 'Follow this device’s setting' : `${label} appearance`}
            onClick={() => setTheme(value)}
            className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2 text-sm font-semibold ${
              selected ? 'bg-surface text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-900'
            }`}
          >
            {createElement(icon, { size: 16, 'aria-hidden': true })}
            {!compact && label}
          </button>
        )
      })}
    </div>
  )
}
