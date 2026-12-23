import { beforeAll, afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import en from '@/locales/en'
import ru from '@/locales/ru'
import uz from '@/locales/uz'
import zh from '@/locales/zh'
import { loadLocale, useI18n, setLocale, tForLocale, reportMissingTranslations } from '@/lib/i18n'

import { shadeLabel, gradeLabel } from '@/lib/shadeLabel'
beforeAll(async () => {
  await Promise.all([loadLocale('ru'), loadLocale('zh'), loadLocale('en'), loadLocale('uz')])
})

describe('i18n runtime', () => {
  afterEach(() => setLocale('ru'))
  it('falls back to DEFAULT_LOCALE (ru) when current locale lacks key', () => {
    setLocale('zh')
    const { t } = useI18n()
    // nav.foo doesn't exist anywhere — expect __MISSING fallback marker
    expect(t('nav.foo')).toBe('__MISSING.nav.foo')
  })

  it('substitutes {name} placeholders', () => {
    setLocale('zh')
    const { t } = useI18n()
    // pick any key with a placeholder
    const out = t('invite.welcome', { name: '客户A' })
    expect(out).toContain('客户A')
    expect(out).not.toContain('{name}')
  })

  it('returns raw key path when value is null', () => {
    const out = tForLocale('zh' as any, 'definitely_not_a_key')
    expect(out).toBe('__MISSING.definitely_not_a_key')
  })

  it('uses tForLocale to render ru templateBody correctly', () => {
    const ru = tForLocale('ru', 'admin.invites.templateBody', {
      greeting: 'Здравствуйте',
      accountName: 'Acme',
      expiresAt: '2026-12-24 15:30 (UTC+5)',
      url: 'https://x',
      loginEmail: 'a@b.com',
      brand: 'TilePort',
    })
    expect(ru).toContain('Здравствуйте')
    expect(ru).toContain('Acme')
    expect(ru).toContain('2026-12-24 15:30 (UTC+5)')
    expect(ru).toContain('https://x')
    expect(ru).not.toContain('a@b.com')
    expect(ru).toContain('TilePort')
  })

  it('uses tForLocale to render zh templateBody correctly', () => {
    const zh = tForLocale('zh', 'admin.invites.templateBody', {
      greeting: '您好',
      accountName: '客户甲',
      expiresAt: '2026-12-24 15:30 (UTC+5)',
      url: 'https://x',
      loginEmail: 'k@h.com',
      brand: 'TilePort',
    })
    expect(zh).toContain('您好')
    expect(zh).toContain('客户甲')
    expect(zh).toContain('2026-12-24 15:30 (UTC+5)')
    expect(zh).toContain('TilePort')
  })

  it('reportMissingTranslations returns array of locale + missing paths', async () => {
    const r = await reportMissingTranslations()
    expect(Array.isArray(r)).toBe(true)
    expect(r.length).toBe(3)
    // All user-facing locales must be complete.
    for (const e of r) {
      expect(['ru', 'uz', 'en']).toContain(e.locale)
      expect(Array.isArray(e.missing)).toBe(true)
      expect(e.missing).toEqual([])
    }
  })
})

describe('English locale', () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    })
  })
  afterEach(() => {
    setLocale('ru')
    vi.unstubAllGlobals()
  })

  it('switches reactively, persists the choice and updates document language', () => {
    const { t, locale } = useI18n()
    setLocale('en')
    expect(locale.value).toBe('en')
    expect(t('auth.login')).toBe('Log in')
    expect(t('nav.orders')).toBe('Orders')
    expect(localStorage.getItem('app:locale')).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    setLocale('uz')
    expect(t('auth.login')).toBe('Kirish')
  })

  it('renders invite placeholders and selected status templates in English', () => {
    const values = {
      greeting: 'Hello',
      accountName: 'Acme',
      expiresAt: '2026-12-24 15:30 (UTC+5)',
      url: 'https://example.com/invite',

      brand: 'TilePort',
    }
    const body = tForLocale('en', 'admin.invites.templateBody', values)
    for (const value of Object.values(values)) expect(body).toContain(String(value))
    expect(body).not.toMatch(/\{\w+\}/)
    expect(tForLocale('en', 'notif.order_status.body', { status_key: 'shipped' })).toBe('Order shipped')
  })

  it('ignores unsupported runtime locale values', () => {
    setLocale('en')
    setLocale('invalid' as any)
    expect(useI18n().locale.value).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })
})

it('keeps every locale key and interpolation parameter aligned', () => {
  function flatten(dict: Record<string, any>, prefix = ''): Record<string, string> {
    return Object.fromEntries(
      Object.entries(dict).flatMap(([key, value]) =>
        typeof value === 'string' ? [[prefix + key, value]] : Object.entries(flatten(value, prefix + key + '.')),
      ),
    )
  }
  const reference = flatten(zh)
  const params = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort()
  for (const dict of [en, ru, uz]) {
    const messages = flatten(dict)
    expect(Object.keys(messages).sort()).toEqual(Object.keys(reference).sort())
    for (const [key, value] of Object.entries(reference)) {
      expect(messages[key]?.trim(), key).toBeTruthy()
      expect(params(messages[key]), key).toEqual(params(value))
    }
  }
})

it('translates ERP no-shade values and keeps model and stock identifiers intact', () => {
  const { t } = useI18n()
  for (const [lang, expected] of [
    ['zh', '无色号'],
    ['ru', 'Без тона'],
    ['uz', 'Rang kodisiz'],
    ['en', 'No shade'],
  ] as const) {
    setLocale(lang)
    for (const code of ['无色号', ' 无色号 ', '', null, undefined]) expect(shadeLabel(code, t)).toBe(expected)
    expect(shadeLabel('D55', t)).toBe('D55')
    expect(shadeLabel('0', t)).toBe('0')
    expect(gradeLabel('2级')).toBe('L2')
    expect(t('members.permission')).not.toContain('__MISSING')
  }
  setLocale('ru')
})
