import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { timingSafeEqual } from 'node:crypto'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const key = Deno.env.get('PUSH_PUBLIC_KEY')!
const token = Deno.env.get('PUSH_WORKER_TOKEN')
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})
const messages: Record<string, string[]> = {
  device_test: [
    '离线推送测试成功',
    'Проверка push-уведомлений прошла успешно',
    'Push xabari yetib keldi',
    'Offline push test received',
  ],
  chat: ['有新的聊天消息', 'Новое сообщение', 'Yangi xabar', 'New chat message'],
  staff_review: ['有新订单待处理', 'Новый заказ', 'Yangi buyurtma', 'New order to process'],
  review: ['子账号订单待审核', 'Заказ ожидает согласования', 'Buyurtma tasdiqlashni kutmoqda', 'Order awaiting review'],
  approved: ['主账号已通过订单', 'Заказ одобрен', 'Buyurtma tasdiqlandi', 'Order approved'],
  rejected: ['主账号已拒绝订单', 'Заказ отклонён', 'Buyurtma rad etildi', 'Order declined'],
  order_status: ['订单状态已更新', 'Статус заказа изменён', 'Buyurtma holati yangilandi', 'Order status updated'],
  stock_receipt: ['有新到货', 'Новое поступление', 'Yangi mahsulot keldi', 'New stock received'],
}
type Job = {
  job: string
  device_id: string
  endpoint: string
  p256dh: string
  auth_key: string
  lang: string
  kind: string
  link: string
}
async function send(j: Job) {
  const u = new URL(j.endpoint)
  // Never send arbitrary user-supplied requests or follow provider redirects.
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(
      u.hostname,
    )
  )
    return 410
  const localized =
    j.kind === 'system' && j.link === '/chat?room=ai'
      ? [
          '📢 TilePort AI 客服已上线，点这里体验智能选砖和功能引导。',
          '📢 ИИ-помощник TilePort уже здесь! Подберите плитку и найдите нужный раздел.',
          '📢 TilePort AI yordamchisi ishga tushdi! Plitka tanlang va kerakli bo‘limni toping.',
          '📢 Meet the TilePort AI assistant. Tap to choose tiles or find a feature.',
        ]
      : messages[j.kind]
  const body = localized?.[['zh', 'ru', 'uz', 'en'].indexOf(j.lang)]
  if (!body) return 400
  const req = webpush.generateRequestDetails(
    { endpoint: j.endpoint, keys: { p256dh: j.p256dh, auth: j.auth_key } },
    JSON.stringify({ body, link: j.link, tag: j.job }),
    {
      TTL: j.kind === 'device_test' ? 300 : 43200,
      urgency: 'high',
      vapidDetails: {
        subject: Deno.env.get('PUSH_SUBJECT')!,
        publicKey: key,
        privateKey: Deno.env.get('PUSH_PRIVATE_KEY')!,
      },
    },
  )
  const response = await fetch(u, {
    method: 'POST',
    headers: req.headers,
    body: new Uint8Array(req.body),
    redirect: 'manual',
    signal: AbortSignal.timeout(7000),
  })
  await response.body?.cancel()
  return response.status
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method === 'GET') return Response.json({ key }, { headers: cors })
  const enc = new TextEncoder()
  const supplied = enc.encode(req.headers.get('authorization') || '')
  const expected = enc.encode('Bearer ' + token)
  if (req.method !== 'POST' || !token || expected.length !== supplied.length || !timingSafeEqual(expected, supplied))
    return new Response(null, { status: 403 })
  const { data, error } = await db.rpc('push_claim')
  if (error) return new Response(null, { status: 503 })
  const done: string[] = [],
    expired: string[] = []
  for (let i = 0; i < data.length; i += 10) {
    await Promise.all(
      data.slice(i, i + 10).map(async (j: Job) => {
        const status = await send(j).catch(() => 0)
        if (status === 410 || status === 404) expired.push(j.device_id)
        else if (status >= 200 && status < 300) done.push(j.job)
        else console.warn('Push retry', status)
      }),
    )
  }
  if (expired.length) await db.from('push_devices').delete().in('id', expired).throwOnError()
  if (done.length) await db.from('push_jobs').delete().in('id', done).throwOnError()
  return Response.json({ claimed: data.length, sent: done.length, expired: expired.length })
})
