interface InitOptions {
  app: import('vue').App
  router: import('vue-router').Router
}

let client: Pick<typeof import('@sentry/vue'), 'captureException' | 'captureMessage' | 'setUser'> | undefined
let latestUser: Parameters<typeof setUserContext>[0] = null
let initialization: Promise<void> | undefined

function isDebugEnabled(): boolean {
  try {
    return localStorage.getItem('app:sentry-debug') === '1'
  } catch {
    return false
  }
}

/** 未配置 DSN 时同步返回，避免阻塞 Vue 挂载或下载监控 SDK。 */
export function initSentry(options: InitOptions): Promise<void> | undefined {
  const dsn = (import.meta.env.VITE_SENTRY_DSN ?? '').trim()
  if (!dsn) {
    if (isDebugEnabled()) console.warn('[sentry] VITE_SENTRY_DSN 未配置，Sentry 已禁用')
    return
  }
  initialization ??= loadSentry(options, dsn).catch((error) => {
    initialization = undefined
    console.warn('[sentry] 初始化失败，已跳过监控', error)
  })
  return initialization
}

async function loadSentry({ app, router }: InitOptions, dsn: string) {
  const { init, browserTracingIntegration, replayIntegration, captureException, captureMessage, setUser } =
    await import('@sentry/vue')
  const environment = (import.meta.env.VITE_SENTRY_ENVIRONMENT ?? import.meta.env.MODE ?? 'development').trim()
  const release = (import.meta.env.VITE_SENTRY_RELEASE ?? '').trim() || undefined
  const isDev = environment === 'development'

  init({
    app,
    dsn,
    environment,
    release,
    // 性能采样
    tracesSampleRate: isDev ? 1.0 : 0.2,
    // 用户操作录制（鼠标移动 / 点击 / 输入）
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: isDev ? 0 : 0.1,
    integrations: [
      browserTracingIntegration({ router }),
      replayIntegration({
        maskAllText: false,
        blockAllMedia: true,
      }),
    ],
    // 不上报 console.log 等
    ignoreErrors: [
      // 业务预期的错误，不要噪音
      /^NetworkError/,
      /^AbortError/,
      // ResizeObserver 浏览器自带噪音
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications',
    ],
    beforeSendTransaction(event) {
      // 去掉长期轮询的噪音（heartbeat / polling），但保留错误
      if (event.transaction === 'heartbeat' || event.transaction === 'fetchConversations') {
        return null
      }
      return event
    },
    enabled: !isDev || isDebugEnabled(),
  })

  client = { captureException, captureMessage, setUser }
  if (latestUser) setUserContext(latestUser)
}

/** 业务侧主动上报错误 */
export function reportError(error: unknown, context?: Record<string, any>): void {
  client?.captureException(error, { extra: context })
}

/** 主动上报消息 */
export function reportMessage(msg: string, context?: Record<string, any>): void {
  client?.captureMessage(msg, { extra: context })
}

/** 设置 user context (登录后调用) */
export function setUserContext(user: { id: string; email?: string; role?: string } | null): void {
  latestUser = user
  client?.setUser(user ? { id: user.id, email: user.email, role: user.role } : null)
}

/**
 * Supabase PostgREST / RPC 错误分类。
 * 业务侧调用：
 *   const { error } = await supabase.from(...).select(...)
 *   if (error) reportError(error, { sql: 'orders.select' })
 *
 * 过滤规则（保守）：
 *   - 401 / 403 不报：未授权是预期内
 *   - 23505 (unique_violation) / 23503 (foreign_key) 不报：业务冲突
 *   - 42501 (RLS) 不报
 *   - 网络 / AbortError 不报：用户/网络行为
 *   - 其他上报
 */
export function isReportableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string; status?: number }
  const code = e.code
  const msg = String(e.message || '')
  if (/AbortError|NetworkError|Failed to fetch|Load failed/i.test(msg)) return false
  if (e.status === 401 || e.status === 403) return false
  if (code === 'PGRST301' || code === '42501') return false
  if (code === '23505' || code === '23503' || code === '23502') return false
  return true
}

/**
 * 智能上报：先按 isReportableError 过滤
 */
export function reportIfInteresting(error: unknown, context?: Record<string, any>): void {
  if (!isReportableError(error)) return
  reportError(error, context)
}
