import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const PAGE_SIZE = 500
const MAX_CUSTOMERS = 50_000

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  let request: { action?: string; snapshot?: string }
  try {
    request = await req.json()
  } catch {
    return json({ error: 'invalid json body' }, 400)
  }
  if (!request || (request.action && request.action !== 'replace')) {
    return json({ error: 'invalid sync action' }, 400)
  }

  const authHeader = req.headers.get('authorization') ?? ''
  const jwt = authHeader.replace(/^Bearer\s+/i, '')
  if (!jwt) return json({ error: 'missing authorization header' }, 401)

  const b2bUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const b2bServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const erpUrl = Deno.env.get('UZI_ERP_SUPABASE_URL') ?? ''
  const erpServiceKey = Deno.env.get('UZI_ERP_SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!b2bUrl || !b2bServiceKey || !erpUrl || !erpServiceKey) {
    return json({ error: 'UziERP customer sync is not configured' }, 503)
  }

  let parsedErpUrl: URL
  try {
    parsedErpUrl = new URL(erpUrl)
  } catch {
    return json({ error: 'UziERP URL is invalid' }, 503)
  }
  if (parsedErpUrl.protocol !== 'https:') {
    return json({ error: 'UziERP URL must use HTTPS' }, 503)
  }

  const b2bAdmin = createClient(b2bUrl, b2bServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await b2bAdmin.auth.getUser(jwt)
  if (authError || !authData?.user) return json({ error: 'invalid authorization token' }, 401)

  const { data: profile, error: profileError } = await b2bAdmin
    .from('users')
    .select('role')
    .eq('id', authData.user.id)
    .single()
  if (profileError || profile?.role !== 'admin') return json({ error: 'admin only' }, 403)

  try {
    const customers: unknown[] = []
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const query = new URLSearchParams({
        select: 'id,category,tax_number,customer_name,account_level,is_active',
        order: 'id.asc',
        offset: String(offset),
        limit: String(PAGE_SIZE),
      })
      const response = await fetch(`${parsedErpUrl.origin}/rest/v1/contract_customers?${query}`, {
        signal: AbortSignal.timeout(15_000),
        headers: {
          apikey: erpServiceKey,
          Authorization: `Bearer ${erpServiceKey}`,
          Accept: 'application/json',
        },
      })
      if (!response.ok) {
        console.error('[uzi-erp-customers] ERP request failed:', response.status)
        return json({ error: `UziERP customer query failed (${response.status})` }, 502)
      }

      const batch = await response.json()
      if (!Array.isArray(batch)) return json({ error: 'UziERP returned an invalid customer response' }, 502)
      customers.push(...batch)
      if (customers.length > MAX_CUSTOMERS) {
        return json({ error: `UziERP customer list exceeds ${MAX_CUSTOMERS} rows` }, 413)
      }
      if (batch.length < PAGE_SIZE) break
    }

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(customers)))
    const snapshot = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (request.action === 'replace') {
      if (request.snapshot !== snapshot) {
        return json({ error: 'UziERP 数据已变化，请重新获取并核对预览后再同步' }, 409)
      }
      const { data: result, error } = await b2bAdmin.rpc('replace_uzi_erp_customers', { p_customers: customers })
      if (error) {
        console.error('[uzi-erp-customers] replacement failed:', error.message)
        return json({ error: `同步未写入，原数据已保留：${error.message}` }, 400)
      }
      return json({ result, count: customers.length, snapshot })
    }
    return json({ customers, count: customers.length, snapshot, retrieved_at: new Date().toISOString() })
  } catch (error) {
    console.error('[uzi-erp-customers] sync read failed:', error)
    return json({ error: 'Unable to read UziERP customer data' }, 502)
  }
})

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
