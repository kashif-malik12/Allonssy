begin;
set local lock_timeout='4s';
set local role postgres;
alter table public.restaurant_stores add column website_test_mode boolean not null default true;
do $guard$ begin if exists(select from public.restaurant_stores where not is_test_mode) then raise exception 'Backfill existing live sites before deployment';end if;end $guard$;
grant select(website_test_mode) on public.restaurant_stores to anon,authenticated;
create table restaurant_ops.code_sessions(
 store uuid references public.restaurant_stores on delete cascade,
 digest bytea primary key, valid_until timestamptz not null
);
revoke all on restaurant_ops.code_sessions from public,anon,authenticated,service_role;
create index code_sessions_store on restaurant_ops.code_sessions(store);

create function public.restaurant_code_login(p_slug text,p_code text,p_pos boolean)
returns text language plpgsql security definer set search_path='' as $$
declare target uuid; ticket restaurant_ops.preview_codes%rowtype; handle text;
begin
 select s.id into target from public.restaurant_stores s
 where s.slug=p_slug and s.is_active and (case when p_pos then s.is_test_mode else s.website_test_mode end) and (case when p_pos then s.pos_enabled else s.website_enabled end) for share;
 if target is null or restaurant_ops.holder(target) is null then return null;end if;
 select * into ticket from restaurant_ops.preview_codes where store=target for update;
 if not found or ticket.retry_after>now() then return null;end if;
 if restaurant_ops.preview_value(ticket.seed) is distinct from upper(trim(p_code)) then
   update restaurant_ops.preview_codes set attempts=(attempts+1)%5,
    retry_after=case when attempts>=4 then now()+interval '1 minute' end where store=target;
   return null;
 end if;
 update restaurant_ops.preview_codes set attempts=0,retry_after=null where store=target;
 handle:=encode(extensions.gen_random_bytes(32),'hex');
 delete from restaurant_ops.code_sessions where valid_until<=now();
 insert into restaurant_ops.code_sessions values(target,extensions.digest(handle,'sha256'),now()+interval '8 hours');
 return handle;
end $$;

create function public.restaurant_code_access(p_store uuid,p_pos boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from restaurant_ops.code_sessions c join public.restaurant_stores s on c.store=s.id
 where s.id=p_store and s.is_active and (case when p_pos then s.is_test_mode else s.website_test_mode end) and c.valid_until>now()
 and (case when p_pos then s.pos_enabled else s.website_enabled end)
 and c.digest=extensions.digest(nullif(current_setting('request.headers',true),'')::jsonb->>'x-restaurant-preview','sha256')
 and restaurant_ops.holder(s.id) is not null)
$$;
create function public.restaurant_code_logout() returns void language sql security definer set search_path='' as $$
 delete from restaurant_ops.code_sessions where digest=extensions.digest(nullif(current_setting('request.headers',true),'')::jsonb->>'x-restaurant-preview','sha256')
$$;
revoke all on function public.restaurant_code_login(text,text,boolean),public.restaurant_code_access(uuid,boolean),public.restaurant_code_logout() from public;
grant execute on function public.restaurant_code_login(text,text,boolean),public.restaurant_code_access(uuid,boolean),public.restaurant_code_logout() to anon,authenticated;

create function restaurant_ops.clear_code_sessions() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='preview_codes' then delete from restaurant_ops.code_sessions where store=new.store;
 elsif tg_table_name='restaurant_stores' then delete from restaurant_ops.code_sessions where store=new.id;
 else delete from restaurant_ops.code_sessions where store in (select id from public.restaurant_stores where profile_id=new.profile_id);end if;
 return new;
end $$;
create trigger changed_test_code after update of seed on restaurant_ops.preview_codes for each row execute function restaurant_ops.clear_code_sessions();
create trigger changed_test_channels after update on public.restaurant_stores for each row
 when ((old.website_test_mode,old.is_test_mode,old.is_active,old.profile_id,old.website_enabled,old.pos_enabled) is distinct from
 (new.website_test_mode,new.is_test_mode,new.is_active,new.profile_id,new.website_enabled,new.pos_enabled))
 execute function restaurant_ops.clear_code_sessions();
create trigger changed_test_owner after update of owner_id on restaurant_ops.settings for each row when(old.owner_id is distinct from new.owner_id) execute function restaurant_ops.clear_code_sessions();

-- Code users can run the test checkout and manage test tickets only.
grant select on public.restaurant_orders,public.restaurant_order_items,public.restaurant_variant_groups to anon;
grant insert (store_id,customer_name,customer_phone,order_type,pickup_time,status,payment_method,payment_status,subtotal_price,discount_name,discount_type,discount_value,discount_amount,total_price,is_test,staff_name) on public.restaurant_orders to anon;
grant update (status,payment_method,payment_status,subtotal_price,discount_name,discount_type,discount_value,discount_amount,total_price) on public.restaurant_orders to anon;
grant insert (order_id,item_name,selected_size,selected_secondary,selected_sauce,selected_extras,selected_options,quantity,unit_price,total_price,notes) on public.restaurant_order_items to anon;
create policy code_read_orders on public.restaurant_orders for select to anon using(is_test and public.restaurant_code_access(store_id,true));
create policy code_insert_orders on public.restaurant_orders for insert to anon with check(is_test and public.restaurant_code_access(store_id,true));
create policy code_update_orders on public.restaurant_orders for update to anon using(is_test and public.restaurant_code_access(store_id,true)) with check(is_test and public.restaurant_code_access(store_id,true));
create policy code_read_lines on public.restaurant_order_items for select to anon using(exists(select from public.restaurant_orders o where o.id=order_id and o.is_test and public.restaurant_code_access(o.store_id,true)));
create policy code_insert_lines on public.restaurant_order_items for insert to anon with check(exists(select from public.restaurant_orders o where o.id=order_id and o.is_test and public.restaurant_code_access(o.store_id,true)));
create policy code_discounts on public.restaurant_discounts for select to anon using(public.restaurant_code_access(store_id,true));
create policy code_variants on public.restaurant_variant_groups for select to anon using(public.restaurant_code_access(store_id,true));

create trigger clear_web_preview after update of website_test_mode on public.restaurant_stores for each row
 when(old.website_test_mode is distinct from new.website_test_mode) execute function restaurant_ops.reset_preview();

do $$
declare def text; fn regprocedure;
begin
 def:=pg_get_functiondef('public.restaurant_admin_test(uuid,boolean)'::regprocedure);
 execute replace(def,'s.is_test_mode and s.is_active','(case when p_pos then s.is_test_mode else s.website_test_mode end) and s.is_active');
 foreach fn in array array['public.restaurant_preview_issue(uuid)'::regprocedure,'public.restaurant_preview_unlock(text,text)'::regprocedure] loop
   def:=pg_get_functiondef(fn);
   if position('is_test_mode and (website_enabled or pos_enabled)' in def)=0 then raise exception 'Unexpected owner access';end if;
   execute replace(def,'is_test_mode and (website_enabled or pos_enabled)','((website_test_mode and website_enabled) or (is_test_mode and pos_enabled))');
 end loop;
 def:=pg_get_functiondef('public.restaurant_console()'::regprocedure);
 execute replace(def,'not s.is_test_mode as live,','not s.is_test_mode as live,not s.website_test_mode as website_live,');
 def:=pg_get_functiondef('public.restaurant_controls(uuid,bigint,jsonb)'::regprocedure);
 def:=replace(def,'''live''','''pos_live''');
 def:=replace(def,'''pos'',''pos_live''','''pos'',''website_live'',''pos_live''');
 def:=replace(def,'{"live":true}','{"pos_live":true}');
 def:=replace(def,'or p_changes @> ''{"website":true}''','or p_changes @> ''{"website":true}'' or p_changes @> ''{"website_live":true}''');
 def:=replace(def,'if live=s.is_test_mode and exists','if (live=s.is_test_mode or (p_changes->>''website_live'')::boolean=s.website_test_mode) and exists');
 def:=replace(def,'set website_enabled=','set website_test_mode=coalesce(not (p_changes->>''website_live'')::boolean,website_test_mode),website_enabled=');
 if position('website_test_mode=coalesce' in def)=0 or position('p_changes->>''pos_live''' in def)=0 then raise exception 'Control mismatch';end if;
 execute def;
end $$;

create function restaurant_ops.owner_session(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from restaurant_ops.preview_access a join auth.sessions u on u.id=a.sid and u.user_id=a.holder
 where a.store=target and a.sid=nullif(auth.jwt()->>'session_id','')::uuid and a.holder=auth.uid()
 and a.expires>now() and a.holder=restaurant_ops.holder(target))
$$;

create function restaurant_ops.channel_access(target uuid,pos boolean) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.restaurant_stores s where s.id=target and s.is_active
 and (case when pos then s.pos_enabled else s.website_enabled end)
 and (case when (case when pos then s.is_test_mode else s.website_test_mode end)
 then public.restaurant_admin_test(target,pos) or public.restaurant_code_access(target,pos) or restaurant_ops.owner_session(target)
 else not pos or auth.uid()=restaurant_ops.holder(target) end))
$$;
create or replace function public.restaurant_preview_access(p_store uuid) returns boolean language sql stable security definer set search_path='' as $$
 select restaurant_ops.channel_access(p_store,true) or restaurant_ops.channel_access(p_store,false)
$$;
create or replace function public.restaurant_preview_gate(p_slug text,p_pos boolean) returns text language sql stable security definer set search_path='' as $$
 select case when not (case when p_pos then s.pos_enabled else s.website_enabled end) then 'closed'
 when not (case when p_pos then s.is_test_mode else s.website_test_mode end) then 'live'
 when restaurant_ops.channel_access(s.id,p_pos) then 'test' else 'locked' end
 from public.restaurant_stores s where s.slug=p_slug and s.is_active
$$;
create function public.restaurant_live_pos_access(p_slug text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.restaurant_stores s where s.slug=p_slug and s.is_active and s.pos_enabled and not s.is_test_mode and auth.uid()=restaurant_ops.holder(s.id))
$$;
revoke all on function public.restaurant_live_pos_access(text) from public,anon;
grant execute on function public.restaurant_live_pos_access(text) to authenticated;
reset role;
do $$
declare def text;
begin
 def:=pg_get_functiondef('public.restaurant_store_owner(uuid)'::regprocedure);
 if position('public.restaurant_preview_access(store_uuid)' in def)=0 then raise exception 'POS permissions changed';end if;
 execute replace(def,'public.restaurant_preview_access(store_uuid)','(not s.is_test_mode or restaurant_ops.owner_session(store_uuid))');
 def:=pg_get_functiondef('public.restaurant_pickup_submit(uuid,text,text,text,jsonb)'::regprocedure);
 if position('AND website_enabled AND accepting_orders FOR SHARE' in def)=0 then raise exception 'Pickup changed';end if;
 def:=replace(def,'AND website_enabled AND accepting_orders FOR SHARE','AND website_enabled AND pos_enabled AND website_test_mode=is_test_mode AND accepting_orders FOR SHARE');
 execute replace(def,'public.restaurant_preview_access(p_store_id)','restaurant_ops.channel_access(p_store_id,false)');
end $$;
set local role postgres;
-- Existing stores already have both channels. New setups reserve only the requested channel.
alter table public.restaurant_stores add column website_created boolean not null default true,
 add column pos_created boolean not null default true,
 add constraint website_needs_setup check(website_created or (not website_enabled and website_test_mode)),
 add constraint pos_needs_setup check(pos_created or (not pos_enabled and is_test_mode));

alter function public.admin_setup_pos(uuid,integer,text,text,bigint) set schema restaurant_ops;
revoke all on function restaurant_ops.admin_setup_pos(uuid,integer,text,text,bigint) from public,anon,authenticated,service_role;

create function restaurant_ops.setup_channel(pid uuid,template integer,slug_key text,addr text,revision_no bigint,web boolean)
returns void language plpgsql security definer set search_path='' as $$
declare s public.restaurant_stores%rowtype; fresh boolean;
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required';end if;
 perform 1 from public.profiles where id=pid and is_restaurant and not is_disabled for update;
 if not found then raise exception 'Restaurant unavailable';end if;
 select * into s from public.restaurant_stores where profile_id=pid;
 fresh:=not found;
 if web and not fresh and s.website_created then raise exception 'Website already exists';end if;
 perform restaurant_ops.admin_setup_pos(pid,case when web then coalesce(s.template_id,1) else template end,slug_key,addr,revision_no);
 if fresh then
   update public.restaurant_stores set website_created=web,website_enabled=web,website_test_mode=true,
     pos_created=not web,pos_enabled=not web,is_test_mode=true where profile_id=pid;
 elsif web then
   update public.restaurant_stores set website_created=true,website_enabled=true,website_test_mode=true where profile_id=pid;
 elsif not s.pos_created then
   update public.restaurant_stores set pos_created=true,pos_enabled=true,is_test_mode=true,auto_sync_disabled=true where profile_id=pid;
 end if;
end $$;
revoke all on function restaurant_ops.setup_channel(uuid,integer,text,text,bigint,boolean) from public,anon,authenticated;
create function public.admin_setup_pos(p_profile uuid,p_template integer,p_slug text,p_address text,p_revision bigint)
returns void language sql security definer set search_path='' as $$
 select restaurant_ops.setup_channel(p_profile,p_template,p_slug,p_address,p_revision,false)
$$;
create function public.admin_setup_website(p_profile uuid,p_template integer,p_slug text,p_address text,p_revision bigint)
returns void language sql security definer set search_path='' as $$
 select restaurant_ops.setup_channel(p_profile,p_template,p_slug,p_address,p_revision,true)
$$;
revoke all on function public.admin_setup_pos(uuid,integer,text,text,bigint),public.admin_setup_website(uuid,integer,text,text,bigint) from public,anon;
grant execute on function public.admin_setup_pos(uuid,integer,text,text,bigint),public.admin_setup_website(uuid,integer,text,text,bigint) to authenticated;
do $$
declare def text;
begin
 def:=pg_get_functiondef('public.restaurant_console()'::regprocedure);
 execute replace(def,'s.id as store,s.slug','s.id as store,s.website_created,s.pos_created,s.slug');
 def:=pg_get_functiondef('restaurant_ops.activate_preview()'::regprocedure);
 execute replace(def,'website_enabled=true,pos_enabled=true','website_enabled=website_created,pos_enabled=pos_created');
 def:=pg_get_functiondef('public.restaurant_controls(uuid,bigint,jsonb)'::regprocedure);
 execute replace(def,'and (p_changes @> ''{"pos":true}'' or p_changes @> ''{"pos_live":true}'' or p_changes @> ''{"website":true}'' or p_changes @> ''{"website_live":true}'')','and (p_changes @> ''{"pos_live":true}'' or p_changes @> ''{"website_live":true}'')');
end $$;
reset role;
notify pgrst,'reload schema';
commit;
