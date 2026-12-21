begin;
set local lock_timeout='4s';
create unlogged table restaurant_demo.menus(
 room_hash bytea primary key, revision uuid not null default gen_random_uuid(),
 updated_at timestamptz not null default now(), catalog jsonb not null
);
revoke all on restaurant_demo.menus from public,anon,authenticated;
create index demo_menu_expiry on restaurant_demo.menus(updated_at);
create function public.restaurant_demo_menu(p_room text,p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare room bytea; current_rev uuid; snapshot jsonb; cats jsonb; products jsonb;
begin
 if p_room is null or p_room !~ '^[0-9a-f]{32}$' or p_action is null or p_action not in ('read','save','reset')
 or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>131072 then raise exception 'Invalid demo menu request';end if;
 room:=extensions.digest(p_room,'sha256');
 if p_action='read' then
   select revision,case when revision::text is distinct from p_payload->>'revision' then catalog end
    into current_rev,snapshot from restaurant_demo.menus where room_hash=room and updated_at>now()-interval '2 hours';
   return jsonb_build_object('revision',current_rev,'catalog',snapshot);
 end if;
 perform pg_advisory_xact_lock(hashtext(p_room),7302);
 if p_action='reset' then
   delete from restaurant_demo.menus where room_hash=room;
   delete from restaurant_demo.tickets where room_hash=room;
   return '{"ok":true}';
 end if;
 delete from restaurant_demo.menus where updated_at<=now()-interval '2 hours';
 select revision into current_rev from restaurant_demo.menus where room_hash=room;
 if current_rev::text is distinct from p_payload->>'revision' then raise exception 'Demo menu changed';end if;
 if current_rev is null and (select count(*) from restaurant_demo.menus)>=1000 then raise exception 'Demo capacity reached';end if;
 cats:=p_payload->'categories'; products:=p_payload->'items';
 if jsonb_typeof(cats) is distinct from 'array' or jsonb_typeof(products) is distinct from 'array'
 or jsonb_array_length(cats)>60 or jsonb_array_length(products)>200 then raise exception 'Invalid menu size';end if;
 if exists(select from jsonb_array_elements(cats||products) a where jsonb_typeof(a)<>'object'
    or coalesce(a->>'id','') !~ '^[a-zA-Z0-9_-]{1,64}$' or coalesce(length(trim(a->>'name')),0) not between 1 and 150)
 or exists(select from jsonb_array_elements(cats||products) a group by a->>'id' having count(*)>1)
 or exists(select from jsonb_array_elements(products) p where
    not exists(select from jsonb_array_elements(cats) c where c->>'id'=p->>'category_id')
    or jsonb_typeof(p->'price') is distinct from 'number' or (p->>'price')::numeric not between 0 and 500)
 then raise exception 'Invalid demo product or category';end if;
 insert into restaurant_demo.menus(room_hash,catalog) values(room,jsonb_build_object('categories',cats,'items',products))
 on conflict(room_hash) do update set catalog=excluded.catalog,updated_at=now(),revision=gen_random_uuid()
 returning revision into current_rev;
 return jsonb_build_object('revision',current_rev);
end $$;
revoke all on function public.restaurant_demo_menu(text,text,jsonb) from public;
grant execute on function public.restaurant_demo_menu(text,text,jsonb) to anon,authenticated;
do $$
declare def text:=pg_get_functiondef('public.restaurant_demo_orders(text,text,jsonb)'::regprocedure);
begin
 if position('delete from restaurant_demo.tickets where created_at' in def)=0 then raise exception 'Unexpected ticket function';end if;
 execute replace(def,'delete from restaurant_demo.tickets where created_at',
 $guard$if (p_payload->>'menu_revision') is distinct from (select revision::text from restaurant_demo.menus where room_hash=room and updated_at>now()-interval '2 hours') then raise exception 'Demo menu changed';end if;
 delete from restaurant_demo.tickets where created_at$guard$);
end $$;
notify pgrst,'reload schema';
commit;
