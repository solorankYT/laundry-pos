import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { sendQueuedTexts } from '../../lib/sms'
import { useAuth } from '../../hooks/useAuth'

const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// 639175550101 → 0917 555 0101
function localNumber(phone) {
  if (!phone || !/^639\d{9}$/.test(phone)) return phone
  const local = `0${phone.slice(2)}`
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`
}

// The "ready for pickup" text for an order: what happened to it, and a way to send it again.
export default function SmsStatus({ order }) {
  const { hasFeature } = useAuth()
  const [message, setMessage] = useState(undefined) // undefined: loading, null: no text
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion(value => value + 1), [])

  useEffect(() => {
    let active = true
    supabase.from('sms_messages')
      .select('status, phone, error, sent_at, updated_at, provider_message_id')
      .eq('order_id', order.id).eq('kind', 'ready').maybeSingle()
      .then(({ data, error }) => { if (active) setMessage(error ? null : data) })
    return () => { active = false }
  }, [order.id, order.status, order.updated_at, version])

  // A text still waiting when the order is opened (for example because sending was down when
  // the order was marked ready) is sent now, once per opening.
  const nudged = useRef(false)
  useEffect(() => {
    if (message?.status !== 'queued' || nudged.current) return
    nudged.current = true
    sendQueuedTexts().then(reload)
  }, [message, reload])

  // While a text is on its way, check again shortly.
  useEffect(() => {
    if (message?.status !== 'queued' && message?.status !== 'sending') return
    const timer = setTimeout(reload, 4000)
    return () => clearTimeout(timer)
  }, [message, reload])

  async function resend() {
    setBusy(true)
    setError('')
    const { error } = await supabase.rpc('resend_ready_sms', { p_order_id: order.id })
    if (error) {
      setBusy(false)
      setError(['22023', 'P0002'].includes(error.code) ? error.message : 'The text could not be resent. Check the connection and try again.')
      return
    }
    reload()
    await sendQueuedTexts()
    setBusy(false)
    reload()
  }

  // Texts are a Premium feature: shops without it see nothing about them on orders.
  if (!hasFeature('sms') || message === undefined || (message === null && order.status !== 'done')) return null

  const testMode = message?.provider_message_id?.startsWith('test-')
  let text
  let tone = 'text-uling'
  let canResend = false
  if (!message) {
    text = 'No text was sent. Texts may be turned off for this shop.'
    tone = 'text-muted'
  } else if (message.status === 'sent') {
    text = `Texted ${localNumber(message.phone)} on ${time.format(new Date(message.sent_at))}${testMode ? ' (test mode, not really sent)' : ''}`
    canResend = order.status === 'done'
  } else if (message.status === 'queued' || message.status === 'sending') {
    text = `Sending a text to ${localNumber(message.phone)}…`
  } else if (message.status === 'failed') {
    text = `Text failed: ${message.error}`
    tone = 'text-danger'
    canResend = order.status === 'done'
  } else {
    text = `Not texted: ${message.error}`
    tone = 'text-muted'
    canResend = order.status === 'done' && !/limit/.test(message.error ?? '')
  }

  return (
    <section aria-label="Text message" className="flex items-center gap-3 rounded-control border border-line px-3.5 py-2">
      <MessageSquare size={20} className="shrink-0 text-muted" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className={`text-sm ${tone}`} role="status">{text}</p>
        {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
      </div>
      {canResend && (
        <button
          type="button"
          onClick={resend}
          disabled={busy}
          className="min-h-12 shrink-0 rounded-control px-2.5 text-sm font-semibold text-tina-ink underline decoration-tina-200 underline-offset-4 hover:decoration-tina-ink disabled:opacity-50"
        >
          {busy ? 'Sending…' : message?.status === 'sent' ? 'Send again' : 'Resend'}
        </button>
      )}
    </section>
  )
}
