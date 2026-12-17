-- Apapachos: database setup. Paste this whole file into Supabase → SQL Editor → Run.
-- Before running, replace YOUR_EMAIL@example.com (near the bottom) with the email you'll use for the admin dashboard.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Who can open the admin dashboard
create table if not exists public.admins (
  email text primary key
);

-- Her whole learning state (cards, XP, streak...) as one JSON document
create table if not exists public.learner_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- One row per day she practices (used by the dashboard chart and to skip reminders)
create table if not exists public.daily_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  cards int not null default 0,
  new_words int not null default 0,
  memrise boolean not null default false,
  completed boolean not null default false,
  xp int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- Messages you write in the dashboard
create table if not exists public.messages (
  id bigserial primary key,
  body text not null,
  pin_date date,          -- show on this exact date (optional)
  shown_on date,          -- set when she receives it
  created_at timestamptz not null default now()
);

-- Her phone's push-notification subscription
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  sub jsonb not null,
  tz text not null default 'America/Toronto',
  last_sent date,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt()->>'email','')));
$$;

alter table public.admins enable row level security;
alter table public.learner_state enable row level security;
alter table public.daily_log enable row level security;
alter table public.messages enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "admins read" on public.admins;
create policy "admins read" on public.admins for select using (public.is_admin());

drop policy if exists "own state" on public.learner_state;
create policy "own state" on public.learner_state for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "admin reads state" on public.learner_state;
create policy "admin reads state" on public.learner_state for select using (public.is_admin());

drop policy if exists "own log" on public.daily_log;
create policy "own log" on public.daily_log for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "admin reads log" on public.daily_log;
create policy "admin reads log" on public.daily_log for select using (public.is_admin());

drop policy if exists "admin manages messages" on public.messages;
create policy "admin manages messages" on public.messages for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "own subs" on public.push_subscriptions;
create policy "own subs" on public.push_subscriptions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "admin reads subs" on public.push_subscriptions;
create policy "admin reads subs" on public.push_subscriptions for select using (public.is_admin());

-- Gives her today's message: a message pinned to today, otherwise the next one in the queue.
-- Calling it again the same day returns the same message.
create or replace function public.claim_daily_message(p_day date) returns text
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if auth.uid() is null then return null; end if;
  select * into m from messages where shown_on = p_day order by pin_date nulls last, id limit 1;
  if found then return m.body; end if;
  select * into m from messages where pin_date = p_day and shown_on is null order by id limit 1;
  if not found then
    select * into m from messages where pin_date is null and shown_on is null order by id limit 1;
  end if;
  if not found then return null; end if;
  update messages set shown_on = p_day where id = m.id;
  return m.body;
end $$;
grant execute on function public.claim_daily_message(date) to authenticated;
grant execute on function public.is_admin() to authenticated;

-- >>> Replace with YOUR email <<<
insert into public.admins(email) values ('YOUR_EMAIL@example.com') on conflict do nothing;
