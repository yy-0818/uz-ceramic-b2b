-- Compute the same grade masks as stock_access_mask for the caller in one scan.
-- A Ledger rule takes precedence over a broader direct or group assignment.
create function public.catalog_visible_grades()
returns table(product_id uuid, grade smallint)
language sql stable security definer set search_path = '' as $$
  with own as materialized (
    select a.id, a.uzi_erp_category_key
    from public.accounts a
    where a.id = (select public.catalog_customer_account())
      and a.parent_id is null and a.status = 'active' and not a.uzi_erp_archived
  ), masks as materialized (
    select p.id, coalesce(s.levels, case when ap.product_id is not null or m.customer_group is not null then 3 else 0 end) levels
    from own a cross join public.products p
    left join public.ledger_stock_access s on s.category = a.uzi_erp_category_key and s.product_id = p.id
    left join public.account_products ap on ap.account_id = a.id and ap.product_id = p.id and ap.is_visible
    left join public.customer_group_mappings m on m.account_id = a.id and m.customer_group = p.stock_group and m.is_active
  )
  select id, g::smallint from masks cross join (values (1),(2)) grades(g) where (levels & g) > 0
$$;
revoke all on function public.catalog_visible_grades() from public, anon;
grant execute on function public.catalog_visible_grades() to authenticated;

alter policy products_read on public.products using (
  (select public.is_admin()) or (select public.is_catalog_guest())
  or id in (select product_id from public.catalog_visible_grades())
);
alter policy stock_colors_read on public.stock_colors using (
  (select public.is_admin()) or (select public.is_catalog_guest())
  or (product_id, stock_level) in (select product_id, grade from public.catalog_visible_grades())
);
-- ALL policies also run for SELECT. Evaluate the constant predicate once.
alter policy products_admin_write on public.products using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy stock_colors_admin_write on public.stock_colors using ((select public.is_admin())) with check ((select public.is_admin()));

create view public.catalog_available_colors with (security_invoker=true) as
select sc.product_id, sc.stock_level, sc.color_code, sc.boxes_per_pallet,
       greatest(sc.boxes - coalesce(h.held,0)::integer,0) boxes
from public.stock_colors sc left join public.b2b_held_stock() h using(product_id,stock_level,color_code);
revoke all on public.catalog_available_colors from public,anon;
grant select on public.catalog_available_colors to authenticated,service_role;

create or replace view public.v_products_with_colors with (security_invoker=true) as
select p.id as product_id,p.model,p.category,p.conversion_rate,p.remark,p.image_url,p.display_order,
  coalesce(sum(sc.boxes) filter(where sc.stock_level=1),0) total_boxes_level1,
  coalesce(sum(sc.boxes) filter(where sc.stock_level=2),0) total_boxes_level2,
  json_agg(json_build_object('color_code',sc.color_code,'stock_level',sc.stock_level,
      'boxes',sc.boxes,'boxes_per_pallet',sc.boxes_per_pallet)
      order by sc.color_code,sc.stock_level) filter(where sc.boxes>0) colors,
  p.conversion_rate_level2,p.image_urls
from public.products p left join public.catalog_available_colors sc on sc.product_id=p.id
group by p.id;

-- A single scalar response avoids PostgREST page caps. Send codes for search,
-- not per-color stock, pallet sizes or full image galleries.
create function public.catalog_summary() returns json
language sql stable security invoker set search_path='' as $$
  select json_build_object('models',coalesce(json_agg(row_to_json(t) order by t.product_id),'[]'::json))
  from (
    select p.id product_id,p.model,p.category,p.remark,p.image_url,p.conversion_rate,p.conversion_rate_level2,p.display_order,
      coalesce(sum(c.boxes) filter(where c.stock_level=1),0) total_boxes_level1,
      coalesce(sum(c.boxes) filter(where c.stock_level=2),0) total_boxes_level2,
      array_agg(c.color_code order by c.color_code,c.stock_level) filter(where c.boxes>0) color_codes
    from public.products p left join public.catalog_available_colors c on c.product_id=p.id
    group by p.id
  ) t
$$;
revoke all on function public.catalog_summary() from public,anon;
grant execute on function public.catalog_summary() to authenticated;

-- Same ten-minute Ledger snapshot and category binding as uzi-erp-customers.
-- Return only the caller's navigation fields. Null requires full server validation.
create function public.catalog_login_account() returns json
language sql stable security definer set search_path='' as $$
  with own as (
    select a.id,a.parent_id,a.is_main,a.can_view_balance,a.can_view_prices,
           root.id root_id,root.uzi_erp_category_key category
    from public.users u join public.accounts a on u.account_id=a.id
    join public.accounts root on root.id=coalesce(a.parent_id,a.id)
    where u.id=auth.uid() and u.role in ('customer','fin_customer') and not u.staff_disabled
      and a.status='active' and not a.uzi_erp_archived and a.legacy_retired_at is null
      and root.parent_id is null and root.status='active' and not root.uzi_erp_archived and root.legacy_retired_at is null
  ), snapshot as (
    select payload::jsonb rows from public.account_directory_cache
    where source='erp' and observed_at between now()-interval '10 minutes' and now()
  )
  select json_build_object(
    'id',o.id,'parent_id',o.parent_id,'status','active','is_main',o.is_main,
    'account_name',case when o.parent_id is null then o.category else c.customer_name end,
    'company_name',case when o.parent_id is null then o.category else c.customer_name end,
    'account_type',case when o.parent_id is null then '1_public' else (array['1_public','2_cash','3_export'])[c.account_level] end,
    'can_view_prices',o.parent_id is null or o.can_view_prices,
    'can_view_balance',o.parent_id is null or o.can_view_balance)
  from own o join public.accounts a on a.parent_id=o.root_id and (o.parent_id is null or o.id=a.id)
  cross join snapshot s
  join lateral jsonb_to_recordset(s.rows) c(id uuid,category text,customer_name text,account_level int,is_active boolean,ledger_customer_id bigint)
    on true
  where a.legacy_retired_at is null and not a.uzi_erp_archived and a.uzi_erp_customer_id=c.id
    and c.category=o.category and c.is_active and c.ledger_customer_id is not null
    and not exists (select 1 from jsonb_array_elements(s.rows) r where jsonb_typeof(r->'ledger_customer_id') is distinct from 'number')
  limit 1
$$;
revoke all on function public.catalog_login_account() from public,anon;
grant execute on function public.catalog_login_account() to authenticated;
notify pgrst,'reload schema';
