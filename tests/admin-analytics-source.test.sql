-- Run against an empty test database with the CodeProof migrations applied.
begin;
set local timezone = 'UTC';

insert into auth.users (id, email, is_anonymous)
values
  ('10000000-0000-0000-0000-000000000001', 'analytics-student@example.test', false),
  ('10000000-0000-0000-0000-000000000002', 'analytics-blocked-student@example.test', false),
  ('10000000-0000-0000-0000-000000000003', 'analytics-empty@example.test', false),
  ('10000000-0000-0000-0000-000000000004', 'analytics-admin@example.test', false),
  ('10000000-0000-0000-0000-000000000005', 'analytics-blocked-admin@example.test', false);

update public.codeproof_profiles set role = 'admin'
where id in ('10000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000005');

update public.codeproof_profiles set blocked = true
where id in ('10000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000005');

set local role anon;
do $$
begin
  perform public.codeproof_admin_learning_facts(array['first-query']);
  raise exception 'Guests must be denied';
exception when insufficient_privilege then
  null;
end;
$$;

set local role authenticated;
do $$
declare
  caller uuid;
begin
  foreach caller in array array[
    '10000000-0000-0000-0000-000000000001'::uuid,
    '10000000-0000-0000-0000-000000000005'::uuid
  ] loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', caller)::text, true);
    begin
      perform public.codeproof_admin_learning_facts(array['first-query']);
      raise exception 'Non-admin % must be denied', caller;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000004"}', true);
do $$
begin
  if exists (select from public.codeproof_admin_learning_facts(array['first-query'])) then
    raise exception 'Expected an empty result without student progress';
  end if;
end;
$$;

reset role;
insert into public.codeproof_study (user_id, revision, state)
values
  ('10000000-0000-0000-0000-000000000001', gen_random_uuid(), '{
    "version": 1,
    "notes": "Private student notes",
    "drafts": {"first-query": "Private SQL draft"},
    "progress": {
      "first-query": {"startedAt":"2026-11-09T12:00:00Z","solvedAt":"2026-11-10T00:00:00Z","attempts":3},
      "premium-products": {"attempts":2},
      "out-of-stock": {"solvedAt":"2026-11-08T00:00:00Z","runs":4},
      "top-prices": {"startedAt":"2026-02-31T00:00:00Z","attempts":"9","runs":1.5},
      "customer-cities": {"startedAt":"2026-11-12T00:00:00Z"},
      "category-overview": {"hints":1},
      "order-totals": {"startedAt":"2026-11-08T00:00:00Z","solvedAt":"Sun, 08 Nov 2026 01:00:00 GMT"},
      "unknown-task": {"attempts":4}
    },
    "history": [
      {"taskId":"first-query","action":"run","date":"2026-11-10T23:00:00Z","sql":"Private query"},
      {"taskId":"first-query","action":"check","date":"2026-11-11T01:00:00+03:00"},
      {"taskId":"first-query","action":"run","date":"invalid"},
      {"taskId":"first-query","action":"other","date":"2030-11-11T00:00:00Z"}
    ]
  }'),
  ('10000000-0000-0000-0000-000000000002', gen_random_uuid(), '{
    "version":1,"progress":{"first-query":{"runs":1}},"history":null
  }'),
  ('10000000-0000-0000-0000-000000000003', gen_random_uuid(), '{
    "version":1,"progress":[],"history":[]
  }'),
  ('10000000-0000-0000-0000-000000000004', gen_random_uuid(), '{
    "version":1,"progress":{"first-query":{"attempts":10}}
  }');

set local role authenticated;
do $$
declare
  student constant uuid := '10000000-0000-0000-0000-000000000001';
  blocked_student constant uuid := '10000000-0000-0000-0000-000000000002';
  task_ids constant text[] := array[
    'first-query', 'premium-products', 'out-of-stock', 'top-prices',
    'customer-cities', 'category-overview', 'order-totals'
  ];
  actual jsonb;
  expected jsonb;
begin
  if exists (select from public.codeproof_study where user_id = student) then
    raise exception 'Admin must not gain access to raw student study';
  end if;

  select jsonb_agg(to_jsonb(fact)) into actual
  from public.codeproof_admin_learning_facts(task_ids) fact;

  select jsonb_agg(to_jsonb(fact) order by fact."studentId", fact."taskId" collate "C") into expected
  from (values
    (student, 'first-query', true, '2026-11-09 12:00Z'::timestamptz, '2026-11-10 00:00Z'::timestamptz,
      '2026-11-10 23:00Z'::timestamptz, 3),
    (student, 'premium-products', true, null, null, null, 2),
    (student, 'out-of-stock', true, null, '2026-11-08 00:00Z', '2026-11-08 00:00Z', 0),
    (student, 'top-prices', false, null, null, null, 0),
    (student, 'customer-cities', true, '2026-11-12 00:00Z', null, '2026-11-12 00:00Z', 0),
    (student, 'category-overview', true, null, null, null, 0),
    (student, 'order-totals', true, '2026-11-08 00:00Z', '2026-11-08 01:00Z', '2026-11-08 01:00Z', 0),
    (blocked_student, 'first-query', true, null, null, null, 0)
  ) fact("studentId", "taskId", started, "startedAt", "solvedAt", "lastActivityAt", attempts);

  if actual is distinct from expected then
    raise exception 'Unexpected facts: %', actual;
  end if;

  select jsonb_agg(to_jsonb(fact)) into actual
  from public.codeproof_admin_learning_facts(task_ids, student, 'premium-products') fact;
  if actual is distinct from jsonb_build_array(expected -> 6, expected -> 7) then
    raise exception 'Cursor must continue across tasks and students: %', actual;
  end if;
end;
$$;

rollback;
