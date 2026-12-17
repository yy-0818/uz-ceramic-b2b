alter table public.test_stock_scopes drop constraint test_stock_scopes_pkey,
  add primary key(user_id,category);

create or replace function public.managed_accounts(p_tests boolean) returns json
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_super_admin() then raise insufficient_privilege; end if;
  return json_build_object(
    'members', (select coalesce(json_agg(row_to_json(m) order by m.created_at desc),'[]') from (
      select u.id,u.full_name,u.phone,u.role,u.is_super_admin,u.created_at,
        coalesce(nullif(a.email,''),a.phone) email,s.category,s.scopes
      from public.users u join auth.users a on a.id=u.id
      left join (
        select user_id,min(category) category,array_agg(category order by category) scopes
        from public.test_stock_scopes group by user_id
      ) s on s.user_id=u.id
      where not u.staff_disabled and case when p_tests then u.role='test_customer'
        else u.role in ('admin','guest','checker','warehouse','finance') end
    ) m),
    'categories', case when p_tests then (select json_agg(distinct category order by category)
      from public.ledger_stock_access where category <> '') end);
end $$;

create function public.set_test_scopes(p_user_id uuid,p_categories text[]) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_super_admin() then raise insufficient_privilege; end if;
  perform 1 from public.users where id=p_user_id and role='test_customer' and not staff_disabled for update;
  if not found then raise invalid_parameter_value; end if;
  if p_categories is null or exists (
    select from unnest(p_categories) as requested(name)
    where name='' or not exists(select from public.ledger_stock_access where category=requested.name)
  ) then raise invalid_parameter_value; end if;
  delete from public.test_stock_scopes where user_id=p_user_id;
  insert into public.test_stock_scopes(user_id,category)
    select distinct p_user_id,name from unnest(p_categories) as requested(name);
end $$;
revoke all on function public.set_test_scopes(uuid,text[]) from public,anon;
grant execute on function public.set_test_scopes(uuid,text[]) to authenticated;

-- Keep the old single-category client working during rollout.
create or replace function public.set_test_scope(p_user_id uuid,p_category text) returns void
language sql security invoker set search_path='' as $$
  select public.set_test_scopes(p_user_id, array_remove(array[p_category],null))
$$;

-- An absent grant means demo mode. A retired category yields an empty catalog.
create or replace function public.test_stock_catalog() returns json
language plpgsql stable security definer set search_path='' as $$

begin
  if not public.is_test_customer() then raise insufficient_privilege; end if;
  perform 1 from public.test_stock_scopes where user_id=auth.uid();
  if not found then return json_build_object('demo',true); end if;
  return (with held as (
    select product_id,stock_level,color_code,sum(boxes) qty from public.order_stock_holds
    where cancelled_at is null and backend_reference is null group by 1,2,3
  ), colors as (
    select c.product_id,c.stock_level,c.color_code,c.boxes_per_pallet,greatest(c.boxes-coalesce(h.qty,0),0) boxes
    from public.stock_colors c
    left join held h using(product_id,stock_level,color_code)
    where exists (
      select from public.test_stock_scopes t join public.ledger_stock_access s using(category)
      where t.user_id=auth.uid() and s.product_id=c.product_id and (s.levels & c.stock_level)>0
    )
  ), models as (
    select p.id product_id,p.model,p.category,p.conversion_rate,p.conversion_rate_level2,p.image_url,p.image_urls,
      p.display_order,null::text remark,
      coalesce(sum(c.boxes) filter(where c.stock_level=1),0) total_boxes_level1,
      coalesce(sum(c.boxes) filter(where c.stock_level=2),0) total_boxes_level2,
      json_agg(json_build_object('stock_level',c.stock_level,'color_code',c.color_code,
        'boxes',c.boxes,'boxes_per_pallet',c.boxes_per_pallet) order by c.color_code,c.stock_level) colors
    from public.products p join colors c on c.product_id=p.id where c.boxes>0 group by p.id
  ) select json_build_object('demo',false,'models',coalesce(json_agg(m order by m.display_order,m.model),'[]')) from models m);
end $$;
notify pgrst,'reload schema';
