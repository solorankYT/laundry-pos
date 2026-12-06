import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'

const CACHE_MS = 5 * 60 * 1000
let cached = null

async function loadNames() {
  // staff_names() lets every staff member see their shop's names. Before that migration is
  // applied, owners can still read staff_profiles directly.
  let { data, error } = await supabase.rpc('staff_names')
  if (error) ({ data, error } = await supabase.from('staff_profiles').select('user_id, display_name'))
  if (error) throw error
  return new Map((data ?? []).map(row => [row.user_id, row.display_name]))
}

// Display names by user id for the caller's shop, shared across the app for a few minutes.
export function fetchStaffNames() {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const promise = loadNames()
    cached = { at: Date.now(), promise }
    promise.catch(() => { if (cached?.promise === promise) cached = null })
  }
  return cached.promise
}

// A person's name; falls back to their email, then to "Someone".
export function staffName(names, userId, email) {
  return names?.get(userId) ?? email ?? 'Someone'
}

export function useStaffNames() {
  const [names, setNames] = useState(null)
  useEffect(() => {
    let active = true
    fetchStaffNames().then(result => { if (active) setNames(result) }).catch(() => { if (active) setNames(new Map()) })
    return () => { active = false }
  }, [])
  return names
}
