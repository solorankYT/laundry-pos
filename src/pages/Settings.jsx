import ThemeSwitcher from '../components/layout/ThemeSwitcher'
import SalesTarget from '../components/settings/SalesTarget'
import ClaimStubSettings from '../components/settings/ClaimStubSettings'
import PrinterSettings from '../components/settings/PrinterSettings'
import { useAuth } from '../hooks/useAuth'
import { Link } from 'react-router-dom'
import { MyAccount, ShopName } from '../components/settings/OwnerDetails'

// Settings: the shop's name and the owner's account, the shop's daily target and claim stub (managers), then this device's printer and look. Add new sections as cards.
export default function Settings() {
  const { role } = useAuth()
  const manager = role === 'manager'
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-title text-uling">Settings</h1>
        <p className="mt-1 text-base text-muted">
          {manager ? 'Your shop’s name, your account, daily target and claim stub, and this device’s printer and look.' : 'This device’s claim stub printer and how the app looks.'}
        </p>
      </header>

      {manager && <ShopName />}
      {manager && <MyAccount />}
      {manager && <SalesTarget />}
      {manager && <ClaimStubSettings />}
      <PrinterSettings />

      <section aria-labelledby="appearance-heading" className="rounded-card border border-line bg-surface p-5">
        <h2 id="appearance-heading" className="text-section text-uling">Appearance</h2>
        <p className="mt-0.5 mb-4 text-sm text-muted">
          Auto follows this phone or computer’s own setting. Each device remembers its choice.
        </p>
        <ThemeSwitcher />
      </section>

      <p className="text-center text-sm text-muted">
        <Link to="/privacy" className="inline-flex min-h-12 items-center px-3 underline underline-offset-4">Privacy notice</Link>
        ·
        <Link to="/terms" className="inline-flex min-h-12 items-center px-3 underline underline-offset-4">Terms of use</Link>
      </p>
    </div>
  )
}
