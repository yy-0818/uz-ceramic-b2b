-- Mirror the accepted hold in the local copy of each Ledger item.
-- A quantity increase must not allocate additional reservations.
do $patch$
declare
  body text := pg_get_functiondef('public.apply_order_tracking_v1(uuid,uuid,jsonb)'::regprocedure);
  anchor text := $old$x||jsonb_build_object('boxes',(r->'boxes'->>(x->>'id'))::int)$old$;
begin
  if cardinality(string_to_array(body,anchor)) <> 2 then
    raise exception 'Unexpected order tracking quantity edit definition';
  end if;
  execute replace(body,anchor,$new$x||jsonb_build_object(
    'boxes',(r->'boxes'->>(x->>'id'))::int,
    'reserved',(select h.reserved_boxes from public.order_stock_holds h
                where h.order_id=p_id and h.item_id=(x->>'id')::uuid)
  )$new$);
end $patch$;
