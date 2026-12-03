import ThemeSwitcher from '../components/layout/ThemeSwitcher'

// Settings for this device. Add new sections here as cards.
export default function Settings() {
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-3xl font-bold text-ink-900">Settings</h1>
        <p className="mt-1 text-base text-ink-600">How the app looks on this device.</p>
      </header>

      <section aria-labelledby="appearance-heading" className="rounded-2xl border border-ink-200 bg-surface p-5">
        <h2 id="appearance-heading" className="text-lg font-semibold text-ink-900">Appearance</h2>
        <p className="mt-0.5 mb-4 text-sm text-ink-600">
          Auto follows this phone or computer’s own setting. Each device remembers its choice.
        </p>
        <ThemeSwitcher />
      </section>
    </div>
  )
}
