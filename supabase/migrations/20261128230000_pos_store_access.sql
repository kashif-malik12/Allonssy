BEGIN;
CREATE FUNCTION public.restaurant_store_owner(store_uuid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$ SELECT EXISTS(SELECT 1 FROM public.restaurant_stores WHERE id=store_uuid AND profile_id=auth.uid() AND is_active) $fn$;
REVOKE ALL ON FUNCTION public.restaurant_store_owner(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.restaurant_store_owner(uuid) TO authenticated;

REVOKE SELECT ON public.restaurant_stores FROM PUBLIC,anon,authenticated;
GRANT SELECT (id,slug,name,description,address,city,postal_code,phone,banner_url,logo_url,currency,is_active,accepting_orders,estimated_pickup_minutes,is_test_mode,pos_enabled)
ON public.restaurant_stores TO anon,authenticated;

DROP POLICY "Public can manage categories" ON public.restaurant_categories;
DROP POLICY "Public can manage discounts" ON public.restaurant_discounts;
DROP POLICY "Public can view discounts" ON public.restaurant_discounts;
DROP POLICY "Public can manage items" ON public.restaurant_items;
DROP POLICY "Public can manage staff" ON public.restaurant_staff;
DROP POLICY "Public can view staff" ON public.restaurant_staff;
DROP POLICY "Anyone can create order items" ON public.restaurant_order_items;
DROP POLICY "Public can view order items" ON public.restaurant_order_items;
DROP POLICY "Anyone can create order" ON public.restaurant_orders;
DROP POLICY "Public can update orders" ON public.restaurant_orders;
DROP POLICY "Public can view orders" ON public.restaurant_orders;

DO $do$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['restaurant_categories','restaurant_discounts','restaurant_items','restaurant_staff','restaurant_orders'] LOOP
    EXECUTE format('CREATE POLICY "Store owner access" ON public.%I FOR ALL TO authenticated USING (public.restaurant_store_owner(store_id)) WITH CHECK (public.restaurant_store_owner(store_id))',tab);
  END LOOP;
END $do$;
REVOKE ALL ON public.restaurant_staff, public.restaurant_orders, public.restaurant_order_items FROM PUBLIC,anon;
CREATE POLICY "Store owner order lines" ON public.restaurant_order_items FOR ALL TO authenticated
USING (EXISTS(SELECT 1 FROM public.restaurant_orders o WHERE o.id=order_id AND public.restaurant_store_owner(o.store_id)))
WITH CHECK (EXISTS(SELECT 1 FROM public.restaurant_orders o WHERE o.id=order_id AND public.restaurant_store_owner(o.store_id)));

DROP POLICY "Public upload pos-images" ON storage.objects;
DROP POLICY "Public update pos-images" ON storage.objects;
DROP POLICY "Public delete pos-images" ON storage.objects;
CREATE POLICY "Store owner POS images" ON storage.objects FOR ALL TO authenticated
USING (bucket_id='pos-images' AND CASE WHEN split_part(name,'/',1) ~ '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$' THEN public.restaurant_store_owner(split_part(name,'/',1)::uuid) ELSE false END)
WITH CHECK (bucket_id='pos-images' AND CASE WHEN split_part(name,'/',1) ~ '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$' THEN public.restaurant_store_owner(split_part(name,'/',1)::uuid) ELSE false END);

DO $do$
DECLARE fn regprocedure; source text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.close_daily_z_report(uuid,uuid,text)'::regprocedure,'public.get_fiscal_audit_data(uuid)'::regprocedure,'public.reset_test_mode_orders(uuid)'::regprocedure] LOOP
    SELECT pg_get_functiondef(fn) INTO source;
    IF position(E'BEGIN\n' in source)=0 THEN RAISE EXCEPTION 'Unexpected function definition'; END IF;
    source:=replace(source,E'BEGIN\n',E'BEGIN\n  IF NOT public.restaurant_store_owner(p_store_id) THEN\n    RAISE EXCEPTION USING ERRCODE = ''42501'', MESSAGE = ''Store owner access required'';\n  END IF;\n');
    source:=replace(source,'row_to_json(s)::jsonb','to_jsonb(s) - ''cashier_pin''');
    IF fn='public.close_daily_z_report(uuid,uuid,text)'::regprocedure THEN
      source:=replace(source,'WHERE id = p_store_id;','WHERE id = p_store_id FOR UPDATE;');
    END IF;
    EXECUTE source;
    EXECUTE format('ALTER FUNCTION %s SET search_path TO public, extensions',fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon',fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',fn);
  END LOOP;
END $do$;

CREATE FUNCTION public.restaurant_pickup_submit(p_store_id uuid,p_name text,p_phone text,p_pickup text,p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE s public.restaurant_stores%rowtype; order_row public.restaurant_orders%rowtype; total numeric;
BEGIN
  SELECT * INTO s FROM public.restaurant_stores WHERE id=p_store_id AND is_active AND accepting_orders;
  IF NOT FOUND OR length(btrim(coalesce(p_name,''))) NOT BETWEEN 1 AND 100
    OR length(btrim(coalesce(p_phone,''))) NOT BETWEEN 4 AND 32 OR length(coalesce(p_pickup,''))>120
    OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid pickup order'; END IF;
  IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 60 OR octet_length(p_lines::text)>90000 THEN RAISE EXCEPTION 'Invalid order lines'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_lines) AS l(item_id uuid,quantity integer,unit_price numeric,notes text)
     WHERE l.quantity IS NULL OR l.quantity NOT BETWEEN 1 AND 50 OR l.unit_price IS NULL OR l.unit_price NOT BETWEEN 0 AND 500
       OR length(coalesce(l.notes,''))>500 OR NOT EXISTS (SELECT 1 FROM public.restaurant_items i WHERE i.id=l.item_id AND i.store_id=p_store_id AND i.is_available))
  THEN RAISE EXCEPTION 'Invalid or unavailable menu item'; END IF;
  SELECT sum(round(l.unit_price,2)*l.quantity) INTO total FROM jsonb_to_recordset(p_lines) AS l(quantity integer,unit_price numeric);
  IF total IS NULL OR total>10000 THEN RAISE EXCEPTION 'Invalid order total'; END IF;
  INSERT INTO public.restaurant_orders(store_id,customer_name,customer_phone,order_type,pickup_time,status,payment_method,payment_status,total_price,is_test)
  VALUES(p_store_id,btrim(p_name),btrim(p_phone),'takeaway',p_pickup,'received','at_pickup','pending',total,s.is_test_mode) RETURNING * INTO order_row;
  INSERT INTO public.restaurant_order_items(order_id,item_name,selected_size,selected_secondary,selected_sauce,selected_extras,selected_options,quantity,unit_price,total_price,notes)
  SELECT order_row.id,i.name,left(l.selected_size,120),left(l.selected_secondary,120),left(l.selected_sauce,120),coalesce(l.selected_extras,'[]'),coalesce(l.selected_options,'[]'),l.quantity,round(l.unit_price,2),round(l.unit_price,2)*l.quantity,l.notes
  FROM jsonb_to_recordset(p_lines) AS l(item_id uuid,selected_size text,selected_secondary text,selected_sauce text,selected_extras jsonb,selected_options jsonb,quantity integer,unit_price numeric,notes text)
  JOIN public.restaurant_items i ON i.id=l.item_id AND i.store_id=p_store_id;
  RETURN jsonb_build_object('id',order_row.id,'order_number',order_row.order_number,'status',order_row.status,'total_price',order_row.total_price);
END $fn$;
CREATE FUNCTION public.restaurant_pickup_status(p_store_id uuid,p_order_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
SELECT status FROM public.restaurant_orders WHERE id=p_order_id AND store_id=p_store_id AND order_type='takeaway' AND payment_method IN ('at_pickup','cash','card')
$fn$;
REVOKE ALL ON FUNCTION public.restaurant_pickup_submit(uuid,text,text,text,jsonb),public.restaurant_pickup_status(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restaurant_pickup_submit(uuid,text,text,text,jsonb),public.restaurant_pickup_status(uuid,uuid) TO anon,authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';

