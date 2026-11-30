create table if not exists public.special_rate_days (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  name text not null check (length(trim(name)) > 0),
  rate_multiplier numeric(3, 2) not null
    check (rate_multiplier in (1.25, 1.50, 2.00)),
  site_id uuid references public.sites(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists special_rate_days_date_site_idx
  on public.special_rate_days (date, site_id);

alter table public.special_rate_days enable row level security;

grant select, insert, delete on public.special_rate_days to authenticated;

create policy "Authenticated users can view special rate days"
  on public.special_rate_days
  for select
  to authenticated
  using (true);

create policy "Authenticated users can add special rate days"
  on public.special_rate_days
  for insert
  to authenticated
  with check (true);

create policy "Authenticated users can delete special rate days"
  on public.special_rate_days
  for delete
  to authenticated
  using (true);
