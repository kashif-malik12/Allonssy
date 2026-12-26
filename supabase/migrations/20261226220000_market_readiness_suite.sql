-- Market Readiness Suite (2026-12-26)
-- 1. Pickup time slots, WhatsApp confirmation, Stripe online payment readiness & onboarding checklist on restaurant_stores
-- 2. Order tracking token & slot timestamp on restaurant_orders
-- 3. Self-hosted client error logging (public.client_error_logs + rate-limited RPC)
-- 4. Bulk menu import RPC & operations settings RPC (owner-isolated via restaurant_ops.can_manage_store_site)
-- 5. Token-gated order status lookup & slot availability RPC

alter table public.restaurant_stores
  add column if not exists online_payments_enabled boolean not null default false,
  add column if not exists stripe_account_id text,
  add column if not exists stripe_connect_status text not null default 'not_connected',
  add column if not exists pickup_slots_enabled boolean not null default true,
  add column if not exists pickup_slot_interval_min integer not null default 15,
  add column if not exists pickup_max_orders_per_slot integer not null default 6,
  add column if not exists whatsapp_number text,
  add column if not exists onboarding_checklist_state jsonb not null default '{}'::jsonb;

alter table public.restaurant_orders
  add column if not exists stripe_checkout_session_id text,
  add column if not exists order_tracking_token uuid not null default gen_random_uuid(),
  add column if not exists pickup_slot_at timestamptz;

create unique index if not exists idx_restaurant_orders_tracking_token
  on public.restaurant_orders(order_tracking_token);

create index if not exists idx_restaurant_orders_slot_lookup
  on public.restaurant_orders(store_id, pickup_slot_at)
  where pickup_slot_at is not null;

-- Self-hosted lightweight client error log (Sentry alternative)
create table if not exists public.client_error_logs (
  id uuid primary key default gen_random_uuid(),
  source text not null check (length(source) between 1 and 60),
  store_slug text,
  severity text not null default 'error' check (severity in ('warn', 'error', 'fatal')),
  message text not null check (length(message) between 1 and 500),
  stack text,
  page_url text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists idx_client_error_logs_created_at
  on public.client_error_logs(created_at desc);

alter table public.client_error_logs enable row level security;
revoke all on public.client_error_logs from public, anon, authenticated;

create or replace function public.report_client_error(
  p_source text,
  p_message text,
  p_stack text default null,
  p_page_url text default null,
  p_store_slug text default null,
  p_severity text default 'error',
  p_user_agent text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent integer;
  v_sev text := lower(coalesce(p_severity, 'error'));
begin
  if length(btrim(coalesce(p_message, ''))) = 0 then
    return;
  end if;
  if v_sev not in ('warn', 'error', 'fatal') then
    v_sev := 'error';
  end if;
  -- Global burst cap: max 40 errors per minute to protect disk/DB
  select count(*) into v_recent
  from public.client_error_logs
  where created_at > now() - interval '1 minute';
  if v_recent >= 40 then
    return;
  end if;

  insert into public.client_error_logs(source, store_slug, severity, message, stack, page_url, user_agent)
  values (
    left(coalesce(nullif(btrim(p_source), ''), 'web'), 60),
    left(nullif(btrim(p_store_slug), ''), 80),
    v_sev,
    left(btrim(p_message), 500),
    left(nullif(p_stack, ''), 2000),
    left(nullif(p_page_url, ''), 500),
    left(nullif(p_user_agent, ''), 300)
  );
end $$;

revoke all on function public.report_client_error(text, text, text, text, text, text, text) from public;
grant execute on function public.report_client_error(text, text, text, text, text, text, text) to anon, authenticated;

-- Public pickup time slots (respecting Paris timezone, interval & max orders per slot)
create or replace function public.restaurant_get_pickup_slots(
  p_store_id uuid,
  p_lang text default 'fr'
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.restaurant_stores%rowtype;
  v_interval integer;
  v_prep integer;
  v_max integer;
  v_now_paris timestamp;
  v_start timestamp;
  v_slot timestamp;
  v_slot_utc timestamptz;
  v_end timestamp;
  v_used integer;
  v_slots jsonb := '[]'::jsonb;
  v_i integer := 0;
begin
  select * into s from public.restaurant_stores where id = p_store_id and is_active;
  if not found or not coalesce(s.pickup_slots_enabled, true) then
    return '[]'::jsonb;
  end if;

  v_interval := greatest(5, least(60, coalesce(s.pickup_slot_interval_min, 15)));
  v_prep := greatest(10, least(120, coalesce(s.estimated_pickup_minutes, 20)));
  v_max := greatest(1, least(100, coalesce(s.pickup_max_orders_per_slot, 6)));

  v_now_paris := (now() at time zone 'Europe/Paris');
  v_start := v_now_paris + make_interval(mins => v_prep);
  -- Round up to next interval boundary
  v_start := date_trunc('hour', v_start)
    + make_interval(mins => (ceil(extract(minute from v_start)::numeric / v_interval) * v_interval)::integer);
  -- Offer slots up to 3.5 hours ahead (max 12 slots)
  v_end := least(v_now_paris + interval '210 minutes', date_trunc('day', v_now_paris) + interval '23 hours 45 minutes');

  v_slot := v_start;
  while v_slot <= v_end and v_i < 12 loop
    v_slot_utc := v_slot at time zone 'Europe/Paris';
    select count(*) into v_used
    from public.restaurant_orders o
    where o.store_id = p_store_id
      and o.pickup_slot_at = v_slot_utc
      and o.status not in ('cancelled', 'completed');

    v_slots := v_slots || jsonb_build_array(jsonb_build_object(
      'iso', to_char(v_slot_utc at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'label', to_char(v_slot, 'HH24:MI'),
      'used', v_used,
      'max', v_max,
      'available', (v_used < v_max)
    ));
    v_slot := v_slot + make_interval(mins => v_interval);
    v_i := v_i + 1;
  end loop;

  return v_slots;
end $$;

revoke all on function public.restaurant_get_pickup_slots(uuid, text) from public;
grant execute on function public.restaurant_get_pickup_slots(uuid, text) to anon, authenticated;

-- Public token-gated order status tracker (zero phone/PII leak)
create or replace function public.restaurant_get_order_status(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_number', o.order_number,
    'daily_number', o.daily_number,
    'status', o.status,
    'pickup_time', o.pickup_time,
    'pickup_slot_at', o.pickup_slot_at,
    'total_price', o.total_price,
    'payment_method', o.payment_method,
    'payment_status', o.payment_status,
    'created_at', o.created_at,
    'store_name', s.name,
    'store_slug', s.slug,
    'store_phone', s.phone,
    'store_address', s.address
  )
  from public.restaurant_orders o
  join public.restaurant_stores s on s.id = o.store_id
  where o.order_tracking_token = p_token
  limit 1;
$$;

revoke all on function public.restaurant_get_order_status(uuid) from public;
grant execute on function public.restaurant_get_order_status(uuid) to anon, authenticated;

-- Backward-compatible v2 submit wrapper supporting promo, pickup slot, payment preference & tracking token
create or replace function public.restaurant_pickup_submit_v2(
  p_store_id uuid,
  p_name text,
  p_phone text,
  p_pickup text,
  p_lines jsonb,
  p_promo_code text default null,
  p_pickup_slot_at timestamptz default null,
  p_payment_preference text default 'at_pickup'
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
  v_order_id uuid;
  v_token uuid;
  v_online_ok boolean := false;
  v_max integer := 6;
  v_used integer := 0;
  v_pay_method text := 'at_pickup';
begin
  -- Slot capacity check if requested
  if p_pickup_slot_at is not null then
    select coalesce(pickup_max_orders_per_slot, 6) into v_max
    from public.restaurant_stores where id = p_store_id;
    select count(*) into v_used
    from public.restaurant_orders
    where store_id = p_store_id
      and pickup_slot_at = p_pickup_slot_at
      and status not in ('cancelled', 'completed');
    if v_used >= v_max then
      raise exception 'Selected pickup slot is full. Please choose another time.';
    end if;
  end if;

  if p_payment_preference = 'card_online' then
    select coalesce(online_payments_enabled, false) into v_online_ok
    from public.restaurant_stores where id = p_store_id;
    if v_online_ok then
      v_pay_method := 'card';
    end if;
  end if;

  v_res := public.restaurant_pickup_submit_promo(p_store_id, p_name, p_phone, p_pickup, p_lines, p_promo_code);
  v_order_id := nullif(v_res->>'id', '')::uuid;

  if v_order_id is not null then
    update public.restaurant_orders
    set pickup_slot_at = p_pickup_slot_at,
        payment_method = v_pay_method
    where id = v_order_id
    returning order_tracking_token into v_token;

    v_res := v_res || jsonb_build_object(
      'tracking_token', v_token,
      'payment_method', v_pay_method,
      'pickup_slot_at', p_pickup_slot_at
    );
  end if;

  return v_res;
end $$;

revoke all on function public.restaurant_pickup_submit_v2(uuid, text, text, text, jsonb, text, timestamptz, text) from public;
grant execute on function public.restaurant_pickup_submit_v2(uuid, text, text, text, jsonb, text, timestamptz, text) to anon, authenticated;

-- Owner operations settings (pickup slots, WhatsApp number, online payments flag, onboarding checklist)
create or replace function public.restaurant_owner_update_operations(
  p_store_id uuid,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.restaurant_stores%rowtype;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Invalid payload';
  end if;

  update public.restaurant_stores set
    pickup_slots_enabled = coalesce((p_payload->>'pickup_slots_enabled')::boolean, pickup_slots_enabled),
    pickup_slot_interval_min = case
      when p_payload ? 'pickup_slot_interval_min' then greatest(5, least(60, (p_payload->>'pickup_slot_interval_min')::integer))
      else pickup_slot_interval_min end,
    pickup_max_orders_per_slot = case
      when p_payload ? 'pickup_max_orders_per_slot' then greatest(1, least(100, (p_payload->>'pickup_max_orders_per_slot')::integer))
      else pickup_max_orders_per_slot end,
    whatsapp_number = case
      when p_payload ? 'whatsapp_number' then left(nullif(regexp_replace(coalesce(p_payload->>'whatsapp_number', ''), '[^+0-9]', '', 'g'), ''), 24)
      else whatsapp_number end,
    online_payments_enabled = coalesce((p_payload->>'online_payments_enabled')::boolean, online_payments_enabled),
    onboarding_checklist_state = case
      when p_payload ? 'onboarding_checklist_state' and jsonb_typeof(p_payload->'onboarding_checklist_state') = 'object'
        then p_payload->'onboarding_checklist_state'
      else onboarding_checklist_state end,
    updated_at = now()
  where id = p_store_id
  returning * into s;

  return jsonb_build_object(
    'ok', true,
    'pickup_slots_enabled', s.pickup_slots_enabled,
    'pickup_slot_interval_min', s.pickup_slot_interval_min,
    'pickup_max_orders_per_slot', s.pickup_max_orders_per_slot,
    'whatsapp_number', s.whatsapp_number,
    'online_payments_enabled', s.online_payments_enabled,
    'stripe_connect_status', s.stripe_connect_status,
    'onboarding_checklist_state', s.onboarding_checklist_state
  );
end $$;

revoke all on function public.restaurant_owner_update_operations(uuid, jsonb) from public;
grant execute on function public.restaurant_owner_update_operations(uuid, jsonb) to authenticated;

-- Owner bulk menu importer (paste CSV/lines -> auto-create categories & insert items)
create or replace function public.restaurant_owner_bulk_import_menu(
  p_store_id uuid,
  p_items jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_cat_name text;
  v_cat_id uuid;
  v_item_name text;
  v_price numeric(10,2);
  v_desc text;
  v_inserted integer := 0;
  v_cats_created integer := 0;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 150 then
    raise exception 'Provide between 1 and 150 menu items.';
  end if;

  for v_row in select * from jsonb_array_elements(p_items) loop
    v_item_name := left(btrim(coalesce(v_row->>'name', '')), 120);
    v_cat_name := left(coalesce(nullif(btrim(v_row->>'category'), ''), 'Menu'), 80);
    v_desc := left(nullif(btrim(coalesce(v_row->>'description', '')), ''), 500);
    begin
      v_price := round(greatest(0, least(500, replace(coalesce(v_row->>'price', '0'), ',', '.')::numeric)), 2);
    exception when others then
      v_price := 0;
    end;
    if v_item_name = '' then continue; end if;

    select id into v_cat_id
    from public.restaurant_categories
    where store_id = p_store_id and lower(name) = lower(v_cat_name)
    limit 1;

    if v_cat_id is null then
      insert into public.restaurant_categories(store_id, name, sort_order)
      values (
        p_store_id,
        v_cat_name,
        coalesce((select max(sort_order) + 1 from public.restaurant_categories where store_id = p_store_id), 0)
      )
      returning id into v_cat_id;
      v_cats_created := v_cats_created + 1;
    end if;

    insert into public.restaurant_items(store_id, category_id, name, description, price, is_available)
    values (p_store_id, v_cat_id, v_item_name, v_desc, v_price, true);
    v_inserted := v_inserted + 1;
  end loop;

  return jsonb_build_object('ok', true, 'inserted', v_inserted, 'categories_created', v_cats_created);
end $$;

revoke all on function public.restaurant_owner_bulk_import_menu(uuid, jsonb) from public;
grant execute on function public.restaurant_owner_bulk_import_menu(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
