-- Migration: Fix pgcrypto digest() search_path in POS triggers/functions and add customizable option_groups (steps)
-- Date: 2026-11-25

-- 1. Add option_groups to restaurant_items (customizable steps: sauce, fries, supplements, etc.)
ALTER TABLE public.restaurant_items
  ADD COLUMN IF NOT EXISTS option_groups jsonb DEFAULT '[]'::jsonb;

-- 2. Add selected_options to restaurant_order_items to persist step selections
ALTER TABLE public.restaurant_order_items
  ADD COLUMN IF NOT EXISTS selected_options jsonb DEFAULT '[]'::jsonb;

-- 3. Fix trg_seal_order_on_completion() to resolve extensions.digest() regardless of caller search_path
CREATE OR REPLACE FUNCTION public.trg_seal_order_on_completion()
RETURNS TRIGGER
SET search_path = public, extensions
AS $$
DECLARE
  v_prev_hash text;
  v_raw text;
BEGIN
  -- Only seal when completed/paid and not yet signed
  IF (NEW.status = 'completed' OR NEW.payment_status = 'paid') AND (NEW.signature_hash IS NULL OR NEW.signature_hash = '') THEN
    -- Ensure HT and VAT are populated (default 10% catering VAT if not provided)
    IF NEW.total_ht = 0.00 AND NEW.total_price > 0 THEN
      NEW.total_ht := ROUND(NEW.total_price / 1.10, 2);
      NEW.tva_10 := NEW.total_price - NEW.total_ht;
    END IF;

    -- Fetch previous signature_hash for this store
    SELECT signature_hash INTO v_prev_hash
    FROM public.restaurant_orders
    WHERE store_id = NEW.store_id 
      AND id <> NEW.id 
      AND signature_hash IS NOT NULL
    ORDER BY created_at DESC, id DESC
    LIMIT 1;

    NEW.previous_signature_hash := COALESCE(v_prev_hash, 'GENESIS_STORE_' || NEW.store_id);

    -- Format raw string for SHA-256 seal
    v_raw := NEW.previous_signature_hash || '|' || 
             NEW.store_id || '|' || 
             COALESCE(NEW.order_number::text, '0') || '|' || 
             NEW.total_price || '|' || 
             NEW.total_ht || '|' || 
             COALESCE(NEW.payment_method, 'unknown') || '|' || 
             TO_CHAR(COALESCE(NEW.created_at, now()), 'YYYY-MM-DD"T"HH24:MI:SS.USOF');

    NEW.signature_hash := encode(extensions.digest(v_raw, 'sha256'), 'hex');
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 4. Fix close_daily_z_report() to resolve extensions.digest() regardless of caller search_path
CREATE OR REPLACE FUNCTION public.close_daily_z_report(
  p_store_id uuid,
  p_staff_id uuid DEFAULT NULL,
  p_staff_name text DEFAULT 'Gérant'
)
RETURNS jsonb
SET search_path = public, extensions
AS $$
DECLARE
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
  -- Get previous Z report metadata
  SELECT 
    COALESCE(MAX(z_number), 0) + 1,
    COALESCE((SELECT signature_hash FROM public.restaurant_pos_z_reports WHERE store_id = p_store_id ORDER BY z_number DESC LIMIT 1), 'GENESIS_Z_' || p_store_id),
    COALESCE((SELECT grand_total_perpetuel FROM public.restaurant_pos_z_reports WHERE store_id = p_store_id ORDER BY z_number DESC LIMIT 1), 0.00),
    COALESCE((SELECT period_end FROM public.restaurant_pos_z_reports WHERE store_id = p_store_id ORDER BY z_number DESC LIMIT 1), now() - interval '24 hours')
  INTO v_next_z_num, v_prev_z_hash, v_prev_grand_total, v_period_start
  FROM public.restaurant_pos_z_reports
  WHERE store_id = p_store_id;

  -- Aggregate unclosed paid orders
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
    AND (status = 'completed' OR payment_status = 'paid')
    AND is_closed_in_z = false;

  v_cur_grand_total := v_prev_grand_total + v_total_ttc;

  -- Compute SHA-256 seal for Z report
  v_raw_sig := v_prev_z_hash || '|' || 
               p_store_id || '|' || 
               v_next_z_num || '|' || 
               v_total_ttc || '|' || 
               v_cur_grand_total || '|' || 
               v_order_count || '|' || 
               TO_CHAR(v_period_end, 'YYYY-MM-DD"T"HH24:MI:SS.USOF');

  v_z_sig := encode(extensions.digest(v_raw_sig, 'sha256'), 'hex');

  -- Insert the sealed Z-report
  INSERT INTO public.restaurant_pos_z_reports (
    id,
    store_id,
    z_number,
    period_start,
    period_end,
    order_count,
    total_ttc,
    total_ht,
    total_tva_10,
    total_tva_5_5,
    total_cash,
    total_card,
    grand_total_perpetuel,
    previous_z_hash,
    signature_hash,
    closed_by_staff_id,
    closed_by_staff_name,
    created_at
  ) VALUES (
    gen_random_uuid(),
    p_store_id,
    v_next_z_num,
    v_period_start,
    v_period_end,
    v_order_count,
    v_total_ttc,
    v_total_ht,
    v_tva_10,
    v_tva_5_5,
    v_total_cash,
    v_total_card,
    v_cur_grand_total,
    v_prev_z_hash,
    v_z_sig,
    p_staff_id,
    p_staff_name,
    v_period_end
  ) RETURNING id INTO v_new_z_id;

  -- Mark orders as closed in Z
  UPDATE public.restaurant_orders
  SET is_closed_in_z = true
  WHERE store_id = p_store_id 
    AND (status = 'completed' OR payment_status = 'paid')
    AND is_closed_in_z = false;

  SELECT row_to_json(z)::jsonb INTO v_res
  FROM public.restaurant_pos_z_reports z
  WHERE id = v_new_z_id;

  RETURN v_res;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
