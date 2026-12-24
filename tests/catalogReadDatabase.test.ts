// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'

it('keeps restricted grades, holds, account scope and Ledger freshness in the catalog read path', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
 create role authenticated;create role anon; create role service_role;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 create function is_admin() returns boolean language sql as $$select false$$;
 create function is_catalog_guest() returns boolean language sql as $$select false$$;
 create table users(id uuid,account_id uuid,role text,staff_disabled boolean default false);
 create table accounts(id uuid,parent_id uuid,status text,uzi_erp_archived boolean default false, legacy_retired_at timestamptz, uzi_erp_category_key text,uzi_erp_customer_id uuid,is_main boolean,can_view_balance boolean,can_view_prices boolean);
 create table account_directory_cache(source text,observed_at timestamptz,payload jsonb);
 create table products(id uuid primary key,model text,category text,stock_group text,conversion_rate numeric,conversion_rate_level2 numeric,remark text,image_url text,display_order int,image_urls text[]);
 create table stock_colors(product_id uuid,color_code text,stock_level smallint,boxes int,boxes_per_pallet int);
 create table account_products(account_id uuid,product_id uuid,is_visible boolean);
 create table customer_group_mappings(account_id uuid,customer_group text,is_active boolean);
 create table ledger_stock_access(category text,product_id uuid,levels int);
 create function catalog_customer_account() returns uuid language sql as $$select auth.uid()$$;
 create function b2b_held_stock() returns table(product_id uuid,stock_level smallint,color_code text,held bigint)
 language sql security definer as $$select auth.uid(),1::smallint,'D1',2::bigint$$;
 alter table products enable row level security;
 alter table stock_colors enable row level security;
 create policy products_read on products for select to authenticated using(false);
 create policy stock_colors_read on stock_colors for select to authenticated using(false);
 create policy products_admin_write on products using(false);
 create policy stock_colors_admin_write on stock_colors using(false);
 grant select on products,stock_colors to authenticated;
 insert into users values(auth.uid(),auth.uid(),'customer');
 insert into accounts(id,status,uzi_erp_category_key) values(auth.uid(),'active','A');
 insert into accounts(id,parent_id,status,uzi_erp_customer_id) values(gen_random_uuid(),auth.uid(),'active',auth.uid());
 insert into account_directory_cache values('erp',now(),jsonb_build_array(jsonb_build_object('id',auth.uid(),'category','A','ledger_customer_id',1,'is_active',true)));
 insert into products(id,model,category) values(auth.uid(),'A1','A'),(gen_random_uuid(),'Hidden','B');
 insert into account_products values(auth.uid(),auth.uid(),true);
 insert into ledger_stock_access values('A',auth.uid(),1);
 insert into stock_colors values(auth.uid(),'D1',1,12,40),(auth.uid(),'D2',2,7,30);
 `)
    await db.exec(await readFile('supabase/migrations/20261216230000_catalog_read_path.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261217061000_catalog_startup.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261217061001_catalog_freshness.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261217061002_login_identity.sql', 'utf8'))
    await db.exec('set role anon')
    await expect(db.query('select catalog_login_identity()')).rejects.toThrow()
    expect((await db.query('select catalog_refresh_due() due,catalog_refresh_due(0) force_live')).rows).toEqual([
      { due: false, force_live: true },
    ])
    await db.exec('reset role')
    await db.exec('grant usage on schema auth to authenticated; grant select on users to authenticated')
    await db.exec('grant select on v_products_with_colors to authenticated;set role authenticated')
    const { rows } = await db.query<any>('select catalog_summary() summary,catalog_login_account() profile')
    const boot = (await db.query<any>('select catalog_startup() hit,catalog_startup(true) miss')).rows[0]
    expect((await db.query<any>('select catalog_login_identity() identity')).rows[0].identity.own.id).toBe(
      boot.hit.profile.account_id,
    )
    expect(boot.hit.rows).toEqual([[boot.hit.profile.id, 'A1', 'A', null, null, null, null, null, 10, 0, ['D1']]])
    expect(boot.miss.account).toBeNull()
    expect(boot.miss.rows).toBeNull()
    await db.exec('reset role;alter table accounts add column account_name text')
    await db.exec(await readFile('supabase/migrations/20261217061003_live_catalog_bundle.sql', 'utf8'))
    await db.exec('set role authenticated')
    await db.exec('reset role')
    await db.exec(await readFile('supabase/migrations/20261217064000_login_metrics.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261224000001_login_stages.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261217070000_catalog_preview.sql', 'utf8'))
    await db.exec('set role anon')
    await expect(db.query('select catalog_startup_preview(false)')).rejects.toThrow()
    await db.exec('reset role')
    const record = (source: string) =>
      db.exec(
        `select record_catalog_sample('{"mobile":true,"cached":false,"auth":100,"profile":201,"total":302,"outcome":"paint","source":"${source}"}')`,
      )
    await db.exec('set role authenticated')
    const stages = {
      hidden_ms: 100,
      foreground_ms: 202,
      route_ms: 12,
      chunk_load_ms: 33,
      catalog_ready_ms: 301,
      render_ms: 1,
      long_task_ms: 52,
      network_retry_count: 1,
      visibility_changes: 2,
    }
    await db.query('select record_catalog_sample($1)', [
      JSON.stringify({
        mobile: true,
        cached: false,
        auth: 100,
        profile: 100,
        total: 302,
        outcome: 'paint',
        source: 'browser',
        ...stages,
      }),
    ])

    await record('automation')
    await expect(db.query('select * from catalog_login_samples')).rejects.toThrow()
    await db.exec('reset role;insert into catalog_test_users values(auth.uid());set role authenticated')
    await record('weak_network')
    await record('browser')
    await db.exec('reset role')
    expect((await db.query("select * from catalog_login_samples where cohort='browser'")).rows[0]).toMatchObject(stages)
    expect(
      (await db.query("select hidden_ms,render_ms from catalog_login_samples where cohort='automation'")).rows[0],
    ).toEqual({ hidden_ms: null, render_ms: null })
    expect((await db.query('select cohort from catalog_login_samples order by cohort')).rows).toEqual(
      ['automation', 'browser', 'test_account', 'weak_network'].map((cohort) => ({ cohort })),
    )
    await db.exec('set role authenticated')
    const live = (await db.query<any>('select catalog_startup(true) boot,catalog_login_identity() ident')).rows[0]
    for (const force of [true, false]) {
      const preview = (await db.query<any>('select catalog_startup_preview($1) boot', [force])).rows[0].boot
      expect(preview.categories).toEqual([{ cat: 'A', models: 1, boxes: 10, colors: 1, cover: null }])
      expect(preview.account).toEqual(force ? null : boot.hit.account)
      expect(preview.rows).toBeUndefined()
    }
    expect(live.boot.rows).toEqual(boot.hit.rows)
    expect(live.boot.account).toBeNull()
    expect(live.ident.family).toHaveLength(2)
    await db.exec(
      'select record_catalog_latency(true,true,100,250,451);select record_catalog_latency(true,true,100,250,451)',
    )
    await expect(db.query('select * from catalog_latency')).rejects.toThrow()
    expect(rows[0].profile.status).toBe('active')
    expect(rows[0].summary.models).toEqual([
      expect.objectContaining({ model: 'A1', color_codes: ['D1'], total_boxes_level1: 10, total_boxes_level2: 0 }),
    ])
    expect(rows[0].summary.models[0]).not.toHaveProperty('colors')
    expect((await db.query('select colors from v_products_with_colors')).rows).toEqual([
      { colors: [{ color_code: 'D1', stock_level: 1, boxes: 10, boxes_per_pallet: 40 }] },
    ])
    await db.exec(
      "reset role;update account_directory_cache set observed_at=now()-interval '11 minutes';set role authenticated",
    )
    expect((await db.query<any>('select catalog_startup() boot')).rows[0].boot.account).toBeNull()
    await db.exec('reset role')
    expect((await db.query('select upper_ms,samples::int from catalog_latency where stage=3')).rows).toEqual([
      { upper_ms: 500, samples: 2 },
    ])
    await db.exec('set role authenticated')
    expect((await db.query('select catalog_refresh_due(3600) due')).rows).toEqual([{ due: true }])
    expect((await db.query('select catalog_login_account() a')).rows).toEqual([{ a: null }])
    await db.exec("reset role;update accounts set status='inactive';set role authenticated")
    expect((await db.query('select catalog_login_identity() a')).rows).toEqual([{ a: null }])
    expect((await db.query('select * from v_products_with_colors')).rows).toHaveLength(0)
  } finally {
    await db.close()
  }
}, 30000)
