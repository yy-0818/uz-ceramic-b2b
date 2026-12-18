-- Absence of a row keeps delivery enabled for existing users.
create table public.notification_mutes (
  user_id uuid references public.users(id) on delete cascade,
  category text check (category in ('chat_message','stock_receipt','order_status','staff_assigned','staff_transferred','system')),
  primary key(user_id,category)
);
alter table public.notification_mutes enable row level security;
revoke all on public.notification_mutes from public,anon,authenticated;

create function public.push_category(kind text) returns text
language sql immutable set search_path='' as $$
 select case when kind='chat' then 'chat_message'
   when kind in ('review','staff_review','approved','rejected') then 'order_status'
   else kind end
$$;
revoke all on function public.push_category(text) from public,anon,authenticated;

create function public.notification_preferences(category_ text default null, enabled_ boolean default null)
returns text[] language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null then raise insufficient_privilege; end if;
 if (category_ is null) <> (enabled_ is null) then raise exception 'Incomplete preference'; end if;
 if enabled_ then
   delete from public.notification_mutes where user_id=actor and category=category_;
 elsif enabled_ is false then
   insert into public.notification_mutes values(actor,category_) on conflict do nothing;
   -- Cancel outstanding retries on all of this account's devices.
   delete from public.push_jobs j using public.push_devices d
   where d.user_id=actor and j.device=d.id and public.push_category(j.kind)=category_;
 end if;
 return array(select category from public.notification_mutes where user_id=actor order by category);
end $$;
revoke all on function public.notification_preferences(text,boolean) from public,anon;
grant execute on function public.notification_preferences(text,boolean) to authenticated;

-- Keep the notification record and realtime cache invalidation, without a new badge.
create function public.apply_notification_mute() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='notifications' then
   if exists(select from public.notification_mutes where user_id=new.user_id and category=new.kind) then
     new.read_at:=coalesce(new.read_at,clock_timestamp());
   end if;
 elsif exists(select from public.push_devices d join public.notification_mutes m on m.user_id=d.user_id
              where d.id=new.device and m.category=public.push_category(new.kind)) then
   return null;
 end if;
 return new;
end $$;
revoke all on function public.apply_notification_mute() from public,anon,authenticated;
create trigger notification_mute before insert on public.notifications for each row execute function public.apply_notification_mute();
create trigger push_mute before insert on public.push_jobs for each row execute function public.apply_notification_mute();
