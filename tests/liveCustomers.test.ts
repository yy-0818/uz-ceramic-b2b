import { describe, expect, it } from 'vitest'
import {
  projectCustomers,
  scopeCustomers,
  validateIdentityTransitions,
  validateCustomers,
  type LocalAccount,
} from '../supabase/functions/_shared/live-customers'

const id = '20000000-0000-4000-8000-000000000001'
const source = (patch = {}) => ({
  id,
  category: 'New category',
  customer_name: 'Live customer',
  tax_number: '123',
  account_level: 2,
  is_active: true,
  ...patch,
})
const identity = (patch = {}): LocalAccount => ({
  id: 'parent',
  parent_id: null,
  account_name: 'placeholder',
  company_name: '-',
  account_type: '1_public',
  inn: '-',
  status: 'active',
  uzi_erp_category_key: 'New category',
  login_email: 'private@example.com',
  balance: 99,
  ...patch,
})

describe('live customer projection and authorization', () => {
  it('uses fresh external attributes without mutating local identity records', () => {
    const local = [identity(), identity({ id: 'sub', parent_id: 'parent', uzi_erp_customer_id: id })]
    const result = projectCustomers(validateCustomers([source()]), local)
    expect(result[0]?.account_name).toBe('New category')
    expect(result[1]).toMatchObject({
      account_name: 'Live customer',
      inn: '123',
      account_type: '2_cash',
      source: 'uzi_erp',
    })
    expect(local[1]?.account_name).toBe('placeholder')
    expect(
      projectCustomers(validateCustomers([source({ customer_name: 'Renamed', is_active: false })]), local)[1],
    ).toMatchObject({ account_name: 'Renamed', status: 'inactive', uzi_erp_archived: false })
  })
  it('projects a renamed category through stable customer IDs before the admin identity sync runs', () => {
    const parent = identity({ id: 'parent', uzi_erp_category_key: 'Old category' })
    const child = identity({ id: 'sub', parent_id: 'parent', uzi_erp_customer_id: id })
    expect(
      projectCustomers(validateCustomers([source({ category: 'Renamed category' })]), [parent, child])[0],
    ).toMatchObject({
      account_name: 'Renamed category',
      status: 'active',
      uzi_erp_archived: false,
    })
  })
  it('marks missing identities unavailable and makes an all-inactive category inactive', () => {
    const local = [identity(), identity({ id: 'sub', parent_id: 'parent', uzi_erp_customer_id: id })]
    expect(projectCustomers([], local).every((row) => row.uzi_erp_archived && row.status === 'inactive')).toBe(true)
    expect(projectCustomers(validateCustomers([source({ is_active: false })]), local)[0]?.status).toBe('inactive')
  })
  it('scopes customer data to its own group and strips private settings for nonadmins', () => {
    const accounts = [
      identity(),
      identity({ id: 'sub', parent_id: 'parent' }),
      identity({ id: 'other' }),
      identity({ id: 'old', uzi_erp_archived: true }),
    ]
    const own = scopeCustomers(accounts, 'customer', 'sub', true)
    expect(own.map((row) => row.id)).toEqual(['parent', 'sub'])
    expect(own[0]).not.toHaveProperty('login_email')
    expect(own[0]).not.toHaveProperty('balance')
    expect(scopeCustomers(accounts, 'warehouse', '', true)).toHaveLength(3)
    expect(scopeCustomers(accounts, 'admin', '', true)).toHaveLength(4)
    expect(() => scopeCustomers(accounts, 'unknown', '')).toThrow()
  })
  it('rejects invalid sources rather than turning them into an empty directory', () => {
    for (const patch of [
      { id: 'bad' },
      { category: ' ' },
      { customer_name: '' },
      { tax_number: {} },
      { tax_number: 'x'.repeat(33) },
      { account_level: 1.5 },
      { is_active: 'yes' },
    ]) {
      expect(() => validateCustomers([source(patch)])).toThrow()
    }
    expect(() => validateCustomers([source(), source({ id: id.toUpperCase() })])).toThrow()
    expect(validateCustomers([])).toEqual([])
  })
  it('allows a whole login-bound category rename while preserving the parent identity', () => {
    const parent = identity({ id: 'parent', uzi_erp_category_key: 'Old category' })
    const child = identity({ id: 'sub', parent_id: 'parent', uzi_erp_customer_id: id })
    expect(() => validateIdentityTransitions([source({ category: 'Renamed category' })], [parent, child])).not.toThrow()
  })
  it('blocks category splits, merges, and removal of a login-bound customer group', () => {
    const parent = identity({ id: 'parent', uzi_erp_category_key: 'Old category' })
    const child = identity({ id: 'sub', parent_id: 'parent', uzi_erp_customer_id: id })
    const secondChild = identity({ id: 'sub-2', parent_id: 'parent', uzi_erp_customer_id: 'second' })
    expect(() =>
      validateIdentityTransitions(
        [source(), source({ id: 'second', category: 'Split category' })],
        [parent, child, secondChild],
      ),
    ).toThrow('被拆分')
    const otherParent = identity({ id: 'other', login_email: null, uzi_erp_category_key: 'Other category' })
    const otherChild = identity({ id: 'other-sub', parent_id: 'other', uzi_erp_customer_id: 'second' })
    expect(() =>
      validateIdentityTransitions(
        [source(), source({ id: 'second', category: 'New category' })],
        [parent, child, otherParent, otherChild],
      ),
    ).toThrow('合并')
    expect(() => validateIdentityTransitions([], [parent, child])).toThrow('空客户列表')
    expect(() => validateIdentityTransitions([source({ id: 'second' })], [parent, child])).toThrow('不在 ERP 快照')
  })
  it('does not reactivate archived identities or their children during an ordinary read', () => {
    const parent = identity({ uzi_erp_archived: true })
    const child = identity({ id: 'sub', parent_id: parent.id, uzi_erp_customer_id: id })
    expect(projectCustomers([source()], [parent, child]).every((row) => row.uzi_erp_archived)).toBe(true)
    expect(projectCustomers([source()], [identity(), { ...child, uzi_erp_archived: true }])[1]?.source).toBe(
      'unavailable',
    )
  })
  it('never displays or validates permanently retired B2B identities, even in archive mode', () => {
    const retired = [
      identity({ legacy_retired_at: '2026-12-06T00:00:00Z' }),
      identity({
        id: 'old-sub',
        parent_id: 'parent',
        uzi_erp_customer_id: id,
        legacy_retired_at: '2026-12-06T00:00:00Z',
      }),
    ]
    expect(projectCustomers([source()], retired)).toEqual([])
    expect(scopeCustomers(retired, 'admin', '', true)).toEqual([])
    expect(() => validateIdentityTransitions([source({ id: 'different', category: 'Other' })], retired)).not.toThrow()
  })
})
