import { useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { button } from '../components/orders/buttons'
import { useAuth } from '../hooks/useAuth'
import { renderSms, smsCost } from '../lib/sms'
import Sheet from '../components/settings/Sheet'
import { saveError } from '../components/settings/forms'

export default function TextMessages() {
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-3xl font-bold text-ink-900">SMS</h1>
        <p className="mt-1 text-base text-ink-600">Text customers when their laundry is ready for pickup.</p>
      </header>
      <TextMessagesCard />
    </div>
  )
}

/* ── Text messages ─────────────────────────────────── */

const PLACEHOLDERS = [
  ['{customer}', 'Customer name'],
  ['{claim}', 'Claim number'],
  ['{total}', 'Total'],
  ['{shop}', 'Shop name'],
  ['{branch}', 'Branch'],
]

function useSampleValues() {
  const { shop } = useAuth()
  return { shop: shop?.name || 'Your Laundry', customer: 'Maria Santos', claim: 'L-121', total: 'P290.00', branch: 'Main branch' }
}

function TextMessagesCard() {
  const sample = useSampleValues()
  const [overview, setOverview] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    supabase.rpc('sms_overview').maybeSingle().then(({ data, error }) => {
      if (active) setOverview(error ? null : data)
    })
    return () => { active = false }
  }, [version])

  if (overview === undefined) return null
  if (overview === null) {
    return (
      <section aria-labelledby="sms-heading" className="rounded-2xl border border-ink-200 bg-surface p-5">
        <h2 id="sms-heading" className="text-lg font-semibold text-ink-900">Text messages</h2>
        <p className="mt-1 text-[15px] text-ink-600">Text messages are not set up yet. Ask the app administrator to turn them on.</p>
      </section>
    )
  }

  const preview = renderSms(overview.template, sample)
  const cost = smsCost(preview)
  const used = overview.used_this_month
  const limit = overview.monthly_limit

  async function toggle() {
    setBusy(true)
    setError('')
    const { error } = await supabase.rpc('save_sms_settings', { p_enabled: !overview.enabled, p_template: overview.template })
    setBusy(false)
    if (error) setError(saveError(error))
    else setVersion(value => value + 1)
  }

  return (
    <section aria-labelledby="sms-heading" className="rounded-2xl border border-ink-200 bg-surface">
      <div className="px-5 pt-4">
        <h2 id="sms-heading" className="text-lg font-semibold text-ink-900">Text messages</h2>
        <p className="text-sm text-ink-600">Customers get a text when their laundry is marked ready.</p>
      </div>

      <div className="space-y-4 p-5">
        <button
          type="button"
          role="switch"
          aria-checked={overview.enabled}
          onClick={toggle}
          disabled={busy}
          className="flex w-full items-center justify-between gap-4 text-left disabled:opacity-60"
        >
          <span className="text-[15px] font-medium text-ink-900">Text customers when their laundry is ready</span>
          <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${overview.enabled ? 'bg-bluing-600' : 'bg-ink-300'}`} aria-hidden="true">
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${overview.enabled ? 'translate-x-[1.375rem]' : 'translate-x-0.5'}`} />
          </span>
        </button>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

        <div className={overview.enabled ? '' : 'opacity-60'}>
          <p className="mb-1.5 text-sm font-medium text-ink-800">What customers receive</p>
          <p className="rounded-2xl rounded-bl-md bg-ink-100 px-4 py-3 text-[15px] leading-snug text-ink-900">{preview}</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-500">{cost.length} characters, {cost.parts} {cost.parts === 1 ? 'text' : 'texts'} per customer</p>
            <button type="button" onClick={() => setEditing(true)} className={button('secondary')}>Edit message</button>
          </div>
        </div>

        <div>
          <p className="text-sm text-ink-700">
            This month: <b className="figure">{used}</b> of <span className="figure">{limit}</span> texts used
          </p>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            <div className={`h-full rounded-full ${used >= limit ? 'bg-red-600' : 'bg-bluing-600'}`} style={{ width: `${Math.min(100, limit ? (used / limit) * 100 : 100)}%` }} />
          </div>
          {used >= limit && <p className="mt-1.5 text-sm text-red-700">The limit is reached, so no more texts go out this month. Ask the app administrator to raise it.</p>}
        </div>
      </div>

      {editing && (
        <MessageEditor
          overview={overview}
          sample={sample}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); setVersion(value => value + 1) }}
        />
      )}
    </section>
  )
}

function MessageEditor({ overview, sample, onClose, onSaved }) {
  const [template, setTemplate] = useState(overview.template)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const areaRef = useRef(null)
  const preview = renderSms(template, sample)
  const cost = smsCost(preview)

  function insert(token) {
    const area = areaRef.current
    const start = area?.selectionStart ?? template.length
    const end = area?.selectionEnd ?? template.length
    const next = template.slice(0, start) + token + template.slice(end)
    setTemplate(next)
    requestAnimationFrame(() => {
      area?.focus()
      area?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  async function save() {
    setError('')
    if (!template.includes('{claim}')) return setError('Keep the claim number in the message so customers know which order is ready.')
    setBusy(true)
    const { error } = await supabase.rpc('save_sms_settings', { p_enabled: overview.enabled, p_template: template })
    setBusy(false)
    if (error) setError(saveError(error))
    else onSaved()
  }

  return (
    <Sheet title="Edit text message" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <label className="block text-sm font-medium text-ink-800">
          Message
          <textarea
            ref={areaRef}
            aria-label="Message"
            value={template}
            onChange={e => setTemplate(e.target.value)}
            maxLength={320}
            rows={4}
            className="mt-1.5 block w-full resize-none rounded-[10px] border border-ink-200 bg-surface px-3.5 py-3 text-[15px] leading-snug text-ink-900 outline-none focus:border-bluing-500"
          />
        </label>

        <div>
          <p className="mb-1.5 text-sm text-ink-600">Tap to add details that change for each order:</p>
          <div className="flex flex-wrap gap-2">
            {PLACEHOLDERS.map(([token, label]) => (
              <button key={token} type="button" onClick={() => insert(token)} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-ink-200 bg-surface px-3 text-sm font-semibold text-ink-800 hover:border-ink-300">
                <Plus size={14} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-ink-800">Preview</p>
          <p className="rounded-2xl rounded-bl-md bg-ink-100 px-4 py-3 text-[15px] leading-snug text-ink-900">{preview || ' '}</p>
          <p className={`mt-1.5 text-sm ${cost.parts > 1 ? 'text-amber-800' : 'text-ink-500'}`}>
            {cost.length} of {cost.perText} characters, {cost.parts} {cost.parts === 1 ? 'text' : 'texts'} per customer
            {cost.parts > 1 && '. Each customer will cost more than one text.'}
          </p>
          {!cost.standard && (
            <p className="mt-1 text-sm text-amber-800">
              These characters make each text hold only 70 characters: {cost.unusual.join(' ')}. Plain letters and numbers keep it at 160.
            </p>
          )}
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="button" onClick={save} disabled={busy} className={`flex-1 ${button('primary')}`}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Sheet>
  )
}
