-- Shopify-grade Advanced Website Design Builder & Marketing Suite
-- Adds theme_settings, sections_config, draft/publish history, pixel IDs, popup promo,
-- restaurant_subscribers (VIP CRM), restaurant_analytics_events (funnel + UTM tracking),
-- and 2 extra design presets (Minimal Luxe, Ocean Fresh).
begin;
set local lock_timeout = '4s';

-- 1. Add 2 more Shopify-style restaurant website presets.
insert into restaurant_ops.website_templates (
  id, name, enabled, design_key, description_fr, description_en,
  preview_accent, preview_paper, preview_ink
) values
  (5, 'Minimal Luxe', true, 'luxe',
    'Épuré & haut de gamme · Ivoire, espresso et typographie raffinée',
    'Minimal luxury · Ivory, espresso, and refined editorial spacing',
    '#3f2e21', '#faf8f4', '#1a1613'),
  (6, 'Ocean Fresh', true, 'ocean',
    'Moderne & lumineux · Bleu océan, cartes nettes et style café',
    'Bright modern · Coastal navy & sky palette for cafés and bistros',
    '#0369a1', '#f4f9fc', '#0c2334')
on conflict (id) do update set
  name = excluded.name,
  enabled = excluded.enabled,
  design_key = excluded.design_key,
  description_fr = excluded.description_fr,
  description_en = excluded.description_en,
  preview_accent = excluded.preview_accent,
  preview_paper = excluded.preview_paper,
  preview_ink = excluded.preview_ink;

-- 2. Advanced builder columns on public.restaurant_stores.
alter table public.restaurant_stores
  add column if not exists theme_settings jsonb not null default '{}'::jsonb,
  add column if not exists sections_config jsonb not null default '[]'::jsonb,
  add column if not exists draft_design jsonb,
  add column if not exists published_history jsonb not null default '[]'::jsonb,
  add column if not exists marketing_config jsonb not null default '{}'::jsonb;

grant select (theme_settings, sections_config, marketing_config)
  on public.restaurant_stores to anon, authenticated;

-- 3. Tenant-scoped VIP Subscribers / Audience CRM.
create table if not exists public.restaurant_subscribers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.restaurant_stores(id) on delete cascade,
  email text check (email is null or (length(email) <= 180 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (phone is null or length(phone) <= 32),
  name text check (name is null or length(name) <= 100),
  source text not null default 'newsletter' check (source in ('newsletter', 'popup', 'checkout', 'qr', 'manual')),
  tags text[] not null default '{}'::text[],
  consented boolean not null default true,
  created_at timestamptz not null default now(),
  constraint restaurant_subscribers_contact_required check (email is not null or phone is not null)
);

create unique index if not exists idx_restaurant_subscribers_store_email
  on public.restaurant_subscribers (store_id, lower(email))
  where email is not null;

create index if not exists idx_restaurant_subscribers_store_created
  on public.restaurant_subscribers (store_id, created_at desc);

alter table public.restaurant_subscribers enable row level security;
revoke all on public.restaurant_subscribers from public, anon;
grant select, insert, update, delete on public.restaurant_subscribers to authenticated;

drop policy if exists "Store owner subscribers access" on public.restaurant_subscribers;
create policy "Store owner subscribers access"
  on public.restaurant_subscribers
  for all to authenticated
  using (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true))
  with check (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

-- 4. Privacy-first storefront conversion funnel & UTM analytics events.
create table if not exists public.restaurant_analytics_events (
  id bigserial primary key,
  store_id uuid not null references public.restaurant_stores(id) on delete cascade,
  event_type text not null check (event_type in (
    'page_view', 'add_to_cart', 'begin_checkout', 'order_complete',
    'promo_click', 'newsletter_signup', 'popup_view', 'popup_convert'
  )),
  session_id text check (session_id is null or length(session_id) <= 64),
  utm_source text check (utm_source is null or length(utm_source) <= 60),
  utm_medium text check (utm_medium is null or length(utm_medium) <= 60),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) <= 80),
  promo_code text check (promo_code is null or length(promo_code) <= 32),
  value numeric(10,2) check (value is null or value >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_restaurant_analytics_store_time
  on public.restaurant_analytics_events (store_id, created_at desc);

alter table public.restaurant_analytics_events enable row level security;
revoke all on public.restaurant_analytics_events from public, anon;
grant select on public.restaurant_analytics_events to authenticated;

drop policy if exists "Store owner analytics read" on public.restaurant_analytics_events;
create policy "Store owner analytics read"
  on public.restaurant_analytics_events
  for select to authenticated
  using (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

-- 5. Public storefront opt-in RPC (safe, validated, zero data leak).
create or replace function public.restaurant_public_subscribe(
  p_store_id uuid,
  p_email text default null,
  p_phone text default null,
  p_name text default null,
  p_source text default 'newsletter'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_src text := case when p_source in ('newsletter', 'popup', 'checkout', 'qr') then p_source else 'newsletter' end;
begin
  if not exists (
    select 1 from public.restaurant_stores
    where id = p_store_id and is_active and website_created and website_enabled
  ) then
    raise exception 'Store unavailable';
  end if;
  if v_email is null and v_phone is null then
    raise exception 'Email or phone required';
  end if;
  if v_email is not null and (length(v_email) > 180 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Invalid email';
  end if;
  if v_phone is not null and (length(v_phone) > 32 or v_phone !~ '^[+0-9 ().\-]+$') then
    raise exception 'Invalid phone';
  end if;
  if v_name is not null and length(v_name) > 100 then
    v_name := left(v_name, 100);
  end if;

  if v_email is not null then
    insert into public.restaurant_subscribers (store_id, email, phone, name, source, tags)
    values (p_store_id, v_email, v_phone, v_name, v_src, array['web', v_src])
    on conflict (store_id, lower(email)) where email is not null do update
      set phone = coalesce(excluded.phone, public.restaurant_subscribers.phone),
          name = coalesce(excluded.name, public.restaurant_subscribers.name);
  else
    insert into public.restaurant_subscribers (store_id, phone, name, source, tags)
    values (p_store_id, v_phone, v_name, v_src, array['web', v_src]);
  end if;

  insert into public.restaurant_analytics_events (store_id, event_type, utm_source)
  values (p_store_id, case when v_src = 'popup' then 'popup_convert' else 'newsletter_signup' end, v_src);

  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.restaurant_public_subscribe(uuid, text, text, text, text) from public;
grant execute on function public.restaurant_public_subscribe(uuid, text, text, text, text) to anon, authenticated;

-- 6. Public lightweight funnel event logger (strictly validated enum, no PII).
create or replace function public.restaurant_public_track(
  p_store_id uuid,
  p_event text,
  p_session text default null,
  p_utm_source text default null,
  p_utm_medium text default null,
  p_utm_campaign text default null,
  p_promo text default null,
  p_value numeric default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_event not in (
    'page_view', 'add_to_cart', 'begin_checkout', 'order_complete',
    'promo_click', 'newsletter_signup', 'popup_view', 'popup_convert'
  ) then
    return;
  end if;
  if not exists (
    select 1 from public.restaurant_stores where id = p_store_id and is_active and website_created
  ) then
    return;
  end if;
  insert into public.restaurant_analytics_events (
    store_id, event_type, session_id, utm_source, utm_medium, utm_campaign, promo_code, value
  ) values (
    p_store_id,
    p_event,
    nullif(left(trim(coalesce(p_session, '')), 64), ''),
    nullif(lower(left(trim(coalesce(p_utm_source, '')), 60)), ''),
    nullif(lower(left(trim(coalesce(p_utm_medium, '')), 60)), ''),
    nullif(left(trim(coalesce(p_utm_campaign, '')), 80), ''),
    nullif(upper(left(trim(coalesce(p_promo, '')), 32)), ''),
    case when p_value is not null and p_value >= 0 and p_value < 100000 then p_value else null end
  );
end $$;
revoke all on function public.restaurant_public_track(uuid, text, text, text, text, text, text, numeric) from public;
grant execute on function public.restaurant_public_track(uuid, text, text, text, text, text, text, numeric) to anon, authenticated;

-- 7. Advanced theme & section builder RPC (supports draft, publish, and history snapshot revert).
create or replace function public.restaurant_owner_save_design(
  p_store_id uuid,
  p_payload jsonb,
  p_mode text default 'publish' -- 'draft' | 'publish' | 'revert'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.restaurant_stores%rowtype;
  v_tpl integer;
  v_accent text;
  v_theme jsonb;
  v_sections jsonb;
  v_mkt jsonb;
  v_snap jsonb;
  v_history jsonb;
  v_ga4 text;
  v_meta text;
  v_tiktok text;
  v_idx integer;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_mode not in ('draft', 'publish', 'revert') then
    raise exception 'Invalid mode';
  end if;

  select * into s from public.restaurant_stores where id = p_store_id for update;
  if not found then raise exception 'Store not found'; end if;

  if p_mode = 'revert' then
    v_idx := coalesce((p_payload->>'index')::integer, 0);
    if jsonb_typeof(s.published_history) <> 'array' or jsonb_array_length(s.published_history) <= v_idx or v_idx < 0 then
      raise exception 'Revision not found';
    end if;
    v_snap := s.published_history->v_idx;
    update public.restaurant_stores
    set website_template_id = coalesce((v_snap->>'website_template_id')::integer, website_template_id),
        accent_color = nullif(v_snap->>'accent_color', ''),
        theme_settings = coalesce(v_snap->'theme_settings', '{}'::jsonb),
        sections_config = coalesce(v_snap->'sections_config', '[]'::jsonb),
        marketing_config = coalesce(v_snap->'marketing_config', marketing_config),
        draft_design = null,
        updated_at = now()
    where id = p_store_id
    returning * into s;
    return jsonb_build_object(
      'website_template_id', s.website_template_id,
      'accent_color', s.accent_color,
      'theme_settings', s.theme_settings,
      'sections_config', s.sections_config,
      'marketing_config', s.marketing_config,
      'draft_design', s.draft_design,
      'published_history', s.published_history
    );
  end if;

  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Invalid payload';
  end if;

  v_tpl := coalesce((p_payload->>'website_template_id')::integer, s.website_template_id);
  if not exists(select 1 from restaurant_ops.website_templates where id = v_tpl and enabled) then
    raise exception 'Unknown website template';
  end if;
  v_accent := nullif(trim(coalesce(p_payload->>'accent_color', '')), '');
  if v_accent is not null and v_accent !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'Invalid accent color';
  end if;

  v_theme := case when p_payload ? 'theme_settings' and jsonb_typeof(p_payload->'theme_settings') = 'object'
                  then p_payload->'theme_settings' else s.theme_settings end;
  if octet_length(v_theme::text) > 12000 then raise exception 'Theme settings too large'; end if;

  v_sections := case when p_payload ? 'sections_config' and jsonb_typeof(p_payload->'sections_config') = 'array'
                     then p_payload->'sections_config' else s.sections_config end;
  if jsonb_array_length(v_sections) > 20 or octet_length(v_sections::text) > 64000 then
    raise exception 'Sections config too large';
  end if;

  v_mkt := case when p_payload ? 'marketing_config' and jsonb_typeof(p_payload->'marketing_config') = 'object'
                then p_payload->'marketing_config' else s.marketing_config end;
  if octet_length(v_mkt::text) > 24000 then raise exception 'Marketing config too large'; end if;

  -- Strictly validate tracking pixel IDs (zero arbitrary script injection).
  v_ga4 := nullif(trim(coalesce(v_mkt->'pixels'->>'ga4', '')), '');
  if v_ga4 is not null and v_ga4 !~ '^G-[A-Z0-9]{6,14}$' then raise exception 'Invalid GA4 Measurement ID'; end if;
  v_meta := nullif(trim(coalesce(v_mkt->'pixels'->>'meta', '')), '');
  if v_meta is not null and v_meta !~ '^\d{10,20}$' then raise exception 'Invalid Meta Pixel ID'; end if;
  v_tiktok := nullif(trim(coalesce(v_mkt->'pixels'->>'tiktok', '')), '');
  if v_tiktok is not null and v_tiktok !~ '^[A-Z0-9]{10,25}$' then raise exception 'Invalid TikTok Pixel ID'; end if;

  if p_mode = 'draft' then
    v_snap := jsonb_build_object(
      'website_template_id', v_tpl,
      'accent_color', v_accent,
      'theme_settings', v_theme,
      'sections_config', v_sections,
      'marketing_config', v_mkt,
      'saved_at', now()
    );
    update public.restaurant_stores set draft_design = v_snap, updated_at = now()
    where id = p_store_id returning * into s;
  else
    -- Push current published version onto history (max 5 snapshots).
    v_snap := jsonb_build_object(
      'website_template_id', s.website_template_id,
      'accent_color', s.accent_color,
      'theme_settings', s.theme_settings,
      'sections_config', s.sections_config,
      'marketing_config', s.marketing_config,
      'saved_at', now()
    );
    v_history := jsonb_build_array(v_snap);
    if jsonb_typeof(s.published_history) = 'array' then
      select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_history
      from (
        select v_snap as elem, 0 as ord
        union all
        select value as elem, row_number() over () as ord
        from jsonb_array_elements(s.published_history)
      ) q
      where ord < 5;
    end if;

    update public.restaurant_stores
    set website_template_id = v_tpl,
        accent_color = v_accent,
        theme_settings = v_theme,
        sections_config = v_sections,
        marketing_config = v_mkt,
        draft_design = null,
        published_history = v_history,
        updated_at = now()
    where id = p_store_id returning * into s;
  end if;

  return jsonb_build_object(
    'website_template_id', s.website_template_id,
    'accent_color', s.accent_color,
    'theme_settings', s.theme_settings,
    'sections_config', s.sections_config,
    'marketing_config', s.marketing_config,
    'draft_design', s.draft_design,
    'published_history', s.published_history
  );
end $$;
revoke all on function public.restaurant_owner_save_design(uuid, jsonb, text) from public, anon;
grant execute on function public.restaurant_owner_save_design(uuid, jsonb, text) to authenticated;

-- 8. Advanced Marketing Insights RPC: conversion funnel, UTM sources, daily trend, subscribers.
create or replace function public.restaurant_owner_marketing_suite(p_store_id uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 90);
  v_funnel jsonb;
  v_utms jsonb;
  v_trend jsonb;
  v_subscribers jsonb;
  v_sub_count bigint := 0;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'page_views', count(*) filter (where event_type = 'page_view'),
    'add_to_cart', count(*) filter (where event_type = 'add_to_cart'),
    'begin_checkout', count(*) filter (where event_type = 'begin_checkout'),
    'order_complete', count(*) filter (where event_type = 'order_complete'),
    'promo_clicks', count(*) filter (where event_type = 'promo_click'),
    'popup_views', count(*) filter (where event_type = 'popup_view'),
    'popup_converts', count(*) filter (where event_type = 'popup_convert'),
    'newsletter_signups', count(*) filter (where event_type = 'newsletter_signup')
  ) into v_funnel
  from public.restaurant_analytics_events
  where store_id = p_store_id and created_at >= now() - make_interval(days => v_days);

  select coalesce(jsonb_agg(row_to_json(q) order by q.visits desc), '[]'::jsonb)
  into v_utms
  from (
    select
      coalesce(nullif(utm_source, ''), 'direct') as source,
      coalesce(nullif(utm_campaign, ''), '—') as campaign,
      count(*) filter (where event_type = 'page_view') as visits,
      count(*) filter (where event_type = 'order_complete') as orders,
      coalesce(sum(value) filter (where event_type = 'order_complete'), 0) as revenue
    from public.restaurant_analytics_events
    where store_id = p_store_id and created_at >= now() - make_interval(days => v_days)
    group by 1, 2
    limit 15
  ) q;

  select coalesce(jsonb_agg(row_to_json(d) order by d.day), '[]'::jsonb)
  into v_trend
  from (
    select
      gs::date as day,
      count(e.id) filter (where e.event_type = 'page_view') as visits,
      count(e.id) filter (where e.event_type = 'order_complete') as orders
    from generate_series((now() - make_interval(days => least(v_days, 14) - 1))::date, now()::date, '1 day') gs
    left join public.restaurant_analytics_events e
      on e.store_id = p_store_id and e.created_at::date = gs::date
    group by 1
  ) d;

  select count(*) into v_sub_count from public.restaurant_subscribers where store_id = p_store_id;

  select coalesce(jsonb_agg(to_jsonb(sub) order by sub.created_at desc), '[]'::jsonb)
  into v_subscribers
  from (
    select id, name, email, phone, source, tags, created_at
    from public.restaurant_subscribers
    where store_id = p_store_id
    order by created_at desc
    limit 200
  ) sub;

  return jsonb_build_object(
    'days', v_days,
    'funnel', v_funnel,
    'utm_sources', v_utms,
    'trend', v_trend,
    'subscriber_count', v_sub_count,
    'subscribers', v_subscribers
  );
end $$;
revoke all on function public.restaurant_owner_marketing_suite(uuid, integer) from public, anon;
grant execute on function public.restaurant_owner_marketing_suite(uuid, integer) to authenticated;

-- 9. Expand pro_sites template_id constraint to 1..6 and accept theme/sections/marketing config.
alter table restaurant_ops.pro_sites drop constraint if exists pro_sites_template_id_check;
alter table restaurant_ops.pro_sites add constraint pro_sites_template_id_check check (template_id between 1 and 6);

do $$
declare def text := pg_get_functiondef('public.professional_site_editor(uuid,bigint,jsonb)'::regprocedure);
begin
  if position('v_tpl not between 1 and 4' in def) > 0 then
    def := replace(def, 'v_tpl not between 1 and 4', 'v_tpl not between 1 and 6');
  end if;
  if position('''tagline'', ''announcement'', ''seo_description''' in def) > 0 then
    def := replace(def,
      'elsif field in (''tagline'', ''announcement'', ''seo_description'') then',
      'elsif field in (''theme_settings'', ''sections_config'', ''marketing_config'') then
      if octet_length(val::text) > 48000 then raise exception ''Config too large''; end if;
      v_content := v_content || jsonb_build_object(field, val);
    elsif field in (''tagline'', ''announcement'', ''seo_description'') then');
  end if;
  execute def;
end $$;

-- Update my_websites() names for templates 5 & 6.
do $$
declare def text := pg_get_functiondef('public.my_websites()'::regprocedure);
begin
  if position('Bold Studio' in def) > 0 and position('Minimal Luxe' in def) = 0 then
    def := replace(def,
      'when 4 then ''Bold Studio''',
      'when 4 then ''Bold Studio''
        when 5 then ''Minimal Luxe''
        when 6 then ''Ocean Fresh''');
    execute def;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
