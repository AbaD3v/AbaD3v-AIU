begin;

create function codeproof_private.learning_fact_date(value jsonb)
returns timestamptz
language sql
stable
set search_path = ''
set timezone = 'UTC'
set datestyle = 'ISO, MDY'
as $$
  select case
    when jsonb_typeof(value) = 'string'
      and length(value #>> '{}') <= 40
      and value #>> '{}' ~ '[0-9]'
      and value #>> '{}' !~* '\m(now|today|tomorrow|yesterday|epoch|infinity|allballs)\M'
      and pg_input_is_valid(value #>> '{}', 'timestamptz')
    then (value #>> '{}')::timestamptz
  end;
$$;

create function codeproof_private.learning_fact_counter(value jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(value) = 'number' then
    case when value::numeric >= 0 and trunc(value::numeric) = value::numeric
      then least(value::numeric, 1000000)::integer
      else 0
    end
    else 0
  end;
$$;

create function codeproof_private.learning_facts(
  task_ids text[],
  after_student_id uuid,
  after_task_id text
)
returns table (
  "studentId" uuid,
  "taskId" text,
  started boolean,
  "startedAt" timestamptz,
  "solvedAt" timestamptz,
  "lastActivityAt" timestamptz,
  attempts integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not codeproof_private.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  if (after_student_id is null) <> (after_task_id is null) then
    raise exception 'The cursor requires both a student ID and a task ID' using errcode = '22023';
  end if;

  -- Limit the page before expanding history, and read history once per student on the page.
  return query
  with page as materialized (
    select s.user_id, entry.key collate "C" as task_key, entry.value as progress
    from public.codeproof_study s
    join public.codeproof_profiles p on p.id = s.user_id and p.role = 'student'
    cross join lateral jsonb_each(
      case when jsonb_typeof(s.state -> 'progress') = 'object'
        then s.state -> 'progress' else '{}'::jsonb end
    ) entry
    where (after_student_id is null or s.user_id >= after_student_id)
      and entry.key = any(task_ids)
      and jsonb_typeof(entry.value) = 'object'
      and (
        after_student_id is null
        or (s.user_id, entry.key collate "C") > (after_student_id, after_task_id collate "C")
      )
    order by s.user_id, task_key
    limit 500
  ),
  latest_history as (
    select s.user_id, event.value ->> 'taskId' as task_key,
      max(codeproof_private.learning_fact_date(event.value -> 'date')) as activity_at
    from (select distinct user_id from page) students
    join public.codeproof_study s on s.user_id = students.user_id
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(s.state -> 'history') = 'array'
        then s.state -> 'history' else '[]'::jsonb end
    ) event
    where event.value ->> 'action' in ('run', 'check')
      and event.value ->> 'taskId' = any(task_ids)
    group by s.user_id, event.value ->> 'taskId'
  )
  select page.user_id, page.task_key,
    fields.opened_at is not null
      or fields.solved_at is not null
      or fields.checks > 0
      or codeproof_private.learning_fact_counter(page.progress -> 'runs') > 0
      or codeproof_private.learning_fact_counter(page.progress -> 'hints') > 0
      or coalesce(page.progress -> 'solutionViewed' = 'true'::jsonb, false),
    fields.opened_at, fields.solved_at,
    greatest(fields.opened_at, fields.solved_at, history.activity_at),
    fields.checks
  from page
  cross join lateral (
    select codeproof_private.learning_fact_date(page.progress -> 'startedAt') as opened_at,
      codeproof_private.learning_fact_date(page.progress -> 'solvedAt') as solved_at,
      codeproof_private.learning_fact_counter(page.progress -> 'attempts') as checks
  ) fields
  left join latest_history history on history.user_id = page.user_id and history.task_key = page.task_key
  order by page.user_id, page.task_key;
end;
$$;

-- Keep the privileged projection in the private schema, like admin_progress.
create function public.codeproof_admin_learning_facts(
  task_ids text[],
  after_student_id uuid default null,
  after_task_id text default null
)
returns table (
  "studentId" uuid,
  "taskId" text,
  started boolean,
  "startedAt" timestamptz,
  "solvedAt" timestamptz,
  "lastActivityAt" timestamptz,
  attempts integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select *
  from codeproof_private.learning_facts(task_ids, after_student_id, after_task_id)
  order by "studentId", "taskId" collate "C";
$$;

revoke all on function codeproof_private.learning_fact_date(jsonb),
  codeproof_private.learning_fact_counter(jsonb),
  codeproof_private.learning_facts(text[], uuid, text),
  public.codeproof_admin_learning_facts(text[], uuid, text)
from public, anon, authenticated, service_role;

grant execute on function codeproof_private.learning_facts(text[], uuid, text),
  public.codeproof_admin_learning_facts(text[], uuid, text)
to authenticated;

commit;
