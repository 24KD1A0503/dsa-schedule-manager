alter table public.schedule_state add column if not exists refill boolean not null default false;
