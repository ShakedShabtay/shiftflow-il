alter table public.employees
  add column if not exists is_veteran boolean not null default false;

alter table public.sites
  add column if not exists agenda_policy jsonb;
