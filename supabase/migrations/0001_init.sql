-- DSA Schedule Manager schema. Roadmap itself is NOT stored here: only user progress.
create table public.schedule_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  roadmap_slug text not null default 'crack-dsa',
  start_date date,                                  -- null = roadmap's original start
  timezone text not null default 'Asia/Kolkata',
  projected_finish date,                            -- cache of engine output
  delay_days int not null default 0,                -- cache of engine output
  updated_at timestamptz not null default now()
);
create table public.task_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id bigint not null,
  completed_at timestamptz,                         -- real completion instant (null = not done)
  starred boolean not null default false,
  note text not null default '',
  resource_url text,
  updated_at timestamptz not null default now(),
  primary key (user_id, task_id)
);
create table public.completion_events (             -- append-only audit log
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id bigint not null,
  action text not null check (action in ('complete','undo')),
  occurred_at timestamptz not null default now()
);
create index on public.completion_events (user_id, occurred_at);

alter table public.schedule_state enable row level security;
alter table public.task_progress enable row level security;
alter table public.completion_events enable row level security;
create policy own_state on public.schedule_state for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_progress on public.task_progress for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_events on public.completion_events for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
