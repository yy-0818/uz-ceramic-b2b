alter policy customer_visible_tile_tags on public.tp_tile_visual using (
 (select public.tp_customer_ai_self()) and product_id in (select g.product_id from public.catalog_visible_grades() g)
);

-- Preserve caller RLS, grade restrictions, and stock holds from the storefront.
create or replace function public.tp_customer_ai_catalog() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.tp_customer_ai_self() then raise insufficient_privilege;end if;
 return (select jsonb_build_object('demo',false,'models',coalesce(jsonb_agg(jsonb_build_object(
 'product_id',p.product_id,'model',p.model,'category',p.category,'conversion_rate',p.conversion_rate,
 'conversion_rate_level2',p.conversion_rate_level2,'image_url',coalesce(p.image_url,p.image_urls[1]),
 'visual',v.tags||v.overrides,'colors',lots.colors) order by p.model),'[]'))
 from public.v_products_with_colors p
 cross join lateral (select jsonb_agg(jsonb_build_object('stock_level',c.stock_level,'color_code',c.color_code,'boxes',c.boxes)) colors
 from json_to_recordset(p.colors) c(stock_level int,color_code text,boxes int)
 where c.boxes>0 and (p.product_id,c.stock_level) in (select g.product_id,g.grade from public.catalog_visible_grades() g)) lots
 left join public.tp_tile_visual v on v.product_id=p.product_id and v.photo is not distinct from p.image_url and v.gallery is not distinct from p.image_urls
 where lots.colors is not null);
end $$;
revoke all on function public.tp_customer_ai_catalog() from public,anon;
grant execute on function public.tp_customer_ai_catalog() to authenticated;
