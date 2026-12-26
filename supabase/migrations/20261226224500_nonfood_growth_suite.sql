-- Non-Food Growth Suite (2026-12-26)
-- 1. Pro sites live quote/booking leads (public.pro_leads) + trust columns
-- 2. Marketplace saved search alerts (public.saved_search_alerts)
-- 3. Automatic price-drop notifications trigger for saved_posts
-- 4. Gigs completed-job reviews (public.gig_reviews)
-- 5. 1-tap neighbourhood polls & topic groups (local_polls, local_poll_options, local_poll_votes)
-- 6. Monetization foundations (posts.featured_until, public.local_sponsors)

-- 1. Pro site trust & booking fields
alter table restaurant_ops.pro_sites
  add column if not exists has_decennale boolean not null default false,
  add column if not exists response_time_label text not null default '< 2h',
  add column if not exists booking_enabled boolean not null default true;

create table if not exists public.pro_leads (
  id uuid primary key default gen_random_uuid(),
  site_slug text not null check (length(btrim(site_slug)) between 2 and 80),
  kind text not null default 'quote' check (kind in ('quote', 'booking')),
  customer_name text not null check (length(btrim(customer_name)) between 2 and 120),
  customer_phone text not null default '' check (length(customer_phone) <= 40),
  customer_email text not null default '' check (length(customer_email) <= 180),
  preferred_slot text not null default '' check (length(preferred_slot) <= 80),
  message text not null default '' check (length(message) <= 2000),
  photo_url text,
  status text not null default 'new' check (status in ('new', 'quoted', 'accepted', 'closed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_pro_leads_slug_created
  on public.pro_leads(site_slug, created_at desc);

alter table public.pro_leads enable row level security;
revoke all on public.pro_leads from public, anon, authenticated;

create or replace function public.pro_submit_lead(
  p_slug text,
  p_kind text,
  p_name text,
  p_phone text default '',
  p_email text default '',
  p_slot text default '',
  p_message text default '',
  p_photo_url text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_slug text := lower(btrim(coalesce(p_slug, '')));
  v_recent integer;
  v_id uuid;
  v_photo text := nullif(btrim(coalesce(p_photo_url, '')), '');
begin
  if not exists (select 1 from restaurant_ops.pro_sites where slug = v_clean_slug and enabled = true) then
    raise exception 'Professional site not found';
  end if;
  if length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'Name is required';
  end if;
  if length(btrim(coalesce(p_phone, ''))) < 4 and length(btrim(coalesce(p_email, ''))) < 5 then
    raise exception 'Phone or email is required';
  end if;
  if p_kind not in ('quote', 'booking') then
    raise exception 'Invalid request kind';
  end if;
  if v_photo is not null and v_photo !~ '^https://' then
    v_photo := null;
  end if;

  select count(*) into v_recent
  from public.pro_leads
  where site_slug = v_clean_slug and created_at > now() - interval '10 minutes';
  if v_recent >= 20 then
    raise exception 'Too many requests. Please try again shortly.';
  end if;

  insert into public.pro_leads(site_slug, kind, customer_name, customer_phone, customer_email, preferred_slot, message, photo_url)
  values (
    v_clean_slug,
    p_kind,
    left(btrim(p_name), 120),
    left(btrim(coalesce(p_phone, '')), 40),
    left(btrim(coalesce(p_email, '')), 180),
    left(btrim(coalesce(p_slot, '')), 80),
    left(btrim(coalesce(p_message, '')), 2000),
    v_photo
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

revoke all on function public.pro_submit_lead(text, text, text, text, text, text, text, text) from public;
grant execute on function public.pro_submit_lead(text, text, text, text, text, text, text, text) to anon, authenticated;

create or replace function public.pro_owner_list_leads(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clean_slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if auth.uid() is null or not exists (
    select 1 from restaurant_ops.pro_sites where slug = v_clean_slug and profile_id = auth.uid()
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(l.*) order by l.created_at desc)
    from (select * from public.pro_leads where site_slug = v_clean_slug order by created_at desc limit 100) l
  ), '[]'::jsonb);
end $$;

revoke all on function public.pro_owner_list_leads(text) from public, anon;
grant execute on function public.pro_owner_list_leads(text) to authenticated;

create or replace function public.pro_owner_update_lead_status(
  p_slug text,
  p_lead_id uuid,
  p_status text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if auth.uid() is null or not exists (
    select 1 from restaurant_ops.pro_sites where slug = v_clean_slug and profile_id = auth.uid()
  ) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_status not in ('new', 'quoted', 'accepted', 'closed') then
    raise exception 'Invalid status';
  end if;

  update public.pro_leads set status = p_status
  where id = p_lead_id and site_slug = v_clean_slug;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

revoke all on function public.pro_owner_update_lead_status(text, uuid, text) from public, anon;
grant execute on function public.pro_owner_update_lead_status(text, uuid, text) to authenticated;

-- 2. Marketplace Saved Search Alerts
create table if not exists public.saved_search_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  keyword text not null default '' check (length(keyword) <= 80),
  category text,
  city text,
  max_price numeric(10,2) check (max_price is null or max_price >= 0),
  free_only boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_saved_search_alerts_user
  on public.saved_search_alerts(user_id, created_at desc);

alter table public.saved_search_alerts enable row level security;
revoke all on public.saved_search_alerts from public, anon;
grant select, insert, update, delete on public.saved_search_alerts to authenticated;

drop policy if exists "Users manage own search alerts" on public.saved_search_alerts;
create policy "Users manage own search alerts"
  on public.saved_search_alerts for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 3. Automatic Price-Drop Notification Trigger
create or replace function public.notify_saved_post_price_drop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if NEW.market_price is not null
     and OLD.market_price is not null
     and OLD.market_price > 0
     and NEW.market_price < OLD.market_price then
    insert into public.notifications(recipient_id, actor_id, type, post_id, data)
    select
      sp.user_id,
      NEW.user_id,
      'price_drop',
      NEW.id,
      jsonb_build_object(
        'old_price', OLD.market_price,
        'new_price', NEW.market_price,
        'title', left(coalesce(NEW.market_title, NEW.content, ''), 80)
      )
    from public.saved_posts sp
    where sp.post_id = NEW.id
      and sp.user_id <> NEW.user_id;
  end if;
  return NEW;
end $$;

drop trigger if exists trg_notify_saved_post_price_drop on public.posts;
create trigger trg_notify_saved_post_price_drop
  after update of market_price on public.posts
  for each row execute function public.notify_saved_post_price_drop();

-- 4. Gigs & Mutual Help Reviews
create table if not exists public.gig_reviews (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  provider_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (length(comment) <= 800),
  created_at timestamptz not null default now(),
  unique (post_id, reviewer_id)
);

alter table public.gig_reviews enable row level security;
revoke all on public.gig_reviews from public, anon;
grant select on public.gig_reviews to anon, authenticated;

drop policy if exists "Anyone can read gig reviews" on public.gig_reviews;
create policy "Anyone can read gig reviews"
  on public.gig_reviews for select using (true);

create or replace function public.submit_gig_review(
  p_post_id uuid,
  p_rating integer,
  p_comment text default ''
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_provider uuid;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_rating not between 1 and 5 then raise exception 'Rating must be 1 to 5'; end if;
  select user_id into v_provider from public.posts where id = p_post_id;
  if v_provider is null then raise exception 'Gig not found'; end if;
  if v_provider = v_uid then raise exception 'You cannot review your own listing'; end if;

  insert into public.gig_reviews(post_id, reviewer_id, provider_id, rating, comment)
  values (p_post_id, v_uid, v_provider, p_rating, left(btrim(coalesce(p_comment, '')), 800))
  on conflict (post_id, reviewer_id)
  do update set rating = excluded.rating, comment = excluded.comment;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.submit_gig_review(uuid, integer, text) from public, anon;
grant execute on function public.submit_gig_review(uuid, integer, text) to authenticated;

-- 5. 1-Tap Neighbourhood Polls & Topic Groups
create table if not exists public.local_polls (
  id uuid primary key default gen_random_uuid(),
  question text not null check (length(btrim(question)) between 5 and 200),
  city text not null check (length(btrim(city)) between 2 and 80),
  topic text not null default 'general' check (topic in ('general', 'parents', 'sport', 'students', 'residence')),
  created_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now()
);

create table if not exists public.local_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.local_polls(id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 80),
  vote_count integer not null default 0 check (vote_count >= 0),
  sort_order integer not null default 0
);

create table if not exists public.local_poll_votes (
  poll_id uuid not null references public.local_polls(id) on delete cascade,
  option_id uuid not null references public.local_poll_options(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

alter table public.local_polls enable row level security;
alter table public.local_poll_options enable row level security;
alter table public.local_poll_votes enable row level security;

revoke all on public.local_polls, public.local_poll_options, public.local_poll_votes from public, anon;
grant select on public.local_polls, public.local_poll_options to anon, authenticated;
grant select on public.local_poll_votes to authenticated;

drop policy if exists "Anyone reads active polls" on public.local_polls;
create policy "Anyone reads active polls" on public.local_polls for select using (expires_at > now());
drop policy if exists "Anyone reads poll options" on public.local_poll_options;
create policy "Anyone reads poll options" on public.local_poll_options for select using (true);
drop policy if exists "Users read own votes" on public.local_poll_votes;
create policy "Users read own votes" on public.local_poll_votes for select to authenticated using (user_id = auth.uid());

create or replace function public.create_local_poll(
  p_question text,
  p_city text,
  p_topic text default 'general',
  p_options text[] default array[]::text[]
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_poll_id uuid;
  v_opt text;
  v_i integer := 0;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if coalesce(array_length(p_options, 1), 0) not between 2 and 6 then
    raise exception 'Provide between 2 and 6 poll options';
  end if;
  insert into public.local_polls(question, city, topic, created_by)
  values (left(btrim(p_question), 200), left(btrim(p_city), 80), coalesce(nullif(p_topic, ''), 'general'), v_uid)
  returning id into v_poll_id;

  foreach v_opt in array p_options loop
    if length(btrim(coalesce(v_opt, ''))) > 0 then
      insert into public.local_poll_options(poll_id, label, sort_order)
      values (v_poll_id, left(btrim(v_opt), 80), v_i);
      v_i := v_i + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'poll_id', v_poll_id);
end $$;

revoke all on function public.create_local_poll(text, text, text, text[]) from public, anon;
grant execute on function public.create_local_poll(text, text, text, text[]) to authenticated;

create or replace function public.vote_local_poll(
  p_poll_id uuid,
  p_option_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from public.local_poll_options where id = p_option_id and poll_id = p_poll_id) then
    raise exception 'Invalid poll option';
  end if;

  insert into public.local_poll_votes(poll_id, option_id, user_id)
  values (p_poll_id, p_option_id, v_uid)
  on conflict (poll_id, user_id) do update set option_id = excluded.option_id;

  update public.local_poll_options o
  set vote_count = (select count(*) from public.local_poll_votes v where v.option_id = o.id)
  where o.poll_id = p_poll_id;

  return jsonb_build_object(
    'ok', true,
    'selected_option_id', p_option_id,
    'options', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'vote_count', vote_count) order by sort_order)
      from public.local_poll_options where poll_id = p_poll_id
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.vote_local_poll(uuid, uuid) from public, anon;
grant execute on function public.vote_local_poll(uuid, uuid) to authenticated;

-- 6. Monetization Foundations (Featured boosts & local sponsors)
alter table public.posts
  add column if not exists featured_until timestamptz;

create table if not exists public.local_sponsors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 100),
  city text not null default 'ALL',
  tagline text not null default '',
  target_url text not null check (target_url ~ '^https://'),
  active_until timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.local_sponsors enable row level security;
revoke all on public.local_sponsors from public, anon, authenticated;
grant select on public.local_sponsors to anon, authenticated;
drop policy if exists "Anyone reads active sponsors" on public.local_sponsors;
create policy "Anyone reads active sponsors" on public.local_sponsors for select using (active_until > now());

notify pgrst, 'reload schema';

-- Ensure notifications_type_check allows 'price_drop'
do $$
declare
  v_def text;
  v_new text;
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c join pg_class t on c.conrelid=t.oid
  where t.relname='notifications' and c.conname='notifications_type_check';
  if v_def is not null and v_def not like '%price_drop%' then
    v_new := regexp_replace(v_def, '\]\)', ', ''price_drop''::text])');
    execute 'alter table public.notifications drop constraint notifications_type_check';
    execute 'alter table public.notifications add constraint notifications_type_check ' || v_new;
  end if;
end $$;

-- Harden notify_saved_post_price_drop against orphaned auth.users without profile rows
create or replace function public.notify_saved_post_price_drop()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if NEW.market_price is not null and OLD.market_price is not null and OLD.market_price > 0 and NEW.market_price < OLD.market_price then
    insert into public.notifications(recipient_id, actor_id, type, post_id, data)
    select sp.user_id, NEW.user_id, 'price_drop', NEW.id,
      jsonb_build_object('old_price', OLD.market_price, 'new_price', NEW.market_price, 'title', left(coalesce(NEW.market_title, NEW.content, ''), 80))
    from public.saved_posts sp
    join public.profiles rp on rp.id = sp.user_id
    join public.profiles ap on ap.id = NEW.user_id
    where sp.post_id = NEW.id and sp.user_id <> NEW.user_id;
  end if;
  return NEW;
end $$;
