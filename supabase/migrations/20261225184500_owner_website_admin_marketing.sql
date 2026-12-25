-- Owner Website Admin, Design Templates, and Marketing Portal
-- Scoped per tenant via restaurant_store_owner(), restaurant_admin_test(), and restaurant_ops.pro_manager().
begin;
set local lock_timeout = '4s';

-- 1. Enrich restaurant_ops.website_templates with visual metadata and 4 basic restaurant designs.
alter table restaurant_ops.website_templates
  add column if not exists design_key text not null default 'classic',
  add column if not exists description_fr text not null default '',
  add column if not exists description_en text not null default '',
  add column if not exists preview_accent text not null default '#993721',
  add column if not exists preview_paper text not null default '#f9f5eb',
  add column if not exists preview_ink text not null default '#25241c';

update restaurant_ops.website_templates
set design_key = 'classic',
    description_fr = 'Éditorial chaleureux · Police serif classique et papier crème',
    description_en = 'Warm editorial · Classic serif typography on cream paper',
    preview_accent = '#993721',
    preview_paper = '#f9f5eb',
    preview_ink = '#25241c'
where id = 1;

insert into restaurant_ops.website_templates (id, name, enabled, design_key, description_fr, description_en, preview_accent, preview_paper, preview_ink)
values
  (2, 'Noir & Or', true, 'noir',
    'Moderne sombre · Contraste élevé et finitions dorées',
    'Modern dark · High contrast charcoal with warm gold accents',
    '#d4a24c', '#121210', '#f6f2e8'),
  (3, 'Fresh Market', true, 'fresh',
    'Frais et lumineux · Vert émeraude et cartes épurées',
    'Crisp and bright · Botanical emerald with clean rounded cards',
    '#0f766e', '#f5fbf9', '#102926'),
  (4, 'Street Flame', true, 'terracotta',
    'Dynamique · Ambiance street-food audacieuse et chaleureuse',
    'Bold street food · Energetic saffron and terracotta layout',
    '#ea580c', '#fffaf3', '#1c1410')
on conflict (id) do update set
  name = excluded.name,
  enabled = excluded.enabled,
  design_key = excluded.design_key,
  description_fr = excluded.description_fr,
  description_en = excluded.description_en,
  preview_accent = excluded.preview_accent,
  preview_paper = excluded.preview_paper,
  preview_ink = excluded.preview_ink;

-- 2. Basic editable website + marketing columns on public.restaurant_stores.
alter table public.restaurant_stores
  add column if not exists tagline text,
  add column if not exists accent_color text,
  add column if not exists opening_hours jsonb not null default '[]'::jsonb,
  add column if not exists social_links jsonb not null default '{}'::jsonb,
  add column if not exists announcement_bar text,
  add column if not exists announcement_active boolean not null default false,
  add column if not exists seo_description text;

alter table public.restaurant_stores drop constraint if exists restaurant_stores_accent_color_check;
alter table public.restaurant_stores
  add constraint restaurant_stores_accent_color_check
  check (accent_color is null or accent_color ~ '^#[0-9a-fA-F]{6}$');

grant select (
  tagline, accent_color, opening_hours, social_links,
  announcement_bar, announcement_active, seo_description
) on public.restaurant_stores to anon, authenticated;

-- 3. Restaurant Marketing Campaigns (strictly tenant-isolated).
create table if not exists public.restaurant_marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.restaurant_stores(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 100),
  channel text not null default 'social' check (channel in ('social', 'promo', 'banner', 'email', 'qr')),
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'ended')),
  message text not null default '' check (length(message) <= 600),
  promo_code text check (promo_code is null or length(promo_code) <= 32),
  discount_id uuid references public.restaurant_discounts(id) on delete set null,
  starts_at date,
  ends_at date,
  clicks_count integer not null default 0 check (clicks_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_restaurant_marketing_campaigns_store
  on public.restaurant_marketing_campaigns(store_id, created_at desc);

alter table public.restaurant_marketing_campaigns enable row level security;
revoke all on public.restaurant_marketing_campaigns from public, anon;
grant select, insert, update, delete on public.restaurant_marketing_campaigns to authenticated;

drop policy if exists "Store owner marketing access" on public.restaurant_marketing_campaigns;
create policy "Store owner marketing access"
  on public.restaurant_marketing_campaigns
  for all
  to authenticated
  using (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true))
  with check (public.restaurant_store_owner(store_id) or public.restaurant_admin_test(store_id, true));

-- 4. Helper checking whether caller can administer a restaurant's website & marketing.
create or replace function restaurant_ops.can_manage_store_site(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and (public.restaurant_store_owner(p_store_id) or public.restaurant_admin_test(p_store_id, true))
$$;
revoke all on function restaurant_ops.can_manage_store_site(uuid) from public, anon, authenticated;

-- 5. Public read of enabled website templates (metadata only).
create or replace function public.restaurant_owner_website_templates()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'name', name,
        'design_key', design_key,
        'description_fr', description_fr,
        'description_en', description_en,
        'preview_accent', preview_accent,
        'preview_paper', preview_paper,
        'preview_ink', preview_ink
      ) order by id
    ),
    '[]'::jsonb
  )
  from restaurant_ops.website_templates
  where enabled
$$;
revoke all on function public.restaurant_owner_website_templates() from public;
grant execute on function public.restaurant_owner_website_templates() to anon, authenticated;

-- 6. Owner basic website & design editor RPC (cannot change slug, owner, mode, fiscal, or PIN).
create or replace function public.restaurant_owner_update_site(p_store_id uuid, p_updates jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.restaurant_stores%rowtype;
  v_key text;
  v_val jsonb;
  v_text text;
  v_url text;
  v_int integer;
  v_tpl integer;
  v_hours jsonb := '[]'::jsonb;
  v_socials jsonb := '{}'::jsonb;
  v_item jsonb;
  v_soc_key text;
  v_soc_val text;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(p_updates) is distinct from 'object' then
    raise exception 'Invalid payload';
  end if;

  select * into s from public.restaurant_stores where id = p_store_id for update;
  if not found then
    raise exception 'Store not found';
  end if;

  for v_key, v_val in select key, value from jsonb_each(p_updates) loop
    if v_key = 'name' then
      v_text := trim(coalesce(v_val #>> '{}', ''));
      if length(v_text) not between 1 and 80 then raise exception 'Invalid name'; end if;
      s.name := v_text;
    elsif v_key = 'tagline' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and length(v_text) > 140 then raise exception 'Invalid tagline'; end if;
      s.tagline := v_text;
    elsif v_key = 'description' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and length(v_text) > 1000 then raise exception 'Invalid description'; end if;
      s.description := v_text;
    elsif v_key = 'seo_description' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and length(v_text) > 300 then raise exception 'Invalid SEO description'; end if;
      s.seo_description := v_text;
    elsif v_key = 'address' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and length(v_text) > 180 then raise exception 'Invalid address'; end if;
      s.address := v_text;
    elsif v_key = 'city' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and length(v_text) > 80 then raise exception 'Invalid city'; end if;
      s.city := v_text;
    elsif v_key = 'postal_code' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and length(v_text) > 20 then raise exception 'Invalid postal code'; end if;
      s.postal_code := v_text;
    elsif v_key = 'phone' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and (length(v_text) > 32 or v_text !~ '^[+0-9 ().\-]+$') then
        raise exception 'Invalid phone';
      end if;
      s.phone := v_text;
    elsif v_key in ('banner_url', 'logo_url') then
      v_url := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_url is not null and (length(v_url) > 600 or v_url !~ '^https?://') then
        raise exception 'Invalid image URL';
      end if;
      if v_key = 'banner_url' then s.banner_url := v_url; else s.logo_url := v_url; end if;
    elsif v_key = 'estimated_pickup_minutes' then
      if jsonb_typeof(v_val) not in ('number', 'string') then raise exception 'Invalid pickup time'; end if;
      v_int := (v_val #>> '{}')::integer;
      if v_int not between 5 and 180 then raise exception 'Invalid pickup time'; end if;
      s.estimated_pickup_minutes := v_int;
    elsif v_key = 'accepting_orders' then
      if jsonb_typeof(v_val) <> 'boolean' then raise exception 'Invalid boolean'; end if;
      s.accepting_orders := (v_val)::boolean;
    elsif v_key = 'website_template_id' then
      if jsonb_typeof(v_val) not in ('number', 'string') then raise exception 'Invalid template'; end if;
      v_tpl := (v_val #>> '{}')::integer;
      if not exists(select 1 from restaurant_ops.website_templates where id = v_tpl and enabled) then
        raise exception 'Unknown website template';
      end if;
      s.website_template_id := v_tpl;
    elsif v_key = 'accent_color' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and v_text !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'Invalid accent color';
      end if;
      s.accent_color := v_text;
    elsif v_key = 'announcement_bar' then
      v_text := nullif(trim(coalesce(v_val #>> '{}', '')), '');
      if v_text is not null and length(v_text) > 180 then raise exception 'Invalid announcement'; end if;
      s.announcement_bar := v_text;
    elsif v_key = 'announcement_active' then
      if jsonb_typeof(v_val) <> 'boolean' then raise exception 'Invalid boolean'; end if;
      s.announcement_active := (v_val)::boolean;
    elsif v_key = 'opening_hours' then
      if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) not in (0, 7) then
        raise exception 'Invalid opening hours';
      end if;
      v_hours := '[]'::jsonb;
      for v_item in select value from jsonb_array_elements(v_val) loop
        if jsonb_typeof(v_item) <> 'string' or length(v_item #>> '{}') > 60 then
          raise exception 'Invalid opening hours entry';
        end if;
        v_hours := v_hours || jsonb_build_array(trim(v_item #>> '{}'));
      end loop;
      s.opening_hours := v_hours;
    elsif v_key = 'social_links' then
      if jsonb_typeof(v_val) <> 'object' then raise exception 'Invalid social links'; end if;
      v_socials := '{}'::jsonb;
      for v_soc_key, v_soc_val in select key, nullif(trim(value #>> '{}'), '') from jsonb_each(v_val) loop
        if v_soc_key not in ('instagram', 'facebook', 'tiktok', 'whatsapp', 'website', 'google_maps') then
          raise exception 'Unsupported social link';
        end if;
        if v_soc_val is not null then
          if length(v_soc_val) > 300 then raise exception 'Social link too long'; end if;
          if v_soc_key <> 'whatsapp' and v_soc_val !~ '^https?://' then
            raise exception 'Social link must start with http:// or https://';
          end if;
          v_socials := jsonb_set(v_socials, array[v_soc_key], to_jsonb(v_soc_val));
        end if;
      end loop;
      s.social_links := v_socials;
    else
      raise exception 'Unsupported website field: %', v_key;
    end if;
  end loop;

  update public.restaurant_stores
  set name = s.name,
      tagline = s.tagline,
      description = s.description,
      seo_description = s.seo_description,
      address = s.address,
      city = s.city,
      postal_code = s.postal_code,
      phone = s.phone,
      banner_url = s.banner_url,
      logo_url = s.logo_url,
      estimated_pickup_minutes = s.estimated_pickup_minutes,
      accepting_orders = s.accepting_orders,
      website_template_id = s.website_template_id,
      accent_color = s.accent_color,
      announcement_bar = s.announcement_bar,
      announcement_active = s.announcement_active,
      opening_hours = s.opening_hours,
      social_links = s.social_links,
      updated_at = now()
  where id = p_store_id;

  return jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'tagline', s.tagline,
    'description', s.description,
    'seo_description', s.seo_description,
    'address', s.address,
    'city', s.city,
    'postal_code', s.postal_code,
    'phone', s.phone,
    'banner_url', s.banner_url,
    'logo_url', s.logo_url,
    'estimated_pickup_minutes', s.estimated_pickup_minutes,
    'accepting_orders', s.accepting_orders,
    'website_template_id', s.website_template_id,
    'accent_color', s.accent_color,
    'announcement_bar', s.announcement_bar,
    'announcement_active', s.announcement_active,
    'opening_hours', s.opening_hours,
    'social_links', s.social_links
  );
end $$;
revoke all on function public.restaurant_owner_update_site(uuid, jsonb) from public, anon;
grant execute on function public.restaurant_owner_update_site(uuid, jsonb) to authenticated;

-- 7. Marketing overview RPC (scoped strictly to caller's store).
create or replace function public.restaurant_owner_marketing_overview(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_test boolean;
  v_orders_30d bigint := 0;
  v_revenue_30d numeric(12,2) := 0;
  v_online_30d bigint := 0;
  v_unique_customers bigint := 0;
  v_repeat_customers bigint := 0;
  v_discount_uses bigint := 0;
  v_discount_total numeric(12,2) := 0;
  v_top_items jsonb := '[]'::jsonb;
  v_recent_customers jsonb := '[]'::jsonb;
  v_campaigns jsonb := '[]'::jsonb;
  v_discounts jsonb := '[]'::jsonb;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  select is_test_mode into v_test from public.restaurant_stores where id = p_store_id;

  select
    count(*),
    coalesce(sum(total_price), 0),
    count(*) filter (where order_type = 'takeaway'),
    count(*) filter (where coalesce(discount_amount, 0) > 0),
    coalesce(sum(coalesce(discount_amount, 0)), 0)
  into v_orders_30d, v_revenue_30d, v_online_30d, v_discount_uses, v_discount_total
  from public.restaurant_orders
  where store_id = p_store_id
    and is_test = coalesce(v_test, false)
    and status <> 'cancelled'
    and not is_refund
    and created_at >= now() - interval '30 days';

  with customer_orders as (
    select
      coalesce(nullif(regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g'), ''),
               lower(nullif(trim(coalesce(customer_name, '')), ''))) as ckey,
      max(nullif(trim(coalesce(customer_name, '')), '')) as cname,
      max(nullif(trim(coalesce(customer_phone, '')), '')) as cphone,
      count(*) as order_count,
      sum(total_price) as total_spent,
      max(created_at) as last_order
    from public.restaurant_orders
    where store_id = p_store_id
      and is_test = coalesce(v_test, false)
      and status <> 'cancelled'
      and not is_refund
      and (nullif(trim(coalesce(customer_phone, '')), '') is not null
           or (nullif(trim(coalesce(customer_name, '')), '') is not null
               and lower(trim(customer_name)) not in ('comptoir', 'client', 'walk-in')))
    group by 1
  )
  select
    count(*),
    count(*) filter (where order_count >= 2),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', coalesce(cname, 'Client'),
        'phone_hint', case
          when cphone is not null and length(regexp_replace(cphone, '\D', '', 'g')) >= 4
            then '••• ' || right(regexp_replace(cphone, '\D', '', 'g'), 4)
          else null end,
        'orders', order_count,
        'spent', round(total_spent::numeric, 2),
        'last_order', last_order
      ) order by last_order desc)
      from (select * from customer_orders order by last_order desc limit 10) rc
    ), '[]'::jsonb)
  into v_unique_customers, v_repeat_customers, v_recent_customers
  from customer_orders
  where ckey is not null;

  select coalesce(jsonb_agg(jsonb_build_object(
    'name', item_name,
    'quantity', qty,
    'revenue', round(rev::numeric, 2)
  ) order by qty desc), '[]'::jsonb)
  into v_top_items
  from (
    select
      oi.item_name,
      sum(oi.quantity) as qty,
      sum(oi.quantity * oi.unit_price) as rev
    from public.restaurant_order_items oi
    join public.restaurant_orders o on o.id = oi.order_id
    where o.store_id = p_store_id
      and o.is_test = coalesce(v_test, false)
      and o.status <> 'cancelled'
      and not o.is_refund
      and o.created_at >= now() - interval '30 days'
    group by oi.item_name
    order by qty desc
    limit 5
  ) t;

  select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc), '[]'::jsonb)
  into v_campaigns
  from public.restaurant_marketing_campaigns c
  where c.store_id = p_store_id;

  select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at desc), '[]'::jsonb)
  into v_discounts
  from public.restaurant_discounts d
  where d.store_id = p_store_id;

  return jsonb_build_object(
    'is_test', coalesce(v_test, false),
    'stats', jsonb_build_object(
      'orders_30d', v_orders_30d,
      'revenue_30d', v_revenue_30d,
      'online_orders_30d', v_online_30d,
      'unique_customers', v_unique_customers,
      'repeat_customers', v_repeat_customers,
      'discount_uses_30d', v_discount_uses,
      'discount_total_30d', v_discount_total
    ),
    'top_items', v_top_items,
    'recent_customers', v_recent_customers,
    'campaigns', v_campaigns,
    'discounts', v_discounts
  );
end $$;
revoke all on function public.restaurant_owner_marketing_overview(uuid) from public, anon;
grant execute on function public.restaurant_owner_marketing_overview(uuid) to authenticated;

-- 8. Campaign create/update/delete RPCs.
create or replace function public.restaurant_owner_save_campaign(p_store_id uuid, p_campaign jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p_campaign->>'id', '')::uuid;
  v_title text := trim(coalesce(p_campaign->>'title', ''));
  v_channel text := coalesce(nullif(p_campaign->>'channel', ''), 'social');
  v_status text := coalesce(nullif(p_campaign->>'status', ''), 'draft');
  v_message text := coalesce(p_campaign->>'message', '');
  v_promo text := nullif(upper(trim(coalesce(p_campaign->>'promo_code', ''))), '');
  v_discount uuid := nullif(p_campaign->>'discount_id', '')::uuid;
  v_starts date := nullif(p_campaign->>'starts_at', '')::date;
  v_ends date := nullif(p_campaign->>'ends_at', '')::date;
  v_row public.restaurant_marketing_campaigns%rowtype;
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if length(v_title) not between 1 and 100 then raise exception 'Invalid title'; end if;
  if v_channel not in ('social', 'promo', 'banner', 'email', 'qr') then raise exception 'Invalid channel'; end if;
  if v_status not in ('draft', 'active', 'paused', 'ended') then raise exception 'Invalid status'; end if;
  if length(v_message) > 600 then raise exception 'Message too long'; end if;
  if v_discount is not null and not exists(
    select 1 from public.restaurant_discounts where id = v_discount and store_id = p_store_id
  ) then
    raise exception 'Invalid discount';
  end if;

  if v_id is null then
    insert into public.restaurant_marketing_campaigns (
      store_id, title, channel, status, message, promo_code, discount_id, starts_at, ends_at
    ) values (
      p_store_id, v_title, v_channel, v_status, v_message, v_promo, v_discount, v_starts, v_ends
    ) returning * into v_row;
  else
    update public.restaurant_marketing_campaigns
    set title = v_title,
        channel = v_channel,
        status = v_status,
        message = v_message,
        promo_code = v_promo,
        discount_id = v_discount,
        starts_at = v_starts,
        ends_at = v_ends,
        updated_at = now()
    where id = v_id and store_id = p_store_id
    returning * into v_row;
    if not found then raise exception 'Campaign not found'; end if;
  end if;
  return to_jsonb(v_row);
end $$;

create or replace function public.restaurant_owner_delete_campaign(p_store_id uuid, p_campaign_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not restaurant_ops.can_manage_store_site(p_store_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  delete from public.restaurant_marketing_campaigns
  where id = p_campaign_id and store_id = p_store_id;
end $$;

revoke all on function public.restaurant_owner_save_campaign(uuid, jsonb), public.restaurant_owner_delete_campaign(uuid, uuid) from public, anon;
grant execute on function public.restaurant_owner_save_campaign(uuid, jsonb), public.restaurant_owner_delete_campaign(uuid, uuid) to authenticated;

-- 9. Expand professional sites to support 4 basic designs + marketing fields.
alter table restaurant_ops.pro_sites drop constraint if exists pro_sites_template_id_check;
alter table restaurant_ops.pro_sites add constraint pro_sites_template_id_check check (template_id between 1 and 4);

-- Add owner-friendly read RPC for pro site web admin portal & design/marketing.
create or replace function public.professional_owner_site_admin(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s restaurant_ops.pro_sites%rowtype;
  rev bigint := 1;
  base jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into s from restaurant_ops.pro_sites where slug = p_slug;
  if not found then raise exception 'Site not found'; end if;
  if not restaurant_ops.pro_manager(s.profile_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select revision into rev from restaurant_ops.settings where profile_id = s.profile_id;
  base := restaurant_ops.pro_content(s.profile_id) || s.content;
  return jsonb_build_object(
    'profile_id', s.profile_id,
    'slug', s.slug,
    'enabled', s.enabled,
    'test', s.test,
    'template_id', s.template_id,
    'revision', coalesce(rev, 1),
    'content', base
  );
end $$;
revoke all on function public.professional_owner_site_admin(text) from public, anon;
grant execute on function public.professional_owner_site_admin(text) to authenticated;

-- Update professional_site_editor to accept design + basic marketing fields too.
create or replace function public.professional_site_editor(p_profile uuid, p_revision bigint default null, p_updates jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s restaurant_ops.pro_sites%rowtype;
  v bigint;
  field text;
  val jsonb;
  txt text;
  item jsonb;
  pic bytea;
  v_tpl integer;
  v_content jsonb := '{}'::jsonb;
  v_soc_key text;
  v_soc_val text;
  v_has_tpl boolean := false;
  v_new_tpl integer;
begin
  if not restaurant_ops.pro_manager(p_profile) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select * into s from restaurant_ops.pro_sites where profile_id = p_profile for update;
  if not found then raise exception 'Website missing'; end if;
  select revision into v from restaurant_ops.settings where profile_id = p_profile for update;
  if p_updates is null then
    return jsonb_build_object(
      'revision', v,
      'template_id', s.template_id,
      'content', (restaurant_ops.pro_content(p_profile) || s.content) || jsonb_build_object('template_id', s.template_id)
    );
  end if;
  if jsonb_typeof(p_updates) <> 'object' then raise exception 'Invalid update'; end if;

  for field, val in select key, value from jsonb_each(p_updates) loop
    if field = 'template_id' then
      if jsonb_typeof(val) not in ('number', 'string') then raise exception 'Invalid template'; end if;
      v_tpl := (val #>> '{}')::integer;
      if v_tpl not between 1 and 4 then raise exception 'Invalid template'; end if;
      v_has_tpl := true;
      v_new_tpl := v_tpl;
    elsif field = 'accent_color' then
      txt := nullif(trim(coalesce(val #>> '{}', '')), '');
      if txt is not null and txt !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Invalid accent color'; end if;
      v_content := v_content || jsonb_build_object(field, txt);
    elsif field = 'announcement_active' then
      if jsonb_typeof(val) <> 'boolean' then raise exception 'Invalid boolean'; end if;
      v_content := v_content || jsonb_build_object(field, val);
    elsif field in ('tagline', 'announcement', 'seo_description') then
      if jsonb_typeof(val) not in ('string', 'null') then raise exception 'Invalid text'; end if;
      txt := nullif(trim(coalesce(val #>> '{}', '')), '');
      if txt is not null and length(txt) > 220 then raise exception 'Text too long'; end if;
      v_content := v_content || jsonb_build_object(field, coalesce(txt, ''));
    elsif field = 'social_links' then
      if jsonb_typeof(val) <> 'object' then raise exception 'Invalid social links'; end if;
      for v_soc_key, v_soc_val in select key, nullif(trim(value #>> '{}'), '') from jsonb_each(val) loop
        if v_soc_key not in ('instagram', 'facebook', 'tiktok', 'whatsapp', 'website', 'google_maps') then
          raise exception 'Unsupported social link';
        end if;
        if v_soc_val is not null and length(v_soc_val) > 300 then raise exception 'Social link too long'; end if;
      end loop;
      v_content := v_content || jsonb_build_object(field, val);
    elsif field = 'campaigns' then
      if jsonb_typeof(val) <> 'array' or jsonb_array_length(val) > 25 then raise exception 'Invalid campaigns'; end if;
      for item in select value from jsonb_array_elements(val) loop
        if jsonb_typeof(item) <> 'object' or length(coalesce(item->>'title', '')) > 120 or length(coalesce(item->>'message', '')) > 600 then
          raise exception 'Invalid campaign';
        end if;
      end loop;
      v_content := v_content || jsonb_build_object(field, val);
    elsif field in ('description', 'phone', 'email', 'address', 'zip', 'city') then
      if jsonb_typeof(val) <> 'string' then raise exception 'Invalid text'; end if;
      txt := val #>> '{}';
      if length(txt) > (case when field = 'description' then 1500 else 180 end) then
        raise exception 'Text too long';
      end if;
      v_content := v_content || jsonb_build_object(field, val);
    elsif field = 'hours' then
      if jsonb_typeof(val) <> 'array' or jsonb_array_length(val) <> 7 then raise exception 'Invalid hours'; end if;
      for item in select value from jsonb_array_elements(val) loop
        if jsonb_typeof(item) <> 'string' or length(item #>> '{}') > 60 then raise exception 'Invalid hours'; end if;
      end loop;
      v_content := v_content || jsonb_build_object(field, val);
    elsif field = 'services' then
      if jsonb_typeof(val) <> 'array' or jsonb_array_length(val) > 20 then raise exception 'Invalid services'; end if;
      for item in select value from jsonb_array_elements(val) loop
        if jsonb_typeof(item) <> 'object'
           or jsonb_typeof(item->'name') is distinct from 'string' or length(trim(item->>'name')) not between 1 and 120
           or jsonb_typeof(item->'text') is distinct from 'string' or length(item->>'text') > 1500
        then raise exception 'Invalid service'; end if;
      end loop;
      v_content := v_content || jsonb_build_object(field, val);
    elsif field in ('photos', 'logo') then
      if field = 'logo' then
        if val = 'null'::jsonb then
          v_content := v_content || jsonb_build_object(field, val);
          continue;
        end if;
        val := jsonb_build_array(val);
      end if;
      if jsonb_typeof(val) <> 'array' or jsonb_array_length(val) > 6 then raise exception 'Invalid photos'; end if;
      for item in select value from jsonb_array_elements(val) loop
        if jsonb_typeof(item) <> 'string' then raise exception 'Invalid image'; end if;
        pic := decode(item #>> '{}', 'base64');
        if octet_length(pic) not between 16 and 350000
           or (substring(pic from 1 for 3) <> decode('ffd8ff', 'hex')
               and substring(pic from 1 for 8) <> decode('89504e470d0a1a0a', 'hex'))
        then raise exception 'Invalid image'; end if;
      end loop;
      v_content := v_content || jsonb_build_object(field, case when field = 'logo' then val->0 else val end);
    else
      raise exception 'Unsupported website field';
    end if;
  end loop;

  update restaurant_ops.settings set revision = revision + 1 where profile_id = p_profile and revision = p_revision;
  if not found then raise exception 'Stale website'; end if;
  update restaurant_ops.pro_sites
  set content = content || v_content,
      template_id = case when v_has_tpl then v_new_tpl else template_id end
  where profile_id = p_profile;
  return jsonb_build_object('revision', v + 1, 'template_id', case when v_has_tpl then v_new_tpl else s.template_id end);
end $$;

-- Ensure professional_website returns template_id inside payload.
do $$
declare def text := pg_get_functiondef('public.professional_website(text,text,text)'::regprocedure);
begin
  if position('template_id' in def) = 0 then
    if position('restaurant_ops.pro_content(s.profile_id)||s.content' in def) > 0 then
      execute replace(def,
        'restaurant_ops.pro_content(s.profile_id)||s.content',
        'restaurant_ops.pro_content(s.profile_id)||s.content||jsonb_build_object(''template_id'',s.template_id)');
    end if;
  end if;
end $$;

-- 10. Unified "my_websites()" RPC for the Flutter app & owner hub.
create or replace function public.my_websites()
returns jsonb language sql stable security definer set search_path = '' as $$
  with rest as (
    select
      'restaurant'::text as kind,
      s.id as store_id,
      s.profile_id,
      s.name,
      s.slug,
      s.website_enabled as enabled,
      s.website_test_mode as is_test,
      s.website_template_id as template_id,
      coalesce(wt.name, 'Standard #1') as template_name,
      ('https://' || s.slug || '.allonssy.com/') as live_url,
      ('https://' || s.slug || '.allonssy.com/admin') as admin_url,
      ('https://' || s.slug || '.allonssy.com/admin?tab=marketing') as marketing_url,
      ('https://' || s.slug || '.allonssy.com/pos') as pos_url,
      s.pos_created and s.pos_enabled as has_pos,
      true as has_design,
      true as has_marketing
    from public.restaurant_stores s
    left join restaurant_ops.settings m on m.profile_id = s.profile_id
    left join restaurant_ops.website_templates wt on wt.id = s.website_template_id
    left join public.profiles p on p.id = coalesce(m.owner_id, s.profile_id)
    where auth.uid() is not null
      and s.is_active
      and s.website_created
      and coalesce(m.owner_id, s.profile_id) = auth.uid()
      and not coalesce(p.is_disabled, false)
  ),
  pro as (
    select
      'professional'::text as kind,
      null::uuid as store_id,
      ps.profile_id,
      restaurant_ops.label(coalesce(nullif(p.business_name, ''), p.full_name)) as name,
      ('pro-' || ps.slug) as slug,
      ps.enabled,
      ps.test as is_test,
      ps.template_id,
      case ps.template_id
        when 1 then 'Editorial Classic'
        when 2 then 'Modern Slate'
        when 3 then 'Botanical Light'
        when 4 then 'Bold Studio'
        else 'Editorial Classic'
      end as template_name,
      ('https://pro-' || ps.slug || '.allonssy.com/') as live_url,
      ('https://pro-' || ps.slug || '.allonssy.com/admin') as admin_url,
      ('https://pro-' || ps.slug || '.allonssy.com/admin?tab=marketing') as marketing_url,
      null::text as pos_url,
      false as has_pos,
      true as has_design,
      true as has_marketing
    from restaurant_ops.pro_sites ps
    join public.profiles p on p.id = ps.profile_id
    where auth.uid() is not null
      and restaurant_ops.pro_manager(ps.profile_id)
      and (exists(select 1 from restaurant_ops.settings m where m.profile_id = ps.profile_id and m.owner_id = auth.uid())
           or (not exists(select 1 from restaurant_ops.settings m where m.profile_id = ps.profile_id and m.owner_id is not null)
               and not p.is_unclaimed and p.id = auth.uid()))
  )
  select coalesce(jsonb_agg(row_to_json(t) order by t.kind, t.name), '[]'::jsonb)
  from (
    select * from rest
    union all
    select * from pro
  ) t
$$;
revoke all on function public.my_websites() from public, anon;
grant execute on function public.my_websites() to authenticated;

notify pgrst, 'reload schema';
commit;
