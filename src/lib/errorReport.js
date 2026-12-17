import { supabase } from './supabase'

// Sends app crashes to the database (laundry_private.client_errors), so the person who runs the
// app hears about them without anyone having to explain. Only the error itself and the page
// are sent: no names, phone numbers or amounts from the screen. At most 5 reports per visit.
const sent = new Set()

export function reportError(error, extra = {}) {
  try {
    const message = String(error?.message ?? error ?? 'Unknown error').slice(0, 500)
    const key = message + (extra.where ?? '')
    if (sent.has(key) || sent.size >= 5) return
    sent.add(key)
    void supabase.rpc('report_client_error', {
      p_message: extra.where ? `${extra.where}: ${message}` : message,
      p_stack: String(error?.stack ?? extra.componentStack ?? '').slice(0, 4000),
      // The page only, never the search part (it can hold a customer's name or phone).
      p_path: window.location.pathname,
      p_version: import.meta.env.VITE_APP_VERSION ?? 'dev',
      p_user_agent: navigator.userAgent,
    }).then(() => {}, () => {})
  } catch {
    // Reporting must never cause a second error.
  }
}

// Errors outside React's drawing, such as a failed promise nobody caught.
export function watchErrors() {
  window.addEventListener('error', event => reportError(event.error ?? event.message, { where: 'window' }))
  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason
    // A dropped connection is not a bug in the app.
    if (reason?.name === 'AbortError' || /fetch|network|load failed/i.test(String(reason?.message ?? reason))) return
    reportError(reason, { where: 'promise' })
  })
}
