// send-sms: sends the signed-in staff member's shop's queued "ready for pickup" texts.
//
// The app calls this after marking an order ready, and after "Resend". Texts are queued by the
// database (see supabase/migrations/20261209000000_sms_notifications.sql); this function only
// sends what is queued, so calling it twice never sends a text twice.
//
// Secrets (Supabase dashboard → Edge Functions → Secrets, or `supabase secrets set`):
//   SMS_MODE            test (default: log only, send nothing) or semaphore
//   SEMAPHORE_API_KEY   the Semaphore API key, needed when SMS_MODE is semaphore
//
// Deploy with: supabase functions deploy send-sms --no-verify-jwt
// (the function checks the caller itself, below).

import { createClient } from 'npm:@supabase/supabase-js@2'
import { createProvider, processQueue } from './sms.js'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// Newer projects provide named keys as JSON; older ones the legacy anon/service_role keys.
function projectKey(newName: string, legacyName: string) {
  const named = Deno.env.get(newName)
  if (named) {
    try {
      const key = JSON.parse(named)?.default
      if (key) return key as string
    } catch {
      // fall through to the legacy key
    }
  }
  return Deno.env.get(legacyName) ?? ''
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const authorization = req.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return json({ error: 'Sign in first.' }, 401)

  // Who is calling: an active staff member of an active shop, checked by the database itself.
  const asUser = createClient(url, projectKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: shopId, error: shopError } = await asUser.rpc('current_shop_id')
  if (shopError || !shopId) return json({ error: 'Only active staff can send texts.' }, 403)

  const admin = createClient(url, projectKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const provider = createProvider(Deno.env.toObject())
    const result = await processQueue({ admin, shopId, provider })
    return json(result)
  } catch (error) {
    console.error('send-sms failed:', error)
    return json({ error: error instanceof Error ? error.message : 'Sending failed.' }, 500)
  }
})
