-- Migration: Put Restaurant POS & Digital Menu in Safe Test Mode (Zero Live / Zero Fiscal Pollution)
-- Date: 2026-11-25

-- 1. Add is_test_mode flag to restaurant_stores (enabled by default for safety, and enabled for royalfood)
ALTER TABLE public.restaurant_stores
  ADD COLUMN IF NOT EXISTS is_test_mode boolean NOT NULL DEFAULT true;

UPDATE public.restaurant_stores
SET is_test_mode = true,
    auto_sync_disabled = true
WHERE slug = 'royalfood';

-- 2. Add is_test flag to restaurant_orders and restaurant_pos_z_reports
ALTER TABLE public.restaurant_orders
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

ALTER TABLE public.restaurant_pos_z_reports
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

-- Mark any existing test orders for royalfood as is_test = true
UPDATE public.restaurant_orders
SET is_test = true
WHERE store_id IN (SELECT id FROM public.restaurant_stores WHERE is_test_mode = true);

-- Clean up any Royal Food items mirrored into live public.posts while in test mode
DELETE FROM public.posts
WHERE external_source = 'restaurant_pos'
  AND user_id IN (
    SELECT profile_id FROM public.restaurant_stores WHERE is_test_mode = true AND profile_id IS NOT NULL
  );

-- 3. Update trg_seal_order_on_completion() so test-mode orders NEVER enter the real fiscal SHA-256 chain
CREATE OR REPLACE FUNCTION public.trg_seal_order_on_completion()
RETURNS TRIGGER
SET search_path = public, extensions
AS $$
DECLARE
  v_is_test_mode boolean := false;
  v_prev_hash text;
  v_raw text;
BEGIN
  SELECT COALESCE(is_test_mode, false) INTO v_is_test_mode
  FROM public.restaurant_stores
  WHERE id = NEW.store_id;

  IF v_is_test_mode THEN
    NEW.is_test := true;
  END IF;

  -- Only populate totals / signature when completed or paid and not yet signed
  IF (NEW.status = 'completed' OR NEW.payment_status = 'paid') AND (NEW.signature_hash IS NULL OR NEW.signature_hash = '') THEN
    IF NEW.total_ht = 0.00 AND NEW.total_price > 0 THEN
      NEW.total_ht := ROUND(NEW.total_price / 1.10, 2);
      NEW.tva_10 := NEW.total_price - NEW.total_ht;
    END IF;

    IF NEW.is_test THEN
      -- Test mode: never link into or touch the real fiscal signature chain
      NEW.previous_signature_hash := 'TEST_MODE_ISOLATED';
      v_raw := 'TEST|' || NEW.store_id || '|' || COALESCE(NEW.order_number::text, '0') || '|' || NEW.total_price || '|' || TO_CHAR(COALESCE(NEW.created_at, now()), 'YYYY-MM-DD"T"HH24:MI:SS.USOF');
      NEW.signature_hash := 'TEST_' || substr(encode(extensions.digest(v_raw, 'sha256'), 'hex'), 1, 24);
    ELSE
      -- Live mode: strict CGI Art. 286 SHA-256 chaining across real (is_test = false) orders only
      SELECT signature_hash INTO v_prev_hash
      FROM public.restaurant_orders
      WHERE store_id = NEW.store_id
        AND id <> NEW.id
        AND is_test = false
        AND signature_hash IS NOT NULL
      ORDER BY created_at DESC, id DESC
      LIMIT 1;

      NEW.previous_signature_hash := COALESCE(v_prev_hash, 'GENESIS_STORE_' || NEW.store_id);

      v_raw := NEW.previous_signature_hash || '|' ||
               NEW.store_id || '|' ||
               COALESCE(NEW.order_number::text, '0') || '|' ||
               NEW.total_price || '|' ||
               NEW.total_ht || '|' ||
               COALESCE(NEW.payment_method, 'unknown') || '|' ||
               TO_CHAR(COALESCE(NEW.created_at, now()), 'YYYY-MM-DD"T"HH24:MI:SS.USOF');

      NEW.signature_hash := encode(extensions.digest(v_raw, 'sha256'), 'hex');
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 4. Update guard_paid_order_inalterability() to allow resetting/deleting is_test = true orders while strictly locking real fiscal orders
CREATE OR REPLACE FUNCTION public.guard_paid_order_inalterability()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_test = true THEN
      RETURN OLD;
    END IF;
    IF OLD.payment_status = 'paid' OR OLD.status = 'completed' OR OLD.signature_hash IS NOT NULL THEN
      RAISE EXCEPTION 'Loi anti-fraude (Art. 286 I-3° bis CGI): Suppression d''un ticket encaissé strictement interdite. Veuillez émettre un avoir ou remboursement.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_test = true THEN
      RETURN NEW;
    END IF;
    IF OLD.signature_hash IS NOT NULL THEN
      IF OLD.total_price <> NEW.total_price OR
         OLD.total_ht <> NEW.total_ht OR
         OLD.tva_10 <> NEW.tva_10 OR
         OLD.tva_5_5 <> NEW.tva_5_5 OR
         OLD.payment_status <> NEW.payment_status OR
         OLD.payment_method <> NEW.payment_method OR
         OLD.signature_hash <> NEW.signature_hash OR
         OLD.order_number <> NEW.order_number OR
         OLD.store_id <> NEW.store_id THEN
        RAISE EXCEPTION 'Loi anti-fraude (Art. 286 I-3° bis CGI): Altération directe d''un ticket scellé strictement interdite.';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- 5. Update close_daily_z_report() so test-mode stores get a simulated non-fiscal preview without touching restaurant_pos_z_reports or GTP
CREATE OR REPLACE FUNCTION public.close_daily_z_report(
  p_store_id uuid,
  p_staff_id uuid DEFAULT NULL,
  p_staff_name text DEFAULT 'Gérant'
)
RETURNS jsonb
SET search_path = public, extensions
AS $$
DECLARE
  v_is_test_mode boolean := false;
  v_next_z_num int;
  v_prev_z_hash text;
  v_prev_grand_total numeric(12,2);
  v_cur_grand_total numeric(12,2);
  v_order_count int;
  v_total_ttc numeric(10,2);
  v_total_ht numeric(10,2);
  v_tva_10 numeric(10,2);
  v_tva_5_5 numeric(10,2);
  v_total_cash numeric(10,2);
  v_total_card numeric(10,2);
  v_period_start timestamptz;
  v_period_end timestamptz := now();
  v_raw_sig text;
  v_z_sig text;
  v_new_z_id uuid;
  v_res jsonb;
BEGIN
  SELECT COALESCE(is_test_mode, false) INTO v_is_test_mode
  FROM public.restaurant_stores
  WHERE id = p_store_id;

  IF v_is_test_mode THEN
    -- Simulated Z-report preview from test orders only; zero impact on real fiscal ledger
    SELECT
      COUNT(*),
      COALESCE(SUM(total_price), 0.00),
      COALESCE(SUM(total_ht), 0.00),
      COALESCE(SUM(tva_10), 0.00),
      COALESCE(SUM(tva_5_5), 0.00),
      COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_price ELSE 0 END), 0.00),
      COALESCE(SUM(CASE WHEN payment_method = 'card' THEN total_price ELSE 0 END), 0.00),
      COALESCE(MIN(created_at), now() - interval '24 hours')
    INTO
      v_order_count,
      v_total_ttc,
      v_total_ht,
      v_tva_10,
      v_tva_5_5,
      v_total_cash,
      v_total_card,
      v_period_start
    FROM public.restaurant_orders
    WHERE store_id = p_store_id
      AND is_test = true
      AND (status = 'completed' OR payment_status = 'paid');

    RETURN json_build_object(
      'is_test', true,
      'z_number', 'TEST',
      'period_start', v_period_start,
      'period_end', v_period_end,
      'order_count', v_order_count,
      'total_ttc', v_total_ttc,
      'total_ht', v_total_ht,
      'total_tva_10', v_tva_10,
      'total_tva_5_5', v_tva_5_5,
      'total_cash', v_total_cash,
      'total_card', v_total_card,
      'grand_total_perpetuel', 0.00,
      'signature_hash', 'MODE_TEST_NON_FISCAL',
      'closed_by_staff_name', p_staff_name
    )::jsonb;
  END IF;

  -- Live fiscal Z-report closing (real orders only)
  SELECT 
    COALESCE(MAX(z_number), 0) + 1,
    COALESCE((SELECT signature_hash FROM public.restaurant_pos_z_reports WHERE store_id = p_store_id AND is_test = false ORDER BY z_number DESC LIMIT 1), 'GENESIS_Z_' || p_store_id),
    COALESCE((SELECT grand_total_perpetuel FROM public.restaurant_pos_z_reports WHERE store_id = p_store_id AND is_test = false ORDER BY z_number DESC LIMIT 1), 0.00),
    COALESCE((SELECT period_end FROM public.restaurant_pos_z_reports WHERE store_id = p_store_id AND is_test = false ORDER BY z_number DESC LIMIT 1), now() - interval '24 hours')
  INTO v_next_z_num, v_prev_z_hash, v_prev_grand_total, v_period_start
  FROM public.restaurant_pos_z_reports
  WHERE store_id = p_store_id AND is_test = false;

  SELECT 
    COUNT(*),
    COALESCE(SUM(total_price), 0.00),
    COALESCE(SUM(total_ht), 0.00),
    COALESCE(SUM(tva_10), 0.00),
    COALESCE(SUM(tva_5_5), 0.00),
    COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_price ELSE 0 END), 0.00),
    COALESCE(SUM(CASE WHEN payment_method = 'card' THEN total_price ELSE 0 END), 0.00)
  INTO 
    v_order_count,
    v_total_ttc,
    v_total_ht,
    v_tva_10,
    v_tva_5_5,
    v_total_cash,
    v_total_card
  FROM public.restaurant_orders
  WHERE store_id = p_store_id 
    AND is_test = false
    AND (status = 'completed' OR payment_status = 'paid')
    AND is_closed_in_z = false;

  v_cur_grand_total := v_prev_grand_total + v_total_ttc;

  v_raw_sig := v_prev_z_hash || '|' || 
               p_store_id || '|' || 
               v_next_z_num || '|' || 
               v_total_ttc || '|' || 
               v_cur_grand_total || '|' || 
               v_order_count || '|' || 
               TO_CHAR(v_period_end, 'YYYY-MM-DD"T"HH24:MI:SS.USOF');

  v_z_sig := encode(extensions.digest(v_raw_sig, 'sha256'), 'hex');

  INSERT INTO public.restaurant_pos_z_reports (
    id, store_id, z_number, period_start, period_end, order_count,
    total_ttc, total_ht, total_tva_10, total_tva_5_5, total_cash, total_card,
    grand_total_perpetuel, previous_z_hash, signature_hash,
    closed_by_staff_id, closed_by_staff_name, is_test, created_at
  ) VALUES (
    gen_random_uuid(), p_store_id, v_next_z_num, v_period_start, v_period_end, v_order_count,
    v_total_ttc, v_total_ht, v_tva_10, v_tva_5_5, v_total_cash, v_total_card,
    v_cur_grand_total, v_prev_z_hash, v_z_sig,
    p_staff_id, p_staff_name, false, v_period_end
  ) RETURNING id INTO v_new_z_id;

  UPDATE public.restaurant_orders
  SET is_closed_in_z = true
  WHERE store_id = p_store_id 
    AND is_test = false
    AND (status = 'completed' OR payment_status = 'paid')
    AND is_closed_in_z = false;

  SELECT row_to_json(z)::jsonb INTO v_res
  FROM public.restaurant_pos_z_reports z
  WHERE id = v_new_z_id;

  RETURN v_res;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. Update get_fiscal_audit_data() to strictly exclude test orders & test Z-reports
CREATE OR REPLACE FUNCTION public.get_fiscal_audit_data(p_store_id uuid)
RETURNS jsonb AS $$
DECLARE
  v_store jsonb;
  v_z_reports jsonb;
  v_orders jsonb;
BEGIN
  SELECT row_to_json(s)::jsonb INTO v_store 
  FROM public.restaurant_stores s WHERE id = p_store_id;

  SELECT json_agg(row_to_json(z))::jsonb INTO v_z_reports 
  FROM (
    SELECT * FROM public.restaurant_pos_z_reports 
    WHERE store_id = p_store_id AND is_test = false
    ORDER BY z_number ASC
  ) z;

  SELECT json_agg(row_to_json(o))::jsonb INTO v_orders 
  FROM (
    SELECT id, order_number, created_at, status, payment_method, payment_status,
           total_price, total_ht, tva_10, tva_5_5, staff_name, signature_hash, previous_signature_hash
    FROM public.restaurant_orders 
    WHERE store_id = p_store_id AND is_test = false AND (status = 'completed' OR payment_status = 'paid')
    ORDER BY created_at ASC
  ) o;

  RETURN json_build_object(
    'system', 'Allonssy POS v1.0',
    'legal_reference', 'Article 286, I-3 bis du Code General des Impots (CGI)',
    'export_date', now(),
    'store', v_store,
    'z_reports', COALESCE(v_z_reports, '[]'::jsonb),
    'orders_ledger', COALESCE(v_orders, '[]'::jsonb)
  )::jsonb;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 7. Update sync_restaurant_item_to_allonssy_post() so test-mode stores do NOT publish items to live Allonssy social feed
CREATE OR REPLACE FUNCTION public.sync_restaurant_item_to_allonssy_post()
RETURNS TRIGGER AS $$
DECLARE
  v_profile_id uuid;
  v_city text;
  v_lat double precision;
  v_lng double precision;
  v_is_unclaimed boolean;
  v_is_test_mode boolean;
  v_cat_name text;
  v_market_cat text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.posts 
    WHERE external_source = 'restaurant_pos' AND external_id = OLD.id::text;
    RETURN OLD;
  END IF;

  SELECT 
    s.profile_id,
    COALESCE(p.city, s.city, 'Évry-Courcouronnes'),
    COALESCE(p.latitude, 48.6219206),
    COALESCE(p.longitude, 2.4404045),
    COALESCE(p.is_unclaimed, true),
    COALESCE(s.is_test_mode, true)
  INTO v_profile_id, v_city, v_lat, v_lng, v_is_unclaimed, v_is_test_mode
  FROM public.restaurant_stores s
  LEFT JOIN public.profiles p ON p.id = s.profile_id
  WHERE s.id = NEW.store_id;

  -- While in test mode, never mirror POS items to the live public feed
  IF v_is_test_mode THEN
    DELETE FROM public.posts 
    WHERE external_source = 'restaurant_pos' AND external_id = NEW.id::text;
    RETURN NEW;
  END IF;

  SELECT name INTO v_cat_name 
  FROM public.restaurant_categories 
  WHERE id = NEW.category_id;

  v_market_cat := CASE 
    WHEN v_cat_name ILIKE '%pizza%' THEN 'pizza'
    WHEN v_cat_name ILIKE '%burger%' THEN 'burger'
    WHEN v_cat_name ILIKE '%tex-mex%' OR v_cat_name ILIKE '%poulet%' THEN 'snack_street_food'
    WHEN v_cat_name ILIKE '%boisson%' THEN 'drink'
    WHEN v_cat_name ILIKE '%dessert%' THEN 'dessert'
    ELSE 'other_food'
  END;

  IF v_profile_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.posts WHERE external_source = 'restaurant_pos' AND external_id = NEW.id::text) THEN
      UPDATE public.posts
      SET
        market_title = NEW.name,
        market_price = NEW.price,
        content = COALESCE(NEW.description, NEW.name),
        market_category = v_market_cat,
        item_status = CASE WHEN NEW.is_available THEN 'available' ELSE 'reserved' END,
        location_name = v_city,
        latitude = v_lat,
        longitude = v_lng,
        is_unclaimed = v_is_unclaimed
      WHERE external_source = 'restaurant_pos' AND external_id = NEW.id::text;
    ELSE
      INSERT INTO public.posts (
        id, user_id, post_type, market_category, market_title, market_price,
        content, visibility, location_name, latitude, longitude,
        is_unclaimed, item_status, external_source, external_id, created_at
      ) VALUES (
        gen_random_uuid(), v_profile_id, 'food_ad', v_market_cat, NEW.name, NEW.price,
        COALESCE(NEW.description, NEW.name), 'public', v_city, v_lat, v_lng,
        v_is_unclaimed, CASE WHEN NEW.is_available THEN 'available' ELSE 'reserved' END,
        'restaurant_pos', NEW.id::text, now()
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 8. Helper RPC to safely clear test-mode orders only (blocked if store is live)
CREATE OR REPLACE FUNCTION public.reset_test_mode_orders(p_store_id uuid)
RETURNS int AS $$
DECLARE
  v_is_test_mode boolean := false;
  v_deleted int := 0;
BEGIN
  SELECT COALESCE(is_test_mode, false) INTO v_is_test_mode
  FROM public.restaurant_stores
  WHERE id = p_store_id;

  IF NOT v_is_test_mode THEN
    RAISE EXCEPTION 'Impossible de réinitialiser les commandes : ce magasin est en mode production (live).';
  END IF;

  DELETE FROM public.restaurant_orders
  WHERE store_id = p_store_id AND is_test = true;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN v_deleted;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

NOTIFY pgrst, 'reload schema';
