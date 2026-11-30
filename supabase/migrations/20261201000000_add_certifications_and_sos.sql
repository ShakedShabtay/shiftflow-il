alter table public.sites
  add column if not exists required_certifications text[],
  add column if not exists required_certs text[] not null default '{}';

update public.sites
set required_certifications = coalesce(required_certifications, required_certs, '{}'),
    required_certs = coalesce(required_certifications, required_certs, '{}');

alter table public.sites
  alter column required_certifications set default '{}',
  alter column required_certifications set not null;

alter table public.employees
  add column if not exists certifications jsonb not null default '[]'::jsonb,
  add column if not exists cert_expiry_date date;

do $$
declare
  certifications_data_type text;
begin
  select data_type
    into certifications_data_type
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'employees'
     and column_name = 'certifications';

  if certifications_data_type = 'ARRAY' then
    alter table public.employees
      alter column certifications drop default;
    alter table public.employees
      alter column certifications type jsonb
      using coalesce(to_jsonb(certifications), '[]'::jsonb);
  elsif certifications_data_type <> 'jsonb' then
    alter table public.employees
      alter column certifications drop default;
    alter table public.employees
      alter column certifications type jsonb
      using coalesce(to_jsonb(certifications), '[]'::jsonb);
  end if;
end
$$;

alter table public.employees
  alter column certifications set default '[]'::jsonb;

update public.employees as employee
set certifications = coalesce(
  (
    select jsonb_agg(
      case
        when jsonb_typeof(item.value) = 'object' then
          jsonb_set(
            item.value,
            '{expires_at}',
            coalesce(
              item.value -> 'expires_at',
              to_jsonb(employee.cert_expiry_date::text),
              'null'::jsonb
            ),
            true
          )
        else
          jsonb_build_object(
            'name', item.value #>> '{}',
            'expires_at', employee.cert_expiry_date::text
          )
      end
    )
    from jsonb_array_elements(
      case
        when jsonb_typeof(employee.certifications) = 'array' then employee.certifications
        else '[]'::jsonb
      end
    ) as item(value)
  ),
  '[]'::jsonb
);

alter table public.employees
  alter column certifications set not null;

create table if not exists public.sos_requests (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  candidate_employee_ids uuid[] not null,
  candidate_phones text[] not null,
  previous_employee_id uuid references public.employees(id) on delete set null,
  previous_status text,
  status text not null default 'OPEN'
    check (status in ('OPEN', 'FILLED', 'CANCELLED')),
  filled_employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(candidate_employee_ids) = cardinality(candidate_phones)),
  check (cardinality(candidate_employee_ids) between 1 and 5)
);

create unique index if not exists sos_requests_one_open_per_assignment
  on public.sos_requests (assignment_id)
  where status = 'OPEN';

create index if not exists sos_requests_open_created_at_idx
  on public.sos_requests (created_at)
  where status = 'OPEN';

alter table public.sos_requests enable row level security;
revoke all on public.sos_requests from anon, authenticated;
grant all on public.sos_requests to service_role;

create or replace function public.open_sos_request(
  p_assignment_id uuid,
  p_candidate_employee_ids uuid[],
  p_candidate_phones text[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_assignment public.assignments%rowtype;
  new_request_id uuid;
begin
  if cardinality(p_candidate_employee_ids) is null
     or cardinality(p_candidate_employee_ids) < 1
     or cardinality(p_candidate_employee_ids) > 5
     or cardinality(p_candidate_employee_ids) <> cardinality(p_candidate_phones) then
    raise exception 'Invalid SOS candidates';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_assignment_id::text, 0));

  select *
    into current_assignment
    from public.assignments
   where id = p_assignment_id
   for update;
  if not found then
    raise exception 'Assignment not found';
  end if;

  if exists (
    select 1
      from public.sos_requests
     where assignment_id = p_assignment_id
       and status = 'OPEN'
  ) then
    raise exception 'An SOS request is already open for this assignment';
  end if;

  insert into public.sos_requests (
    assignment_id,
    candidate_employee_ids,
    candidate_phones,
    previous_employee_id,
    previous_status
  )
  values (
    p_assignment_id,
    p_candidate_employee_ids,
    p_candidate_phones,
    current_assignment.employee_id,
    current_assignment.status
  )
  returning id into new_request_id;

  update public.assignments
     set employee_id = null,
         status = 'OPEN_HOLE'
   where id = p_assignment_id;

  return new_request_id;
end;
$$;

create or replace function public.claim_sos_request(
  p_request_id uuid,
  p_employee_id uuid,
  p_phone_suffix text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  request_assignment_id uuid;
  current_request public.sos_requests%rowtype;
  current_assignment public.assignments%rowtype;
  current_employee public.employees%rowtype;
  current_site public.sites%rowtype;
  current_template public.shift_templates%rowtype;
  required_certification text;
  shift_category text;
  candidate_index integer;
begin
  select assignment_id
    into request_assignment_id
    from public.sos_requests
   where id = p_request_id;
  if not found then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(request_assignment_id::text, 0));

  select *
    into current_request
    from public.sos_requests
   where id = p_request_id
     and status = 'OPEN'
   for update;
  if not found then
    return false;
  end if;

  select idx.subscript
    into candidate_index
    from generate_subscripts(current_request.candidate_employee_ids, 1) as idx(subscript)
   where current_request.candidate_employee_ids[idx.subscript] = p_employee_id
     and right(
       regexp_replace(current_request.candidate_phones[idx.subscript], '[^0-9]', '', 'g'),
       9
     ) = p_phone_suffix
   limit 1;
  if candidate_index is null then
    return false;
  end if;

  select *
    into current_assignment
    from public.assignments
   where id = current_request.assignment_id
   for update;
  if not found or current_assignment.employee_id is not null or current_assignment.status <> 'OPEN_HOLE' then
    return false;
  end if;

  select *
    into current_employee
    from public.employees
   where id = p_employee_id
     and is_active = true
   for update;
  if not found then
    return false;
  end if;

  select *
    into current_site
    from public.sites
   where id = current_assignment.site_id;
  if not found then
    return false;
  end if;
  select *
    into current_template
    from public.shift_templates
   where id = current_assignment.template_id;
  if not found then
    return false;
  end if;

  if current_site.id::text = any(coalesce(current_employee.blocked_site_ids::text[], '{}'::text[])) then
    return false;
  end if;

  shift_category := case
    when extract(hour from current_template.start_time) >= 5
     and extract(hour from current_template.start_time) < 13 then 'MORNING'
    when extract(hour from current_template.start_time) >= 13
     and extract(hour from current_template.start_time) < 21 then 'EVENING'
    else 'NIGHT'
  end;

  if exists (
    select 1
      from public.constraints as constraint_row
     where constraint_row.employee_id = p_employee_id
       and constraint_row.date = current_assignment.date
       and constraint_row.status = 'UNAVAILABLE'
       and constraint_row.shift_type in ('ALL_DAY', shift_category)
  ) then
    return false;
  end if;

  if exists (
    select 1
      from public.assignments as other_assignment
     where other_assignment.employee_id = p_employee_id
       and other_assignment.date = current_assignment.date
       and other_assignment.id <> current_assignment.id
  ) then
    return false;
  end if;

  foreach required_certification in array
    coalesce(current_site.required_certifications, current_site.required_certs, '{}'::text[])
  loop
    if not exists (
      select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(current_employee.certifications) = 'array'
              then current_employee.certifications
            else '[]'::jsonb
          end
        ) as certification(value)
       where certification.value ->> 'name' = required_certification
         and certification.value ->> 'expires_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         and certification.value ->> 'expires_at' > current_assignment.date::text
    ) then
      return false;
    end if;
  end loop;

  update public.assignments
     set employee_id = p_employee_id,
         status = case
           when current_request.previous_status = 'PUBLISHED' then 'PUBLISHED'
           else 'DRAFT'
         end
   where id = current_assignment.id;

  update public.sos_requests
     set status = 'FILLED',
         filled_employee_id = p_employee_id,
         updated_at = now()
   where id = p_request_id;

  return true;
end;
$$;

create or replace function public.cancel_sos_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  request_assignment_id uuid;
  current_request public.sos_requests%rowtype;
begin
  select assignment_id
    into request_assignment_id
    from public.sos_requests
   where id = p_request_id;
  if not found then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(request_assignment_id::text, 0));

  select *
    into current_request
    from public.sos_requests
   where id = p_request_id
     and status = 'OPEN'
   for update;
  if not found then
    return false;
  end if;

  update public.assignments
     set employee_id = current_request.previous_employee_id,
         status = coalesce(current_request.previous_status, 'OPEN_HOLE')
   where id = current_request.assignment_id
     and employee_id is null
     and status = 'OPEN_HOLE';

  update public.sos_requests
     set status = 'CANCELLED',
         updated_at = now()
   where id = p_request_id;

  return true;
end;
$$;

revoke all on function public.open_sos_request(uuid, uuid[], text[]) from public, anon, authenticated;
revoke all on function public.claim_sos_request(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.cancel_sos_request(uuid) from public, anon, authenticated;
grant execute on function public.open_sos_request(uuid, uuid[], text[]) to service_role;
grant execute on function public.claim_sos_request(uuid, uuid, text) to service_role;
grant execute on function public.cancel_sos_request(uuid) to service_role;
