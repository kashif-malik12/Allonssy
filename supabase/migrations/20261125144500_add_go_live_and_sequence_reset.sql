-- Migration: Clean test orders, reset order sequence, and provide Go-Live helper RPC
-- Date: 2026-11-25

-- 1. Update reset_test_mode_orders() to also reset order number sequence to 101 if no live orders exist
CREATE OR REPLACE FUNCTION public.reset_test_mode_orders(p_store_id uuid)
RETURNS int AS $$
DECLARE
  v_is_test_mode boolean := false;
  v_deleted int := 0;
  v_live_orders int := 0;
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

  SELECT COUNT(*) INTO v_live_orders
  FROM public.restaurant_orders
  WHERE is_test = false;

  IF v_live_orders = 0 THEN
    PERFORM setval('public.restaurant_order_num_seq', 101, false);
  END IF;

  RETURN v_deleted;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Go-Live procedure (run ONLY when ready to switch a store from Test Mode to Live Production)
CREATE OR REPLACE FUNCTION public.go_live_restaurant_store(
  p_store_id uuid,
  p_sync_to_allonssy boolean DEFAULT false
)
RETURNS jsonb AS $$
DECLARE
  v_deleted int := 0;
BEGIN
  -- Clear all test orders before activating live fiscal chain
  DELETE FROM public.restaurant_orders
  WHERE store_id = p_store_id AND is_test = true;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  DELETE FROM public.restaurant_pos_z_reports
  WHERE store_id = p_store_id AND is_test = true;

  IF NOT EXISTS (SELECT 1 FROM public.restaurant_orders WHERE is_test = false) THEN
    PERFORM setval('public.restaurant_order_num_seq', 101, false);
  END IF;

  -- Switch store to live mode
  UPDATE public.restaurant_stores
  SET is_test_mode = false,
      accepting_orders = true,
      auto_sync_disabled = NOT p_sync_to_allonssy
  WHERE id = p_store_id;

  IF p_sync_to_allonssy THEN
    PERFORM public.sync_all_restaurant_items_to_posts(p_store_id);
  END IF;

  RETURN json_build_object(
    'store_id', p_store_id,
    'is_test_mode', false,
    'deleted_test_orders', v_deleted,
    'synced_to_allonssy', p_sync_to_allonssy
  )::jsonb;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 3. Immediately wipe old test orders (#118-#121) for Royal Food while keeping it in Test Mode
SELECT public.reset_test_mode_orders('26fedf33-fea4-4d84-aba1-a901812e737b');

NOTIFY pgrst, 'reload schema';
