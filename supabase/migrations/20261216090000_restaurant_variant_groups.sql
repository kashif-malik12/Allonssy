BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.restaurant_variant_groups (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.restaurant_stores(id) on delete cascade,
 title text not null check(length(btrim(title))>0),
 image_url text,
 category_id uuid unique references public.restaurant_categories(id) on delete set null,
 template jsonb not null,
 auto_add boolean not null default false,
 updated_at timestamptz not null default now()
);
create unique index restaurant_group_names on public.restaurant_variant_groups(store_id,lower(title));
alter table public.restaurant_variant_groups enable row level security;
revoke all on public.restaurant_variant_groups from public, anon, authenticated;
grant select,insert,update on public.restaurant_variant_groups to authenticated;
create policy manage_groups on public.restaurant_variant_groups for all to authenticated
using (public.restaurant_store_owner(store_id)) with check(public.restaurant_store_owner(store_id));

create function public.save_restaurant_variant(p_store uuid, p_group jsonb, p_publish boolean)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 prev public.restaurant_variant_groups%rowtype;
 gid uuid := (p_group->>'id')::uuid;
 title_new text := trim(p_group->>'title');
 photo text := nullif(p_group->>'image_url','');
 cat uuid;
 opt jsonb;
 cost numeric;
 tmpl jsonb;
 item_key uuid;
begin
 select * into prev from public.restaurant_variant_groups where id=gid and store_id=p_store for update;
 if prev.id is not null and prev.updated_at is distinct from (p_group->>'updated_at')::timestamptz then
   raise exception 'Rechargez la page avant de modifier ce groupe.';
 end if;
 if nullif(title_new,'') is null or coalesce(jsonb_array_length(p_group->'options'),0)=0
    or (p_group->>'free_count')::int < 0 then raise exception 'Groupe incomplet'; end if;
 if exists(select from jsonb_array_elements(p_group->'options') x group by lower(trim(x->>'name')) having count(*)>1) then raise exception 'Nom de variante en double'; end if;
 cat := prev.category_id;
 if p_publish or cat is not null then
   if exists(select from restaurant_categories where store_id=p_store and lower(trim(name))=lower(title_new) and id is distinct from cat) then
      raise exception 'Cette catégorie existe déjà. Choisissez un autre nom.';
   end if;
   if cat is null then
     insert into restaurant_categories(store_id,name,image_url) values(p_store,title_new,photo) returning id into cat;
   else
     update restaurant_categories set name=title_new,image_url=photo where id=cat and store_id=p_store;
     if not found then raise exception 'Catégorie introuvable'; end if;
   end if;
 end if;
 for opt in select value from jsonb_array_elements(p_group->'options') loop
   item_key := (opt->>'id')::uuid;
   cost := (opt->>'standalone_price')::numeric;
   if nullif(trim(opt->>'name'),'') is null or cost<0 or (opt->>'price')::numeric<0 or
     (not (opt->>'include_free')::boolean and (opt->>'price')::numeric<=0) then raise exception 'Prix ou nom incorrect'; end if;
   if cat is not null then
     if exists(select from jsonb_array_elements(prev.template->'options') oldopt where oldopt->>'id'=opt->>'id') then
       update restaurant_items set name=opt->>'name',price=cost,image_url=opt->>'image_url'
         where store_id=p_store and category_id=cat and id=item_key;
       if found then continue; end if;
     end if;
       insert into restaurant_items(id,store_id,category_id,name,price,image_url)
         values(item_key,p_store,cat,opt->>'name',cost,opt->>'image_url');
   end if;
 end loop;
 if cat is not null then
   update restaurant_items i set is_available=false where store_id=p_store and category_id=cat
    and exists(select from jsonb_array_elements(prev.template->'options') o where o->>'id'=i.id::text)
    and not exists(select from jsonb_array_elements(p_group->'options') o where o->>'id'=i.id::text);
 end if;
 tmpl := jsonb_build_object('id',gid,'title',title_new,'type','multiple','required',false,
   'free_count',(p_group->>'free_count')::int,'options',p_group->'options');
 if prev.id is null then
   insert into restaurant_variant_groups(id,store_id,title,image_url,category_id,template)
   values(gid,p_store,title_new,photo,cat,tmpl);
 else
   update restaurant_variant_groups set title=title_new,image_url=photo,category_id=cat,template=tmpl,updated_at=clock_timestamp()
   where id=gid and store_id=p_store;
   update restaurant_items i set option_groups=(
     select jsonb_agg(case when g=prev.template then tmpl else g end order by n)
     from jsonb_array_elements(i.option_groups) with ordinality as groups(g,n)
   ) where store_id=p_store and exists(select from jsonb_array_elements(i.option_groups) g where g=prev.template);
 end if;
 return gid;
end $$;
revoke all on function public.save_restaurant_variant(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_restaurant_variant(uuid,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
do $seed$
declare
 shop uuid; cat uuid; gid uuid:=gen_random_uuid(); tmpl jsonb; n int;
begin
 select id into strict shop from restaurant_stores where slug='royalfood';
 select id into strict cat from restaurant_categories where store_id=shop and name='CHOISIS TA SAUCE';
 select jsonb_build_object('id',gid,'title','Sauces','type','multiple','required',false,'free_count',2,
 'options',jsonb_agg(jsonb_build_object('id',id,'name',name,'price',0.50,'standalone_price',0.50,'include_free',true,'image_url',image_url) order by name))
 into tmpl from restaurant_items where store_id=shop and category_id=cat and is_available;
 if jsonb_array_length(tmpl->'options')<>10 then raise exception 'Unexpected sauce list'; end if;
 update restaurant_categories set name='Sauces' where id=cat;
 update restaurant_items set price=0.50 where category_id=cat and store_id=shop;
 insert into restaurant_variant_groups(id,store_id,title,image_url,category_id,template,auto_add)
 select gid,shop,'Sauces',image_url,cat,tmpl,true from restaurant_categories where id=cat;
 update restaurant_items i set option_groups=coalesce((
 select jsonb_agg(g order by ord) from jsonb_array_elements(i.option_groups) with ordinality as groups(g,ord)
 where lower(g->>'title') not in ('sauce au choix','sauces','sauce')), '[]'::jsonb) || jsonb_build_array(tmpl)
 from restaurant_categories c where i.category_id=c.id and i.store_id=shop and c.id<>cat and upper(trim(c.name)) not in ('BOISSONS','DESSERT');
 get diagnostics n = row_count;
 if n<>86 then raise exception 'Unexpected product count %',n; end if;
end $seed$;
COMMIT;
