BEGIN;
SET LOCAL lock_timeout='4s';
do $guard$
begin
 if (select md5(prosrc) from pg_proc where oid='public.save_restaurant_variant(uuid,jsonb,boolean)'::regprocedure) is distinct from '7c41c240da999b970f120a532212c897' then raise exception 'Function changed'; end if;
end $guard$;
alter table public.restaurant_variant_groups add column hidden_items uuid[] default null;
create or replace function public.save_restaurant_variant(p_store uuid, p_group jsonb, p_publish boolean)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 prev public.restaurant_variant_groups%rowtype;
 gid uuid := (p_group->>'id')::uuid;
 title_new text := trim(p_group->>'title');
 photo text := nullif(p_group->>'image_url','');
 cat uuid;
 hidden uuid[];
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
 if p_publish is null then raise exception 'Publication manquante'; end if;
 if p_publish or cat is not null then
   if exists(select from restaurant_categories where store_id=p_store and lower(trim(name))=lower(title_new) and id is distinct from cat) then
      raise exception 'Cette catégorie existe déjà. Choisissez un autre nom.';
   end if;
   if cat is null then
     insert into restaurant_categories(store_id,name,image_url) values(p_store,title_new,photo) returning id into cat;
   else
     update restaurant_categories set name=title_new,image_url=photo,is_active=p_publish where id=cat and store_id=p_store;
     if not found then raise exception 'Catégorie introuvable'; end if;
     -- Reapply stock before reconciling removed or newly added entries.
     if prev.hidden_items is not null then
       update restaurant_items set is_available=true where store_id=p_store and category_id=cat and id=any(prev.hidden_items);
     end if;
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
   if not p_publish then
     with changed as (
       update restaurant_items set is_available=false where store_id=p_store and category_id=cat and is_available returning id
     ) select coalesce(array_agg(id),'{}'::uuid[]) into hidden from changed;
   end if;
 end if;
 tmpl := jsonb_build_object('id',gid,'title',title_new,'type','multiple','required',false,
   'free_count',(p_group->>'free_count')::int,'options',p_group->'options');
 if prev.id is null then
   insert into restaurant_variant_groups(id,store_id,title,image_url,category_id,template)
   values(gid,p_store,title_new,photo,cat,tmpl);
 else
   update restaurant_variant_groups set title=title_new,image_url=photo,category_id=cat,hidden_items=hidden,template=tmpl,updated_at=clock_timestamp()
   where id=gid and store_id=p_store;
   update restaurant_items i set option_groups=(
     select jsonb_agg(case when g=prev.template then tmpl else g end order by n)
     from jsonb_array_elements(i.option_groups) with ordinality as groups(g,n)
   ) where tmpl is distinct from prev.template and store_id=p_store and exists(select from jsonb_array_elements(i.option_groups) g where g=prev.template);
 end if;
 return gid;
end $$;
revoke all on function public.save_restaurant_variant(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_restaurant_variant(uuid,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
