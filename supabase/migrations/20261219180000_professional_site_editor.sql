begin;
set local lock_timeout='4s';
alter table restaurant_ops.pro_sites add column content jsonb not null default '{}';

-- A direct account may manage its own claimed profile only until an assignee is recorded.
create function restaurant_ops.pro_manager(pid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
 select from public.profiles p left join restaurant_ops.settings m on m.profile_id=p.id
 where p.id=pid and p.account_type='business' and not coalesce(p.is_restaurant,false)
 and not p.is_disabled and (restaurant_ops.admin_ok() or
 (m.owner_id=auth.uid() and restaurant_ops.manages(pid)) or
 (m.owner_id is null and not p.is_unclaimed and p.id=auth.uid())))
$$;
create or replace function public.my_professionals_exist() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles p left join restaurant_ops.settings m on m.profile_id=p.id
 where (m.owner_id=auth.uid() or (m.owner_id is null and not p.is_unclaimed and p.id=auth.uid()))
 and restaurant_ops.pro_manager(p.id))
$$;
create function restaurant_ops.pro_content(pid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
   'name',restaurant_ops.label(coalesce(nullif(p.business_name,''),p.full_name)),
   'category',p.business_type,'specialty',p.business_subtype,
   'description',restaurant_ops.label(coalesce(nullif(p.bio,''),split_part(p.business_profile,' Adresse:',1))),
   'address',substring(restaurant_ops.label(p.business_profile) from 'Adresse: (.*?), [0-9]{5}'),
   'city',restaurant_ops.label(p.city),'zip',p.zipcode,'phone',p.phone,
   'services',coalesce((select jsonb_agg(jsonb_build_object('name',b.market_title,'text',b.content) order by b.created_at desc)
    from public.posts b where b.user_id=p.id and b.post_type='service_offer' and b.visibility='public' and coalesce(b.item_status::text,'available')='available'),'[]'))
 from public.profiles p where p.id=pid
$$;
revoke all on function restaurant_ops.pro_manager(uuid),restaurant_ops.pro_content(uuid) from public,anon,authenticated;

create or replace function public.professional_update(p_profile uuid,p_revision bigint,p_listed boolean default null,p_description text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not restaurant_ops.pro_manager(p_profile) or (p_listed is not null and not restaurant_ops.admin_ok())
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


create or replace function public.professional_site_pass(p_profile uuid) returns text language plpgsql security definer set search_path='' as $$
declare token text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 if not restaurant_ops.pro_manager(p_profile) then raise exception 'Access denied' using errcode='42501';end if;
 perform 1 from restaurant_ops.pro_sites where profile_id=p_profile and enabled and test for share;
 if not found then raise exception 'Refresh listing';end if;
 delete from restaurant_ops.pro_passes where valid_until<=now();
 insert into restaurant_ops.pro_passes values(p_profile,extensions.digest(token,'sha256'),now()+interval '90 seconds',true);
 return token;
end $$;

create or replace function public.professional_website(p_slug text,p_code text default null,p_pass text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s restaurant_ops.pro_sites%rowtype; result jsonb; token text; allowed boolean:=false;
begin
 select * into s from restaurant_ops.pro_sites where slug=p_slug and enabled;
 if not found or not exists(select from public.profiles where id=s.profile_id and account_type='business' and not coalesce(is_restaurant,false) and not is_disabled)
 then return '{"state":"closed"}';end if;
 if s.test then
   allowed:=restaurant_ops.pro_manager(s.profile_id);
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
 return jsonb_build_object('state',case when s.test then 'test' else 'live' end,'pass',token,'template',s.template_id)
    || restaurant_ops.pro_content(s.profile_id) || s.content;
end $$;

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
     and (p_admin or ((m.owner_id=auth.uid() or (m.owner_id is null and not p.is_unclaimed and p.id=auth.uid())) and restaurant_ops.pro_manager(p.id)))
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

-- Store bounded, compressed images with the private website. The website gate and
-- editor are the only readers. Directory cards never download the image data.
create function public.professional_site_editor(p_profile uuid,p_revision bigint default null,p_updates jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v bigint; saved jsonb; field text; val jsonb; item jsonb; pic bytea;
begin
 if not restaurant_ops.pro_manager(p_profile) then raise exception 'Access denied' using errcode='42501';end if;
 select m.revision,w.content into v,saved from restaurant_ops.settings m join restaurant_ops.pro_sites w using(profile_id)
 where m.profile_id=p_profile;
 if not found then raise exception 'Create website first';end if;
 if p_updates is null then
   return jsonb_build_object('revision',v,'content',restaurant_ops.pro_content(p_profile)||saved);
 end if;
 if p_revision is distinct from v then raise exception 'Stale website';end if;
 if jsonb_typeof(p_updates)<>'object' or octet_length(p_updates::text)>3600000 then raise exception 'Invalid website data';end if;
 for field,val in select key,value from jsonb_each(p_updates) loop
   if field in ('description','phone','email','address','zip','city') then
     if jsonb_typeof(val)<>'string' or length(p_updates->>field)>(case field when 'description' then 2000 when 'phone' then 50 when 'email' then 254 when 'address' then 250 when 'zip' then 20 else 120 end)
       then raise exception 'Invalid contact information';end if;
     if field='email' and p_updates->>field<>'' and (p_updates->>field) !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'Invalid email';end if;
   elsif field='hours' then
     if jsonb_typeof(val)<>'array' or jsonb_array_length(val)<>7 or exists(select from jsonb_array_elements(val) x where jsonb_typeof(x)<>'string' or length(x#>>'{}')>100)
       then raise exception 'Invalid opening hours';end if;
   elsif field='services' then
     if jsonb_typeof(val)<>'array' or jsonb_array_length(val)>30 then raise exception 'Invalid services';end if;
     for item in select value from jsonb_array_elements(val) loop
       if jsonb_typeof(item)<>'object' or item-'name'-'text'<>'{}'::jsonb or jsonb_typeof(item->'name') is distinct from 'string' or
          length(trim(item->>'name')) not between 1 and 150 or jsonb_typeof(item->'text') is distinct from 'string' or length(item->>'text')>1500
          then raise exception 'Invalid service';end if;
     end loop;
   elsif field in ('photos','logo') then
     if field='logo' then
       if val='null'::jsonb then continue;end if;
       val:=jsonb_build_array(val);
     end if;
     if jsonb_typeof(val)<>'array' or jsonb_array_length(val)>6 then raise exception 'Invalid photos';end if;
     for item in select value from jsonb_array_elements(val) loop
       if jsonb_typeof(item)<>'string' then raise exception 'Invalid image';end if;
       pic:=decode(item#>>'{}','base64');
       if octet_length(pic) not between 16 and 350000 or
        (substring(pic from 1 for 3)<>decode('ffd8ff','hex') and substring(pic from 1 for 8)<>decode('89504e470d0a1a0a','hex'))
         then raise exception 'Invalid image';end if;
     end loop;
   else raise exception 'Unsupported website field';
   end if;
 end loop;
 update restaurant_ops.settings set revision=revision+1 where profile_id=p_profile and revision=p_revision;
 if not found then raise exception 'Stale website';end if;
 update restaurant_ops.pro_sites set content=content||p_updates where profile_id=p_profile;
 return jsonb_build_object('revision',v+1);
end $$;
revoke all on function public.professional_site_editor(uuid,bigint,jsonb) from public,anon;
grant execute on function public.professional_site_editor(uuid,bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
