// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { applyPalletSizes, receiptPacking } from '../supabase/functions/_shared/ledger-inventory.mjs'

it('syncs receipt colors and manual grade overrides into the available catalog', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create table products(id uuid primary key default gen_random_uuid(),model text unique,category text,conversion_rate numeric,
        stock_group text,conversion_rate_level2 numeric,remark text,image_url text,display_order int,image_urls text[]);
      create table stock_colors(product_id uuid,color_code text,stock_level smallint,boxes int,unique(product_id,color_code,stock_level));
      create table ledger_inventory_sync_state(singleton boolean primary key,fetched_at timestamptz);
      create function b2b_held_stock() returns table(product_id uuid,stock_level smallint,color_code text,held int)
        language sql as $$select null::uuid,null::smallint,null::text,0 where false$$;
    `)
    await db.exec(await readFile('supabase/migrations/20261215000006_stock_pallet_sizes.sql', 'utf8'))
    const packing = receiptPacking(
      [{ model: 'A', grade: '1级', color: 'd1', per_pallet: 33 }],
      [{ model: 'A二级', pp_hand: 70 }],
    )
    const products = [
      {
        model: 'A',
        category: '60P',
        conversion_rate: 1.44,
        colors: [
          { color_code: 'D1', stock_level: 1, boxes: 100 },
          { color_code: '无色号', stock_level: 2, boxes: 150 },
        ],
      },
    ]
    applyPalletSizes(products, packing)
    await db.query('select sync_ledger_inventory(now(),$1::jsonb)', [JSON.stringify(products)])
    expect((await db.query('select colors from v_products_with_colors')).rows[0]).toMatchObject({
      colors: [{ boxes_per_pallet: 33 }, { boxes_per_pallet: 70 }],
    })
  } finally {
    await db.close()
  }
}, 15000)

it('selects the newest receipt for a color, isolates grade 2 and honors manual sizes', () => {
  const packing = receiptPacking(
    [
      { model: 'A', grade: '2级', per_pallet: 70 },
      { model: 'A', grade: '1级', color: 'd1', per_pallet: 33 },
      { model: 'A', grade: '1级', color: 'D1', per_pallet: 60 },
      { model: 'B', grade: '1级', color: 'D2', per_pallet: 33 },
    ],
    [{ model: 'B', pp_hand: 72 }],
  )
  const colors = [
    { color_code: 'D1', stock_level: 1 },
    { color_code: '无色号', stock_level: 2 },
  ]
  const products = [
    { model: 'A', colors },
    { model: 'B', colors: [{ color_code: 'D2', stock_level: 1 }] },
    { model: 'C', colors: [{ color_code: 'D3', stock_level: 1 }] },
  ]
  applyPalletSizes(products, packing)
  expect(products).toMatchObject([
    { colors: [{ boxes_per_pallet: 33 }, { boxes_per_pallet: 70 }] },
    { colors: [{ boxes_per_pallet: 72 }] },
    { colors: [{ boxes_per_pallet: null }] },
  ])
})

it('uses packing suffixes only for missing data and keeps manual values', () => {
  const products = ['A-33', 'B-34', 'C-33', 'D-3', 'A-处理'].map((model) => ({
    model,
    colors: [{ stock_level: 1, color_code: 'D' }],
  }))
  applyPalletSizes(products, { 'C-33': { size: 42 }, A: { size: 70 } })
  expect(products.map((p) => p.colors[0])).toMatchObject(
    [33, 34, 42, null, 70].map((boxes_per_pallet) => ({ boxes_per_pallet })),
  )
})
