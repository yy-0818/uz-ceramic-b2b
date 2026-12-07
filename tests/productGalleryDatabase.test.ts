// @vitest-environment node
import { expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

it('appends galleries without changing stock aggregates, primary URLs or caller RLS', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role authenticated;
      create table products (id uuid primary key, model text, category text, conversion_rate numeric,
        remark text, image_url text, display_order integer, conversion_rate_level2 numeric);
      create table stock_colors (product_id uuid, color_code text, stock_level integer, boxes integer);
      alter table products enable row level security;
      create policy visible_products on products for select to authenticated using (model = 'visible');
      grant usage on schema public to authenticated;
      grant select on products, stock_colors to authenticated;
      insert into products (id, model, image_url) values
        ('00000000-0000-0000-0000-000000000001', 'visible', 'primary.jpg'),
        ('00000000-0000-0000-0000-000000000002', 'hidden', null);
      insert into stock_colors values ('00000000-0000-0000-0000-000000000001','D1',1,10),
        ('00000000-0000-0000-0000-000000000001','D2',2,5);
    `)
    // Install the exact prior view before replacing it, including the existing column order.
    const prior = await readFile(
      new URL('../supabase/migrations/20261206000006_sync_ledger_inventory.sql', import.meta.url),
      'utf8',
    )
    const view = prior.slice(
      prior.indexOf('create or replace view public.v_products_with_colors as'),
      prior.indexOf('create or replace function public.create_live_customer_order'),
    )
    await db.exec(view + 'grant select on v_products_with_colors to authenticated;')
    const migration = await readFile(
      new URL('../supabase/migrations/20261208000000_product_image_gallery.sql', import.meta.url),
      'utf8',
    )
    await db.exec(migration)
    await db.exec(migration)
    await db.exec(
      `update products set image_urls = array['primary.jpg','other.jpg'] where model='visible'; set role authenticated;`,
    )
    const { rows } = await db.query<Record<string, any>>('select * from v_products_with_colors')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      model: 'visible',
      image_url: 'primary.jpg',
      image_urls: ['primary.jpg', 'other.jpg'],
      total_boxes_level1: 10,
      total_boxes_level2: 5,
    })
    expect(rows[0].colors).toHaveLength(2)
  } finally {
    await db.close()
  }
})
