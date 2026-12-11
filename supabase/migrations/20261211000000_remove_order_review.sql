-- Orders now go directly from submission to accounting. Keep legacy audit
-- columns/status values for historical records, without generating new ones.
create or replace function public.fn_order_status_guard()
returns trigger language plpgsql as $$
begin
  if old.status = new.status then
    return new;
  end if;

  if old.status in ('pending', 'audited') and new.status in ('accounted', 'cancelled') then
    if new.status = 'accounted' then
      new.accounted_at = now();
    end if;
    return new;
  elsif old.status = 'accounted' and new.status = 'shipped' then
    new.shipped_at = now();
    return new;
  end if;

  raise exception '非法状态转移: % -> %', old.status, new.status;
end $$;

-- Retain missing-price protection on accounting and shipping.
create or replace function public.guard_priced_order()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency is distinct from old.currency then
    raise exception '订单币种不可修改';
  end if;
  if new.status in ('accounted', 'shipped') and old.status is distinct from new.status and exists (
    select 1 from public.order_items where order_id = new.id and (unit_price is null or unit_price <= 0)
  ) then
    raise exception '订单还有待报价商品';
  end if;
  return new;
end;
$$;
