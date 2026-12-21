begin;
set local lock_timeout='4s';
create schema if not exists restaurant_demo;
revoke all on schema restaurant_demo from public,anon,authenticated;
-- Short-lived presentation data only. No foreign keys, triggers or calls into tenant tables.
create unlogged table restaurant_demo.tickets(
 room_hash bytea not null, id uuid primary key default gen_random_uuid(),
 num integer not null, created_at timestamptz not null default now(),
 status text not null default 'received', pickup text not null,
 lines jsonb not null, total numeric(10,2) not null, method text,
 unique(room_hash,num)
);
create index tickets_expiry on restaurant_demo.tickets(created_at);
revoke all on restaurant_demo.tickets from public,anon,authenticated;
create function public.restaurant_demo_orders(p_room text,p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare room bytea; ticket restaurant_demo.tickets%rowtype; seq integer; v_lines jsonb; amount numeric; result jsonb;
begin
 if p_room is null or p_room !~ '^[0-9a-f]{32}$' or p_action is null or p_action not in ('list','status','submit','advance','reset') or
   p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>24000 then raise exception 'Invalid demo request'; end if;
 room:=extensions.digest(p_room,'sha256');
 if p_action='list' then
   select coalesce(jsonb_agg(jsonb_build_object('id',id,'daily_number',num,'order_number',num,'created_at',created_at,
    'status',status,'pickup_time',pickup,'restaurant_order_items',lines,'total_price',total,'payment_method',coalesce(method,'at_pickup'),
    'payment_status',case when status='completed' then 'paid' else 'pending' end) order by num desc),'[]'::jsonb)
   into result from restaurant_demo.tickets where room_hash=room and created_at>now()-interval '2 hours';
   return result;
 elsif p_action='status' then
   select status into ticket.status from restaurant_demo.tickets where room_hash=room and id=(p_payload->>'id')::uuid and created_at>now()-interval '2 hours';
   return jsonb_build_object('status',coalesce(ticket.status,'reset'));
 end if;
 perform pg_advisory_xact_lock(hashtext(p_room),7302);
 if p_action='reset' then
   delete from restaurant_demo.tickets where room_hash=room;return '{"ok":true}';
 elsif p_action='advance' then
   update restaurant_demo.tickets set status=p_payload->>'status',
     method=case when p_payload->>'status'='completed' then case when p_payload->>'method'='card' then 'card' else 'cash' end end
   where room_hash=room and id=(p_payload->>'id')::uuid and created_at>now()-interval '2 hours'
   and (status,p_payload->>'status') in (('received','preparing'),('preparing','ready'),('ready','completed'))
   returning * into ticket;
   if not found then raise exception 'Demo ticket changed';end if;
   return jsonb_build_object('status',ticket.status);
 end if;
 delete from restaurant_demo.tickets where created_at<=now()-interval '2 hours';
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
revoke all on function public.restaurant_demo_orders(text,text,jsonb) from public;
grant execute on function public.restaurant_demo_orders(text,text,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
commit;
