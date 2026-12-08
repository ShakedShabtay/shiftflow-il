alter table public.reminder_logs
  add column if not exists kind text not null default 'SCHEDULED'
    check (kind in ('SCHEDULED', 'T_MINUS_2H'));

alter table public.reminder_logs
  drop constraint if exists reminder_logs_assignment_id_key;

create unique index if not exists reminder_logs_assignment_kind_key
  on public.reminder_logs (assignment_id, kind);

alter table public.employees
  add column if not exists phone_last9 text generated always as (
    right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 9)
  ) stored;

create index if not exists employees_phone_last9_active_idx
  on public.employees (phone_last9)
  where is_active = true;
