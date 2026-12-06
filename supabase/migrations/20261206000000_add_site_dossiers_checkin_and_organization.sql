alter table public.sites
  add column if not exists address text,
  add column if not exists gate_code text,
  add column if not exists alarm_code text,
  add column if not exists procedures text,
  add column if not exists contacts jsonb not null default '[]'::jsonb,
  add column if not exists asset_paths text[] not null default '{}',
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists geofence_radius_meters integer not null default 150;

alter table public.assignments
  add column if not exists checkin_token text,
  add column if not exists checkin_latitude double precision,
  add column if not exists checkin_longitude double precision,
  add column if not exists checkin_distance_meters double precision,
  add column if not exists checkout_latitude double precision,
  add column if not exists checkout_longitude double precision,
  add column if not exists checkout_distance_meters double precision;

update public.assignments
   set checkin_token = gen_random_uuid()::text
 where checkin_token is null;

alter table public.assignments
  alter column checkin_token set default gen_random_uuid()::text,
  alter column checkin_token set not null;

create unique index if not exists assignments_checkin_token_key
  on public.assignments (checkin_token);

create table if not exists public.organization_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_name text not null default '',
  contact_phone text not null default '',
  max_employees integer not null default 10 check (max_employees >= 0),
  updated_at timestamptz not null default now()
);

alter table public.organization_profiles enable row level security;

drop policy if exists "Users manage their organization profile" on public.organization_profiles;
create policy "Users manage their organization profile"
  on public.organization_profiles
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.organization_profiles to authenticated;

insert into storage.buckets (id, name, public)
values ('site-assets', 'site-assets', false)
on conflict (id) do update set public = false;

drop policy if exists "Users access their site assets" on storage.objects;
create policy "Users access their site assets"
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'site-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'site-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
