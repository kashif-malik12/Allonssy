begin;
set local lock_timeout='4s';
set local role postgres;
create table restaurant_ops.preview_codes(
 store uuid primary key references public.restaurant_stores on delete cascade,
 holder uuid not null, digest bytea not null, expires timestamptz not null, attempts int not null default 0
);
create table restaurant_ops.preview_access(
 store uuid references public.restaurant_stores on delete cascade,
 sid uuid, holder uuid not null, expires timestamptz not null, primary key(store,sid)
);
revoke all on restaurant_ops.preview_codes,restaurant_ops.preview_access from public,anon,authenticated;

create function restaurant_ops.holder(p_store uuid) returns uuid language sql stable security definer set search_path='' as $$
 select p.id from public.restaurant_stores s left join restaurant_ops.settings m on m.profile_id=s.profile_id
 join public.profiles p on p.id=coalesce(m.owner_id,s.profile_id)
 where s.id=p_store and s.is_active and not p.is_disabled and
 (m.owner_id is not null or not p.is_unclaimed or exists(select from restaurant_ops.contacts where user_id=p.id))
$$;

create function public.restaurant_preview_access(p_store uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.restaurant_stores s where s.id=p_store and s.is_active and
 (not s.is_test_mode or ((s.website_enabled or s.pos_enabled) and exists(
 select from restaurant_ops.preview_access a join auth.sessions u on u.id=a.sid and u.user_id=a.holder
 where a.store=s.id and a.sid=nullif(auth.jwt()->>'session_id','')::uuid and a.holder=auth.uid()
 and a.expires>now() and a.holder=restaurant_ops.holder(s.id)))))
$$;

create function public.restaurant_preview_gate(p_slug text,p_pos boolean) returns text language sql stable security definer set search_path='' as $$
 select case when not (case when p_pos then s.pos_enabled else s.website_enabled end) then 'closed'
 when s.is_test_mode and not public.restaurant_preview_access(s.id) then 'locked'
 when s.is_test_mode then 'test' else 'live' end from public.restaurant_stores s where s.slug=p_slug and s.is_active
$$;

create function public.restaurant_preview_issue(p_store uuid) returns text language plpgsql security definer set search_path='' as $$
declare owner_id uuid; token text;
begin
 perform 1 from public.restaurant_stores where id=p_store and is_active and is_test_mode and (website_enabled or pos_enabled) for share;
 if not found then raise exception 'Test access unavailable';end if;
 owner_id:=restaurant_ops.holder(p_store);
 if owner_id is null or (auth.uid() is distinct from owner_id and not restaurant_ops.admin_ok()) then raise exception 'Access denied';end if;
 token:=upper(encode(extensions.gen_random_bytes(6),'hex'));
 insert into restaurant_ops.preview_codes(store,holder,digest,expires)
 values(p_store,owner_id,extensions.digest(token,'sha256'),now()+interval '15 minutes')
 on conflict(store) do update set digest=excluded.digest,expires=excluded.expires,attempts=0,holder=excluded.holder;
 return token;
end $$;

create function public.restaurant_preview_unlock(p_slug text,p_code text) returns boolean language plpgsql security definer set search_path='' as $$
declare target uuid; session_key uuid:=nullif(auth.jwt()->>'session_id','')::uuid; ticket restaurant_ops.preview_codes%rowtype;
begin
 select id into target from public.restaurant_stores where slug=p_slug and is_active and is_test_mode and (website_enabled or pos_enabled) for share;
 if target is null or auth.uid() is null or restaurant_ops.holder(target) is distinct from auth.uid()
 or not exists(select from auth.sessions where id=session_key and user_id=auth.uid()) then return false;end if;
 select * into ticket from restaurant_ops.preview_codes where store=target and holder=auth.uid() and expires>now() and attempts<5 for update;
 if not found then return false; end if;
 if ticket.digest is distinct from extensions.digest(upper(trim(p_code)),'sha256') then
 update restaurant_ops.preview_codes set attempts=attempts+1 where store=target; return false; end if;
 delete from restaurant_ops.preview_codes where store=target;
 delete from restaurant_ops.preview_access where expires<=now();
 insert into restaurant_ops.preview_access(store,sid,holder,expires) values(target,session_key,auth.uid(),now()+interval '8 hours')
 on conflict(store,sid) do update set expires=excluded.expires,holder=excluded.holder;
 return true;
end $$;
revoke all on function public.restaurant_preview_issue(uuid),public.restaurant_preview_unlock(text,text) from public,anon;
grant execute on function public.restaurant_preview_issue(uuid),public.restaurant_preview_unlock(text,text) to authenticated;
grant execute on function public.restaurant_preview_access(uuid),public.restaurant_preview_gate(text,boolean) to anon,authenticated;

create function restaurant_ops.reset_preview() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from restaurant_ops.preview_codes where store=new.id;
 delete from restaurant_ops.preview_access where store=new.id;
 return new;
end $$;
create trigger clear_preview after update on public.restaurant_stores for each row
 when ((old.is_test_mode,old.is_active,old.profile_id,old.website_enabled,old.pos_enabled) is distinct from
 (new.is_test_mode,new.is_active,new.profile_id,new.website_enabled,new.pos_enabled))
 execute function restaurant_ops.reset_preview();

create policy private_test_store on public.restaurant_stores as restrictive for select to anon,authenticated using(public.restaurant_preview_access(id));
create policy private_test_items on public.restaurant_items as restrictive for select to anon,authenticated using(public.restaurant_preview_access(store_id));
create policy private_test_categories on public.restaurant_categories as restrictive for select to anon,authenticated using(public.restaurant_preview_access(store_id));
-- Only the admin controls may change mode. The legacy transition also discarded test history.
revoke execute on function public.go_live_restaurant_store(uuid,boolean) from public,anon,authenticated;
do $$
declare def text:=pg_get_functiondef('public.admin_setup_pos(uuid,integer,text,text,bigint)'::regprocedure);
begin
 if position('true,true,false,m.owner_id' in def)=0 then raise exception 'Unexpected template setup';end if;
 execute replace(def,'true,true,false,m.owner_id','true,true,m.owner_id is not null or not p.is_unclaimed,m.owner_id');
end $$;
create function restaurant_ops.activate_preview() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.owner_id is distinct from old.owner_id then
   delete from restaurant_ops.preview_codes where store in (select id from public.restaurant_stores where profile_id=new.profile_id);
   delete from restaurant_ops.preview_access where store in (select id from public.restaurant_stores where profile_id=new.profile_id);
   if old.owner_id is null and new.owner_id is not null then
    update public.restaurant_stores set website_enabled=true,pos_enabled=true where profile_id=new.profile_id and is_test_mode and is_active and not website_enabled and not pos_enabled;
   end if;
 end if;
 return new;
end $$;
create trigger preview_assignment after insert or update of owner_id on restaurant_ops.settings for each row execute function restaurant_ops.activate_preview();
reset role;
do $$
declare def text;
begin
 def:=pg_get_functiondef('public.restaurant_store_owner(uuid)'::regprocedure);
 if position('s.id=store_uuid' in def)=0 then raise exception 'Owner check changed';end if;
 execute replace(def,'s.id=store_uuid','s.id=store_uuid and public.restaurant_preview_access(store_uuid)');
 def:=pg_get_functiondef('public.restaurant_pickup_submit(uuid,text,text,text,jsonb)'::regprocedure);
 if position('AND website_enabled AND accepting_orders FOR SHARE;' in def)=0 then raise exception 'Checkout changed';end if;
 execute replace(def,'AND website_enabled AND accepting_orders FOR SHARE;','AND website_enabled AND accepting_orders FOR SHARE; IF FOUND AND s.is_test_mode AND NOT public.restaurant_preview_access(p_store_id) THEN RAISE EXCEPTION ''Private test''; END IF;');
 def:=pg_get_functiondef('public.restaurant_pickup_status(uuid,uuid)'::regprocedure);
 if position('WHERE id=p_order_id' in def)=0 then raise exception 'Pickup status changed';end if;
 execute replace(def,'WHERE id=p_order_id','WHERE public.restaurant_preview_access(p_store_id) AND id=p_order_id');
end $$;
notify pgrst,'reload schema';
commit;
