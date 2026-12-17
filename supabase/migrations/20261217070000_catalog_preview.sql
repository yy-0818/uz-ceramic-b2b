-- Leave catalog_startup unchanged for older clients. Same caller and grade
-- restrictions as catalog_compact, with one row per in-stock category.
create function public.catalog_startup_preview(p_require_live boolean) returns json
language sql stable security invoker set search_path='' as $$
 with identity_row as materialized (
   select u,case when u.role in ('customer','fin_customer') and not p_require_live
     then public.catalog_login_account() end as account
   from public.users u where u.id=auth.uid()
 )
 select json_build_object('profile',i.u,'account',i.account,
   'categories',case when i.account is not null or public.catalog_login_identity() is not null then (
     select coalesce(json_agg(c),'[]'::json) from (
       select category as cat,count(*) as models,sum(boxes) as boxes,sum(colors) as colors,
              (array_agg(image_url order by id) filter(where nullif(image_url,'') is not null))[1] as cover
       from (
         select p.id,p.category,p.image_url,sum(s.boxes) as boxes,
                count(*) filter(where s.boxes>0) as colors
         from public.products p join public.catalog_available_colors s on s.product_id=p.id
         where s.stock_level in (1,2)
         group by p.id having sum(s.boxes)>0
       ) m group by category
     ) c
   ) end)
 from identity_row i
$$;
revoke all on function public.catalog_startup_preview(boolean) from public,anon;
grant execute on function public.catalog_startup_preview(boolean) to authenticated;
notify pgrst,'reload schema';
