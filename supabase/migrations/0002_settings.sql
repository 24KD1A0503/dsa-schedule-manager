alter table public.schedule_state
  add column if not exists rest_days int[] not null default '{}',
  add column if not exists grace_minutes int not null default 0 check (grace_minutes between 0 and 120),
  add column if not exists day_start_hour int not null default 0 check (day_start_hour between 0 and 8);
