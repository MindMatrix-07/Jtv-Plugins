alter table public.jtv_users add column public_id text unique, add column jio_phone text unique,
 add column auth_user_id uuid unique references auth.users(id) on delete set null;
alter table public.jtv_users add constraint jtv_public_id_format check(public_id is null or public_id ~ '^JTV-[A-F0-9]{12}$');
alter table public.jtv_channels add column owner_user_id uuid references public.jtv_users(id) on delete cascade;
create index jtv_channels_owner_idx on public.jtv_channels(owner_user_id);
create table public.jtv_enrollments (
 phone text primary key, challenge_id uuid not null unique default gen_random_uuid(),
 sent_at timestamptz not null default now(), expires_at timestamptz not null default(now()+interval '10 minutes'),
 attempts integer not null default 0, consumed boolean not null default false,
 hourly_start timestamptz not null default now(), hourly_sends integer not null default 1
);
alter table public.jtv_enrollments enable row level security;
revoke all on public.jtv_enrollments from anon,authenticated;
grant all on public.jtv_enrollments to service_role;
create function public.jtv_begin_enrollment(p_phone text) returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare result uuid;
begin
 if p_phone !~ '^\+91[6-9][0-9]{9}$' then raise exception 'Invalid number'; end if;
 -- Global cap also limits automated SMS abuse across different numbers.
 perform pg_advisory_xact_lock(78194341);
 if (select count(*) from public.jtv_enrollments where sent_at>now()-interval '1 minute')>=20 then return null; end if;
 insert into public.jtv_enrollments(phone) values(p_phone)
 on conflict(phone) do update set challenge_id=gen_random_uuid(),sent_at=now(),expires_at=now()+interval '10 minutes',attempts=0,consumed=false,
 hourly_start=case when jtv_enrollments.hourly_start<now()-interval '1 hour' then now() else jtv_enrollments.hourly_start end,
 hourly_sends=case when jtv_enrollments.hourly_start<now()-interval '1 hour' then 1 else jtv_enrollments.hourly_sends+1 end
 where jtv_enrollments.sent_at<now()-interval '60 seconds' and (jtv_enrollments.hourly_start<now()-interval '1 hour' or jtv_enrollments.hourly_sends<5)
 returning challenge_id into result;
 return result;
end $$;
create function public.jtv_attempt_enrollment(p_id uuid) returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare result text;
begin
 update public.jtv_enrollments set attempts=attempts+1 where challenge_id=p_id and not consumed and expires_at>now() and attempts<5 returning phone into result;
 return result;
end $$;
create function public.jtv_consume_enrollment(p_id uuid) returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.jtv_enrollments set consumed=true where challenge_id=p_id and not consumed and expires_at>now();
 return found;
end $$;
revoke all on function public.jtv_begin_enrollment(text),public.jtv_attempt_enrollment(uuid),public.jtv_consume_enrollment(uuid) from public,anon,authenticated;
grant execute on function public.jtv_begin_enrollment(text),public.jtv_attempt_enrollment(uuid),public.jtv_consume_enrollment(uuid) to service_role;

create or replace function public.jtv_save_channel(p_channel jsonb, p_user_ids uuid[] default '{}') returns uuid
language plpgsql security invoker set search_path=public,pg_temp as $$
declare cid uuid := nullif(p_channel->>'id','')::uuid;
begin
 if p_channel->>'audience'='users' and cardinality(p_user_ids)=0 then raise exception 'Select at least one user'; end if;
 if cid is null then cid:=gen_random_uuid(); end if;
 insert into public.jtv_channels(id,plugin_id,name,logo_url,category,language,channel_number,tv_number,jio_channel_id,aspect_ratio,audience,enabled,stream_url,stream_format,stream_headers,owner_user_id)
 values(cid,(p_channel->>'plugin_id')::uuid,p_channel->>'name',p_channel->>'logo_url',p_channel->>'category',p_channel->>'language',
 (p_channel->>'channel_number')::int,(p_channel->>'tv_number')::int,p_channel->>'jio_channel_id',p_channel->>'aspect_ratio',p_channel->>'audience',
 (p_channel->>'enabled')::boolean,p_channel->>'stream_url',p_channel->>'stream_format',p_channel->'stream_headers',nullif(p_channel->>'owner_user_id','')::uuid)
 on conflict(id) do update set plugin_id=excluded.plugin_id,name=excluded.name,logo_url=excluded.logo_url,category=excluded.category,language=excluded.language,
 channel_number=excluded.channel_number,tv_number=excluded.tv_number,jio_channel_id=excluded.jio_channel_id,aspect_ratio=excluded.aspect_ratio,
 audience=excluded.audience,enabled=excluded.enabled,stream_url=excluded.stream_url,stream_format=excluded.stream_format,stream_headers=excluded.stream_headers,owner_user_id=excluded.owner_user_id,updated_at=now();
 delete from public.jtv_assignments where channel_id=cid;
 if p_channel->>'audience'='users' then
  insert into public.jtv_assignments(channel_id,user_id) select cid,u from unnest(p_user_ids) u on conflict do nothing;
 end if;
 return cid;
end $$;
revoke all on function public.jtv_save_channel(jsonb,uuid[]) from public,anon,authenticated;
grant execute on function public.jtv_save_channel(jsonb,uuid[]) to service_role;
