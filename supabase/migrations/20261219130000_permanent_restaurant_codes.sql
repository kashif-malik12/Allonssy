begin;
set local lock_timeout='4s';
-- The old one-time digest cannot be displayed. Provision a private per-store seed once.
alter table restaurant_ops.preview_codes
 drop column digest, drop column expires, drop column holder,
 add column seed bytea not null default extensions.gen_random_bytes(32),
 add column retry_after timestamptz;
update restaurant_ops.preview_codes set attempts=0;
insert into restaurant_ops.preview_codes(store) select id from public.restaurant_stores on conflict do nothing;
create function restaurant_ops.provision_code() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into restaurant_ops.preview_codes(store) values(new.id);
 return new;
end $$;
create trigger provision_private_code after insert on public.restaurant_stores for each row execute function restaurant_ops.provision_code();

create function restaurant_ops.preview_value(seed bytea) returns text language sql immutable strict set search_path='' as $$
 select upper(left(encode(extensions.digest(seed,'sha256'),'hex'),12))
$$;
-- Backend only. Rotation also ends existing owner previews.
create function restaurant_ops.rotate_preview_code(p_store uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 update restaurant_ops.preview_codes set seed=default,attempts=0,retry_after=null where store=p_store;
 if not found then raise exception 'Unknown store';end if;
 delete from restaurant_ops.preview_access where store=p_store;
end $$;
revoke all on function restaurant_ops.rotate_preview_code(uuid),restaurant_ops.preview_value(bytea),restaurant_ops.provision_code() from public,anon,authenticated,service_role;
revoke all on restaurant_ops.preview_codes from public,anon,authenticated,service_role;
create or replace function restaurant_ops.reset_preview() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from restaurant_ops.preview_access where store=new.id;
 return new;
end $$;
create or replace function restaurant_ops.activate_preview() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.owner_id is distinct from old.owner_id then
   delete from restaurant_ops.preview_access where store in (select id from public.restaurant_stores where profile_id=new.profile_id);
   if old.owner_id is null and new.owner_id is not null then
    update public.restaurant_stores set website_enabled=true,pos_enabled=true where profile_id=new.profile_id and is_test_mode and is_active and not website_enabled and not pos_enabled;
   end if;
 end if;
 return new;
end $$;

-- Keep the existing RPC name for older clients. This only reads the code.
create or replace function public.restaurant_preview_issue(p_store uuid) returns text language plpgsql security definer set search_path='' as $$
declare owner_id uuid; token text;
begin
 perform 1 from public.restaurant_stores where id=p_store and is_active and is_test_mode and (website_enabled or pos_enabled) for share;
 if not found then raise exception 'Test access unavailable';end if;
 owner_id:=restaurant_ops.holder(p_store);
 if owner_id is null or (auth.uid() is distinct from owner_id and not restaurant_ops.admin_ok()) then raise exception 'Access denied';end if;
 select restaurant_ops.preview_value(seed) into strict token from restaurant_ops.preview_codes where store=p_store;
 return token;
end $$;

create or replace function public.restaurant_preview_unlock(p_slug text,p_code text) returns boolean language plpgsql security definer set search_path='' as $$
declare target uuid; session_key uuid:=nullif(auth.jwt()->>'session_id','')::uuid; ticket restaurant_ops.preview_codes%rowtype;
begin
 select id into target from public.restaurant_stores where slug=p_slug and is_active and is_test_mode and (website_enabled or pos_enabled) for share;
 if target is null or auth.uid() is null or restaurant_ops.holder(target) is distinct from auth.uid()
 or not exists(select from auth.sessions where id=session_key and user_id=auth.uid()) then return false;end if;
 -- Only a verified owner explicitly assigned to a claimed restaurant may omit the code.
 if p_code is null then
   if not exists(
      select from public.restaurant_stores s
      join public.profiles p on p.id=s.profile_id
      join restaurant_ops.settings m on m.profile_id=s.profile_id
      join auth.users u on u.id=m.owner_id
      where s.id=target and p.is_unclaimed=false and not p.is_disabled
       and m.owner_id=auth.uid() and u.email_confirmed_at is not null
   ) then return false;end if;
 else
 select * into strict ticket from restaurant_ops.preview_codes where store=target for update;
 if ticket.retry_after>now() then return false;end if;
 if restaurant_ops.preview_value(ticket.seed) is distinct from upper(trim(p_code)) then
   update restaurant_ops.preview_codes set attempts=(attempts+1)%5,
    retry_after=case when attempts>=4 then now()+interval '1 minute' end where store=target;
   return false;
 end if;
 update restaurant_ops.preview_codes set attempts=0,retry_after=null where store=target;
 end if;
 delete from restaurant_ops.preview_access where expires<=now();
 insert into restaurant_ops.preview_access(store,sid,holder,expires) values(target,session_key,auth.uid(),now()+interval '8 hours')
 on conflict(store,sid) do update set expires=excluded.expires,holder=excluded.holder;
 return true;
end $$;

notify pgrst,'reload schema';
commit;
