// manage-staff: lets a shop owner add staff and give someone a new temporary password, and lets
// the app admin create shops with their owner and manage any shop's staff the same way.
//
// Body: { action: 'add', email, name, role }, { action: 'reset', userId }, { action: 'delete', userId }
// or { action: 'change-email', email, password } (own login) / { action: 'change-email', userId, email }
// for owners; for the app admin, 'tenant-create', 'tenant-add-staff', 'tenant-reset',
// 'tenant-delete-staff' or 'tenant-delete' (see staff.js).
// Adding and resetting answer { email, password } with the temporary password to hand over in
// person; the person must choose their own password at first sign-in.
//
// The database decides who may do what (see supabase/migrations/20261210000000_staff_management.sql
// and 20261212000000_app_admin.sql);
// this function only creates, changes and deletes logins, which needs the secret key.
//
// Deploy with: supabase functions deploy manage-staff --no-verify-jwt
// (the function checks the caller itself, below).

import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleStaffAction } from './staff.js'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

// Newer projects provide named keys as JSON; older ones the legacy service_role key.
function secretKey() {
  const named = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (named) {
    try {
      const key = JSON.parse(named)?.default
      if (key) return key as string
    } catch {
      // fall through to the legacy key
    }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}

// The public (anon) key, to check a password the way the app's own sign-in does.
function publicKey() {
  const named = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')
  if (named) {
    try {
      const key = JSON.parse(named)?.default
      if (key) return key as string
    } catch {
      // fall through to the legacy key
    }
  }
  return Deno.env.get('SUPABASE_ANON_KEY') ?? ''
}

// True when the password is right. The session this opens is closed again at once.
async function verifyPassword(email: string, password: string) {
  const client = createClient(Deno.env.get('SUPABASE_URL') ?? '', publicKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data?.session) return false
  await client.auth.signOut({ scope: 'local' })
  return true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const authorization = req.headers.get('Authorization') ?? ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!token) return json({ error: 'Sign in first.' }, 401)

  const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Who is calling. Whether they are an owner is checked by the database.
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  if (userError || !userData?.user) return json({ error: 'Sign in again.' }, 401)

  let input: Record<string, unknown>
  try {
    input = await req.json()
  } catch {
    return json({ error: 'Send a JSON body.' }, 400)
  }

  try {
    const result = await handleStaffAction({
      action: input?.action,
      input,
      callerId: userData.user.id,
      admin,
      verifyPassword,
    })
    return json(result.body, result.status)
  } catch (error) {
    console.error('manage-staff failed:', error)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
