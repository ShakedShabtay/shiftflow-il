grant select on public.organizations, public.organization_members to service_role;

do $$
begin
  if to_regclass('public.organization_profiles') is not null then
    execute 'grant select, insert, update on public.organization_profiles to service_role';
  end if;
end;
$$;
