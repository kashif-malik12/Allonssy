begin;
set local lock_timeout='4s';
create table restaurant_ops.website_templates (
 id integer primary key,name text not null unique,enabled boolean not null default true
);
revoke all on restaurant_ops.website_templates from public,anon,authenticated;
insert into restaurant_ops.website_templates(id,name) values(1,'Standard #1');
alter table public.restaurant_stores add column website_template_id integer not null default 1 references restaurant_ops.website_templates(id);
grant select(website_template_id) on public.restaurant_stores to anon,authenticated;
alter table public.restaurant_stores add constraint reserved_demo_hostname check(lower(slug) not in ('web-preview','pos-preview'));
do $$
declare def text:=pg_get_functiondef('public.restaurant_console()'::regprocedure);
begin
 if position('s.id as store,s.website_created' in def)=0 or position('''templates'',(' in def)=0 then raise exception 'Unexpected restaurant console';end if;
 def:=replace(def,'s.id as store,s.website_created','s.id as store,s.website_template_id,s.website_created');
 execute replace(def,'''templates'',(',' ''website_templates'',(select jsonb_agg(jsonb_build_object(''id'',id,''name'',name) order by id) from restaurant_ops.website_templates where enabled),''templates'',(');
end $$;

create or replace function public.admin_setup_website(p_profile uuid,p_template integer,p_slug text,p_address text,p_revision bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required';end if;
 if not exists(select from restaurant_ops.website_templates where id=p_template and enabled) then raise exception 'Unknown website template';end if;
 if p_slug in ('web-preview','pos-preview') then raise exception 'Invalid subdomain';end if;
 perform restaurant_ops.setup_channel(p_profile,p_template,p_slug,p_address,p_revision,true);
 update public.restaurant_stores set website_template_id=p_template where profile_id=p_profile and website_created;
end $$;

create function public.admin_assign_website_template(p_profile uuid,p_template integer,p_slug text,p_address text,p_revision bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required';end if;
 if not exists(select from restaurant_ops.website_templates where id=p_template and enabled) then raise exception 'Unknown website template';end if;
 update restaurant_ops.settings set revision=revision+1 where profile_id=p_profile and revision=p_revision;
 if not found then raise exception 'Stale restaurant settings';end if;
 update public.restaurant_stores set website_template_id=p_template,updated_at=now()
 where profile_id=p_profile and website_created and slug=p_slug and is_active;
 if not found then raise exception 'Website missing';end if;
end $$;
revoke all on function public.admin_assign_website_template(uuid,integer,text,text,bigint) from public,anon;
grant execute on function public.admin_assign_website_template(uuid,integer,text,text,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
