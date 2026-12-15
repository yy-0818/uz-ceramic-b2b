-- Only expose the price sheet headings to the blind-price catalog.
create function public.catalog_surface_groups()
returns table(code text, grp text)
language sql stable security definer set search_path = ''
as $$
  select p.code, p.grp
  from public.account_directory_cache c
  cross join lateral jsonb_to_recordset(c.payload -> 'codes') as p(code text, grp text)
  where c.source = 'ledger' and c.payload ->> 'origin' = 'ledger-v2'
    and p.code is not null and p.grp is not null;
$$;
revoke all on function public.catalog_surface_groups() from public, anon;
grant execute on function public.catalog_surface_groups() to authenticated;
