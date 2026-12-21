begin;
set local lock_timeout='4s';
alter table public.restaurant_stores add constraint professional_host_reserved check (lower(slug) not like 'pro-%');
create table restaurant_ops.pro_sites(
 profile_id uuid primary key references restaurant_ops.settings(profile_id) on delete cascade,
 slug text unique not null check(slug ~ '^[a-z0-9][a-z0-9-]{1,34}[a-z0-9]$' and slug<>'preview'),
 template_id int not null default 1 check(template_id=1),
 enabled boolean not null default true,test boolean not null default true,
 seed bytea not null default extensions.gen_random_bytes(32),
 attempts int not null default 0,retry_after timestamptz);
create table restaurant_ops.pro_passes(
 profile_id uuid references restaurant_ops.pro_sites on delete cascade,
 digest bytea primary key,valid_until timestamptz not null,one_use boolean not null);
revoke all on restaurant_ops.pro_sites,restaurant_ops.pro_passes from public,anon,authenticated,service_role;

create function public.admin_professional_site(p_profile uuid,p_revision bigint,p_action text,p_slug text default null,p_template int default 1)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required' using errcode='42501';end if;
 perform 1 from public.profiles where id=p_profile and account_type='business' and not coalesce(is_restaurant,false) and not is_disabled for update;
 if not found then raise exception 'Invalid professional';end if;
 insert into restaurant_ops.settings(profile_id) values(p_profile) on conflict do nothing;
 update restaurant_ops.settings set revision=revision+1 where profile_id=p_profile and revision=p_revision;
 if not found then raise exception 'Refresh listing';end if;
 if p_action='create' then
   insert into restaurant_ops.pro_sites(profile_id,slug,template_id) values(p_profile,p_slug,p_template);
 elsif p_action in ('on','off','live','test') then
   update restaurant_ops.pro_sites set
    enabled=case when p_action in ('on','off') then p_action='on' else enabled end,
    test=case when p_action in ('test','live') then p_action='test' else test end
    where profile_id=p_profile and (p_action<>'live' or enabled);
   if not found then raise exception 'Website unavailable';end if;
   delete from restaurant_ops.pro_passes where profile_id=p_profile;
 else raise exception 'Unknown action';end if;
end $$;

create function public.professional_site_pass(p_profile uuid) returns text language plpgsql security definer set search_path='' as $$
declare token text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 if not restaurant_ops.manages(p_profile) then raise exception 'Access denied' using errcode='42501';end if;
 perform 1 from restaurant_ops.pro_sites where profile_id=p_profile and enabled and test for share;
 if not found then raise exception 'Refresh listing';end if;
 delete from restaurant_ops.pro_passes where valid_until<=now();
 insert into restaurant_ops.pro_passes values(p_profile,extensions.digest(token,'sha256'),now()+interval '90 seconds',true);
 return token;
end $$;

create function public.professional_website(p_slug text,p_code text default null,p_pass text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s restaurant_ops.pro_sites%rowtype; result jsonb; token text; allowed boolean:=false;
begin
 select * into s from restaurant_ops.pro_sites where slug=p_slug and enabled;
 if not found or not exists(select from public.profiles where id=s.profile_id and account_type='business' and not coalesce(is_restaurant,false) and not is_disabled)
 then return '{"state":"closed"}';end if;
 if s.test then
   allowed:=restaurant_ops.manages(s.profile_id) or exists(select from public.profiles where id=s.profile_id and id=auth.uid() and not is_unclaimed);
   if not allowed and length(p_pass)=64 then
     delete from restaurant_ops.pro_passes where profile_id=s.profile_id and digest=extensions.digest(p_pass,'sha256') and valid_until>now() and one_use;
     if found then allowed:=true;
     elsif exists(select from restaurant_ops.pro_passes where profile_id=s.profile_id and digest=extensions.digest(p_pass,'sha256') and valid_until>now() and not one_use)
       then allowed:=true;token:=p_pass;end if;
   end if;
   if not allowed and p_code is not null then
     select * into s from restaurant_ops.pro_sites where slug=p_slug and test and enabled for update;
     if not found then return '{"state":"closed"}';end if;
     if s.retry_after>now() then return '{"state":"wait"}';end if;
     if upper(trim(p_code)) is distinct from restaurant_ops.preview_value(s.seed) then
       update restaurant_ops.pro_sites set attempts=(attempts+1)%5,retry_after=case when attempts=4 then now()+interval '1 minute' end where profile_id=s.profile_id;
       return '{"state":"locked"}';
     end if;
     update restaurant_ops.pro_sites set attempts=0,retry_after=null where profile_id=s.profile_id;
     allowed:=true;
   end if;
   if not coalesce(allowed,false) then return '{"state":"locked"}';end if;
   if token is null and (p_code is not null or p_pass is not null) then
     token:=encode(extensions.gen_random_bytes(32),'hex');
     delete from restaurant_ops.pro_passes where valid_until<=now();
     insert into restaurant_ops.pro_passes values(s.profile_id,extensions.digest(token,'sha256'),now()+interval '8 hours',false);
   end if;
 end if;
 select jsonb_build_object('state',case when s.test then 'test' else 'live' end,'pass',token,'template',s.template_id,
   'name',restaurant_ops.label(coalesce(nullif(p.business_name,''),p.full_name)),
   'category',p.business_type,'specialty',p.business_subtype,
   'description',restaurant_ops.label(coalesce(nullif(p.bio,''),split_part(p.business_profile,' Adresse:',1))),
   'address',substring(restaurant_ops.label(p.business_profile) from 'Adresse: (.*?), [0-9]{5}'),
   'city',restaurant_ops.label(p.city),'zip',p.zipcode,'phone',p.phone,
   'services',coalesce((select jsonb_agg(jsonb_build_object('name',b.market_title,'text',b.content) order by b.created_at desc)
    from public.posts b where b.user_id=p.id and b.post_type='service_offer' and b.visibility='public' and coalesce(b.item_status::text,'available')='available'),'[]'))
 into result from public.profiles p where p.id=s.profile_id;
 return result;
end $$;
revoke all on function public.professional_website(text,text,text),public.professional_site_pass(uuid),public.admin_professional_site(uuid,bigint,text,text,int) from public,anon,authenticated;
grant execute on function public.professional_website(text,text,text) to anon,authenticated;
grant execute on function public.professional_site_pass(uuid),public.admin_professional_site(uuid,bigint,text,text,int) to authenticated;
create or replace function public.professional_console(p_admin boolean default false)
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
   select d.*,case when w.profile_id is not null then jsonb_build_object(
     'slug',w.slug,'enabled',w.enabled,'test',w.test,'template',w.template_id,
     'code',case when w.test then restaurant_ops.preview_value(w.seed) end) end as site,
     case when p_admin then coalesce(h.holder,nullif(o.full_name,''),u.email) end as owner_name,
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
   from directory d left join restaurant_ops.pro_sites w on w.profile_id=d.id left join public.profiles o on o.id=d.owner_id left join auth.users u on u.id=d.owner_id
   left join restaurant_ops.contacts h on h.user_id=d.owner_id
 )
 select jsonb_build_object('updated',to_char(now(),'HH24:MI:SS'),
   'accounts',case when p_admin then coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'email',email,'phone',phone)
    order by name) from restaurant_ops.eligible),'[]') else '[]'::jsonb end,
   'rows',coalesce((select jsonb_agg(to_jsonb(c) order by jsonb_array_length(c.claims) desc,lower(c.name),c.id) from cards c),'[]'))
 );
end $$;
notify pgrst,'reload schema';
commit;
