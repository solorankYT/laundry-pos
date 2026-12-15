import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

// Laundry still on the shelf this many days after drop-off counts as "not picked up".
export const WAITING_DAYS = 3

export function waitingCutoff() {
  return new Date(Date.now() - WAITING_DAYS * 24 * 60 * 60 * 1000).toISOString()
}

// Counts of open work for the Orders tabs. Staff see their own branch only (the database limits it).
export function useOrderCounts(refresh) {
  const [counts, setCounts] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    const count = query => query.abortSignal(controller.signal)
    Promise.all([
      count(supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
      count(supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'done')),
      count(supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'done').lt('created_at', waitingCutoff())),
      count(supabase.from('orders').select('id', { count: 'exact', head: true }).eq('payment_status', false).in('status', ['pending', 'done'])),
    ]).then(([pending, ready, waiting, unpaid]) => {
      if (controller.signal.aborted) return
      if (pending.error || ready.error || waiting.error || unpaid.error) {
        setCounts(null)
        return
      }
      setCounts({
        pending: pending.count ?? 0,
        done: ready.count ?? 0,
        waiting: waiting.count ?? 0,
        unpaid: unpaid.count ?? 0,
      })
    })
    return () => controller.abort()
  }, [refresh])

  return counts
}
