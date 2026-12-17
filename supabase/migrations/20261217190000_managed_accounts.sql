create table public.test_stock_scopes (
  user_id uuid primary key references public.users(id) on delete cascade,
  category text not null
);
alter table public.test_stock_scopes enable row level security;
revoke all on public.test_stock_scopes from public, anon, authenticated;

create function public.managed_accounts(p_tests boolean) returns json
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_super_admin() then raise insufficient_privilege; end if;
  return json_build_object(
    'members', (select coalesce(json_agg(row_to_json(m) order by m.created_at desc),'[]') from (
      select u.id,u.full_name,u.phone,u.role,u.is_super_admin,u.created_at,
        coalesce(nullif(a.email,''),a.phone) email,s.category
      from public.users u join auth.users a on a.id=u.id
      left join public.test_stock_scopes s on s.user_id=u.id
      where not u.staff_disabled and case when p_tests then u.role='test_customer'
        else u.role in ('admin','guest','checker','warehouse','finance') end
    ) m),
    'categories', case when p_tests then (select json_agg(distinct category order by category)
      from public.ledger_stock_access where category <> '') end);
end $$;

create function public.set_test_scope(p_user_id uuid,p_category text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_super_admin() then raise insufficient_privilege; end if;
  perform 1 from public.users where id=p_user_id and role='test_customer' and not staff_disabled for update;
  if not found then raise invalid_parameter_value; end if;
  if p_category is null then
    delete from public.test_stock_scopes where user_id=p_user_id;
  elsif p_category<>'' and exists(select from public.ledger_stock_access where category=p_category) then
    insert into public.test_stock_scopes values(p_user_id,p_category)
    on conflict(user_id) do update set category=excluded.category;
  else raise invalid_parameter_value;
  end if;
end $$;

create function public.remove_managed_account(p_user_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_super_admin() then raise insufficient_privilege; end if;
  update public.users set staff_disabled=true where id=p_user_id and id<>auth.uid()
    and not staff_disabled and not is_super_admin
    and role in ('admin','guest','checker','warehouse','finance','test_customer');
  if not found then raise invalid_parameter_value; end if;
  update auth.users set banned_until='infinity' where id=p_user_id;
  delete from auth.sessions where user_id=p_user_id;
  delete from public.test_stock_scopes where user_id=p_user_id;
end $$;

-- An absent grant means demo mode. A retired category yields an empty catalog.
create function public.test_stock_catalog() returns json
language plpgsql stable security definer set search_path='' as $$
declare scope_name text;
begin
  if not public.is_test_customer() then raise insufficient_privilege; end if;
  select category into scope_name from public.test_stock_scopes where user_id=auth.uid();
  if not found then return json_build_object('demo',true); end if;
  return (with held as (
    select product_id,stock_level,color_code,sum(boxes) qty from public.order_stock_holds
    where cancelled_at is null and backend_reference is null group by 1,2,3
  ), colors as (
    select c.product_id,c.stock_level,c.color_code,c.boxes_per_pallet,greatest(c.boxes-coalesce(h.qty,0),0) boxes
    from public.stock_colors c join public.ledger_stock_access s using(product_id)
    left join held h using(product_id,stock_level,color_code)
    where s.category=scope_name and (s.levels & c.stock_level)>0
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
revoke all on function public.managed_accounts(boolean), public.set_test_scope(uuid,text),
  public.remove_managed_account(uuid), public.test_stock_catalog() from public,anon;
grant execute on function public.managed_accounts(boolean), public.set_test_scope(uuid,text),
  public.remove_managed_account(uuid), public.test_stock_catalog() to authenticated;
notify pgrst,'reload schema';
