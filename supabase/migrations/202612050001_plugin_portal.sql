create table public.jtv_settings (
 singleton boolean primary key default true check(singleton),
 admin_email text not null,
 bootstrap_hash text not null,
 admin_initialized boolean not null default false
);
create table public.jtv_plugins (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(name) between 1 and 120),
 slug text not null unique check(slug ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
 enabled boolean not null default true,
 created_at timestamptz not null default now()
);
create table public.jtv_users (
 id uuid primary key default gen_random_uuid(), name text not null,
 email text, enabled boolean not null default true, created_at timestamptz not null default now()
);
create table public.jtv_channels (
 id uuid primary key default gen_random_uuid(), plugin_id uuid not null references public.jtv_plugins(id) on delete cascade,
 name text not null, logo_url text not null default '', category text not null default 'Custom channels',
 language text not null default 'English', channel_number integer not null default 0 check(channel_number>=0),
 tv_number integer not null default 0 check(tv_number>=0), jio_channel_id text not null default '', aspect_ratio text not null default '',
 audience text not null default 'all' check(audience in ('all','users')), enabled boolean not null default true,
 stream_url text not null, stream_format text not null default 'hls' check(stream_format in ('hls','dash')),
 stream_headers jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.jtv_assignments (
 channel_id uuid not null references public.jtv_channels(id) on delete cascade,
 user_id uuid not null references public.jtv_users(id) on delete cascade,
 primary key(channel_id,user_id)
);
create index jtv_assignments_user_idx on public.jtv_assignments(user_id);
create index jtv_channels_plugin_idx on public.jtv_channels(plugin_id);
create table public.jtv_keys (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.jtv_users(id) on delete cascade,
 plugin_id uuid not null references public.jtv_plugins(id) on delete cascade,
 key_hash text not null unique, key_prefix text not null, enabled boolean not null default true,
 created_at timestamptz not null default now()
);
create index jtv_keys_user_idx on public.jtv_keys(user_id);
create index jtv_keys_plugin_idx on public.jtv_keys(plugin_id);
alter table public.jtv_settings enable row level security;
alter table public.jtv_plugins enable row level security;
alter table public.jtv_users enable row level security;
alter table public.jtv_channels enable row level security;
alter table public.jtv_assignments enable row level security;
alter table public.jtv_keys enable row level security;
revoke all on public.jtv_settings,public.jtv_plugins,public.jtv_users,public.jtv_channels,public.jtv_assignments,public.jtv_keys from anon,authenticated;
grant all on public.jtv_settings,public.jtv_plugins,public.jtv_users,public.jtv_channels,public.jtv_assignments,public.jtv_keys to service_role;

create function public.jtv_save_channel(p_channel jsonb, p_user_ids uuid[] default '{}') returns uuid
language plpgsql security invoker set search_path=public,pg_temp as $$
declare cid uuid := nullif(p_channel->>'id','')::uuid;
begin
 if p_channel->>'audience'='users' and cardinality(p_user_ids)=0 then raise exception 'Select at least one user'; end if;
 if cid is null then cid:=gen_random_uuid(); end if;
 insert into public.jtv_channels(id,plugin_id,name,logo_url,category,language,channel_number,tv_number,jio_channel_id,aspect_ratio,audience,enabled,stream_url,stream_format,stream_headers)
 values(cid,(p_channel->>'plugin_id')::uuid,p_channel->>'name',p_channel->>'logo_url',p_channel->>'category',p_channel->>'language',
 (p_channel->>'channel_number')::int,(p_channel->>'tv_number')::int,p_channel->>'jio_channel_id',p_channel->>'aspect_ratio',p_channel->>'audience',
 (p_channel->>'enabled')::boolean,p_channel->>'stream_url',p_channel->>'stream_format',p_channel->'stream_headers')
 on conflict(id) do update set plugin_id=excluded.plugin_id,name=excluded.name,logo_url=excluded.logo_url,category=excluded.category,language=excluded.language,
 channel_number=excluded.channel_number,tv_number=excluded.tv_number,jio_channel_id=excluded.jio_channel_id,aspect_ratio=excluded.aspect_ratio,
 audience=excluded.audience,enabled=excluded.enabled,stream_url=excluded.stream_url,stream_format=excluded.stream_format,stream_headers=excluded.stream_headers,updated_at=now();
 delete from public.jtv_assignments where channel_id=cid;
 if p_channel->>'audience'='users' then
  insert into public.jtv_assignments(channel_id,user_id) select cid,u from unnest(p_user_ids) u on conflict do nothing;
 end if;
 return cid;
end $$;
revoke all on function public.jtv_save_channel(jsonb,uuid[]) from public,anon,authenticated;
grant execute on function public.jtv_save_channel(jsonb,uuid[]) to service_role;
