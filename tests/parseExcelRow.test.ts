import { describe, it, expect } from 'vitest'
import { parseExcelRow, parseUziErpCustomer, buildImportPreview } from '@/lib/accountImport'

describe('parseExcelRow', () => {
  it('parses a valid public account row (using Chinese column names)', () => {
    const row = parseExcelRow({
      类别: '一类',
      税号: '1234567',
      客户名称: 'ACME LLC',
      账户类型: '1账户',
      状态: '可用',
    })
    expect(row).toEqual({
      category: '一类',
      inn: '1234567',
      name: 'ACME LLC',
      type: '1_public',
      status: 'active',
    })
  })

  it('accepts legacy English column names', () => {
    const row = parseExcelRow({
      category: '1cat',
      inn: '-',
      name: 'Beta',
      type: '2账户',
      status: 'available',
    })
    expect(row).toEqual({
      category: '1cat',
      inn: '', // '-' stripped
      name: 'Beta',
      type: '2_cash',
      status: 'active',
    })
  })

  it('returns null when category or name is empty', () => {
    expect(parseExcelRow(null)).toBeNull()
    expect(parseExcelRow(undefined)).toBeNull()
    expect(parseExcelRow({ 类别: '', 客户名称: 'X', 账户类型: '1账户' })).toBeNull()
    expect(parseExcelRow({ 类别: 'C', 客户名称: '', 账户类型: '1账户' })).toBeNull()
  })

  it('returns null on unrecognized 账户类型', () => {
    expect(parseExcelRow({ 类别: 'C', 客户名称: 'X', 账户类型: '99账户' })).toBeNull()
  })

  it('maps 状态 停用 to inactive', () => {
    const row = parseExcelRow({
      类别: 'C',
      客户名称: 'X',
      账户类型: '1账户',
      状态: '停用',
    })
    expect(row?.status).toBe('inactive')
  })

  it('defaults 状态 to active when missing', () => {
    const row = parseExcelRow({
      类别: 'C',
      客户名称: 'X',
      账户类型: '1账户',
    })
    expect(row?.status).toBe('active')
  })

  it('strips 0 / - / empty inn to empty string', () => {
    for (const inn of ['0', '-', '']) {
      const row = parseExcelRow({ 类别: 'C', 客户名称: 'X', 账户类型: '1账户', 税号: inn })
      expect(row?.inn).toBe('')
    }
  })
})

describe('parseUziErpCustomer', () => {
  const sourceRow = {
    id: '789e1256-1b5e-4f77-8d7b-c0f891f3ee1c',
    category: 'I客户',
    tax_number: '202021513',
    customer_name: '1账户 I客户 ASM',
    account_level: 1,
    is_active: true,
  }

  it('maps UziERP customer fields and keeps the stable source ID', () => {
    const row = parseUziErpCustomer(sourceRow)
    expect(row).toEqual({
      category: 'I客户',
      inn: '202021513',
      name: '1账户 I客户 ASM',
      type: '1_public',
      status: 'active',
      uziErpCustomerId: sourceRow.id,
    })
    expect(buildImportPreview([row!]).subs[0].uziErpCustomerId).toBe(sourceRow.id)
  })

  it.each([
    [1, '1_public'],
    [2, '2_cash'],
    [3, '3_export'],
  ] as const)('maps UziERP account level %s', (account_level, accountType) => {
    expect(parseUziErpCustomer({ ...sourceRow, account_level })?.type).toBe(accountType)
  })

  it('maps inactive rows and normalizes the ERP no-tax-number placeholder', () => {
    const row = parseUziErpCustomer({ ...sourceRow, tax_number: '无', is_active: false })
    expect(row?.inn).toBe('')
    expect(row?.status).toBe('inactive')
  })

  it('rejects incomplete source records and unsupported account levels', () => {
    expect(parseUziErpCustomer({ ...sourceRow, account_level: 4 })).toBeNull()
    expect(parseUziErpCustomer({ ...sourceRow, id: '' })).toBeNull()
    expect(parseUziErpCustomer({ ...sourceRow, is_active: 'yes' as any })).toBeNull()
  })
})
