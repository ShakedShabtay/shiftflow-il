create or replace function public.delete_employee_with_unstarted_assignments(
  p_employee_id uuid,
  p_organization_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1
    from public.employees as employee
   where employee.id = p_employee_id
     and employee.organization_id = p_organization_id
   for update;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = 'Employee not found in this organization';
  end if;

  perform 1
    from public.assignments as assignment
   where assignment.employee_id = p_employee_id
     and assignment.organization_id = p_organization_id
   for update;

  if exists (
    select 1
      from public.assignments as assignment
     where assignment.employee_id = p_employee_id
       and assignment.organization_id = p_organization_id
       and (
         assignment.actual_start_at is not null
         or assignment.actual_start is not null
         or assignment.actual_end_at is not null
         or assignment.actual_end is not null
       )
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'לא ניתן למחוק עובד עם היסטוריית משמרות שבוצעו';
  end if;

  delete from public.constraints
   where employee_id = p_employee_id
     and organization_id = p_organization_id;

  delete from public.shift_swap_offers
   where offered_to_employee_id = p_employee_id
     and organization_id = p_organization_id;

  update public.sos_requests
     set filled_by_employee_id = null
   where filled_by_employee_id = p_employee_id
     and organization_id = p_organization_id;

  update public.assignments
     set employee_id = null
   where employee_id = p_employee_id
     and organization_id = p_organization_id
     and actual_start_at is null
     and actual_start is null;

  delete from public.employees
   where id = p_employee_id
     and organization_id = p_organization_id;

  return true;
end;
$$;

revoke all on function public.delete_employee_with_unstarted_assignments(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.delete_employee_with_unstarted_assignments(uuid, uuid)
  to service_role;
