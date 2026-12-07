import { Link } from 'react-router-dom'
import { Check, Clock, Lock, Sparkles, X } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { button } from '../orders/buttons'
import { peso } from '../../lib/admin'
import { PREMIUM_FEATURES } from '../../lib/plan'

// How shops reach you to upgrade: a phone number, an email or a link (Messenger, a form…).
const CONTACT = (import.meta.env.VITE_UPGRADE_CONTACT ?? '').trim()

function contactHref(value) {
  if (/^https?:\/\//i.test(value)) return value
  if (/^[^\s@]+@[^\s@]+$/.test(value)) return `mailto:${value}`
  if (/^[+\d][\d\s-]{6,}$/.test(value)) return `tel:${value.replace(/[\s-]/g, '')}`
  return null
}

// Wraps a Premium page: shows it, or the upgrade message.
export function PremiumGate({ feature, children }) {
  const { hasFeature } = useAuth()
  return hasFeature(feature) ? children : <Upgrade feature={feature} />
}

export function Upgrade({ feature }) {
  const { plan, role, hasFeature } = useAuth()
  const info = PREMIUM_FEATURES.find(item => item.path === feature)
  const trialEnded = plan?.trial && plan.trial_days_left === 0
  const onTrial = plan?.trial && !trialEnded
  const hasAll = PREMIUM_FEATURES.every(item => hasFeature(item.key))
  const included = PREMIUM_FEATURES.filter(item => hasFeature(item.key)).map(item => item.name)
  const daysLeft = onTrial ? `${plan.trial_days_left} day${plan.trial_days_left === 1 ? '' : 's'} left` : ''
  const choices = plan?.upgrade_plans ?? []
  const href = CONTACT ? contactHref(CONTACT) : null

  return (
    <div className="mx-auto max-w-2xl space-y-5 p-4 sm:p-6 lg:p-8">
      <section className="rounded-card border border-line bg-surface p-6 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-tina-50 text-tina-ink">
          <Lock size={22} aria-hidden="true" />
        </span>
        <h1 className="mt-3 text-title text-uling">{info ? `Upgrade to use ${info.name}` : 'Upgrade your plan'}</h1>
        <p className="mt-2 text-base text-muted">
          {onTrial && info
            ? `Your free trial does not include ${info.name}. Upgrade your plan to use it.`
            : onTrial
              ? `You are on a free trial, ${daysLeft}${included.length ? `, with ${included.join(' and ')}` : ''}. Upgrade to get every feature and keep them after the trial.`
              : trialEnded
                ? 'Your free trial has ended. Upgrade to keep using the Premium features.'
                : hasAll
                  ? 'Your plan already includes every Premium feature.'
                  : `Your ${plan?.plan_name ? `${plan.plan_name} plan` : 'plan'} does not include ${info ? 'it' : 'the Premium features'}. Upgrade to use ${info ? 'it' : 'them'}.`}
        </p>
        {info && <p className="mt-1 text-sm text-muted">{info.detail}</p>}
      </section>

      <section aria-labelledby="premium-heading" className="rounded-card border border-line bg-surface p-5">
        <h2 id="premium-heading" className="flex items-center gap-2 text-section text-uling">
          <Sparkles size={18} aria-hidden="true" className="text-tina-ink" />
          Plans
        </h2>
        <ul className="mt-3 space-y-2">
          {PREMIUM_FEATURES.map(item => (
            <li key={item.path} className="text-sm text-uling">
              <span className="font-semibold">{item.name}</span> <span className="text-muted">· {item.detail}</span>
            </li>
          ))}
        </ul>

        {choices.length > 0 && (
          <ul className="mt-5 space-y-4">
            {choices.map(choice => <PlanCard key={choice.name} choice={choice} />)}
          </ul>
        )}

        <div className="mt-4 space-y-2">
          {role === 'manager'
            ? <p className="text-sm text-uling">To upgrade, contact us{CONTACT && !href ? ` at ${CONTACT}` : ''}. We will switch your plan and nothing you have saved is lost.</p>
            : <p className="text-sm text-uling">Ask the shop owner to upgrade the plan.</p>}
          {role === 'manager' && href && (
            <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" className={`w-full ${button('primary')}`}>
              Contact us to upgrade · {CONTACT.replace(/^https?:\/\//i, '')}
            </a>
          )}
        </div>
      </section>
    </div>
  )
}

// One plan on the upgrade page. The highlighted plan (set on the admin Plans page) stands out.
function PlanCard({ choice }) {
  const featured = choice.featured
  const perks = [
    { label: choice.sms_monthly_limit > 0 ? `${choice.sms_monthly_limit.toLocaleString()} texts a month` : 'No texts', on: choice.sms_monthly_limit > 0 },
    { label: 'Expenses and profit', on: Boolean(choice.expenses) },
    { label: choice.staff_limit == null ? 'Unlimited staff' : `Owner + ${choice.staff_limit} staff`, on: true },
  ]
  return (
    <li className={`relative flex flex-col rounded-card border p-4 ${featured ? 'border-tina-ink bg-tina-50 py-5 shadow-raised ring-2 ring-tina-ink' : 'border-line bg-surface'}`}>
      {featured && (
        <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-tina px-2.5 py-0.5 text-xs font-semibold text-white">
          <Sparkles size={12} aria-hidden="true" />
          Most popular · best value
        </span>
      )}
      <div className="flex items-start justify-between gap-3">
        <span className="text-base font-semibold text-uling">
          {choice.name}
          {choice.current && <span className="ml-2 rounded-full bg-puti px-2 py-0.5 text-xs font-medium text-muted">Your plan</span>}
        </span>
        <span className={`shrink-0 font-semibold tabular-nums text-uling ${featured ? 'text-2xl' : 'text-lg'}`}>
          {peso(choice.monthly_price)}<span className="text-sm font-normal text-muted">/mo</span>
        </span>
      </div>
      <ul className="mt-2 space-y-1">
        {perks.map(perk => (
          <li key={perk.label} className={`flex items-center gap-2 text-sm ${perk.on ? 'text-uling' : 'text-muted line-through'}`}>
            {perk.on
              ? <Check size={16} aria-hidden="true" className="shrink-0 text-tina-ink" />
              : <X size={16} aria-hidden="true" className="shrink-0" />}
            <span>{perk.label}{!perk.on && <span className="sr-only"> (not included)</span>}</span>
          </li>
        ))}
      </ul>
      {choice.description && <p className="mt-2 text-sm text-muted">{choice.description}</p>}
    </li>
  )
}

// A lock beside a page in the menu that needs an upgrade.
export function PremiumLock({ className = '' }) {
  return (
    <span className={`inline-flex shrink-0 items-center text-muted ${className}`}>
      <Lock size={12} aria-hidden="true" />
      <span className="sr-only"> (Premium, upgrade to use)</span>
    </span>
  )
}

// Owners on a free trial see how many days are left; after it ends, a nudge to upgrade.
export function TrialBanner() {
  const { plan, role } = useAuth()
  if (role !== 'manager' || !plan?.trial || plan.trial_days_left == null) return null
  const left = plan.trial_days_left
  const ended = left === 0
  // Quiet until the last week, then a warning.
  const tone = ended ? 'bg-danger-bg text-danger' : left <= 7 ? 'bg-warning-bg text-warning' : 'bg-tina-50 text-uling'
  return (
    <div role="status" className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-sm ${tone}`}>
      <span className="inline-flex items-center gap-1.5 font-medium">
        <Clock size={16} aria-hidden="true" />
        {ended
          ? 'Your free trial has ended. Expenses is locked until you upgrade.'
          : `Free trial · ${left} day${left === 1 ? '' : 's'} left · Upgrade to send texts`}
      </span>
      <Link to="/upgrade" className="font-semibold underline underline-offset-2">
        {ended ? 'Upgrade now' : 'See plans'}
      </Link>
    </div>
  )
}
