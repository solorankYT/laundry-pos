import ThemeSwitcher from '../components/layout/ThemeSwitcher'
import SalesTarget from '../components/settings/SalesTarget'
import { useAuth } from '../hooks/useAuth'

// Settings: the shop's daily target (managers), then this device. Add new sections as cards.
export default function Settings() {
  const { role } = useAuth()
  const manager = role === 'manager'
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-title text-uling">Settings</h1>
        <p className="mt-1 text-base text-muted">
          {manager ? 'Your shop’s daily target, and how the app looks on this device.' : 'How the app looks on this device.'}
        </p>
      </header>

      {manager && <SalesTarget />}

      <section aria-labelledby="appearance-heading" className="rounded-card border border-line bg-surface p-5">
        <h2 id="appearance-heading" className="text-section text-uling">Appearance</h2>
        <p className="mt-0.5 mb-4 text-sm text-muted">
          Auto follows this phone or computer’s own setting. Each device remembers its choice.
        </p>
        <ThemeSwitcher />
      </section>
    </div>
  )
}
