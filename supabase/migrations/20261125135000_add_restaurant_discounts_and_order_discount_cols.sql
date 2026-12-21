-- Migration: Restaurant POS Discount Types & Order Discount Attribution
-- Date: 2026-11-25

-- 1. Create restaurant_discounts table (percentage or fixed discount types)
CREATE TABLE IF NOT EXISTS public.restaurant_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.restaurant_stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  value numeric(10,2) NOT NULL DEFAULT 0.00,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_restaurant_discounts_store ON public.restaurant_discounts(store_id);

GRANT ALL ON public.restaurant_discounts TO anon, authenticated;

ALTER TABLE public.restaurant_discounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view discounts" ON public.restaurant_discounts;
CREATE POLICY "Public can view discounts" ON public.restaurant_discounts
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public can manage discounts" ON public.restaurant_discounts;
CREATE POLICY "Public can manage discounts" ON public.restaurant_discounts
  FOR ALL USING (true) WITH CHECK (true);

-- 2. Extend restaurant_orders with discount metadata
ALTER TABLE public.restaurant_orders
  ADD COLUMN IF NOT EXISTS subtotal_price numeric(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS discount_name text,
  ADD COLUMN IF NOT EXISTS discount_type text,
  ADD COLUMN IF NOT EXISTS discount_value numeric(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS discount_amount numeric(10,2) NOT NULL DEFAULT 0.00;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
