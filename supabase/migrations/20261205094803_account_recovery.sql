alter table public.jtv_users add column password_changed_at timestamptz;
create table public.jtv_account_recovery (
  challenge_id uuid primary key,
  kind text not null check(kind in ('id','password')),
  auth_user_id uuid references auth.users(id) on delete cascade,
  ticket_hash text unique check(ticket_hash is null or ticket_hash ~ '^[0-9a-f]{64}$'),
  verified boolean not null default false,
  used boolean not null default false,
  expires_at timestamptz not null default(now()+interval '10 minutes')
);
alter table public.jtv_account_recovery enable row level security;
revoke all on public.jtv_account_recovery from public,anon,authenticated;
grant select,insert,update,delete on public.jtv_account_recovery to service_role;
create function public.jtv_claim_password_recovery(p_hash text) returns uuid
language plpgsql security invoker set search_path=public,pg_temp as $$
declare identity_id uuid;
begin
 update public.jtv_account_recovery set used=true
 where ticket_hash=p_hash and kind='password' and verified and not used and expires_at>now()
 returning auth_user_id into identity_id;
 return identity_id;
end $$;
revoke all on function public.jtv_claim_password_recovery(text) from public,anon,authenticated;
grant execute on function public.jtv_claim_password_recovery(text) to service_role;
