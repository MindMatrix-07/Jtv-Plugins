create table public.jtv_jio_connections (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  encrypted_session text,
  phone_masked text not null default '',
  challenge_id uuid,
  updated_at timestamptz not null default now()
);
alter table public.jtv_jio_connections enable row level security;
revoke all on public.jtv_jio_connections from public,anon,authenticated;
grant select,insert,update,delete on public.jtv_jio_connections to service_role;
