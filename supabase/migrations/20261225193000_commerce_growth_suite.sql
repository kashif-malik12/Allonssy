-- Commerce Growth Suite:
-- 1. Promo code rules (min_order, max_uses, uses_count, expires_at, first_order_only) + validation RPC + promo-aware pickup submit
-- 2. Item badges, featured & upsell flags on public.restaurant_items
-- 3. Digital Loyalty Stamp Cards (public.restaurant_loyalty_cards)
-- 4. Extra editable pages (public.restaurant_pages: about, allergens, catering, legal)
-- 5. Custom domain mapping requests (public.restaurant_custom_domains)
-- 6. Email broadcasts queue & unsubscribe tokens (public.restaurant_email_broadcasts)
begin;
set local lock_timeout = '4s';

-- 1. Promo code rules on restaurant_discounts
alter table public.restaurant_discounts
  add column if not exists code text,
  add column if not exists min_order numeric(10,2) not null default 0 check (min_order >= 0),
  add column if not exists max_uses integer check (max_uses is null or max_uses > 0),
  add column if not exists uses_count integer not null default 0 check (uses_count >= 0),
  add column if not exists expires_at date,
  add column if not exists first_order_only boolean not null default false;

create unique index if not exists idx_restaurant_discounts_store_code
  on public.restaurant_discounts (store_id, upper(code))
  where code is not null;

-- 2. Item merchandising flags (badges, featured, upsells)
alter table public.restaurant_items
  add column if not exists badge text check (badge is null or badge in ('best_seller', 'new', 'spicy', 'veg', 'halal', 'popular')),
  add column if not exists is_featured boolean not null default false,
  add column if not exists is_upsell boolean not null default false;

grant select (badge, is_featured, is_upsell) on public.restaurant_items to anon, authenticated;

create or replace function public.restaurant_owner_update_item_flags(
  p_store_id uuid,
  p_item_id uuid,
  p_badge text default null,
  p_is_featured boolean default null,
  p_is_upsell boolean default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_badge text := nullif(trim(coalesce(p_badge, '')), '');
  v_row public.restaurant_items%rowtype;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if v_badge is not null and v_badge not in ('best_seller', 'new', 'spicy', 'veg', 'halal', 'popular') then
    raise exception 'Invalid badge';
  end if;
  update public.restaurant_items
  set badge = case when p_badge is null then badge when v_badge is null then null else v_badge end,
      is_featured = coalesce(p_is_featured, is_featured),
      is_upsell = coalesce(p_is_upsell, is_upsell),
      updated_at = now()
  where id = p_item_id and store_id = p_store_id
  returning * into v_row;
  if not found then raise exception 'Item not found'; end if;
  return jsonb_build_object(
    'id', v_row.id,
    'badge', v_row.badge,
    'is_featured', v_row.is_featured,
    'is_upsell', v_row.is_upsell
  );
end $$;
revoke all on function public.restaurant_owner_update_item_flags(uuid, uuid, text, boolean, boolean) from public, anon;
grant execute on function public.restaurant_owner_update_item_flags(uuid, uuid, text, boolean, boolean) to authenticated;

-- 3. Public Promo Code validator (strictly safe, no data leakage)
create or replace function public.restaurant_validate_promo(
  p_store_id uuid,
  p_code text,
  p_subtotal numeric,
  p_phone text default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_disc public.restaurant_discounts%rowtype;
  v_sub numeric(10,2) := greatest(0, coalesce(p_subtotal, 0));
  v_amount numeric(10,2) := 0;
  v_norm_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
begin
  if v_code = '' then
    return jsonb_build_object('valid', false, 'reason', 'empty');
  end if;
  select * into v_disc
  from public.restaurant_discounts
  where store_id = p_store_id
    and is_active
    and (upper(code) = v_code or upper(name) = v_code)
  limit 1;
  if not found then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;
  if v_disc.expires_at is not null and v_disc.expires_at < current_date then
    return jsonb_build_object('valid', false, 'reason', 'expired');
  end if;
  if v_disc.max_uses is not null and v_disc.uses_count >= v_disc.max_uses then
    return jsonb_build_object('valid', false, 'reason', 'limit_reached');
  end if;
  if v_sub < coalesce(v_disc.min_order, 0) then
    return jsonb_build_object('valid', false, 'reason', 'min_order', 'min_order', v_disc.min_order);
  end if;
  if v_disc.first_order_only and v_norm_phone is not null then
    if exists(
      select 1 from public.restaurant_orders
      where store_id = p_store_id
        and status <> 'cancelled'
        and not is_refund
        and regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g') = v_norm_phone
    ) then
      return jsonb_build_object('valid', false, 'reason', 'first_order_only');
    end if;
  end if;

  if v_disc.discount_type = 'percentage' then
    v_amount := round(v_sub * least(100, greatest(0, v_disc.value)) / 100.0, 2);
  else
    v_amount := least(v_sub, round(greatest(0, v_disc.value), 2));
  end if;

  return jsonb_build_object(
    'valid', true,
    'id', v_disc.id,
    'name', v_disc.name,
    'code', coalesce(v_disc.code, upper(v_disc.name)),
    'discount_type', v_disc.discount_type,
    'value', v_disc.value,
    'discount_amount', v_amount
  );
end $$;
revoke all on function public.restaurant_validate_promo(uuid, text, numeric, text) from public;
grant execute on function public.restaurant_validate_promo(uuid, text, numeric, text) to anon, authenticated;

-- Promo-aware wrapper around existing restaurant_pickup_submit (zero regression on existing callers)
create or replace function public.restaurant_pickup_submit_promo(
  p_store_id uuid,
  p_name text,
  p_phone text,
  p_pickup text,
  p_lines jsonb,
  p_promo_code text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_res jsonb;
  v_order_id uuid;
  v_subtotal numeric(10,2);
  v_check jsonb;
  v_disc_amt numeric(10,2);
begin
  v_res := public.restaurant_pickup_submit(p_store_id, p_name, p_phone, p_pickup, p_lines);
  if p_promo_code is not null and trim(p_promo_code) <> '' then
    v_order_id := nullif(v_res->>'id', '')::uuid;
    if v_order_id is not null then
      select total_price into v_subtotal from public.restaurant_orders where id = v_order_id;
      v_check := public.restaurant_validate_promo(p_store_id, p_promo_code, v_subtotal, p_phone);
      if (v_check->>'valid')::boolean then
        v_disc_amt := (v_check->>'discount_amount')::numeric;
        update public.restaurant_orders
        set subtotal_price = v_subtotal,
            discount_name = v_check->>'name',
            discount_type = v_check->>'discount_type',
            discount_value = (v_check->>'value')::numeric,
            discount_amount = v_disc_amt,
            total_price = greatest(0, round((v_subtotal - v_disc_amt)::numeric, 2))
        where id = v_order_id and payment_status = 'pending';
        if found then
          update public.restaurant_discounts set uses_count = uses_count + 1
          where id = (v_check->>'id')::uuid;
          v_res := v_res || jsonb_build_object(
            'discount_code', v_check->>'code',
            'discount_amount', v_disc_amt,
            'total_price', greatest(0, round((v_subtotal - v_disc_amt)::numeric, 2))
          );
        end if;
      end if;
    end if;
  end if;
  return v_res;
end $$;
revoke all on function public.restaurant_pickup_submit_promo(uuid, text, text, text, jsonb, text) from public;
grant execute on function public.restaurant_pickup_submit_promo(uuid, text, text, text, jsonb, text) to anon, authenticated;

-- 4. Loyalty / Digital Stamp Cards
create table if not exists public.restaurant_loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.restaurant_stores(id) on delete cascade,
  customer_key text not null check (length(customer_key) between 3 and 180),
  customer_name text,
  customer_phone text,
  customer_email text,
  stamps integer not null default 0 check (stamps >= 0),
  total_redeemed integer not null default 0 check (total_redeemed >= 0),
  updated_at timestamptz not null default now(),
  unique (store_id, customer_key)
);

alter table public.restaurant_loyalty_cards enable row level security;
revoke all on public.restaurant_loyalty_cards from public, anon;
grant select, insert, update, delete on public.restaurant_loyalty_cards to authenticated;

drop policy if exists "Store owner loyalty access" on public.restaurant_loyalty_cards;
create policy "Store owner loyalty access"
  on public.restaurant_loyalty_cards
  for all to authenticated
  using (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true))
  with check (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

create or replace function public.restaurant_public_loyalty_lookup(p_store_id uuid, p_contact text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_raw text := lower(trim(coalesce(p_contact, '')));
  v_key text := case when position('@' in v_raw) > 0 then v_raw else nullif(regexp_replace(v_raw, '\D', '', 'g'), '') end;
  v_cfg jsonb;
  v_req integer;
  v_stamps integer := 0;
  v_redeemed integer := 0;
begin
  if v_key is null or length(v_key) < 4 then
    return jsonb_build_object('enabled', false, 'stamps', 0, 'required', 9);
  end if;
  select marketing_config->'loyalty' into v_cfg
  from public.restaurant_stores
  where id = p_store_id and is_active and website_created;
  if v_cfg is null or coalesce((v_cfg->>'enabled')::boolean, false) = false then
    return jsonb_build_object('enabled', false);
  end if;
  v_req := greatest(2, least(30, coalesce((v_cfg->>'stamps_required')::integer, 9)));
  select stamps, total_redeemed into v_stamps, v_redeemed
  from public.restaurant_loyalty_cards
  where store_id = p_store_id and customer_key = v_key;
  return jsonb_build_object(
    'enabled', true,
    'stamps', coalesce(v_stamps, 0),
    'required', v_req,
    'total_redeemed', coalesce(v_redeemed, 0),
    'reward_text', coalesce(nullif(v_cfg->>'reward_text', ''), '1 article offert')
  );
end $$;
revoke all on function public.restaurant_public_loyalty_lookup(uuid, text) from public;
grant execute on function public.restaurant_public_loyalty_lookup(uuid, text) to anon, authenticated;

create or replace function public.restaurant_owner_loyalty_stamp(
  p_store_id uuid,
  p_contact text,
  p_name text default null,
  p_delta integer default 1
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_raw text := lower(trim(coalesce(p_contact, '')));
  v_is_email boolean := position('@' in v_raw) > 0;
  v_key text := case when v_is_email then v_raw else nullif(regexp_replace(v_raw, '\D', '', 'g'), '') end;
  v_req integer := 9;
  v_row public.restaurant_loyalty_cards%rowtype;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if v_key is null or length(v_key) < 4 then raise exception 'Invalid phone or email'; end if;
  select greatest(2, least(30, coalesce((marketing_config->'loyalty'->>'stamps_required')::integer, 9)))
    into v_req from public.restaurant_stores where id = p_store_id;

  insert into public.restaurant_loyalty_cards (store_id, customer_key, customer_name, customer_email, customer_phone, stamps)
  values (p_store_id, v_key, nullif(trim(coalesce(p_name, '')), ''), case when v_is_email then v_raw else null end, case when not v_is_email then trim(p_contact) else null end, greatest(0, p_delta))
  on conflict (store_id, customer_key) do update
    set customer_name = coalesce(nullif(trim(coalesce(p_name, '')), ''), public.restaurant_loyalty_cards.customer_name),
        stamps = case when p_delta = -999 then greatest(0, public.restaurant_loyalty_cards.stamps - v_req) else greatest(0, public.restaurant_loyalty_cards.stamps + p_delta) end,
        total_redeemed = case when p_delta = -999 and public.restaurant_loyalty_cards.stamps >= v_req then public.restaurant_loyalty_cards.total_redeemed + 1 else public.restaurant_loyalty_cards.total_redeemed end,
        updated_at = now()
  returning * into v_row;

  return to_jsonb(v_row);
end $$;

create or replace function public.restaurant_owner_loyalty_list(p_store_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when restaurant_ops.can_manage_store_site(p_store_id) then
    coalesce((select jsonb_agg(to_jsonb(c) order by c.stamps desc, c.updated_at desc)
      from (select * from public.restaurant_loyalty_cards where store_id = p_store_id limit 100) c), '[]'::jsonb)
  else '[]'::jsonb end
$$;
revoke all on function public.restaurant_owner_loyalty_stamp(uuid, text, text, integer), public.restaurant_owner_loyalty_list(uuid) from public, anon;
grant execute on function public.restaurant_owner_loyalty_stamp(uuid, text, text, integer), public.restaurant_owner_loyalty_list(uuid) to authenticated;

-- 5. Extra Editable Pages (About, Allergens, Catering, Legal)
create table if not exists public.restaurant_pages (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.restaurant_stores(id) on delete cascade,
  slug text not null check (slug in ('about', 'allergens', 'catering', 'legal')),
  title text not null check (length(trim(title)) between 1 and 120),
  content text not null default '' check (length(content) <= 12000),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (store_id, slug)
);

alter table public.restaurant_pages enable row level security;
revoke all on public.restaurant_pages from public;
grant select on public.restaurant_pages to anon, authenticated;
grant insert, update, delete on public.restaurant_pages to authenticated;

drop policy if exists "Public read enabled pages" on public.restaurant_pages;
create policy "Public read enabled pages"
  on public.restaurant_pages
  for select to anon, authenticated
  using (enabled or public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

drop policy if exists "Owner write pages" on public.restaurant_pages;
create policy "Owner write pages"
  on public.restaurant_pages
  for all to authenticated
  using (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true))
  with check (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

-- 6. Custom Domain Mapping Requests
create table if not exists public.restaurant_custom_domains (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.restaurant_stores(id) on delete cascade,
  hostname text not null unique check (hostname ~ '^[a-z0-9][a-z0-9.-]{2,180}[a-z0-9]$' and hostname not like '%.allonssy.com'),
  verification_token text not null default encode(extensions.gen_random_bytes(12), 'hex'),
  status text not null default 'pending' check (status in ('pending', 'verified', 'active')),
  created_at timestamptz not null default now()
);

alter table public.restaurant_custom_domains enable row level security;
revoke all on public.restaurant_custom_domains from public, anon;
grant select, insert, delete on public.restaurant_custom_domains to authenticated;

drop policy if exists "Owner custom domain access" on public.restaurant_custom_domains;
create policy "Owner custom domain access"
  on public.restaurant_custom_domains
  for all to authenticated
  using (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true))
  with check (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

-- 7. Unsubscribe tokens + Email Broadcasts queue
alter table public.restaurant_subscribers
  add column if not exists unsubscribe_token uuid not null default gen_random_uuid();

create unique index if not exists idx_restaurant_subscribers_unsub_token
  on public.restaurant_subscribers (unsubscribe_token);

create or replace function public.restaurant_public_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.restaurant_subscribers where unsubscribe_token = p_token;
  return found;
end $$;
revoke all on function public.restaurant_public_unsubscribe(uuid) from public;
grant execute on function public.restaurant_public_unsubscribe(uuid) to anon, authenticated;

create table if not exists public.restaurant_email_broadcasts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.restaurant_stores(id) on delete cascade,
  subject text not null check (length(trim(subject)) between 1 and 160),
  body_text text not null check (length(trim(body_text)) between 1 and 8000),
  target_source text not null default 'all' check (target_source in ('all', 'newsletter', 'popup', 'checkout', 'qr', 'manual')),
  promo_code text check (promo_code is null or length(promo_code) <= 32),
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  status text not null default 'queued' check (status in ('draft', 'queued', 'sending', 'sent', 'failed')),
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.restaurant_email_broadcasts enable row level security;
revoke all on public.restaurant_email_broadcasts from public, anon;
grant select, insert, delete on public.restaurant_email_broadcasts to authenticated;

drop policy if exists "Owner broadcasts access" on public.restaurant_email_broadcasts;
create policy "Owner broadcasts access"
  on public.restaurant_email_broadcasts
  for all to authenticated
  using (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true))
  with check (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

notify pgrst, 'reload schema';
commit;
