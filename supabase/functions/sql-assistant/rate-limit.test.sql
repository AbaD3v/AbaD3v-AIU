-- Run against an isolated database with the CodeProof migrations applied.
begin;

insert into auth.users (id, email, is_anonymous)
values
  ('a185eaf1-2a2b-4055-9a23-2808d7257eb1', 'sql-assistant-student@example.test', false),
  ('a185eaf1-2a2b-4055-9a23-2808d7257eb2', 'sql-assistant-admin@example.test', false),
  ('a185eaf1-2a2b-4055-9a23-2808d7257eb3', 'sql-assistant-blocked@example.test', false);

update public.codeproof_profiles set role = 'admin' where id = 'a185eaf1-2a2b-4055-9a23-2808d7257eb2';
update public.codeproof_profiles set blocked = true where id = 'a185eaf1-2a2b-4055-9a23-2808d7257eb3';

do $$
declare
  db_role text;
begin
  foreach db_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(db_role, 'public.codeproof_reserve_sql_assistant_request(uuid,boolean)', 'execute')
      or has_table_privilege(db_role, 'codeproof_private.sql_assistant_limits', 'select, insert, update, delete') then
      raise exception 'Client role % has access to the assistant quota', db_role;
    end if;
  end loop;
end;
$$;

set local role service_role;

do $$
declare
  student_id constant uuid := 'a185eaf1-2a2b-4055-9a23-2808d7257eb1';
  admin_id constant uuid := 'a185eaf1-2a2b-4055-9a23-2808d7257eb2';
  blocked_id constant uuid := 'a185eaf1-2a2b-4055-9a23-2808d7257eb3';
  missing_id constant uuid := 'a185eaf1-2a2b-4055-9a23-2808d7257eb4';
  decision jsonb;
begin
  if public.codeproof_reserve_sql_assistant_request(student_id, true) ->> 'status' is distinct from 'forbidden'
    or public.codeproof_reserve_sql_assistant_request(blocked_id, false) ->> 'status' is distinct from 'forbidden'
    or public.codeproof_reserve_sql_assistant_request(missing_id, false) ->> 'status' is distinct from 'forbidden' then
    raise exception 'A forbidden account was allowed';
  end if;

  for request_number in 1..20 loop
    if public.codeproof_reserve_sql_assistant_request(student_id, false) ->> 'status' is distinct from 'allowed' then
      raise exception 'The active student was throttled before the limit';
    end if;
  end loop;

  decision := public.codeproof_reserve_sql_assistant_request(student_id, false);
  if decision ->> 'status' is distinct from 'rate_limited'
    or ((decision ->> 'retry_after')::int between 1 and 600) is not true then
    raise exception 'Expected rate limiting with a retry time, got %', decision;
  end if;

  if public.codeproof_reserve_sql_assistant_request(admin_id, true) ->> 'status' is distinct from 'allowed' then
    raise exception 'The active admin could not generate content';
  end if;

  update codeproof_private.sql_assistant_limits
  set window_started = statement_timestamp() - interval '10 minutes' where account_id = student_id;
  decision := public.codeproof_reserve_sql_assistant_request(student_id, false);
  if decision ->> 'status' is distinct from 'allowed'
    or (select request_count from codeproof_private.sql_assistant_limits where account_id = student_id) is distinct from 1 then
    raise exception 'Expired quota did not reset';
  end if;
end;
$$;

rollback;
