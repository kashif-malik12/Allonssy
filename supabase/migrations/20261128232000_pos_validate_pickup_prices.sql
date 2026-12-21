BEGIN;
CREATE FUNCTION public.restaurant_pickup_catalog_price(p_item public.restaurant_items,p_size text,p_secondary text,p_groups jsonb)
RETURNS numeric LANGUAGE plpgsql STABLE SET search_path = '' AS $fn$
DECLARE
  price numeric; matching jsonb; groups jsonb:=coalesce(p_item.option_groups,'[]');
  g jsonb; picked jsonb; choice jsonb; option_row jsonb;
  used_groups integer:=0; free_used integer; option_price numeric; free_eligible boolean;
  completed_groups integer; choice_count integer;
BEGIN
  IF jsonb_typeof(p_groups) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid choices'; END IF;
  IF jsonb_array_length(coalesce(p_item.sizes,'[]'))>0 THEN
    SELECT value INTO matching FROM jsonb_array_elements(p_item.sizes) WHERE value->>'name'=p_size LIMIT 1;
    IF matching IS NULL THEN RAISE EXCEPTION 'Choose a menu size'; END IF;
    price:=(matching->>'price')::numeric;
  ELSE
    IF p_size IS NOT NULL THEN RAISE EXCEPTION 'Unexpected menu size'; END IF;
    price:=p_item.price;
  END IF;
  IF jsonb_array_length(coalesce(p_item.secondary_variation->'options','[]'))>0 THEN
    SELECT value INTO matching FROM jsonb_array_elements(p_item.secondary_variation->'options') WHERE value->>'name'=p_secondary LIMIT 1;
    IF matching IS NULL THEN RAISE EXCEPTION 'Choose a formula'; END IF;
    price:=price+coalesce((matching->>'price')::numeric,0);
  ELSIF p_secondary IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected formula';
  END IF;
  IF jsonb_array_length(groups)=0 THEN
    IF jsonb_array_length(coalesce(p_item.base_sauces,'[]'))>0 THEN
      groups:=groups || jsonb_build_array(jsonb_build_object('titles',jsonb_build_array('Base sauce','Sauce de base'),'type','single',
        'options',(SELECT jsonb_agg(jsonb_build_object('name',s,'price',0)) FROM jsonb_array_elements_text(p_item.base_sauces) s)));
    END IF;
    IF jsonb_array_length(coalesce(p_item.extras,'[]'))>0 THEN
      groups:=groups || jsonb_build_array(jsonb_build_object('titles',jsonb_build_array('Supplements','Suppléments'),'type','multiple','options',p_item.extras));
    END IF;
  END IF;
  FOR g IN SELECT value FROM jsonb_array_elements(groups) LOOP
    SELECT count(*),(jsonb_agg(x.value)->0) INTO completed_groups,picked
    FROM jsonb_array_elements(p_groups) x
    WHERE x.value->>'step'=g->>'title' OR coalesce(g->'titles','[]') ? (x.value->>'step');
    IF completed_groups>1 THEN RAISE EXCEPTION 'Duplicate option group'; END IF;
    IF picked IS NULL THEN
      IF coalesce((g->>'required')::boolean,false) THEN RAISE EXCEPTION 'Select the required menu option'; END IF;
      CONTINUE;
    END IF;
    used_groups:=used_groups+1;
    IF jsonb_typeof(picked->'choices') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid menu choices'; END IF;
    choice_count:=jsonb_array_length(picked->'choices');
    IF choice_count NOT BETWEEN 1 AND 30 OR (g->>'type'='single' AND choice_count<>1)
       OR choice_count<>(SELECT count(DISTINCT x->>'name') FROM jsonb_array_elements(picked->'choices') x)
    THEN RAISE EXCEPTION 'Invalid selection count'; END IF;
    free_used:=0;
    FOR choice IN SELECT value FROM jsonb_array_elements(picked->'choices') LOOP
      SELECT value INTO option_row FROM jsonb_array_elements(g->'options') WHERE value->>'name'=choice->>'name' LIMIT 1;
      IF option_row IS NULL THEN RAISE EXCEPTION 'Unknown menu option'; END IF;
      free_eligible:=coalesce((option_row->>'include_free')::boolean,true);
      option_price:=greatest(0,coalesce((option_row->>'price')::numeric,0));
      IF free_eligible AND free_used<coalesce((g->>'free_count')::integer,0) THEN
        free_used:=free_used+1;
      ELSIF free_eligible AND option_price=0 THEN
        price:=price+greatest(0,coalesce((g->>'extra_price')::numeric,0));
      ELSE
        price:=price+option_price;
      END IF;
    END LOOP;
  END LOOP;
  IF used_groups<>jsonb_array_length(p_groups) OR price IS NULL OR price<0 THEN RAISE EXCEPTION 'Invalid menu configuration'; END IF;
  RETURN round(price,2);
END $fn$;
REVOKE ALL ON FUNCTION public.restaurant_pickup_catalog_price(public.restaurant_items,text,text,jsonb) FROM PUBLIC,anon,authenticated;
DO $do$
DECLARE source text;
BEGIN
  SELECT pg_get_functiondef('public.restaurant_pickup_submit(uuid,text,text,text,jsonb)'::regprocedure) INTO source;
  IF position('SELECT sum(round(l.unit_price,2)*l.quantity)' in source)=0 THEN RAISE EXCEPTION 'Unexpected checkout definition'; END IF;
  source:=replace(source,'  SELECT sum(round(l.unit_price,2)*l.quantity) INTO total FROM jsonb_to_recordset(p_lines) AS l(quantity integer,unit_price numeric);',
  '  IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(p_lines) l(item_id uuid,selected_size text,selected_secondary text,selected_options jsonb,unit_price numeric)
      JOIN public.restaurant_items i ON i.id=l.item_id AND i.store_id=p_store_id
      WHERE round(l.unit_price,2)<>public.restaurant_pickup_catalog_price(i,l.selected_size,l.selected_secondary,coalesce(l.selected_options,''[]''::jsonb))
    ) THEN RAISE EXCEPTION ''Menu prices changed; refresh the menu''; END IF;
  SELECT sum(round(l.unit_price,2)*l.quantity) INTO total FROM jsonb_to_recordset(p_lines) AS l(quantity integer,unit_price numeric);');
  EXECUTE source;
END $do$;
COMMIT;
NOTIFY pgrst, 'reload schema';

