begin;
create or replace function public.admin_activity_overview(p_days integer default 1, p_source text default 'all', p_kind text default 'all')
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, pg_temp
set timezone = 'Europe/Paris'
as $overview$
declare
  start_at timestamptz;
begin
  if not exists (select from public.profiles where id=auth.uid() and is_admin and not is_disabled) then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if p_days is null or p_days not in (1,7,30,90) then raise exception 'Invalid period'; end if;
  start_at := current_date - (p_days-1);
  return (
with people as materialized (
  select p.id, p.created_at, p.last_seen_at, p.is_disabled,
    coalesce(nullif(p.business_name,''), nullif(p.full_name,''), '—') as label,
    case
      when p.is_official_bot then 'bot'
      when p.is_admin then 'admin'
      when p.is_unclaimed and p.external_source='muse_directory' then 'muse_listing'
      when p.is_unclaimed and p.restaurant_store_id is not null then 'pos'
      when p.is_unclaimed and (p.email like 'resto.%@ris-restos.fr' or p.email like 'pro.%@artisans-essonne.fr') then 'seed_listing'
      when p.is_unclaimed then 'unclaimed'
      when p.email like '%@allonssy.local' then 'seed'
      when exists(select from allonssy_agent.contributors c where c.profile_id=p.id) then 'contributor'
      else 'other' end as category
  from public.profiles p
), events as materialized (
  select p.created_at as at_time, 'profile' as kind, p.category as source, p.label, '' as detail
  from people p where p.created_at >= start_at
  union all
  select b.created_at, 'post',
    case when exists(select from allonssy_agent.actions a where a.result=b.id and a.kind in ('publish_post','service_request','service_offer')) then 'muse'
      when b.external_source='live_news' then 'news'
      when b.external_source is not null then 'external'
      else coalesce(p.category,'unknown') end,
    coalesce(p.label,'—'), concat_ws(' · ', b.post_type, case when b.visibility='public' then left(b.content,110) end)
  from public.posts b left join people p on p.id=b.user_id where b.created_at >= start_at
), filtered as materialized (
  select * from events where (p_source='all' or source=p_source) and (p_kind='all' or kind=p_kind)
)
select jsonb_build_object(
  'updated',to_char(now(),'DD Mon · HH24:MI:SS'),
  'profiles',(select count(*) from people),
  'seen',(select count(*) from people where last_seen_at >= now()-interval '5 minutes' and not is_disabled),
  'accounts',(select count(*) from auth.users),
  'missing',(select count(*) from auth.users u where not exists(select from people p where p.id=u.id)),
  'signups',(select count(*) from auth.users where created_at>=start_at),
  'new_profiles',(select count(*) from events where kind='profile'),
  'posts',(select count(*) from events where kind='post'),
  'all_posts',(select count(*) from public.posts),
  'muse',(select count(*) from events where source='muse'),
  'news',(select count(*) from events where source='news'),
  'reports',(select count(*) from public.post_reports where status='pending') +
            (select count(*) from public.user_reports where status='pending'),
  'claims',(select count(*) from public.business_claims where status='pending'),
  'groups',(select jsonb_object_agg(category,n) from (select category,count(*) n from people group by category) g),
  'sources',(select jsonb_object_agg(source,n) from (select source,count(*) n from events where kind='post' group by source) g),
  'matches',(select count(*) from filtered),
  'trend',(select jsonb_agg(jsonb_build_object('day',to_char(d,'DD Mon'),'n',coalesce(n,0)) order by d)
     from generate_series(start_at,current_date::timestamptz,interval '1 day') d
     left join (select at_time::date as event_day,count(*) n from filtered group by 1) t on t.event_day=d::date),
  'recent',(select jsonb_agg(jsonb_build_object('time',to_char(at_time,'DD Mon HH24:MI'),'kind',kind,'source',source,'label',label,'detail',detail) order by at_time desc)
    from (select * from filtered order by at_time desc limit 30) r)
)
  );
end;
$overview$;
revoke all on function public.admin_activity_overview(integer,text,text) from public, anon, authenticated;
grant execute on function public.admin_activity_overview(integer,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
