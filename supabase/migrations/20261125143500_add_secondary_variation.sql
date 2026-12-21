-- Migration: Add secondary_variation to restaurant_items and selected_secondary to restaurant_order_items
-- Date: 2026-11-25

ALTER TABLE public.restaurant_items
  ADD COLUMN IF NOT EXISTS secondary_variation jsonb DEFAULT NULL;

ALTER TABLE public.restaurant_order_items
  ADD COLUMN IF NOT EXISTS selected_secondary text;

NOTIFY pgrst, 'reload schema';
