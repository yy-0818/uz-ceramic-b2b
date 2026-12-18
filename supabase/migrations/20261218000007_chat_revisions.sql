create table public.im_revisions (
  revision bigint generated always as identity primary key,
  message uuid not null references public.im_messages(id) on delete cascade,
  body text not null,
  edited_at timestamptz not null default clock_timestamp()
);
create index im_revisions_message on public.im_revisions(message,revision);
alter table public.im_revisions enable row level security;
revoke all on public.im_revisions from public, anon, authenticated;

create or replace function public.im_change(target text,msg uuid,action text,value_ text)
returns void language plpgsql security definer set search_path='' as $$
declare prior public.im_messages%rowtype;
begin
 if not exists(select from public.im_directory(target) where category<>'archive') or
 not exists(select from public.im_messages where room=target and id=msg and not removed) then raise insufficient_privilege; end if;
 if action='react' and value_ in ('👍','❤️','😂','🎉','🙏') then
 insert into public.im_reactions values(msg,auth.uid(),value_) on conflict(message,actor) do update set emoji=excluded.emoji;
 elsif action='clear' then delete from public.im_reactions where message=msg and actor=auth.uid();
 elsif action in ('remove','edit') then
 select * into prior from public.im_messages
 where id=msg and room=target and sender=auth.uid() and not removed for update;
 if not found then raise insufficient_privilege; end if;
 if action='remove' then
   update public.im_messages set removed=true,body='' where id=msg;
 else
   if clock_timestamp() >= prior.created_at + interval '30 minutes' then raise exception 'EDIT_EXPIRED'; end if;
   if prior.body !~ '[^[:space:]]' or value_ is null or value_ !~ '[^[:space:]]' or length(value_)>8000
   then raise exception 'Invalid text'; end if;
   if prior.body=value_ then return; end if;
   insert into public.im_revisions(message,body) values(msg,prior.body);
   update public.im_messages set body=value_ where id=msg;
 end if;
 else raise exception 'Invalid action'; end if;
 insert into public.im_events(room,edits) values(target,1) on conflict(room)
 do update set revision=public.im_events.revision+1,edits=public.im_events.edits+1;
end $$;

-- Delegate room access, pagination and redaction to the existing endpoint.
create function public.im_page_versions(target text,older bigint default null,newer bigint default null,needle text default '')
returns setof jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(p) || jsonb_build_object('history',coalesce((
   select jsonb_agg(jsonb_build_object('body',r.body,'edited_at',r.edited_at) order by r.revision)
   from public.im_revisions r where r.message=p.id and not p.removed
 ),'[]'::jsonb))
 from public.im_page(target,older,newer,needle) with ordinality p order by p.ordinality
$$;
revoke all on function public.im_page_versions(text,bigint,bigint,text) from public,anon;
grant execute on function public.im_page_versions(text,bigint,bigint,text) to authenticated;
