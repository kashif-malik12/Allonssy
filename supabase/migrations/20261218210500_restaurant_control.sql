begin;
set local role postgres;
set local lock_timeout='4s';
create schema if not exists restaurant_ops;
revoke all on schema restaurant_ops from public,anon,authenticated;
create table restaurant_ops.settings(
 profile_id uuid primary key references public.profiles(id) on delete cascade,
 owner_id uuid references auth.users(id) on delete restrict,
 listed boolean not null default true,
 revision bigint not null default 0,
 assigned_at timestamptz, assigned_by uuid
);
create table restaurant_ops.contacts(
 user_id uuid primary key references auth.users(id) on delete cascade,
 holder text not null
);
alter table public.restaurant_stores add column website_enabled boolean not null default true;
grant select (website_enabled) on public.restaurant_stores to anon,authenticated;
create function restaurant_ops.label(value text) returns text language plpgsql immutable strict set search_path='' as $$
begin
 if value ~ '[ÃÂ]' then return convert_from(convert_to(value,'WIN1252'),'UTF8'); end if;
 return value;
exception when character_not_in_repertoire or untranslatable_character then return value;
end $$;
create function restaurant_ops.admin_ok() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles where id=auth.uid() and is_admin and not is_disabled)
$$;
create function restaurant_ops.manages(pid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select restaurant_ops.admin_ok() or exists(select from restaurant_ops.settings s join public.profiles p on p.id=s.owner_id
 where s.profile_id=pid and s.owner_id=auth.uid() and not p.is_disabled)
$$;

-- Keep the listing ID stable. Until assigned, the existing POS account still works.
reset role;
create or replace function public.restaurant_store_owner(store_uuid uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.restaurant_stores s
 left join restaurant_ops.settings m on m.profile_id=s.profile_id
 join public.profiles p on p.id=coalesce(m.owner_id,s.profile_id)
 where s.id=store_uuid and (m.owner_id is not null or not p.is_unclaimed or exists(select from restaurant_ops.contacts where user_id=p.id)) and s.is_active and s.pos_enabled and not p.is_disabled and p.id=auth.uid())
$$;
set local role postgres;
create view restaurant_ops.eligible as
 select u.id,coalesce(h.holder,nullif(p.full_name,''),u.email) as name,u.email,p.phone,u.last_sign_in_at
 from auth.users u join public.profiles p using(id)
 left join restaurant_ops.contacts h on h.user_id=u.id
 where u.deleted_at is null and u.email_confirmed_at is not null and not u.is_anonymous
 and not p.is_disabled and not p.is_official_bot and (not p.is_unclaimed or h.user_id is not null)
 and not exists(select from allonssy_agent.contributors c where c.profile_id=u.id)
 and lower(u.email) not like all(array['%@allonssy.local','%@ris-voisins.fr','%@cloudtestlabaccounts.com','resto.%@ris-restos.fr','pro.%@artisans-essonne.fr']);

-- Both claim approval and direct admin assignment use the same atomic path.
create function restaurant_ops.approve() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' and new.status<>'pending' then raise exception 'Submit a pending claim'; end if;
 if not exists(select from public.profiles where id=new.profile_id and is_restaurant) then return new; end if;
 if tg_op='INSERT' then
   if not restaurant_ops.admin_ok() and (auth.uid() is null or new.requester_id is distinct from auth.uid()) then raise exception 'Sign in to claim'; end if;
   if exists(select from restaurant_ops.settings where profile_id=new.profile_id and owner_id is not null) then raise exception 'Already assigned'; end if;
   return new;
 end if;
 if new.status='approved' and old.status is distinct from 'approved' then
   if not restaurant_ops.admin_ok() or old.status<>'pending' or new.requester_id is distinct from old.requester_id or new.profile_id<>old.profile_id then raise exception 'Invalid approval'; end if;
   if not exists(select from restaurant_ops.eligible where id=new.requester_id) then raise exception 'Verified account required'; end if;
   insert into restaurant_ops.settings(profile_id,owner_id,assigned_at,assigned_by,revision)
   values(new.profile_id,new.requester_id,now(),auth.uid(),1)
   on conflict(profile_id) do update set owner_id=excluded.owner_id,assigned_at=now(),assigned_by=auth.uid(),revision=restaurant_ops.settings.revision+1
   where restaurant_ops.settings.owner_id is null;
   if not found then raise exception 'Restaurant already assigned'; end if;
   update public.posts set is_unclaimed=false where user_id=new.profile_id and post_type='food_ad' and is_unclaimed;
   update public.business_claims set status='rejected' where profile_id=new.profile_id and status='pending' and id<>new.id;
 end if;
 return new;
end $$;
create trigger restaurant_assign before insert or update of status on public.business_claims for each row execute function restaurant_ops.approve();

create function public.admin_assign_restaurant(p_profile uuid,p_user uuid,p_claim uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare cid uuid; person restaurant_ops.eligible%rowtype;
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required'; end if;
 perform 1 from public.profiles where id=p_profile and is_restaurant and is_unclaimed for update;
 if not found then raise exception 'Refresh restaurant'; end if;
 select * into strict person from restaurant_ops.eligible where id=p_user;
 if p_claim is null then
   select id into cid from public.business_claims where profile_id=p_profile and requester_id=p_user and status='pending' order by created_at desc limit 1;
   if not found then
    insert into public.business_claims(profile_id,requester_id,requester_name,contact_email,proof_notes)
    values(p_profile,p_user,person.name,person.email,'Direct assignment by administrator') returning id into cid;
   end if;
 else cid:=p_claim; end if;
 update public.business_claims set status='approved' where id=cid and requester_id=p_user and profile_id=p_profile and status='pending';
 if not found then raise exception 'Claim changed'; end if;
end $$;

-- Only enabled channels can take orders. Preserve history across mode changes.
create function restaurant_ops.order_mode() returns trigger language plpgsql security definer set search_path='' as $$
declare current_mode boolean;
begin
 select is_test_mode into current_mode from public.restaurant_stores where id=new.store_id and is_active for share;
 if current_mode is null or new.is_test is distinct from current_mode then raise exception 'Store mode changed. Reload.'; end if;
 return new;
end $$;
create trigger check_store_mode before insert on public.restaurant_orders for each row execute function restaurant_ops.order_mode();
do $patch$
declare def text; fn regprocedure;
begin
 foreach fn in array array['public.guard_claimed_restaurant_insert()'::regprocedure,'public.guard_claimed_restaurant_menu()'::regprocedure] loop
   def:=pg_get_functiondef(fn);
   if position('auth.uid() IS NULL OR auth.uid() != v_owner_id' in def)=0 then raise exception 'Unexpected menu guard'; end if;
   execute replace(def,'auth.uid() IS NULL OR auth.uid() != v_owner_id','NOT (public.restaurant_store_owner(v_store_id) OR restaurant_ops.manages(v_owner_id) OR restaurant_ops.admin_ok())');
 end loop;
end $patch$;
reset role;
do $patch$ declare def text; begin
 def:=pg_get_functiondef('public.restaurant_pickup_submit(uuid,text,text,text,jsonb)'::regprocedure);
 if position('AND is_active AND accepting_orders;' in def)=0 then raise exception 'Unexpected pickup function'; end if;
 execute replace(def,'AND is_active AND accepting_orders;','AND is_active AND website_enabled AND accepting_orders FOR SHARE; IF FOUND AND COALESCE((p_lines->0->>''test_mode'')::boolean,true) IS DISTINCT FROM s.is_test_mode THEN RAISE EXCEPTION ''Store mode changed. Reload.''; END IF;');
end $patch$;
set local role postgres;
do $patch$ declare def text; begin
 def:=pg_get_functiondef('public.search_nearby_entities(double precision,double precision,double precision,text,boolean)'::regprocedure);
 if position('WHERE p.is_disabled = false' in def)=0 then raise exception 'Unexpected search'; end if;
 execute replace(def,'WHERE p.is_disabled = false','WHERE p.is_disabled = false AND NOT EXISTS (SELECT FROM restaurant_ops.settings m WHERE m.profile_id=p.id AND NOT m.listed)');
end $patch$;
-- Product source is immutable for POS mirrors. Native changes never update restaurant_items.
create function public.restaurant_visible(pid uuid, source_key text default null, item_key text default null)
returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select from restaurant_ops.settings where profile_id=pid and not listed)
 and (source_key is distinct from 'restaurant_pos' or exists(
 select from public.restaurant_stores s join public.restaurant_items i on i.store_id=s.id
 where s.profile_id=pid and i.id::text=item_key and i.is_available and s.is_active
 and not s.auto_sync_disabled and not s.is_test_mode))
$$;
create policy restaurant_visibility on public.profiles as restrictive for select to anon,authenticated
using (not is_restaurant or id=auth.uid() or public.restaurant_visible(id));
create policy restaurant_product_visibility on public.posts as restrictive for select to anon,authenticated
using (post_type<>'food_ad' or (item_status is distinct from 'reserved' and public.restaurant_visible(user_id,external_source,external_id))
 or (user_id=auth.uid() and external_source is distinct from 'restaurant_pos'));
do $patch$
declare def text;
begin
 def:=pg_get_functiondef('public.sync_restaurant_item_to_allonssy_post()'::regprocedure);
 if position('IF v_is_test_mode THEN' in def)=0 then raise exception 'Unexpected menu trigger'; end if;
 def:=regexp_replace(def,'IF v_is_test_mode THEN[^;]+;[[:space:]]+RETURN NEW;[[:space:]]+END IF;',
 'IF v_is_test_mode OR NOT EXISTS (SELECT FROM public.restaurant_stores WHERE id=NEW.store_id AND NOT auto_sync_disabled AND is_active) THEN RETURN NEW; END IF;');
 if position('AND NOT auto_sync_disabled' in def)=0 then raise exception 'Sync patch missing'; end if;
 def:=replace(def,'market_title = NEW.name,','image_url = NEW.image_url, market_title = NEW.name,');
 def:=replace(def,'content, visibility, location_name','content, image_url, visibility, location_name');
 def:=replace(def,'NEW.name), ''public'', v_city','NEW.name), NEW.image_url, ''public'', v_city');
 execute def;
end $patch$;
create or replace function public.sync_all_restaurant_items_to_posts(p_store_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not (restaurant_ops.admin_ok() or public.restaurant_store_owner(p_store_id) or exists(select from public.restaurant_stores where id=p_store_id and restaurant_ops.manages(profile_id))) then raise exception 'Access denied'; end if;
 perform 1 from public.restaurant_stores where id=p_store_id and is_active and not is_test_mode and not auto_sync_disabled for update;
 if not found then raise exception 'POS publishing disabled'; end if;
 update public.restaurant_items set updated_at=now() where store_id=p_store_id;
 get diagnostics n=row_count;
 return n;
end $$;

create function public.restaurant_controls(p_profile uuid,p_revision bigint,p_changes jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare s public.restaurant_stores%rowtype; m restaurant_ops.settings%rowtype; live boolean; syncing boolean;
begin
 if not restaurant_ops.manages(p_profile) or not exists(select from public.profiles where id=p_profile and is_restaurant) then raise exception 'Access denied'; end if;
 if jsonb_typeof(p_changes) is distinct from 'object' or exists(select from jsonb_each(p_changes) where key not in ('listed','website','pos','live','sync') or jsonb_typeof(value)<>'boolean') then raise exception 'Invalid settings'; end if;
 if not restaurant_ops.admin_ok() and p_changes ?| array['website','pos','live'] then raise exception 'Admin required'; end if;
 insert into restaurant_ops.settings(profile_id) values(p_profile) on conflict do nothing;
 select * into strict m from restaurant_ops.settings where profile_id=p_profile for update;
 if m.revision is distinct from p_revision then raise exception 'Stale restaurant settings'; end if;
 update restaurant_ops.settings set revision=revision+1,listed=coalesce((p_changes->>'listed')::boolean,listed) where profile_id=p_profile;
 if not (p_changes ?| array['website','pos','live','sync']) then return; end if;
 select * into strict s from public.restaurant_stores where profile_id=p_profile and is_active for update;
 if m.owner_id is null and exists(select from public.profiles where id=p_profile and is_unclaimed) and not exists(select from restaurant_ops.contacts where user_id=p_profile)
    and (p_changes @> '{"pos":true}' or p_changes @> '{"live":true}' or p_changes @> '{"website":true}') then raise exception 'Assign an owner first'; end if;
 live:=coalesce((p_changes->>'live')::boolean,not s.is_test_mode);
 syncing:=coalesce((p_changes->>'sync')::boolean,not s.auto_sync_disabled);
 if live=s.is_test_mode and exists(select from public.restaurant_orders where store_id=s.id and status not in ('completed','cancelled','canceled','refunded')) then raise exception 'Open orders'; end if;
 if not live and (p_changes->>'sync')::boolean then raise exception 'Test menu cannot be published'; end if;
 update public.restaurant_stores set website_enabled=coalesce((p_changes->>'website')::boolean,website_enabled),
 pos_enabled=coalesce((p_changes->>'pos')::boolean,pos_enabled),is_test_mode=not live,
 auto_sync_disabled=not (live and syncing),updated_at=now() where id=s.id;
 if live and syncing and (p_changes ? 'sync' or s.is_test_mode) then perform public.sync_all_restaurant_items_to_posts(s.id); end if;
end $$;

create function public.restaurant_native_product(p_profile uuid,p_item uuid,p_name text,p_price numeric,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
declare p public.profiles%rowtype;
begin
 if not restaurant_ops.manages(p_profile) then raise exception 'Access denied'; end if;
 select * into strict p from public.profiles where id=p_profile and is_restaurant;
 if coalesce(length(trim(p_name)),0) not between 1 and 120 or p_price is null or p_price not between 0 and 99999 or p_active is null then raise exception 'Invalid product'; end if;
 if p_item is null then
   insert into public.posts(user_id,post_type,author_profile_type,market_title,market_category,market_price,content,latitude,longitude,location_name,visibility,share_scope,is_unclaimed,item_status)
   values(p.id,'food_ad','business',trim(p_name),'other_food',round(p_price,2),trim(p_name),p.latitude,p.longitude,p.city,'public','public',p.is_unclaimed,case when p_active then 'available' else 'reserved' end);
 else
   update public.posts set content=case when content=market_title then trim(p_name) else content end,market_title=trim(p_name),market_price=round(p_price,2),
     item_status=case when p_active then 'available' else 'reserved' end
   where id=p_item and user_id=p_profile and external_source is null and post_type='food_ad' and visibility='public';
   if not found then raise exception 'Native item not found'; end if;
 end if;
end $$;
create table restaurant_ops.templates(
 id integer primary key,
 name text not null unique,
 enabled boolean not null default true
);
insert into restaurant_ops.templates(id,name) values(1,'Standard #1');
alter table public.restaurant_stores add column template_id integer not null default 1 references restaurant_ops.templates(id);
grant select(template_id) on public.restaurant_stores to anon,authenticated;
create function public.admin_setup_pos(p_profile uuid,p_template integer,p_slug text,p_address text,p_revision bigint)
returns void language plpgsql security definer set search_path='' as $$
declare p public.profiles%rowtype; s public.restaurant_stores%rowtype; m restaurant_ops.settings%rowtype;
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required'; end if;
 if not exists(select from restaurant_ops.templates where id=p_template and enabled) then raise exception 'Unknown template'; end if;
 select * into strict p from public.profiles where id=p_profile and is_restaurant and not is_disabled for update;
 insert into restaurant_ops.settings(profile_id) values(p_profile) on conflict do nothing;
 select * into strict m from restaurant_ops.settings where profile_id=p_profile for update;
 if m.revision is distinct from p_revision then raise exception 'Stale restaurant settings'; end if;
 select * into s from public.restaurant_stores where profile_id=p_profile for update;
 if found then
   if s.slug is distinct from p_slug then raise exception 'Store already exists'; end if;
   update public.restaurant_stores set template_id=p_template, updated_at=now() where id=s.id;
 else
   if p.restaurant_store_id is not null or p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
     or p_slug in ('www','app','api','admin','supabase','pos','pos-preview','stock','mail','smtp','webmail','dev','auth','test','cdn','localhost','demo','support','dashboard','status','docs','blog','ftp','staging') then raise exception 'Invalid subdomain'; end if;
   if coalesce(length(trim(p_address)),0) not between 2 and 180 or p_address ~ '[<>]' then raise exception 'Invalid address'; end if;
   if coalesce(p.business_name,p.full_name,'') ~ '[<>]' or p.city ~ '[<>]' then raise exception 'Check restaurant details'; end if;
   insert into public.restaurant_stores(slug,name,address,city,postal_code,phone,profile_id,template_id,
      is_active,is_test_mode,website_enabled,pos_enabled,auto_sync_disabled,accepting_orders,cashier_pin)
   values(p_slug,restaurant_ops.label(coalesce(nullif(p.business_name,''),p.full_name)),trim(p_address),restaurant_ops.label(p.city),p.zipcode,p.phone,p.id,p_template,
      true,true,false,m.owner_id is not null or not p.is_unclaimed,true,true,gen_random_uuid()::text) returning * into s;
   insert into public.restaurant_staff(store_id,name,role,is_active,pin) values(s.id,'Gérant','owner',true,gen_random_uuid()::text);
 end if;
 update restaurant_ops.settings set revision=revision+1 where profile_id=p_profile;
end $$;
revoke all on function public.admin_setup_pos(uuid,integer,text,text,bigint) from public,anon;
grant execute on function public.admin_setup_pos(uuid,integer,text,text,bigint) to authenticated;
create function public.restaurant_console()
returns jsonb language plpgsql stable security definer set search_path='' set timezone='Europe/Paris' as $$
declare admin boolean:=restaurant_ops.admin_ok();
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 return (
 with restaurants as materialized (
  select p.id,restaurant_ops.label(coalesce(nullif(p.business_name,''),p.full_name)) as name,p.restaurant_type as category,restaurant_ops.label(coalesce(s.city,p.city)) as city,
  coalesce(s.address,substring(restaurant_ops.label(p.business_profile) from 'Situé au (.*?), [0-9]{5}')) as address,coalesce(s.postal_code,p.zipcode) as postcode,p.latitude,p.longitude,
  coalesce(s.phone,p.phone) as phone,p.is_unclaimed as unclaimed,coalesce(m.listed,true) as listed,
  coalesce(m.revision,0) as revision,m.owner_id,to_char(m.assigned_at,'YYYY-MM-DD HH24:MI') as assigned,
  coalesce(h.holder,op.full_name) as owner_name,case when admin then ou.email end as owner_email,
  case when admin then op.phone end as owner_phone,ou.email_confirmed_at is not null as verified,
  case when admin then to_char(ou.last_sign_in_at,'YYYY-MM-DD HH24:MI') end as owner_login,
  case when admin and m.owner_id is null then linked.holder end as linked_name,
  case when admin and m.owner_id is null and linked.holder is not null then p.id end as linked_id,
  s.id as store,s.slug,s.template_id,s.website_enabled as website,s.pos_enabled as pos,not s.is_test_mode as live,
  not s.auto_sync_disabled and not s.is_test_mode as sync,s.is_active as enabled,s.accepting_orders as orders,
  not p.is_disabled and coalesce(m.listed,true) as visible
  from public.profiles p left join public.restaurant_stores s on s.profile_id=p.id
  left join restaurant_ops.settings m on m.profile_id=p.id
  left join public.profiles op on op.id=m.owner_id left join auth.users ou on ou.id=m.owner_id
  left join restaurant_ops.contacts h on h.user_id=m.owner_id left join restaurant_ops.contacts linked on linked.user_id=p.id
  where p.is_restaurant and (admin or (m.owner_id=auth.uid() and not op.is_disabled))
 ), items as (
   select r.id as pid,b.id,restaurant_ops.label(coalesce(b.market_title,b.content)) as name,b.market_price as price,'native' as origin,
   b.item_status='available' as available, r.visible and b.item_status='available' as active
   from restaurants r join public.posts b on b.user_id=r.id where b.post_type='food_ad' and b.external_source is null and b.visibility='public'
   union all
   select r.id,i.id,i.name,i.price,'pos',i.is_available,
   r.visible and r.sync and r.enabled and i.is_available and exists(
     select from public.posts b where b.user_id=r.id and b.external_source='restaurant_pos' and b.external_id=i.id::text and b.visibility='public' and b.item_status='available')
   from restaurants r join public.restaurant_items i on i.store_id=r.store
 )
 select jsonb_build_object('updated',to_char(now(),'HH24:MI:SS'),
 'templates',(select jsonb_agg(jsonb_build_object('id',id,'name',name) order by id) from restaurant_ops.templates where enabled),
 'accounts',case when admin then coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'email',email,'phone',phone) order by name) from restaurant_ops.eligible),'[]') else '[]'::jsonb end,
 'rows',coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object(
   'products',coalesce((select jsonb_agg(to_jsonb(i)-'pid' order by i.name) from items i where i.pid=r.id),'[]'),
   'claims',case when admin then coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'user',c.requester_id,'name',c.requester_name,'email',c.contact_email,'phone',c.contact_phone,'notes',c.proof_notes)) from public.business_claims c where c.profile_id=r.id and c.status='pending'),'[]') else '[]'::jsonb end
 ) order by r.store nulls last,r.name) from restaurants r),'[]'))
 );
end $$;
revoke all on function public.restaurant_console(),public.admin_assign_restaurant(uuid,uuid,uuid),public.restaurant_controls(uuid,bigint,jsonb),public.restaurant_native_product(uuid,uuid,text,numeric,boolean) from public,anon;
grant execute on function public.restaurant_console(),public.admin_assign_restaurant(uuid,uuid,uuid),public.restaurant_controls(uuid,bigint,jsonb),public.restaurant_native_product(uuid,uuid,text,numeric,boolean) to authenticated;
do $patch$
declare def text;
begin
 def:=pg_get_functiondef('public.admin_registration_directory(text)'::regprocedure);
 if position('when p.is_unclaimed or' in def)=0 then raise exception 'Unexpected directory version'; end if;
 def:=replace(def,'when p.is_unclaimed or','when exists (select from restaurant_ops.contacts where user_id=u.id) then ''registrations'' when p.is_unclaimed or');
 def:=replace(def,'coalesce(p.business_name, p.full_name,','coalesce((select holder from restaurant_ops.contacts where user_id=u.id),p.business_name, p.full_name,');
 execute def;
end $patch$;
create function public.my_restaurants_exist() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from restaurant_ops.settings where owner_id=auth.uid())
$$;
revoke all on function public.my_restaurants_exist() from public,anon;
grant execute on function public.my_restaurants_exist() to authenticated;
notify pgrst,'reload schema';
commit;
