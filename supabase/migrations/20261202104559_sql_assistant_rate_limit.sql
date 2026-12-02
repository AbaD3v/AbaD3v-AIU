begin;

create table codeproof_private.sql_assistant_limits (
  account_id uuid primary key references public.codeproof_profiles (id) on delete cascade,
  window_started timestamptz not null,
  request_count integer not null check (request_count > 0)
);

alter table codeproof_private.sql_assistant_limits enable row level security;
revoke all on table codeproof_private.sql_assistant_limits from public, anon, authenticated;
grant usage on schema codeproof_private to service_role;
grant select, insert, update on table codeproof_private.sql_assistant_limits to service_role;
grant select (id, role, blocked) on table public.codeproof_profiles to service_role;

create function public.codeproof_reserve_sql_assistant_request(p_account_id uuid, p_admin_only boolean)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  request_time timestamptz := statement_timestamp();
  quota_window constant interval := interval '10 minutes';
  max_requests constant integer := 20;
  retry_after integer;
begin
  if p_admin_only is null or not exists (
    select 1 from public.codeproof_profiles
    where id = p_account_id and not blocked and (not p_admin_only or role = 'admin')
  ) then
    return jsonb_build_object('status', 'forbidden');
  end if;

  insert into codeproof_private.sql_assistant_limits as quota (account_id, window_started, request_count)
  values (p_account_id, request_time, 1)
  on conflict (account_id) do update
  set window_started = case when quota.window_started <= request_time - quota_window
        then excluded.window_started else quota.window_started end,
      request_count = case when quota.window_started <= request_time - quota_window
        then 1 else quota.request_count + 1 end
  where quota.window_started <= request_time - quota_window or quota.request_count < max_requests;

  if found then
    return jsonb_build_object('status', 'allowed');
  end if;

  select greatest(1, ceil(extract(epoch from (window_started + quota_window - clock_timestamp())))::integer)
  into retry_after
  from codeproof_private.sql_assistant_limits
  where account_id = p_account_id;
  return jsonb_build_object('status', 'rate_limited', 'retry_after', retry_after);
end;
$$;

revoke all on function public.codeproof_reserve_sql_assistant_request(uuid, boolean) from public, anon, authenticated;
grant execute on function public.codeproof_reserve_sql_assistant_request(uuid, boolean) to service_role;

commit;
