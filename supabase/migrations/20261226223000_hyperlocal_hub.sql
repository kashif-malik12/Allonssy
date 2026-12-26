-- Hyper-Local Community Hub (2026-12-26)
-- 1. local_alerts: RER D/transit, utility/roadworks, mairie notices, lost pets & urgent help
-- 2. local_events + local_event_rsvps: neighbourhood events, brocantes & markets with 1-tap RSVP

create table if not exists public.local_alerts (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('rer_d', 'bus', 'roadworks', 'water', 'power', 'mairie', 'lost_pet', 'urgent_help')),
  severity text not null default 'info' check (severity in ('info', 'warning', 'urgent')),
  city text not null check (length(btrim(city)) between 2 and 80),
  title text not null check (length(btrim(title)) between 3 and 140),
  body text not null default '' check (length(body) <= 1000),
  created_by uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  expires_at timestamptz not null default (now() + interval '48 hours'),
  created_at timestamptz not null default now()
);

create index if not exists idx_local_alerts_active_city
  on public.local_alerts(active, city, created_at desc);

alter table public.local_alerts enable row level security;
drop policy if exists "Anyone can read active local alerts" on public.local_alerts;
create policy "Anyone can read active local alerts"
  on public.local_alerts for select
  using (active = true and expires_at > now());

drop policy if exists "Authenticated users can post local alerts" on public.local_alerts;
create policy "Authenticated users can post local alerts"
  on public.local_alerts for insert to authenticated
  with check (created_by = auth.uid() and category in ('lost_pet', 'urgent_help', 'roadworks', 'bus', 'rer_d', 'water', 'power'));

drop policy if exists "Owners can manage their alerts" on public.local_alerts;
create policy "Owners can manage their alerts"
  on public.local_alerts for update to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid());

grant select on public.local_alerts to anon, authenticated;
grant insert, update on public.local_alerts to authenticated;

-- Local Events & Brocantes Calendar
create table if not exists public.local_events (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'community' check (category in ('market', 'brocante', 'mairie', 'sport', 'family', 'community')),
  city text not null check (length(btrim(city)) between 2 and 80),
  venue text not null default '' check (length(venue) <= 160),
  title text not null check (length(btrim(title)) between 3 and 140),
  description text not null default '' check (length(description) <= 2000),
  starts_at timestamptz not null,
  ends_at timestamptz,
  is_free boolean not null default true,
  rsvp_count integer not null default 0 check (rsvp_count >= 0),
  created_by uuid references auth.users(id) on delete set null,
  status text not null default 'published' check (status in ('published', 'cancelled', 'hidden')),
  created_at timestamptz not null default now()
);

create index if not exists idx_local_events_upcoming
  on public.local_events(status, starts_at asc);

alter table public.local_events enable row level security;
drop policy if exists "Anyone can read published local events" on public.local_events;
create policy "Anyone can read published local events"
  on public.local_events for select
  using (status = 'published');

drop policy if exists "Authenticated users can create local events" on public.local_events;
create policy "Authenticated users can create local events"
  on public.local_events for insert to authenticated
  with check (created_by = auth.uid() and status = 'published');

drop policy if exists "Owners can update their local events" on public.local_events;
create policy "Owners can update their local events"
  on public.local_events for update to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid());

grant select on public.local_events to anon, authenticated;
grant insert, update on public.local_events to authenticated;

-- RSVPs
create table if not exists public.local_event_rsvps (
  event_id uuid not null references public.local_events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

alter table public.local_event_rsvps enable row level security;
drop policy if exists "Users can read their own RSVPs" on public.local_event_rsvps;
create policy "Users can read their own RSVPs"
  on public.local_event_rsvps for select to authenticated
  using (user_id = auth.uid());

grant select on public.local_event_rsvps to authenticated;

-- Toggle RSVP securely and update counter atomically
create or replace function public.toggle_local_event_rsvp(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_exists boolean;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.local_events where id = p_event_id and status = 'published') then
    raise exception 'Event not found';
  end if;

  select exists(
    select 1 from public.local_event_rsvps where event_id = p_event_id and user_id = v_uid
  ) into v_exists;

  if v_exists then
    delete from public.local_event_rsvps where event_id = p_event_id and user_id = v_uid;
  else
    insert into public.local_event_rsvps(event_id, user_id) values (p_event_id, v_uid);
  end if;

  select count(*) into v_count from public.local_event_rsvps where event_id = p_event_id;
  update public.local_events set rsvp_count = v_count where id = p_event_id;

  return jsonb_build_object('going', not v_exists, 'rsvp_count', v_count);
end $$;

revoke all on function public.toggle_local_event_rsvp(uuid) from public, anon;
grant execute on function public.toggle_local_event_rsvp(uuid) to authenticated;

notify pgrst, 'reload schema';

-- Defense-in-depth: explicitly revoke write table privileges from anon
revoke insert, update, delete on public.local_alerts, public.local_events, public.local_event_rsvps from anon;
