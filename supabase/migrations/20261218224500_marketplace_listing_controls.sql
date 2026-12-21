begin;
set local lock_timeout='4s';
create schema market_ops;
revoke all on schema market_ops from public,anon,authenticated;
-- An admin pause is separate from availability and the seller's audience.
create table market_ops.visibility (
 post_id uuid primary key references public.posts(id) on delete cascade,
 enabled boolean not null,
 revision bigint not null,
 changed_at timestamptz not null default now(),
 changed_by uuid not null
);
create function public.market_listing_enabled(p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select from market_ops.visibility where post_id=p_id and not enabled)
$$;
revoke all on function public.market_listing_enabled(uuid) from public;
grant execute on function public.market_listing_enabled(uuid) to anon,authenticated;
create policy marketplace_listing_visibility on public.posts as restrictive for select to anon,authenticated
 using ((public.market_listing_enabled(id))
   and (shared_post_id is null or public.market_listing_enabled(shared_post_id)));

create function market_ops.check_new_offer() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not public.market_listing_enabled(new.post_id) then raise exception 'Listing unavailable';end if;
 return new;
end $$;
create trigger require_enabled_listing before insert on public.offer_conversations
 for each row execute function market_ops.check_new_offer();

create function public.admin_marketplace_visibility(p_post uuid,p_enabled boolean,p_revision bigint)
returns void language plpgsql security definer set search_path='' as $$
declare current_revision bigint;
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required' using errcode='42501';end if;
 if p_enabled is null then raise exception 'Choose a visibility'; end if;
 perform 1 from public.posts where id=p_post and post_type in ('market','service_offer','service_request','food_ad','food') for update;
 if not found then raise exception 'Listing no longer available';end if;
 select revision into current_revision from market_ops.visibility where post_id=p_post;
 if coalesce(current_revision,0) is distinct from p_revision then raise exception 'Listing changed';end if;
 insert into market_ops.visibility(post_id,enabled,revision,changed_by)
   values(p_post,p_enabled,p_revision+1,auth.uid())
 on conflict(post_id) do update set enabled=excluded.enabled,revision=excluded.revision,
   changed_by=excluded.changed_by,changed_at=now();
end $$;

create function public.admin_marketplace_console(p_section text)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='Europe/Paris' as $$
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required' using errcode='42501';end if;
 return jsonb_build_object('updated',to_char(now(),'DD Mon HH24:MI:SS'),
 'rows',coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',b.id,'name',restaurant_ops.label(coalesce(nullif(trim(b.market_title),''),nullif(left(b.content,100),''),b.post_type)),
    'description',restaurant_ops.label(b.content),'image',b.image_url,'second',b.second_image_url,
    'author_id',b.user_id,'author',restaurant_ops.label(coalesce(nullif(p.business_name,''),nullif(p.full_name,''))),
    'author_name',restaurant_ops.label(p.full_name),'disabled',p.is_disabled,'missing',p.id is null,
    'category',b.market_category,'condition',b.item_condition,'intent',case when p_section='gig' then b.post_type else b.market_intent end,
    'price',b.market_price,'max_price',b.market_price_max,'original',b.original_price,
    'location',restaurant_ops.label(coalesce(nullif(trim(b.location_name),''),p.city)),
    'source',case when b.external_source='restaurant_pos' then 'pos' else 'native' end,
    'blocked',case when b.post_type='food_ad' then b.item_status is not distinct from 'reserved' or not public.restaurant_visible(b.user_id,b.external_source,b.external_id)
      when b.post_type='service_offer' then not public.restaurant_visible(b.user_id) else false end,
    'status',coalesce(b.item_status,'unknown'),'audience',b.visibility,'created',to_char(b.created_at,'YYYY-MM-DD HH24:MI'),
    'enabled',coalesce(v.enabled,true),'revision',coalesce(v.revision,0),
    'changed',to_char(v.changed_at,'YYYY-MM-DD HH24:MI')
   ) order by b.created_at desc,b.id)
   from public.posts b left join public.profiles p on p.id=b.user_id
   left join market_ops.visibility v on v.post_id=b.id where case p_section
     when 'market' then b.post_type='market'
     when 'gig' then b.post_type in ('service_offer','service_request')
     when 'food' then b.post_type in ('food_ad','food')
     else false end
 ),'[]'::jsonb));
end $$;
revoke all on function public.admin_marketplace_console(text),public.admin_marketplace_visibility(uuid,boolean,bigint) from public,anon;
grant execute on function public.admin_marketplace_console(text),public.admin_marketplace_visibility(uuid,boolean,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
