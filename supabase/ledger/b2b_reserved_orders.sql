-- Apply in Ledger before enabling the TilePort sync. No client-supplied reservation IDs.
begin;
create or replace function ledger.b2b_stock_snapshot() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if ledger.perm_any('b2b:stock') is not true or not exists (
   select from ledger.app_users a where a.id=auth.uid() and a.active and a.name='B2B 库存同步'
     and 'b2b:stock'=any(a.perms)
 ) then raise insufficient_privilege using message='缺少 B2B 专用库存同步权限'; end if;
 return ledger.stock_summary() || jsonb_build_object('receipts',
    coalesce((select jsonb_object_agg(id,order_no) from ledger.b2b_orders where order_no is not null),'{}'::jsonb),
    'reservations',coalesce((select jsonb_agg(jsonb_build_object('model',trim(model),'grade',ledger.bin_grade(grade),
     'color',ledger.bin_color(model,grade,color),'customer',customer,'boxes',floor(boxes)))
     from ledger.stock_reservations where closed_at is null and deleted_at is null and boxes>=1),'[]'::jsonb));
end $$;

-- Keep installed quotation, approval and attachment checks. b2b_confirm replans
-- and compares before passing head.resv to sales_order_save in the same transaction.
do $install$
declare s text:=pg_get_functiondef('ledger.b2b_plan(uuid)'::regprocedure);
begin
 if position('for k in select v.bin, floor(ledger.stock_bin_free' in s)=0 or
    position('lines jsonb:=' in s)=0 or position('''head'',jsonb_build_object(' in s)=0 or
    position('reserve_need' in s)>0 then raise exception 'Check installed b2b_plan'; end if;
 s:=replace(s,'lines jsonb:=','reserve_need int; allocations jsonb:=''[]''; reserve_used jsonb:=''{}''; lines jsonb:=');
 s:=replace(s,'''head'',jsonb_build_object(','''head'',jsonb_build_object(''resv'',allocations,');
 s:=replace(s,'for k in select v.bin, floor(ledger.stock_bin_free',$part$
   reserve_need:=least(need,coalesce((l->>'reserved')::int,0));
   if reserve_need>0 then
     if nullif(l->>'owner','') is null or (l->>'owner') is distinct from
       upper(regexp_replace(coalesce(nullif(trim(c.recon_category),''),c.category),'[[:space:]]','','g'))
       then raise exception '预留所属客户已变化'; end if;
     for k in select r.id,r.bin,floor(r.boxes) qty from ledger.stock_reservations r
       where r.deleted_at is null and r.closed_at is null and trim(r.model)=m
       and upper(regexp_replace(r.customer,'[[:space:]]','','g'))=l->>'owner'
       and ledger.bin_grade(r.grade)=g and ledger.bin_color(r.model,r.grade,r.color)=shade
       order by r.doc_date,r.id loop
       take_n:=least(reserve_need,k.qty-coalesce((reserve_used->>k.id::text)::int,0));
       continue when take_n<=0;

       reserve_used:=jsonb_set(reserve_used,array[k.id::text],to_jsonb(coalesce((reserve_used->>k.id::text)::int,0)+take_n));
       -- stock_resv_take closes a row on first use, so combine repeated SKU lines.
       select jsonb_agg(jsonb_build_object('id',id::bigint,'boxes',qty::int) order by id::bigint)
        into allocations from jsonb_each_text(reserve_used) a(id,qty);
       reserve_need:=reserve_need-take_n;
       -- A legacy unassigned reservation is not deducted by stock_bin_free.
       -- Allocate its boxes in the free-bin loop below, preserving the take.
       if nullif(trim(k.bin),'') is null then
         exit when reserve_need=0;
         continue;
       end if;
       lines:=lines||jsonb_build_array(jsonb_build_object('model',m,'grade',g,'color',shade,'bin',k.bin,
        'item_id',l->>'id','remaining',need,'spec',spec,'series',code,'boxes',take_n,'sqm',area*take_n,'price',price,
        'usd',round(price*area*need,2)-round(price*area*(need-take_n),2),'line_note','平台明细 '||(l->>'id')));
       need:=need-take_n;
       exit when reserve_need=0;
     end loop;
     if reserve_need>0 then raise exception '预留已变化，缺 % 箱',reserve_need;end if;
   end if;
   continue when need=0;
   for k in select v.bin, floor(ledger.stock_bin_free$part$);
 execute s;
 s:=pg_get_functiondef('ledger.b2b_exchange(uuid,jsonb)'::regprocedure);
 if position($old$x||jsonb_build_object('boxes',$old$ in s)=0 then raise exception 'Check b2b_exchange';end if;
 execute replace(s,$old$x||jsonb_build_object('boxes',$old$,
 $new$x||jsonb_build_object('reserved',least(coalesce((x->>'reserved')::int,0),(p_change->'boxes'->>(x->>'id'))::int),'boxes',$new$);
 -- Keep all existing quantity, amount, sender and order checks. Normalize only NULL and empty.
 s:=pg_get_functiondef('ledger.b2b_price_receipt(uuid,text)'::regprocedure);
 if position($old$color is not distinct from ledger.bin_color(trim(i->>'model'),(i->>'level')||'级',nullif(i->>'color','无色号'))$old$ in s)=0
 then raise exception 'Check installed b2b_price_receipt';end if;
 execute replace(s,
 $old$color is not distinct from ledger.bin_color(trim(i->>'model'),(i->>'level')||'级',nullif(i->>'color','无色号'))$old$,
 $new$coalesce(color,'')=coalesce(ledger.bin_color(trim(i->>'model'),(i->>'level')||'级',nullif(i->>'color','无色号')),'')$new$);
end $install$;
commit;
