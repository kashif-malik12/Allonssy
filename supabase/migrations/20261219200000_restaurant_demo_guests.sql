begin;
set local lock_timeout='4s';
-- Presenter links contain a random 128-bit room. A guest receives only its
-- SHA-256 digest. Both resolve to the same stored room and transaction lock.
create or replace function public.restaurant_demo_menu(p_room text,p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare room bytea; current_rev uuid; snapshot jsonb; cats jsonb; products jsonb;
begin
 if p_room is null or p_room !~ '^([0-9a-f]{32}|[0-9a-f]{64})$' or p_action is null or p_action not in ('read','save','reset')
 or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>131072 then raise exception 'Invalid demo menu request';end if;
 if length(p_room)=64 then
   if p_action<>'read' then raise exception 'Presenter required' using errcode='42501';end if;
   room:=decode(p_room,'hex');
 else room:=extensions.digest(p_room,'sha256');end if;
 if p_action='read' then
   select revision,case when revision::text is distinct from p_payload->>'revision' then catalog end
    into current_rev,snapshot from restaurant_demo.menus where room_hash=room;
   return jsonb_build_object('revision',current_rev,'catalog',snapshot);
 end if;
 perform pg_advisory_xact_lock(hashtext(encode(room,'hex')),7302);
 if p_action='reset' then
   delete from restaurant_demo.menus where room_hash=room;
   delete from restaurant_demo.tickets where room_hash=room;
   return '{"ok":true}';
 end if;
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
create or replace function public.restaurant_demo_orders(p_room text,p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare room bytea; ticket restaurant_demo.tickets%rowtype; seq integer; v_lines jsonb; amount numeric; result jsonb;
begin
 if p_room is null or p_room !~ '^([0-9a-f]{32}|[0-9a-f]{64})$' or p_action is null or p_action not in ('list','status','submit','advance','reset') or
   p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>24000 then raise exception 'Invalid demo request'; end if;
 if length(p_room)=64 then
   if p_action not in ('submit','status') then raise exception 'Presenter required' using errcode='42501';end if;
   room:=decode(p_room,'hex');
 else room:=extensions.digest(p_room,'sha256');end if;
 if p_action='list' then
   select coalesce(jsonb_agg(jsonb_build_object('id',id,'daily_number',num,'order_number',num,'created_at',created_at,
    'status',status,'pickup_time',pickup,'restaurant_order_items',lines,'total_price',total,'payment_method',coalesce(method,'at_pickup'),
    'payment_status',case when status='completed' then 'paid' else 'pending' end) order by num desc),'[]'::jsonb)
   into result from restaurant_demo.tickets where room_hash=room;
   return result;
 elsif p_action='status' then
   select status into ticket.status from restaurant_demo.tickets where room_hash=room and id=(p_payload->>'id')::uuid;
   return jsonb_build_object('status',coalesce(ticket.status,'reset'));
 end if;
 perform pg_advisory_xact_lock(hashtext(encode(room,'hex')),7302);
 if p_action='reset' then
   delete from restaurant_demo.tickets where room_hash=room;return '{"ok":true}';
 elsif p_action='advance' then
   update restaurant_demo.tickets set status=p_payload->>'status',
     method=case when p_payload->>'status'='completed' then case when p_payload->>'method'='card' then 'card' else 'cash' end end
   where room_hash=room and id=(p_payload->>'id')::uuid
   and (status,p_payload->>'status') in (('received','preparing'),('preparing','ready'),('ready','completed'))
   returning * into ticket;
   if not found then raise exception 'Demo ticket changed';end if;
   return jsonb_build_object('status',ticket.status);
 end if;
 if (p_payload->>'menu_revision') is distinct from (select revision::text from restaurant_demo.menus where room_hash=room) then raise exception 'Demo menu changed';end if;
 select coalesce(max(num),0)+1 into seq from restaurant_demo.tickets where room_hash=room;
 if seq>40 or (select count(*) from restaurant_demo.tickets)>=5000 then raise exception 'Reset demo orders';end if;
 if jsonb_typeof(p_payload->'lines') is distinct from 'array' or jsonb_array_length(p_payload->'lines') not between 1 and 40 then raise exception 'Invalid demo cart';end if;
 select jsonb_agg(jsonb_build_object('item_name',left(l.item_name,80),'selected_size',left(l.selected_size,32),
 'notes',left(l.notes,240),'quantity',l.quantity,'unit_price',round(l.unit_price,2),'total_price',l.quantity*round(l.unit_price,2))),
 sum(l.quantity*round(l.unit_price,2)) into v_lines,amount
 from jsonb_to_recordset(p_payload->'lines') as l(item_name text,selected_size text,notes text,quantity integer,unit_price numeric)
 where length(trim(l.item_name))>0 and l.quantity between 1 and 99 and l.unit_price between 0 and 500;
 if jsonb_array_length(v_lines) is distinct from jsonb_array_length(p_payload->'lines') then raise exception 'Invalid demo line';end if;
 insert into restaurant_demo.tickets(room_hash,num,pickup,lines,total)
 values(room,seq,left(coalesce(p_payload->>'pickup','ASAP'),80),v_lines,amount) returning * into ticket;
 return jsonb_build_object('id',ticket.id,'daily_number',ticket.num,'order_number',ticket.num,'status',ticket.status,'total_price',ticket.total);
end $$;
commit;
