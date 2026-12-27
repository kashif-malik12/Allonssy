-- Community Engagement Suite (2026-12-27)
-- 1. local_flash_deals + local_flash_deal_claims + atomic claim_flash_deal RPC
-- 2. user_badges + refresh_my_badges / get_user_badges / get_community_leaderboard RPCs
-- 3. local_groups + local_group_members + local_group_posts + toggle/create RPCs
-- 4. get_nearby_map_pins unified read-only map endpoint

-- =========================================================================
-- 1. Flash Local Deals & Anti-Waste Baskets
-- =========================================================================
create table if not exists public.local_flash_deals (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  store_id uuid references public.restaurant_stores(id) on delete set null,
  title text not null check (length(btrim(title)) between 3 and 120),
  description text not null default '' check (length(description) <= 800),
  deal_type text not null default 'surprise_basket' check (deal_type in ('surprise_basket', 'lunch_special', 'flash_promo')),
  original_price numeric(10,2) check (original_price is null or original_price >= 0),
  deal_price numeric(10,2) not null check (deal_price >= 0),
  quantity_total integer not null default 5 check (quantity_total between 1 and 500),
  quantity_claimed integer not null default 0 check (quantity_claimed >= 0 and quantity_claimed <= quantity_total),
  pickup_window text not null default '' check (length(pickup_window) <= 120),
  city text not null check (length(btrim(city)) between 2 and 80),
  latitude double precision,
  longitude double precision,
  image_url text,
  expires_at timestamptz not null default (now() + interval '12 hours'),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_flash_deals_active_exp
  on public.local_flash_deals(is_active, expires_at asc);

create table if not exists public.local_flash_deal_claims (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.local_flash_deals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  claim_code text not null,
  status text not null default 'reserved' check (status in ('reserved', 'picked_up', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (deal_id, user_id)
);

alter table public.local_flash_deals enable row level security;
alter table public.local_flash_deal_claims enable row level security;

drop policy if exists "Public can read active flash deals" on public.local_flash_deals;
create policy "Public can read active flash deals"
  on public.local_flash_deals for select
  using (is_active = true and expires_at > now());

drop policy if exists "Authenticated users can create flash deals" on public.local_flash_deals;
create policy "Authenticated users can create flash deals"
  on public.local_flash_deals for insert to authenticated
  with check (creator_id = auth.uid());

drop policy if exists "Creators can manage their flash deals" on public.local_flash_deals;
create policy "Creators can manage their flash deals"
  on public.local_flash_deals for update to authenticated
  using (creator_id = auth.uid())
  with check (creator_id = auth.uid());

drop policy if exists "Creators can delete their flash deals" on public.local_flash_deals;
create policy "Creators can delete their flash deals"
  on public.local_flash_deals for delete to authenticated
  using (creator_id = auth.uid());

drop policy if exists "Users read own claims or creators read deal claims" on public.local_flash_deal_claims;
create policy "Users read own claims or creators read deal claims"
  on public.local_flash_deal_claims for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.local_flash_deals d
      where d.id = deal_id and d.creator_id = auth.uid()
    )
  );

grant select on public.local_flash_deals to anon, authenticated;
grant insert, update, delete on public.local_flash_deals to authenticated;
revoke all on public.local_flash_deal_claims from anon;
grant select on public.local_flash_deal_claims to authenticated;

create or replace function public.claim_flash_deal(p_deal_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_deal public.local_flash_deals%rowtype;
  v_existing public.local_flash_deal_claims%rowtype;
  v_code text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_deal
  from public.local_flash_deals
  where id = p_deal_id and is_active = true and expires_at > now()
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'deal_unavailable');
  end if;

  select * into v_existing
  from public.local_flash_deal_claims
  where deal_id = p_deal_id and user_id = v_uid;

  if found then
    return jsonb_build_object(
      'ok', true,
      'already_claimed', true,
      'claim_code', v_existing.claim_code,
      'quantity_remaining', greatest(v_deal.quantity_total - v_deal.quantity_claimed, 0)
    );
  end if;

  if v_deal.quantity_claimed >= v_deal.quantity_total then
    return jsonb_build_object('ok', false, 'reason', 'sold_out');
  end if;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.local_flash_deal_claims (deal_id, user_id, claim_code, status)
  values (p_deal_id, v_uid, v_code, 'reserved');

  update public.local_flash_deals
  set quantity_claimed = quantity_claimed + 1
  where id = p_deal_id;

  return jsonb_build_object(
    'ok', true,
    'already_claimed', false,
    'claim_code', v_code,
    'quantity_remaining', greatest(v_deal.quantity_total - v_deal.quantity_claimed - 1, 0)
  );
end;
$$;

revoke all on function public.claim_flash_deal(uuid) from public, anon;
grant execute on function public.claim_flash_deal(uuid) to authenticated;

-- =========================================================================
-- 2. Small Neighbourhood / Street Groups
-- =========================================================================
create table if not exists public.local_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 3 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  description text not null default '' check (length(description) <= 500),
  city text not null check (length(btrim(city)) between 2 and 80),
  category text not null default 'neighbourhood' check (category in ('neighbourhood', 'residence', 'school_parents', 'mutual_aid', 'sports', 'carpool')),
  is_private boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  member_count integer not null default 0 check (member_count >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_local_groups_city_cat
  on public.local_groups(city, category, member_count desc);

create table if not exists public.local_group_members (
  group_id uuid not null references public.local_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.local_group_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.local_groups(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (length(btrim(content)) between 2 and 1500),
  created_at timestamptz not null default now()
);

create index if not exists idx_local_group_posts_group
  on public.local_group_posts(group_id, created_at desc);

alter table public.local_groups enable row level security;
alter table public.local_group_members enable row level security;
alter table public.local_group_posts enable row level security;

drop policy if exists "Anyone can read public local groups" on public.local_groups;
create policy "Anyone can read public local groups"
  on public.local_groups for select
  using (is_private = false or exists (
    select 1 from public.local_group_members m where m.group_id = id and m.user_id = auth.uid()
  ));

drop policy if exists "Authenticated users can read own group memberships" on public.local_group_members;
create policy "Authenticated users can read own group memberships"
  on public.local_group_members for select to authenticated
  using (true);

drop policy if exists "Anyone can read posts of public groups or joined groups" on public.local_group_posts;
create policy "Anyone can read posts of public groups or joined groups"
  on public.local_group_posts for select
  using (exists (
    select 1 from public.local_groups g
    where g.id = group_id
      and (g.is_private = false or exists (
        select 1 from public.local_group_members m where m.group_id = g.id and m.user_id = auth.uid()
      ))
  ));

drop policy if exists "Members can post in joined groups" on public.local_group_posts;
create policy "Members can post in joined groups"
  on public.local_group_posts for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.local_group_members m
      where m.group_id = group_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Authors can delete own group posts" on public.local_group_posts;
create policy "Authors can delete own group posts"
  on public.local_group_posts for delete to authenticated
  using (author_id = auth.uid());

grant select on public.local_groups to anon, authenticated;
grant select on public.local_group_posts to anon, authenticated;
grant insert, delete on public.local_group_posts to authenticated;
revoke all on public.local_group_members from anon;
grant select on public.local_group_members to authenticated;

create or replace function public.create_local_group(
  p_name text,
  p_description text,
  p_city text,
  p_category text default 'neighbourhood',
  p_is_private boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_slug text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if coalesce(length(btrim(p_name)), 0) < 3 then
    raise exception 'Group name too short';
  end if;

  v_slug := regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g');
  v_slug := trim(both '-' from v_slug);
  if length(v_slug) < 2 then
    v_slug := 'group';
  end if;
  v_slug := left(v_slug, 40) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  insert into public.local_groups (name, slug, description, city, category, is_private, created_by, member_count)
  values (btrim(p_name), v_slug, coalesce(btrim(p_description), ''), btrim(p_city), p_category, coalesce(p_is_private, false), v_uid, 1)
  returning id into v_id;

  insert into public.local_group_members (group_id, user_id, role)
  values (v_id, v_uid, 'owner');

  return jsonb_build_object('ok', true, 'id', v_id, 'slug', v_slug);
end;
$$;

revoke all on function public.create_local_group(text, text, text, text, boolean) from public, anon;
grant execute on function public.create_local_group(text, text, text, text, boolean) to authenticated;

create or replace function public.toggle_local_group_membership(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_joined boolean;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not exists (select 1 from public.local_groups where id = p_group_id) then
    raise exception 'Group not found';
  end if;

  if exists (select 1 from public.local_group_members where group_id = p_group_id and user_id = v_uid) then
    delete from public.local_group_members where group_id = p_group_id and user_id = v_uid;
    v_joined := false;
  else
    insert into public.local_group_members (group_id, user_id, role) values (p_group_id, v_uid, 'member');
    v_joined := true;
  end if;

  select count(*)::integer into v_count from public.local_group_members where group_id = p_group_id;
  update public.local_groups set member_count = v_count where id = p_group_id;

  return jsonb_build_object('ok', true, 'joined', v_joined, 'member_count', v_count);
end;
$$;

revoke all on function public.toggle_local_group_membership(uuid) from public, anon;
grant execute on function public.toggle_local_group_membership(uuid) to authenticated;

-- Seed 6 starter community rooms only when empty (no fake users)
insert into public.local_groups (name, slug, description, city, category, is_private, created_by, member_count)
select * from (values
  ('Entraide Évry Centre', 'entraide-evry-centre', 'Prêt d''outils, coups de main, colis et infos utiles entre voisins d''Évry.', 'Évry-Courcouronnes', 'mutual_aid', false, null::uuid, 0),
  ('Parents & Écoles Grand Paris Sud', 'parents-ecoles-gps', 'Échanges entre parents, activités mercredis/vacances et sorties familiales.', 'Évry-Courcouronnes', 'school_parents', false, null::uuid, 0),
  ('Voisins de Ris-Orangis', 'voisins-ris-orangis', 'Discussions locales, bonnes adresses, brocantes et vie de quartier à Ris-Orangis.', 'Ris-Orangis', 'neighbourhood', false, null::uuid, 0),
  ('Covoiturage RER D & Paris', 'covoiturage-rer-d-paris', 'Trajets partagés quand le RER D est perturbé ou pour les déplacements réguliers.', 'Ris-Orangis', 'carpool', false, null::uuid, 0),
  ('Sport & Running Bord de Seine', 'sport-running-seine', 'Sorties course à pied, foot et remise en forme ouverts à tous les niveaux.', 'Grigny', 'sports', false, null::uuid, 0),
  ('Résidences & Quartiers Grigny', 'residences-quartiers-grigny', 'Entraide, signalements et bons plans de proximité pour les habitants de Grigny.', 'Grigny', 'residence', false, null::uuid, 0)
) as s(name, slug, description, city, category, is_private, created_by, member_count)
where not exists (select 1 from public.local_groups);

-- =========================================================================
-- 3. Neighbour Reputation Badges & Community Leaderboard
-- =========================================================================
create table if not exists public.user_badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  badge_code text not null check (badge_code in (
    'first_post', 'active_voice', 'helpful_neighbour', 'event_goer',
    'trusted_seller', 'local_guide', 'deal_hunter', 'group_builder'
  )),
  awarded_at timestamptz not null default now(),
  unique (user_id, badge_code)
);

alter table public.user_badges enable row level security;
drop policy if exists "Anyone can read earned user badges" on public.user_badges;
create policy "Anyone can read earned user badges"
  on public.user_badges for select
  using (true);

grant select on public.user_badges to anon, authenticated;

create or replace function public.get_user_badges(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_posts int;
  v_comments int;
  v_alerts int;
  v_events int;
  v_polls int;
  v_rsvps int;
  v_votes int;
  v_sold int;
  v_good_reviews int;
  v_deals int;
  v_groups_joined int;
  v_groups_created int;
  v_result jsonb;
begin
  select count(*)::int into v_posts from public.posts where user_id = p_user_id and coalesce(external_source, '') = '';
  select count(*)::int into v_comments from public.post_comments where user_id = p_user_id;
  select count(*)::int into v_alerts from public.local_alerts where created_by = p_user_id;
  select count(*)::int into v_events from public.local_events where created_by = p_user_id;
  select count(*)::int into v_polls from public.local_polls where created_by = p_user_id;
  select count(*)::int into v_rsvps from public.local_event_rsvps where user_id = p_user_id;
  select count(*)::int into v_votes from public.local_poll_votes where user_id = p_user_id;
  select count(*)::int into v_sold from public.posts where user_id = p_user_id and post_type = 'market' and item_status = 'sold';
  select count(*)::int into v_good_reviews from public.gig_reviews where provider_id = p_user_id and rating >= 4;
  select count(*)::int into v_deals from public.local_flash_deal_claims where user_id = p_user_id;
  select count(*)::int into v_groups_joined from public.local_group_members where user_id = p_user_id;
  select count(*)::int into v_groups_created from public.local_groups where created_by = p_user_id;

  v_result := jsonb_build_array(
    jsonb_build_object('code', 'first_post', 'earned', v_posts >= 1, 'progress', least(v_posts, 1), 'target', 1),
    jsonb_build_object('code', 'active_voice', 'earned', v_posts >= 5, 'progress', least(v_posts, 5), 'target', 5),
    jsonb_build_object('code', 'helpful_neighbour', 'earned', (v_comments + v_alerts) >= 3, 'progress', least(v_comments + v_alerts, 3), 'target', 3),
    jsonb_build_object('code', 'event_goer', 'earned', (v_rsvps + v_votes) >= 1, 'progress', least(v_rsvps + v_votes, 1), 'target', 1),
    jsonb_build_object('code', 'trusted_seller', 'earned', (v_sold + v_good_reviews) >= 1, 'progress', least(v_sold + v_good_reviews, 1), 'target', 1),
    jsonb_build_object('code', 'local_guide', 'earned', (v_alerts + v_events + v_polls) >= 2, 'progress', least(v_alerts + v_events + v_polls, 2), 'target', 2),
    jsonb_build_object('code', 'deal_hunter', 'earned', v_deals >= 1, 'progress', least(v_deals, 1), 'target', 1),
    jsonb_build_object('code', 'group_builder', 'earned', (v_groups_created >= 1 or v_groups_joined >= 2), 'progress', least(case when v_groups_created >= 1 then 2 else v_groups_joined end, 2), 'target', 2)
  );

  return jsonb_build_object(
    'badges', v_result,
    'score', (v_posts * 10) + (v_comments * 5) + ((v_alerts + v_events + v_polls) * 15) + ((v_rsvps + v_votes) * 5) + ((v_sold + v_good_reviews) * 20) + (v_deals * 8) + (v_groups_joined * 5) + (v_groups_created * 15)
  );
end;
$$;

grant execute on function public.get_user_badges(uuid) to anon, authenticated;

create or replace function public.refresh_my_badges()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_data jsonb;
  v_item jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_data := public.get_user_badges(v_uid);
  for v_item in select * from jsonb_array_elements(v_data->'badges') loop
    if (v_item->>'earned')::boolean = true then
      insert into public.user_badges (user_id, badge_code)
      values (v_uid, v_item->>'code')
      on conflict (user_id, badge_code) do nothing;
    end if;
  end loop;

  return v_data;
end;
$$;

revoke all on function public.refresh_my_badges() from public, anon;
grant execute on function public.refresh_my_badges() to authenticated;

create or replace function public.get_community_leaderboard(p_city text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with scored as (
    select
      p.id,
      coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.business_name), ''), 'Voisin') as display_name,
      p.avatar_url,
      p.city,
      (
        coalesce((select count(*) from public.posts po where po.user_id = p.id and coalesce(po.external_source, '') = ''), 0) * 10
        + coalesce((select count(*) from public.post_comments c where c.user_id = p.id), 0) * 5
        + coalesce((select count(*) from public.local_alerts a where a.created_by = p.id), 0) * 15
        + coalesce((select count(*) from public.local_events e where e.created_by = p.id), 0) * 15
        + coalesce((select count(*) from public.local_polls l where l.created_by = p.id), 0) * 15
        + coalesce((select count(*) from public.local_event_rsvps r where r.user_id = p.id), 0) * 5
        + coalesce((select count(*) from public.local_poll_votes v where v.user_id = p.id), 0) * 5
        + coalesce((select count(*) from public.local_group_members gm where gm.user_id = p.id), 0) * 5
        + coalesce((select count(*) from public.local_flash_deal_claims fc where fc.user_id = p.id), 0) * 8
      )::int as score,
      coalesce((select count(*) from public.user_badges ub where ub.user_id = p.id), 0)::int as badge_count
    from public.profiles p
    where not coalesce(p.is_disabled, false)
      and not coalesce(p.is_unclaimed, false)
      and (p_city is null or p_city = 'ALL' or lower(coalesce(p.city, '')) = lower(p_city))
  )
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  from (
    select * from scored where score > 0 order by score desc, badge_count desc limit 20
  ) t;
$$;

grant execute on function public.get_community_leaderboard(text) to anon, authenticated;

-- =========================================================================
-- 4. Unified Neighborhood Map Pins RPC
-- =========================================================================
create or replace function public.get_nearby_map_pins(p_city text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with city_centers(city_name, lat, lng) as (
    values
      ('Évry-Courcouronnes', 48.6242::double precision, 2.4294::double precision),
      ('Ris-Orangis', 48.6531::double precision, 2.4150::double precision),
      ('Grigny', 48.6567::double precision, 2.3853::double precision)
  ),
  pins as (
    select
      'restaurant'::text as kind,
      p.id::text as ref_id,
      coalesce(nullif(btrim(p.business_name), ''), p.full_name, 'Restaurant') as title,
      coalesce(p.city, '') as city,
      p.latitude as lat,
      p.longitude as lng,
      ('/p/' || p.id::text) as route,
      coalesce(s.slug, '') as meta
    from public.profiles p
    left join public.restaurant_stores s on s.profile_id = p.id and s.is_active = true
    where p.is_restaurant = true
      and not coalesce(p.is_disabled, false)
      and p.latitude is not null and p.longitude is not null
      and abs(p.latitude) > 0.1
      and (p_city is null or p_city = 'ALL' or lower(coalesce(p.city, '')) = lower(p_city))
    union all
    select
      'business'::text as kind,
      p.id::text as ref_id,
      coalesce(nullif(btrim(p.business_name), ''), p.full_name, 'Pro') as title,
      coalesce(p.city, '') as city,
      p.latitude as lat,
      p.longitude as lng,
      ('/p/' || p.id::text) as route,
      ''::text as meta
    from public.profiles p
    where coalesce(p.is_restaurant, false) = false
      and (p.account_type = 'business' or p.profile_type = 'business')
      and not coalesce(p.is_disabled, false)
      and p.latitude is not null and p.longitude is not null
      and abs(p.latitude) > 0.1
      and (p_city is null or p_city = 'ALL' or lower(coalesce(p.city, '')) = lower(p_city))
    union all
    select
      'market'::text as kind,
      po.id::text as ref_id,
      coalesce(nullif(btrim(po.market_title), ''), left(po.content, 50)) as title,
      coalesce(po.location_name, '') as city,
      po.latitude as lat,
      po.longitude as lng,
      ('/marketplace/product/' || po.id::text) as route,
      coalesce(po.market_price::text, '') as meta
    from public.posts po
    where po.post_type = 'market'
      and po.visibility = 'public'
      and coalesce(po.item_status, 'available') = 'available'
      and abs(po.latitude) > 0.1
      and (p_city is null or p_city = 'ALL' or lower(coalesce(po.location_name, '')) like '%' || lower(p_city) || '%')
    union all
    select
      'flash_deal'::text as kind,
      d.id::text as ref_id,
      d.title,
      d.city,
      coalesce(d.latitude, cc.lat + ((hashtext(d.id::text) % 90) * 0.0001)) as lat,
      coalesce(d.longitude, cc.lng + (((hashtext(d.id::text || 'x') % 90)) * 0.0001)) as lng,
      '/flash-deals'::text as route,
      (d.deal_price::text || ' €') as meta
    from public.local_flash_deals d
    left join city_centers cc on lower(cc.city_name) = lower(d.city)
    where d.is_active = true
      and d.expires_at > now()
      and (d.latitude is not null or cc.lat is not null)
      and (p_city is null or p_city = 'ALL' or lower(d.city) = lower(p_city))
    union all
    select
      'event'::text as kind,
      e.id::text as ref_id,
      e.title,
      e.city,
      cc.lat + ((hashtext(e.id::text) % 80) * 0.0001) as lat,
      cc.lng + (((hashtext(e.id::text || 'e') % 80)) * 0.0001) as lng,
      '/local-hub?tab=1'::text as route,
      coalesce(e.venue, '') as meta
    from public.local_events e
    join city_centers cc on lower(cc.city_name) = lower(e.city)
    where e.status = 'published'
      and e.starts_at >= now() - interval '6 hours'
      and (p_city is null or p_city = 'ALL' or lower(e.city) = lower(p_city))
    union all
    select
      'alert'::text as kind,
      a.id::text as ref_id,
      a.title,
      a.city,
      cc.lat + ((hashtext(a.id::text) % 80) * 0.0001) as lat,
      cc.lng + (((hashtext(a.id::text || 'a') % 80)) * 0.0001) as lng,
      '/local-hub?tab=0'::text as route,
      a.severity as meta
    from public.local_alerts a
    join city_centers cc on lower(cc.city_name) = lower(a.city)
    where a.active = true
      and a.expires_at > now()
      and (p_city is null or p_city = 'ALL' or lower(a.city) = lower(p_city))
  )
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  from (select * from pins limit 250) t;
$$;

grant execute on function public.get_nearby_map_pins(text) to anon, authenticated;
