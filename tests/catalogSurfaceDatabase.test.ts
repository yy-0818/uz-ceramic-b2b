// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'

it('exposes only price headings through the authenticated catalog function', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.account_directory_cache(source text, payload jsonb);
      insert into public.account_directory_cache values
        ('ledger','{"origin":"ledger-v2","codes":[{"code":"12F","grp":"12哑光"}],"prices":[{"value":9}]}'),
        ('erp','[]');
    `)
    await db.exec(await readFile('supabase/migrations/20261215000000_catalog_surface_groups.sql', 'utf8'))
    await db.exec('set role anon')
    await expect(db.query('select * from public.catalog_surface_groups()')).rejects.toThrow(/permission denied/)
    await db.exec('set role authenticated')
    await expect(db.query('select * from public.account_directory_cache')).rejects.toThrow(/permission denied/)
    expect((await db.query('select * from public.catalog_surface_groups()')).rows).toEqual([
      { code: '12F', grp: '12哑光' },
    ])
  } finally {
    await db.close()
  }
}, 15000)
