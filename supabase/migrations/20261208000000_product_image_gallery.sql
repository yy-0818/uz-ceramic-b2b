-- Gallery URLs point to immutable display assets; image_url remains the primary image.
alter table public.products
  add column if not exists image_urls text[] not null default '{}';

-- Append the column so existing view consumers retain their column order and RLS.
create or replace view public.v_products_with_colors with (security_invoker = true) as
select
  p.id as product_id,
  p.model,
  p.category,
  p.conversion_rate,
  p.remark,
  p.image_url,
  p.display_order,
  coalesce(sum(sc.boxes) filter (where sc.stock_level = 1), 0) as total_boxes_level1,
  coalesce(sum(sc.boxes) filter (where sc.stock_level = 2), 0) as total_boxes_level2,
  (
    select json_agg(json_build_object(
      'color_code', sc2.color_code,
      'stock_level', sc2.stock_level,
      'boxes', sc2.boxes
    ) order by sc2.color_code, sc2.stock_level)
    from public.stock_colors sc2
    where sc2.product_id = p.id and sc2.boxes > 0
  ) as colors,
  p.conversion_rate_level2,
  p.image_urls
from public.products p
left join public.stock_colors sc on sc.product_id = p.id
group by p.id;

notify pgrst, 'reload schema';
