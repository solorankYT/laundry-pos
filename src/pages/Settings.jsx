import ThemeSwitcher from '../components/layout/ThemeSwitcher'

// Settings for this device. Add new sections here as cards.
export default function Settings() {
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-3xl font-semibold text-uling">Settings</h1>
        <p className="mt-1 text-base text-muted">How the app looks on this device.</p>
      </header>

      <section aria-labelledby="appearance-heading" className="rounded-card border border-line bg-surface p-5">
        <h2 id="appearance-heading" className="text-lg font-semibold text-uling">Appearance</h2>
        <p className="mt-0.5 mb-4 text-sm text-muted">
          Auto follows this phone or computer’s own setting. Each device remembers its choice.
        </p>
        <ThemeSwitcher />
      </section>
    </div>
  )
}
