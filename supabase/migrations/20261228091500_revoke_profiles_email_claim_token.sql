-- Revoke client-role SELECT on sensitive columns email and claim_token.
-- Requires Allonssy 1.3.7+15 (profile_detail_screen.dart uses explicit public columns instead of select('*')).
-- Note: service_role, Edge Functions, and postgres superuser scripts retain full access.
BEGIN;
REVOKE SELECT ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT (id, full_name, account_type, bio, latitude, longitude, radius_km, created_at, city, zipcode, profile_type, org_kind, avatar_url, search_tsv, is_admin, is_restaurant, restaurant_type, business_type, is_disabled, business_name, job_title, last_seen_at, business_profile, feed_filters, app_language, business_subtype, is_unclaimed, is_official_bot, siret, phone, website, external_source, external_place_id, claimed_at, restaurant_store_id, auto_sync_disabled) ON TABLE public.profiles TO anon, authenticated;
COMMIT;
