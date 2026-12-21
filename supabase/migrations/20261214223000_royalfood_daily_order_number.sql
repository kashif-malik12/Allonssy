BEGIN;
SET LOCAL ROLE postgres;
SET LOCAL lock_timeout='4s';
CREATE SCHEMA IF NOT EXISTS restaurant_internal;
CREATE TABLE restaurant_internal.daily_counters (
 store_id uuid NOT NULL, business_day date NOT NULL, last_number integer NOT NULL,
 PRIMARY KEY (store_id,business_day)
);
REVOKE ALL ON restaurant_internal.daily_counters FROM PUBLIC, anon, authenticated;
ALTER TABLE public.restaurant_orders ADD COLUMN daily_number integer;
CREATE FUNCTION restaurant_internal.assign_daily_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  paris_day date := (statement_timestamp() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF TG_OP='UPDATE' THEN
    NEW.daily_number := OLD.daily_number;
    RETURN NEW;
  END IF;
  NEW.daily_number := NULL;
  IF paris_day >= DATE '2026-12-15' AND EXISTS (
    SELECT 1 FROM public.restaurant_stores WHERE id=NEW.store_id AND slug='royalfood'
  ) THEN
    INSERT INTO restaurant_internal.daily_counters AS c VALUES (NEW.store_id,paris_day,1)
    ON CONFLICT (store_id,business_day) DO UPDATE SET last_number=c.last_number+1
    RETURNING last_number INTO NEW.daily_number;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION restaurant_internal.assign_daily_number() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER assign_restaurant_daily_number BEFORE INSERT OR UPDATE OF daily_number
ON public.restaurant_orders FOR EACH ROW EXECUTE FUNCTION restaurant_internal.assign_daily_number();
RESET ROLE;
DO $migration$
DECLARE
  original text := pg_get_functiondef('public.restaurant_pickup_submit(uuid,text,text,text,jsonb)'::regprocedure);
  patched text;
BEGIN
  patched := replace(original,'''order_number'',order_row.order_number,','''order_number'',order_row.order_number,''daily_number'',order_row.daily_number,');
  IF patched=original THEN RAISE EXCEPTION 'Unexpected pickup function'; END IF;
  EXECUTE patched;
END $migration$;
NOTIFY pgrst, 'reload schema';
COMMIT;
