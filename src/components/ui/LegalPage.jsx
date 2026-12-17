import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

import { CONTACT, OPERATOR } from '../../lib/operator'

// A plain page for the privacy notice and terms: short sections, large text, a way back.
export default function LegalPage({ title, updated, children }) {
  return (
    <main className="min-h-dvh bg-puti px-4 py-6 sm:py-10">
      <article className="mx-auto max-w-2xl space-y-5 rounded-card border border-line bg-surface p-5 sm:p-8">
        <Link to="/" className="inline-flex min-h-12 items-center gap-2 text-base font-semibold text-tina-ink">
          <ArrowLeft size={20} aria-hidden="true" />
          Back to the app
        </Link>
        <header>
          <h1 className="text-title text-uling">{title}</h1>
          <p className="mt-1 text-sm text-muted">Last updated {updated}</p>
        </header>
        <div className="space-y-5 text-base leading-relaxed text-uling [&_h2]:text-section [&_h2]:mb-1.5 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
          {children}
        </div>
      </article>
    </main>
  )
}

export function ContactLine() {
  return CONTACT
    ? <p>Questions or requests: contact {OPERATOR} at <b className="break-all">{CONTACT}</b>.</p>
    : <p>Questions or requests: ask your laundry shop, or contact {OPERATOR}.</p>
}
