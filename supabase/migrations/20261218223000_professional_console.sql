begin;
set local lock_timeout='4s';

-- Share the existing listing visibility and owner records. Restaurant access
-- stays scoped to restaurant profiles, including the owner's Settings shortcut.
create or replace function public.my_restaurants_exist() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from restaurant_ops.settings s join public.profiles p on p.id=s.profile_id
    where s.owner_id=auth.uid() and p.is_restaurant)
$$;
create function public.my_professionals_exist() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from restaurant_ops.settings s join public.profiles p on p.id=s.profile_id
    where s.owner_id=auth.uid() and p.account_type='business' and not coalesce(p.is_restaurant,false))
$$;

-- The shared search_nearby_entities RPC also checks restaurant_ops.settings.
create policy professional_listing_visibility on public.profiles as restrictive for select to anon,authenticated
 using (account_type is distinct from 'business' or is_restaurant or id=auth.uid() or public.restaurant_visible(id));
create policy professional_offer_visibility on public.posts as restrictive for select to anon,authenticated
 using (post_type<>'service_offer' or user_id=auth.uid() or public.restaurant_visible(user_id));
create policy professional_portfolio_visibility on public.profile_portfolio as restrictive for select to anon,authenticated
 using (profile_id=auth.uid() or public.restaurant_visible(profile_id));

create function restaurant_ops.approve_professional() returns trigger language plpgsql security definer set search_path='' as $$
declare available boolean;
begin
 select p.is_unclaimed into available from public.profiles p where id=new.profile_id
   and account_type='business' and not coalesce(is_restaurant,false);
 if not found then return new; end if;
 if tg_op='INSERT' then
   if new.status<>'pending' or new.requester_id is null or
     (not restaurant_ops.admin_ok() and new.requester_id is distinct from auth.uid()) then
     raise exception 'Sign in to claim your listing'; end if;
   if available is not true then raise exception 'Already claimed'; end if;
   return new;
 end if;
 if new.status='approved' and old.status is distinct from 'approved' then
   if not restaurant_ops.admin_ok() or old.status<>'pending' or available is not true
     or new.requester_id is distinct from old.requester_id or new.profile_id<>old.profile_id then
     raise exception 'Invalid approval'; end if;
   if not exists(select from restaurant_ops.eligible where id=new.requester_id) then
     raise exception 'Verified account required'; end if;
   insert into restaurant_ops.settings(profile_id,owner_id,assigned_at,assigned_by,revision)
   values(new.profile_id,new.requester_id,now(),auth.uid(),1)
   on conflict(profile_id) do update set owner_id=excluded.owner_id,assigned_at=now(),assigned_by=auth.uid(),
     revision=restaurant_ops.settings.revision+1 where restaurant_ops.settings.owner_id is null;
   if not found then raise exception 'Already assigned'; end if;
   update public.posts set is_unclaimed=false where user_id=new.profile_id and post_type='service_offer' and is_unclaimed;
   update public.business_claims set status='rejected' where profile_id=new.profile_id and status='pending' and id<>new.id;
 end if;
 return new;
end $$;
create trigger professional_assign before insert or update of status on public.business_claims
 for each row execute function restaurant_ops.approve_professional();

create function public.admin_professional_claim(p_profile uuid,p_user uuid,p_claim uuid default null,p_reject boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare candidate restaurant_ops.eligible%rowtype; cid uuid;
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required' using errcode='42501';end if;
 perform 1 from public.profiles where id=p_profile and account_type='business'
    and not coalesce(is_restaurant,false) and is_unclaimed for update;
 if not found then raise exception 'Refresh listing';end if;
 if p_reject then
   update public.business_claims set status='rejected' where id=p_claim and profile_id=p_profile and status='pending';
   if not found then raise exception 'Claim changed';end if;
   return;
 end if;
 select * into candidate from restaurant_ops.eligible where id=p_user;
 if not found then raise exception 'Verified account required';end if;
 cid:=p_claim;
 if cid is null then
   select id into cid from public.business_claims where profile_id=p_profile and requester_id=p_user
     and status='pending' order by created_at desc limit 1;
   if not found then
     insert into public.business_claims(profile_id,requester_id,requester_name,contact_email,proof_notes)
       values(p_profile,p_user,candidate.name,candidate.email,'Direct assignment by administrator') returning id into cid;
   end if;
 end if;
 update public.business_claims set status='approved' where id=cid and requester_id=p_user
   and profile_id=p_profile and status='pending';
 if not found then raise exception 'Claim changed'; end if;
end $$;

create function public.professional_update(p_profile uuid,p_revision bigint,p_listed boolean default null,p_description text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not restaurant_ops.manages(p_profile) or (p_listed is not null and not restaurant_ops.admin_ok())
   then raise exception 'Access denied' using errcode='42501';end if;
 perform 1 from public.profiles where id=p_profile and account_type='business' and not coalesce(is_restaurant,false) for update;
 if not found then raise exception 'Professional listing required';end if;
 if (p_description is null)=(p_listed is null) then raise exception 'Choose one change';end if;
 insert into restaurant_ops.settings(profile_id) values(p_profile) on conflict do nothing;
 update restaurant_ops.settings set revision=revision+1,listed=coalesce(p_listed,listed)
   where profile_id=p_profile and revision=p_revision;
 if not found then raise exception 'Stale listing';end if;
 if p_description is not null then
   if length(trim(p_description)) not between 1 and 1500 then raise exception 'Invalid description';end if;
   update public.profiles set bio=trim(p_description),business_profile=trim(p_description)||
     coalesce(substring(restaurant_ops.label(business_profile) from ' Adresse:.*$'),'') where id=p_profile;
 end if;
end $$;

create function public.professional_console(p_admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='Europe/Paris' as $$
begin
 if auth.uid() is null or (p_admin and not restaurant_ops.admin_ok()) then
    raise exception 'Access denied' using errcode='42501';end if;
 return (
 with directory as materialized (
   select p.id,restaurant_ops.label(coalesce(nullif(p.business_name,''),p.full_name,'—')) as name,
    restaurant_ops.label(p.city) as city,p.zipcode,p.phone,p.website,p.siret,p.latitude,p.longitude,
    p.business_type as category,p.business_subtype as specialty,
    restaurant_ops.label(coalesce(nullif(p.bio,''),split_part(p.business_profile,' Adresse:',1))) as description,
    restaurant_ops.label(split_part(p.business_profile,' Adresse:',1)) as details,
    substring(restaurant_ops.label(p.business_profile) from 'Adresse: (.*?), [0-9]{5}') as address,
    p.is_unclaimed as unclaimed,p.is_disabled as disabled,coalesce(m.listed,true) as listed,
    coalesce(m.revision,0) as revision,coalesce(m.owner_id,case when not p.is_unclaimed then p.id end) as owner_id,
    to_char(m.assigned_at,'YYYY-MM-DD HH24:MI') as assigned,
    to_char(p.created_at,'YYYY-MM-DD') as created,
    case when p.external_source='muse_directory' then 'Muse' when p.email like 'pro.%@artisans-essonne.fr' then 'seed' else 'account' end as origin
   from public.profiles p left join restaurant_ops.settings m on m.profile_id=p.id
   where p.account_type='business' and not coalesce(p.is_restaurant,false)
     and (p_admin or (m.owner_id=auth.uid() and restaurant_ops.manages(p.id)))
 ), cards as (
   select d.*,case when p_admin then coalesce(h.holder,nullif(o.full_name,''),u.email) end as owner_name,
     case when p_admin then u.email end as owner_email,case when p_admin then o.phone end as owner_phone,
     u.email_confirmed_at is not null as verified,
     case when p_admin then to_char(u.last_sign_in_at,'YYYY-MM-DD HH24:MI') end as last_login,
     coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.market_title,'text',b.content,'price',b.market_price,
       'status',b.item_status,'date',to_char(b.created_at,'YYYY-MM-DD')) order by b.created_at desc)
       from public.posts b where b.user_id=d.id and b.post_type='service_offer' and b.visibility='public'),'[]') as services,
     case when p_admin then coalesce((select jsonb_agg(jsonb_build_object(
       'id',c.id,'user',c.requester_id,'name',c.requester_name,'email',c.contact_email,'phone',c.contact_phone,
       'proof',c.proof_notes,'date',to_char(c.created_at,'YYYY-MM-DD HH24:MI')) order by c.created_at desc)
       from public.business_claims c where c.profile_id=d.id and c.status='pending'),'[]') else '[]'::jsonb end as claims
   from directory d left join public.profiles o on o.id=d.owner_id left join auth.users u on u.id=d.owner_id
   left join restaurant_ops.contacts h on h.user_id=d.owner_id
 )
 select jsonb_build_object('updated',to_char(now(),'HH24:MI:SS'),
   'accounts',case when p_admin then coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'email',email,'phone',phone)
    order by name) from restaurant_ops.eligible),'[]') else '[]'::jsonb end,
   'rows',coalesce((select jsonb_agg(to_jsonb(c) order by jsonb_array_length(c.claims) desc,lower(c.name),c.id) from cards c),'[]'))
 );
end $$;
revoke all on function public.professional_console(boolean),public.professional_update(uuid,bigint,boolean,text),
 public.admin_professional_claim(uuid,uuid,uuid,boolean),public.my_professionals_exist() from public,anon;
grant execute on function public.professional_console(boolean),public.professional_update(uuid,bigint,boolean,text),
 public.admin_professional_claim(uuid,uuid,uuid,boolean),public.my_professionals_exist() to authenticated;
notify pgrst,'reload schema';
commit;
