begin;
set local lock_timeout='4s';
-- Admin preview is scoped to one active test restaurant and one enabled channel.
-- Re-check the admin role and the signed-in session on every request.
create function public.restaurant_admin_test(p_store uuid,p_pos boolean) returns boolean language sql stable security definer set search_path='' as $$
 select restaurant_ops.admin_ok() and exists (
 select from public.restaurant_stores s join auth.sessions a on a.user_id=auth.uid()
 where s.id=p_store and s.is_test_mode and s.is_active
 and (case when p_pos then s.pos_enabled else s.website_enabled end)
 and a.id=nullif(auth.jwt()->>'session_id','')::uuid and (a.not_after is null or a.not_after>now())
 and (nullif(current_setting('request.headers',true),'')::jsonb->>'x-client-info')=
     ('allonssy-test/'||s.slug||case when p_pos then '/pos' else '/web' end))
$$;
revoke all on function public.restaurant_admin_test(uuid,boolean) from public,anon;
grant execute on function public.restaurant_admin_test(uuid,boolean) to authenticated;

create or replace function public.restaurant_preview_access(p_store uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.restaurant_stores s where s.id=p_store and s.is_active and
 (not s.is_test_mode or public.restaurant_admin_test(p_store,true) or public.restaurant_admin_test(p_store,false)
 or ((s.website_enabled or s.pos_enabled) and exists(
 select from restaurant_ops.preview_access a join auth.sessions u on u.id=a.sid and u.user_id=a.holder
 where a.store=s.id and a.sid=nullif(auth.jwt()->>'session_id','')::uuid and a.holder=auth.uid()
 and a.expires>now() and a.holder=restaurant_ops.holder(s.id)))))
$$;

-- Test orders only. No owner impersonation, real sales or fiscal export permissions.
create policy preview_orders on public.restaurant_orders for all to authenticated
 using (is_test and public.restaurant_admin_test(store_id,true))
 with check (is_test and public.restaurant_admin_test(store_id,true));
create policy preview_lines on public.restaurant_order_items for all to authenticated
 using (exists(select from public.restaurant_orders o where o.id=order_id and o.is_test and public.restaurant_admin_test(o.store_id,true)));
create policy preview_staff on public.restaurant_staff for select to authenticated using(public.restaurant_admin_test(store_id,true));
create policy preview_discounts on public.restaurant_discounts for select to authenticated using(public.restaurant_admin_test(store_id,true));
create policy preview_variants on public.restaurant_variant_groups for select to authenticated using(public.restaurant_admin_test(store_id,true));
notify pgrst,'reload schema';
commit;
