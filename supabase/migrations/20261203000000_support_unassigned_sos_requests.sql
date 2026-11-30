alter table public.sos_requests
  add column if not exists site_id uuid references public.sites(id),
  add column if not exists date date,
  add column if not exists shift_template_id uuid references public.shift_templates(id);

update public.sos_requests as sos
   set site_id = assignment.site_id,
       date = assignment.date,
       shift_template_id = assignment.template_id
  from public.assignments as assignment
 where sos.assignment_id = assignment.id
   and (sos.site_id is null or sos.date is null or sos.shift_template_id is null);

alter table public.sos_requests
  alter column assignment_id drop not null,
  alter column site_id set not null,
  alter column date set not null,
  alter column shift_template_id set not null;

create unique index if not exists sos_requests_one_open_per_unassigned_slot
  on public.sos_requests (site_id, date, shift_template_id)
  where status = 'OPEN' and assignment_id is null;

drop function if exists public.open_sos_request(uuid, uuid[], text[]);

create function public.open_sos_request(
  p_assignment_id uuid,
  p_site_id uuid,
  p_date date,
  p_shift_template_id uuid,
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

  perform pg_advisory_xact_lock(
    hashtextextended(
      case
        when p_assignment_id is not null then 'assignment:' || p_assignment_id::text
        else 'slot:' || p_site_id::text || ':' || p_date::text || ':' || p_shift_template_id::text
      end,
      0
    )
  );

  if p_assignment_id is not null then
    select *
      into current_assignment
      from public.assignments
     where id = p_assignment_id
     for update;
    if not found then
      raise exception 'Assignment not found';
    end if;
    if current_assignment.site_id <> p_site_id
       or current_assignment.date <> p_date
       or current_assignment.template_id <> p_shift_template_id then
      raise exception 'Assignment details do not match';
    end if;
  elsif not exists (
    select 1
      from public.shift_templates
     where id = p_shift_template_id
       and site_id = p_site_id
  ) then
    raise exception 'Shift template not found for site';
  end if;

  if exists (
    select 1
      from public.sos_requests
     where status = 'OPEN'
       and (
         (p_assignment_id is not null and assignment_id = p_assignment_id)
         or (
           p_assignment_id is null
           and assignment_id is null
           and site_id = p_site_id
           and date = p_date
           and shift_template_id = p_shift_template_id
         )
       )
  ) then
    raise exception 'An SOS request is already open for this shift';
  end if;

  insert into public.sos_requests (
    assignment_id,
    site_id,
    date,
    shift_template_id,
    candidate_employee_ids,
    candidate_phones,
    previous_employee_id,
    previous_status
  )
  values (
    p_assignment_id,
    p_site_id,
    p_date,
    p_shift_template_id,
    p_candidate_employee_ids,
    p_candidate_phones,
    case when p_assignment_id is null then null else current_assignment.employee_id end,
    case when p_assignment_id is null then null else current_assignment.status end
  )
  returning id into new_request_id;

  if p_assignment_id is not null then
    update public.assignments
       set employee_id = null,
           status = 'OPEN_HOLE'
     where id = p_assignment_id;
  end if;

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
  current_request public.sos_requests%rowtype;
  current_assignment public.assignments%rowtype;
  current_employee public.employees%rowtype;
  current_site public.sites%rowtype;
  current_template public.shift_templates%rowtype;
  request_assignment_id uuid;
  request_site_id uuid;
  request_date date;
  request_template_id uuid;
  required_certification text;
  shift_category text;
  candidate_index integer;
begin
  select *
    into current_request
    from public.sos_requests
   where id = p_request_id;
  if not found then
    return false;
  end if;

  request_assignment_id := current_request.assignment_id;
  request_site_id := current_request.site_id;
  request_date := current_request.date;
  request_template_id := current_request.shift_template_id;

  perform pg_advisory_xact_lock(
    hashtextextended(
      case
        when request_assignment_id is not null then 'assignment:' || request_assignment_id::text
        else 'slot:' || request_site_id::text || ':' || request_date::text || ':' || request_template_id::text
      end,
      0
    )
  );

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

  if current_request.assignment_id is not null then
    select *
      into current_assignment
      from public.assignments
     where id = current_request.assignment_id
     for update;
    if not found
       or current_assignment.employee_id is not null
       or current_assignment.status <> 'OPEN_HOLE' then
      return false;
    end if;
    request_site_id := current_assignment.site_id;
    request_date := current_assignment.date;
    request_template_id := current_assignment.template_id;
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
   where id = request_site_id;
  if not found then
    return false;
  end if;

  select *
    into current_template
    from public.shift_templates
   where id = request_template_id
     and site_id = request_site_id;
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
       and constraint_row.date = request_date
       and constraint_row.status = 'UNAVAILABLE'
       and constraint_row.shift_type in ('ALL_DAY', shift_category)
  ) then
    return false;
  end if;

  if exists (
    select 1
      from public.assignments as other_assignment
     where other_assignment.employee_id = p_employee_id
       and other_assignment.date = request_date
       and (
         current_request.assignment_id is null
         or other_assignment.id <> current_request.assignment_id
       )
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
         and certification.value ->> 'expires_at' > request_date::text
    ) then
      return false;
    end if;
  end loop;

  if current_request.assignment_id is not null then
    update public.assignments
       set employee_id = p_employee_id,
           status = case
             when current_request.previous_status = 'PUBLISHED' then 'PUBLISHED'
             else 'DRAFT'
           end
     where id = current_request.assignment_id;
  else
    insert into public.assignments (
      site_id,
      template_id,
      employee_id,
      date,
      planned_start,
      planned_end,
      status
    )
    values (
      request_site_id,
      request_template_id,
      p_employee_id,
      request_date,
      (request_date + current_template.start_time) at time zone 'Asia/Jerusalem',
      (
        request_date
        + case when current_template.end_time <= current_template.start_time then 1 else 0 end
        + current_template.end_time
      ) at time zone 'Asia/Jerusalem',
      'DRAFT'
    );
  end if;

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
  current_request public.sos_requests%rowtype;
begin
  select *
    into current_request
    from public.sos_requests
   where id = p_request_id;
  if not found then
    return false;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      case
        when current_request.assignment_id is not null
          then 'assignment:' || current_request.assignment_id::text
        else 'slot:' || current_request.site_id::text || ':' || current_request.date::text || ':' || current_request.shift_template_id::text
      end,
      0
    )
  );

  select *
    into current_request
    from public.sos_requests
   where id = p_request_id
     and status = 'OPEN'
   for update;
  if not found then
    return false;
  end if;

  if current_request.assignment_id is not null then
    update public.assignments
       set employee_id = current_request.previous_employee_id,
           status = coalesce(current_request.previous_status, 'OPEN_HOLE')
     where id = current_request.assignment_id
       and employee_id is null
       and status = 'OPEN_HOLE';
  end if;

  update public.sos_requests
     set status = 'CANCELLED',
         updated_at = now()
   where id = p_request_id;

  return true;
end;
$$;

revoke all on function public.open_sos_request(uuid, uuid, date, uuid, uuid[], text[]) from public, anon, authenticated;
revoke all on function public.claim_sos_request(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.cancel_sos_request(uuid) from public, anon, authenticated;
grant execute on function public.open_sos_request(uuid, uuid, date, uuid, uuid[], text[]) to service_role;
grant execute on function public.claim_sos_request(uuid, uuid, text) to service_role;
grant execute on function public.cancel_sos_request(uuid) to service_role;
