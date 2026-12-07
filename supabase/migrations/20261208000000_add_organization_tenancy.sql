create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_by uuid not null unique references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role text not null default 'OWNER' check (role in ('OWNER', 'ADMIN', 'MEMBER')),
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index if not exists organization_members_organization_id_idx
  on public.organization_members (organization_id);

create or replace function public.current_organization_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select member.organization_id
    from public.organization_members as member
   where member.user_id = auth.uid()
   limit 1
$$;

revoke all on function public.current_organization_id() from public, anon;
grant execute on function public.current_organization_id() to anon, authenticated;

create or replace function public.get_or_create_organization(
  p_user_id uuid,
  p_name text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_org_id uuid;
begin
  if p_user_id is null or length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'A user and organization name are required';
  end if;

  select member.organization_id
    into current_org_id
    from public.organization_members as member
   where member.user_id = p_user_id
   for update;

  if found then
    update public.organizations
       set name = trim(p_name)
     where id = current_org_id
       and created_by = p_user_id;
    return current_org_id;
  end if;

  insert into public.organizations (name, created_by)
  values (trim(p_name), p_user_id)
  on conflict (created_by) do update
    set name = excluded.name
  returning id into current_org_id;

  insert into public.organization_members (user_id, organization_id, role)
  values (p_user_id, current_org_id, 'OWNER')
  on conflict (user_id) do nothing;

  select member.organization_id
    into current_org_id
    from public.organization_members as member
   where member.user_id = p_user_id;

  if current_org_id is null then
    raise exception 'Could not create organization membership';
  end if;

  return current_org_id;
end;
$$;

revoke all on function public.get_or_create_organization(uuid, text) from public, anon, authenticated;
grant execute on function public.get_or_create_organization(uuid, text) to service_role;

alter table public.sites
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.employees
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.shift_templates
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.assignments
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.constraints
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.special_rate_days
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.reminder_logs
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.shift_swap_offers
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.sos_requests
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;

create index if not exists sites_organization_id_idx on public.sites (organization_id);
create index if not exists employees_organization_id_idx on public.employees (organization_id);
create index if not exists shift_templates_organization_id_idx on public.shift_templates (organization_id);
create index if not exists assignments_organization_date_idx on public.assignments (organization_id, date);
create index if not exists constraints_organization_date_idx on public.constraints (organization_id, date);
create index if not exists special_rate_days_organization_date_idx on public.special_rate_days (organization_id, date);
create index if not exists reminder_logs_organization_assignment_idx on public.reminder_logs (organization_id, assignment_id);
create index if not exists shift_swap_offers_organization_assignment_idx on public.shift_swap_offers (organization_id, assignment_id);
create index if not exists sos_requests_organization_status_idx on public.sos_requests (organization_id, status);

create unique index if not exists sites_id_organization_id_key
  on public.sites (id, organization_id);
create unique index if not exists employees_id_organization_id_key
  on public.employees (id, organization_id);
create unique index if not exists shift_templates_id_site_organization_key
  on public.shift_templates (id, site_id, organization_id);
create unique index if not exists assignments_id_organization_id_key
  on public.assignments (id, organization_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.shift_templates'::regclass
       and conname = 'shift_templates_site_organization_fkey'
  ) then
    alter table public.shift_templates
      add constraint shift_templates_site_organization_fkey
      foreign key (site_id, organization_id)
      references public.sites (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.assignments'::regclass
       and conname = 'assignments_site_organization_fkey'
  ) then
    alter table public.assignments
      add constraint assignments_site_organization_fkey
      foreign key (site_id, organization_id)
      references public.sites (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.assignments'::regclass
       and conname = 'assignments_template_site_organization_fkey'
  ) then
    alter table public.assignments
      add constraint assignments_template_site_organization_fkey
      foreign key (template_id, site_id, organization_id)
      references public.shift_templates (id, site_id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.assignments'::regclass
       and conname = 'assignments_employee_organization_fkey'
  ) then
    alter table public.assignments
      add constraint assignments_employee_organization_fkey
      foreign key (employee_id, organization_id)
      references public.employees (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.constraints'::regclass
       and conname = 'constraints_employee_organization_fkey'
  ) then
    alter table public.constraints
      add constraint constraints_employee_organization_fkey
      foreign key (employee_id, organization_id)
      references public.employees (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.special_rate_days'::regclass
       and conname = 'special_rate_days_site_organization_fkey'
  ) then
    alter table public.special_rate_days
      add constraint special_rate_days_site_organization_fkey
      foreign key (site_id, organization_id)
      references public.sites (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.reminder_logs'::regclass
       and conname = 'reminder_logs_assignment_organization_fkey'
  ) then
    alter table public.reminder_logs
      add constraint reminder_logs_assignment_organization_fkey
      foreign key (assignment_id, organization_id)
      references public.assignments (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.shift_swap_offers'::regclass
       and conname = 'shift_swap_offers_assignment_organization_fkey'
  ) then
    alter table public.shift_swap_offers
      add constraint shift_swap_offers_assignment_organization_fkey
      foreign key (assignment_id, organization_id)
      references public.assignments (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.shift_swap_offers'::regclass
       and conname = 'shift_swap_offers_employee_organization_fkey'
  ) then
    alter table public.shift_swap_offers
      add constraint shift_swap_offers_employee_organization_fkey
      foreign key (offered_to_employee_id, organization_id)
      references public.employees (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.sos_requests'::regclass
       and conname = 'sos_requests_site_organization_fkey'
  ) then
    alter table public.sos_requests
      add constraint sos_requests_site_organization_fkey
      foreign key (site_id, organization_id)
      references public.sites (id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.sos_requests'::regclass
       and conname = 'sos_requests_template_site_organization_fkey'
  ) then
    alter table public.sos_requests
      add constraint sos_requests_template_site_organization_fkey
      foreign key (shift_template_id, site_id, organization_id)
      references public.shift_templates (id, site_id, organization_id)
      not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.sos_requests'::regclass
       and conname = 'sos_requests_assignment_organization_fkey'
  ) then
    alter table public.sos_requests
      add constraint sos_requests_assignment_organization_fkey
      foreign key (assignment_id, organization_id)
      references public.assignments (id, organization_id)
      not valid;
  end if;

  if exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'sos_requests'
       and column_name = 'filled_by_employee_id'
  ) and not exists (
    select 1 from pg_constraint
     where conrelid = 'public.sos_requests'::regclass
       and conname = 'sos_requests_filled_by_employee_organization_fkey'
  ) then
    alter table public.sos_requests
      add constraint sos_requests_filled_by_employee_organization_fkey
      foreign key (filled_by_employee_id, organization_id)
      references public.employees (id, organization_id)
      not valid;
  end if;
end;
$$;

create or replace function public.enforce_tenant_scope()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership_org uuid;
  parent_org uuid;
  row_json jsonb;
  parent_id uuid;
begin
  if tg_op = 'UPDATE' and auth.uid() is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.organization_id is distinct from old.organization_id then
      raise exception 'A record cannot be moved between organizations';
    end if;
  end if;

  if auth.uid() is not null then
    select member.organization_id
      into membership_org
      from public.organization_members as member
     where member.user_id = auth.uid();

    if membership_org is null then
      raise exception 'An organization membership is required';
    end if;
    if new.organization_id is null then
      new.organization_id := membership_org;
    elsif new.organization_id <> membership_org then
      raise exception 'Cannot write data for another organization';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    return new;
  end if;
  if new.organization_id is not null then
    return new;
  end if;

  row_json := to_jsonb(new);
  case tg_table_name
    when 'shift_templates', 'assignments', 'special_rate_days', 'sos_requests' then
      parent_id := nullif(row_json ->> 'site_id', '')::uuid;
      if parent_id is not null then
        select site.organization_id
          into parent_org
          from public.sites as site
         where site.id = parent_id;
      end if;
    when 'constraints' then
      parent_id := nullif(row_json ->> 'employee_id', '')::uuid;
      if parent_id is not null then
        select employee.organization_id
          into parent_org
          from public.employees as employee
         where employee.id = parent_id;
      end if;
    when 'reminder_logs' then
      parent_id := nullif(row_json ->> 'assignment_id', '')::uuid;
      if parent_id is not null then
        select assignment.organization_id
          into parent_org
          from public.assignments as assignment
         where assignment.id = parent_id;
      end if;
    when 'shift_swap_offers' then
      parent_id := nullif(row_json ->> 'assignment_id', '')::uuid;
      if parent_id is not null then
        select assignment.organization_id
          into parent_org
          from public.assignments as assignment
         where assignment.id = parent_id;
      end if;
    else
      raise exception 'Tenant organization_id is required for this table';
  end case;

  if parent_org is null then
    raise exception 'Could not determine organization for new row in %', tg_table_name;
  end if;
  new.organization_id := parent_org;
  return new;
end;
$$;

create or replace function public.validate_sos_tenant_members()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1
      from unnest(new.candidate_employee_ids) as candidates(candidate_id)
      left join public.employees as employee
        on employee.id = candidate_id
       and employee.organization_id = new.organization_id
     where employee.id is null
  ) then
    raise exception 'SOS candidates must belong to the same organization';
  end if;

  if new.filled_by_employee_id is not null and not exists (
    select 1 from public.employees
     where id = new.filled_by_employee_id
       and organization_id = new.organization_id
  ) then
    raise exception 'Filled by employee belongs to another organization';
  end if;

  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'sites',
    'employees',
    'shift_templates',
    'assignments',
    'constraints',
    'special_rate_days',
    'reminder_logs',
    'shift_swap_offers',
    'sos_requests'
  ]
  loop
    execute format('drop trigger if exists tenant_01_scope_write on public.%I', table_name);
    execute format(
      'create trigger tenant_01_scope_write before insert or update on public.%I for each row execute function public.enforce_tenant_scope()',
      table_name
    );
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists tenant_scope_required on public.%I', table_name);
    execute format('drop policy if exists tenant_authenticated_access on public.%I', table_name);
    execute format(
      'create policy tenant_authenticated_access on public.%I for all to authenticated using (true) with check (true)',
      table_name
    );
    execute format(
      'create policy tenant_scope_required on public.%I as restrictive for all to public using (organization_id = public.current_organization_id()) with check (organization_id = public.current_organization_id())',
      table_name
    );
  end loop;
end;
$$;

drop trigger if exists tenant_02_validate_sos_members on public.sos_requests;
create trigger tenant_02_validate_sos_members
before insert or update of organization_id, candidate_employee_ids, filled_by_employee_id
on public.sos_requests
for each row execute function public.validate_sos_tenant_members();

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;

drop policy if exists organization_member_read on public.organizations;
create policy organization_member_read
  on public.organizations
  for select
  to authenticated
  using (id = public.current_organization_id());

drop policy if exists user_reads_own_membership on public.organization_members;
create policy user_reads_own_membership
  on public.organization_members
  for select
  to authenticated
  using (user_id = auth.uid());

grant select on public.organizations, public.organization_members to authenticated;
grant select on public.organizations, public.organization_members to service_role;
grant select, insert, update on public.organization_profiles to service_role;
