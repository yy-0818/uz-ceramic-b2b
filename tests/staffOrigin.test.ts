import { describe, expect, it } from 'vitest'
import { staffOriginAllowed } from '../supabase/functions/_shared/staff-origin'

describe('staff account creation origins', () => {
  it.each([
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5187',
    'http://127.0.0.1:4173',
    'http://127.0.0.1:5174',
    'http://[::1]:5174',
    'https://localhost:5174',
    'https://ceramic-b2b.vercel.app',
    'https://ceramic-b2b-preview.vercel.app/admin/staff',
  ])('allows supported frontend origin %s', (origin) => {
    expect(staffOriginAllowed(origin)).toBe(true)
  })

  it.each([
    '',
    'null',
    'invalid url',
    'http://evil-localhost:5173',
    'http://localhost.example.com:5174',
    'http://evil127.0.0.1:5173',
    'https://ceramic.vercel.app.example.com',
    'https://example.com',
    'ftp://localhost:5174',
    'file:///localhost',
    'https://user:password@localhost:5174',
  ])('rejects unsupported frontend origin %s', (origin) => {
    expect(staffOriginAllowed(origin)).toBe(false)
  })
})
