alter table public.sites
  add column if not exists reminder_enabled boolean not null default false,
  add column if not exists reminder_mode text not null default 'BEFORE_SHIFT'
    check (reminder_mode in ('BEFORE_SHIFT', 'DAY_BEFORE_FIXED')),
  add column if not exists reminder_offset_minutes integer not null default 60
    check (reminder_offset_minutes in (30, 60, 120, 180, 240)),
  add column if not exists reminder_fixed_time time not null default '20:00',
  add column if not exists reminder_template text not null default
    'שלום {{name}}, תזכורת למשמרת {{shift}} באתר {{site}} בתאריך {{date}} בשעה {{start_time}}.';

create table if not exists public.reminder_logs (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique
    references public.assignments(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.reminder_logs enable row level security;
revoke all on public.reminder_logs from anon, authenticated;
grant all on public.reminder_logs to service_role;
