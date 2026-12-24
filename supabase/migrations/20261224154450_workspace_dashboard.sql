-- Keep own_layout RLS and legacy clients that upsert only pins.
alter table public.workspace_layouts
 add column mobile_layout jsonb,
 add column desktop_layout jsonb,
 add column layout_version integer not null default 1,
 add column saved_at timestamptz not null default now(),
 add constraint workspace_layout_size check (
   length(coalesce(mobile_layout::text,''))<=8192 and length(coalesce(desktop_layout::text,''))<=8192);

create function public.workspace_stamp() returns trigger language plpgsql set search_path='' as $$
begin
 new.saved_at:=now();
 new.layout_version:=case when tg_op='INSERT' then 1 else old.layout_version+1 end;
 return new;
end $$;
create trigger workspace_stamp before insert or update on public.workspace_layouts
 for each row execute function public.workspace_stamp();

create function public.save_workspace(p_version integer,p_mobile boolean,p_layout jsonb,p_pins text[])
returns integer language plpgsql security invoker set search_path='' as $$
declare v integer;
begin
 if p_version=0 then
   insert into public.workspace_layouts(user_id,pins,mobile_layout,desktop_layout)
   values(auth.uid(),p_pins,case when p_mobile then p_layout end,case when not p_mobile then p_layout end)
   on conflict do nothing returning layout_version into v;
 else
   update public.workspace_layouts set pins=p_pins,
    mobile_layout=case when p_mobile then p_layout else mobile_layout end,
    desktop_layout=case when not p_mobile then p_layout else desktop_layout end
   where user_id=auth.uid() and layout_version=p_version returning layout_version into v;
 end if;
 return coalesce(v,0);
end $$;

-- Run as caller: customers use the same RLS / child projection as the orders page.
-- Return only queue fields, never prices, notes or ledger internals.
create function public.workspace_queue(p_kind text default '',p_query text default '',p_hours integer default 0,
 p_page integer default 0,p_limit integer default 10,p_newest boolean default false,p_party text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
with me as materialized (
 select u.role,u.account_id,u.role='admin' staff,
   u.role='customer' and a.parent_id is not null child,
   u.role='customer' and a.id is not null and a.parent_id is null can_review,
   u.role='admin' and (u.is_super_admin or u.staff_permissions is null or 'warehouse'=any(u.staff_permissions)) ship
 from public.users u left join public.accounts a on a.id=u.account_id
 where u.id=auth.uid() and not u.staff_disabled and u.role in ('admin','customer','fin_customer')
 and (u.role<>'admin' or u.is_super_admin or u.staff_permissions is null or 'orders'=any(u.staff_permissions))
), source as (
 select o.id,o.order_no,o.created_at,o.status::text status,o.parent_review::text review,o.shipped_at,o.ledger_progress l,
 case when m.staff then coalesce(o.customer_snapshot#>>'{account,account_name}',a.account_name)
 else coalesce(o.customer_snapshot#>>'{sub_account,account_name}',b.account_name) end customer,
 m.staff,m.ship,m.can_review and o.account_id=m.account_id can_review
 from me m join public.orders o on not m.child and (m.staff or o.account_id=m.account_id)
 left join public.accounts a on a.id=o.account_id left join public.accounts b on b.id=o.sub_account_id
 union all
 select o.id,o.order_no,o.created_at,o.status::text,o.parent_review::text,o.shipped_at,o.ledger_progress,
 o.sub_account->>'account_name',false,false,false
 from me m join public.child_orders o on m.child and o.sub_account_id=m.account_id
), flags as (
 select *,coalesce(l->>'review',review,'') approval,
 coalesce(l->>'status',status) state,
 (nullif(trim(l->>'doc'),'') is not null or l->>'invoice'='signed' or (l is null and status='accounted')) issued
 from source where nullif(l->>'cancelled_by','') is null
), classified as (
 select id,order_no,created_at,customer,
 case when approval='pending' then case when can_review then 'review' when not staff then 'waiting' end
      when issued then case when ship then 'ship' when not staff then 'dispatch' end
      when staff then 'follow' else 'processing' end kind
 from flags where status not in ('cancelled','shipped') and approval not in ('cancelled','rejected') and state not in ('cancelled','shipped')
 and shipped_at is null and nullif(l->>'shipped_at','') is null
), active as materialized (
 select *,floor(extract(epoch from (now()-created_at))/3600) age_hours from classified where kind is not null
), filtered as (
 select * from active where (p_kind='' or kind=p_kind or (p_kind='progress' and kind in ('dispatch','waiting','processing')))
 and (p_party is null or customer=p_party)
 and (p_hours=0 or age_hours>=p_hours)
 and (p_query='' or strpos(lower(concat_ws(' ',order_no,customer)),lower(left(p_query,100)))>0)
), page as (
 select * from filtered
 order by case when p_newest then created_at end desc,created_at,order_no,id
 limit greatest(1,least(20,p_limit)) offset greatest(0,p_page)::bigint*greatest(1,least(20,p_limit))
)
select jsonb_build_object('counts',(select coalesce(jsonb_object_agg(kind,n),'{}') from
 (select kind,count(*) n from active group by kind) g),
 'parties',case when p_limit>=10 then (select jsonb_agg(distinct customer order by customer) from active where customer is not null) end,
 'total',(select count(*) from filtered),'rows',(select coalesce(jsonb_agg(to_jsonb(p)),'[]') from page p),
 'at',now())
$$;
revoke all on function public.workspace_queue(text,text,integer,integer,integer,boolean,text),
 public.save_workspace(integer,boolean,jsonb,text[]) from public,anon;
grant execute on function public.workspace_queue(text,text,integer,integer,integer,boolean,text),
 public.save_workspace(integer,boolean,jsonb,text[]) to authenticated;
