begin;
-- Only the admin app can request the directory. No message bodies or device tokens.
create or replace function public.admin_registration_directory(p_view text default 'registrations')
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, pg_temp
set timezone = 'Europe/Paris'
as $directory$
begin
  if not exists (select from public.profiles where id=auth.uid() and is_admin and not is_disabled) then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if p_view is null or p_view not in ('registrations','pending','seed','listing','bots','contributors','staff','test','system','restaurants','professionals') then
    raise exception 'Invalid directory';
  end if;
  return (
with accounts as materialized (
  select u.id, u.created_at as registered, u.last_sign_in_at as login,
    u.email, u.raw_app_meta_data->>'provider' as provider,
    coalesce(p.business_name, p.full_name, u.raw_user_meta_data->>'full_name') as display_name,
    p.id is not null as has_profile,
    case when p.id is null then 'missing'
      when nullif(trim(p.full_name),'') is null or p.account_type is null or p.latitude is null or p.longitude is null then 'incomplete'
      when jsonb_typeof(p.feed_filters::jsonb)='object' or jsonb_typeof(u.raw_user_meta_data->'feed_filters')='object' then 'ready'
      else 'preferences' end as onboarding, p.created_at as profile_created,
    p.last_seen_at, p.city, p.is_disabled, p.is_unclaimed,
    p.account_type, p.is_restaurant, p.restaurant_store_id, p.claimed_at,
    case when p.is_restaurant then p.restaurant_type else p.business_type end as category,
    p.business_subtype as specialty,
    case
      when p.is_admin then 'staff'
      when p.is_official_bot then 'bots'
      when exists(select from allonssy_agent.contributors c where c.profile_id=u.id) then 'contributors'
      when lower(u.email) like '%@cloudtestlabaccounts.com' then 'test'
      when lower(u.email) like any(array['%@allonssy.local','%@ris-voisins.fr','resto.%@ris-restos.fr','pro.%@artisans-essonne.fr'])
        or lower(p.email) like '%@allonssy.local' then 'seed'
      when p.is_unclaimed or (p.external_source='muse_directory' and p.claimed_at is null) then 'listing'
      when u.is_anonymous or (u.email is null and u.phone is null) then 'system'
      when u.last_sign_in_at is null and u.confirmed_at is null then 'pending'
      else 'registrations'
    end as cohort
  from auth.users u left join public.profiles p on p.id=u.id
  where u.deleted_at is null
), selected as materialized (
  select * from accounts where
    case p_view
      when 'restaurants' then is_restaurant
      when 'professionals' then account_type='business' and not coalesce(is_restaurant,false)
      else cohort=p_view end
), events as (
  select user_id as uid, 'posts' as kind, created_at as happened from public.posts
  union all
  select user_id as uid, 'comments' as kind, created_at as happened from public.post_comments
  union all
  select user_id as uid, 'likes' as kind, created_at as happened from public.post_likes
  union all
  select user_id as uid, 'comment_likes' as kind, created_at as happened from public.post_comment_likes
  union all
  select user_id as uid, 'saves' as kind, created_at as happened from public.saved_posts
  union all
  select follower_id as uid, 'follows' as kind, created_at as happened from public.follows
  union all
  select user_id as uid, 'favorites' as kind, created_at as happened from public.favorite_businesses
  union all
  select sender_id as uid, 'messages' as kind, created_at as happened from public.messages
  union all
  select sender_id as uid, 'offers' as kind, created_at as happened from public.offer_messages
  union all
  select requester_id as uid, 'claims' as kind, created_at as happened from public.business_claims
  union all
  select user_id as uid, 'feedback' as kind, created_at as happened from public.user_feedback
  union all
  select reporter_id as uid, 'post_reports' as kind, created_at as happened from public.post_reports
  union all
  select reporter_id as uid, 'user_reports' as kind, created_at as happened from public.user_reports
), by_type as (
  select uid, kind, count(*) as n, max(happened) as latest
  from events join selected s on s.id=uid
  group by uid,kind
), activity as (
  select uid, sum(n) as total, max(latest) as last_action,
    jsonb_agg(jsonb_build_object('kind',kind,'count',n,'date',to_char(latest,'YYYY-MM-DD HH24:MI')) order by latest desc) as actions
  from by_type group by uid
), devices as (
  select d.user_id, string_agg(distinct d.platform, ', ') platforms, max(d.last_seen_at) device_seen
  from public.device_push_tokens d join selected s on s.id=d.user_id group by d.user_id
)
select jsonb_build_object(
  'updated',to_char(now(),'YYYY-MM-DD HH24:MI:SS'),
  'counts',(select jsonb_object_agg(cohort,n) from (select cohort,count(*) as n from accounts group by cohort) c),
  'rows',coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'name',nullif(trim(s.display_name),''),
    'email',case when s.cohort in ('registrations','pending','staff') then s.email end,
    'cohort',s.cohort,'provider',s.provider,
    'registered',to_char(s.registered,'YYYY-MM-DD HH24:MI'),
    'login',to_char(s.login,'YYYY-MM-DD HH24:MI'),
    'seen',to_char(s.last_seen_at,'YYYY-MM-DD HH24:MI'),
    'device',d.platforms,'device_seen',to_char(d.device_seen,'YYYY-MM-DD HH24:MI'),
    'has_profile',s.has_profile,'onboarding',s.onboarding,'disabled',s.is_disabled,'unclaimed',s.is_unclaimed,
    'city',s.city,'category',s.category,'specialty',s.specialty,
    'profile_created',to_char(s.profile_created,'YYYY-MM-DD HH24:MI'),
    'claimed',to_char(s.claimed_at,'YYYY-MM-DD HH24:MI'),
    'store',r.id is not null,'test_mode',r.is_test_mode,'accepting',r.accepting_orders,
    'items',case when r.id is not null then (select count(*) from public.restaurant_items i where i.store_id=r.id and i.is_available) end,
    'total',coalesce(a.total,0),'last_action',to_char(a.last_action,'YYYY-MM-DD HH24:MI'),
    'actions',coalesce(a.actions,'[]'::jsonb)
  ) order by s.registered desc,s.id),'[]'::jsonb)
)
from selected s left join activity a on a.uid=s.id
left join devices d on d.user_id=s.id
left join public.restaurant_stores r on r.id=s.restaurant_store_id
  );
end;
$directory$;
revoke all on function public.admin_registration_directory(text) from public, anon, authenticated;
grant execute on function public.admin_registration_directory(text) to authenticated;
notify pgrst, 'reload schema';
commit;
