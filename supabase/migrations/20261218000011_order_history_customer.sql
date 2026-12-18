create or replace function public.order_edit_history(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if public.ledger_order_status(p_id,false) is null then return '[]';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('at',c.created_at,'actor',coalesce(nullif(trim(actor.account_name),''),case when u.full_name not like '%@%' then u.full_name end),
  'customer',jsonb_build_object('name',customer.account_name,'inn',customer.inn,'company',o.customer_snapshot#>>'{sub_account,company_name}'),
  'revision',request->'revision','action',request->'action','outcome',outcome,
  'note',request->>'remark','oldNote',prior->>'remark',
  'before',(select jsonb_agg(x-'quote'-'price') from jsonb_array_elements(prior->'items') x),
  'after',(select jsonb_agg(x-'quote'-'price') from jsonb_array_elements(request->'items') x),
  'boxes',request->'boxes') order by c.created_at desc),'[]')
 from public.order_changes c
 join public.orders o on o.id=c.order_id
 left join public.accounts customer on customer.id=coalesce(o.sub_account_id,o.account_id)
 left join public.users u on u.id=c.actor
 left join public.accounts actor on actor.id=u.account_id and actor.id in (o.account_id,o.sub_account_id)
 where c.order_id=p_id);
end $$;
revoke all on function public.order_edit_history(uuid) from public,anon;
grant execute on function public.order_edit_history(uuid) to authenticated;
