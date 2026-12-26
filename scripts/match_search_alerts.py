#!/usr/bin/env python3
"""Matches newly published marketplace posts against active public.saved_search_alerts
and inserts deduplicated public.notifications rows (type='search_alert')."""
import subprocess

SQL = """
WITH inserted AS (
  INSERT INTO public.notifications(recipient_id, actor_id, type, post_id, data)
  SELECT DISTINCT
    a.user_id,
    p.user_id,
    'search_alert',
    p.id,
    jsonb_build_object(
      'keyword', a.keyword,
      'title', left(coalesce(p.market_title, p.content, ''), 80),
      'price', p.market_price
    )
  FROM public.saved_search_alerts a
  JOIN public.posts p ON p.created_at > now() - interval '20 minutes'
  JOIN public.profiles rp ON rp.id = a.user_id
  JOIN public.profiles ap ON ap.id = p.user_id
  WHERE a.active = true
    AND p.post_type = 'market'
    AND p.user_id <> a.user_id
    AND (a.city IS NULL OR lower(coalesce(p.location_name, '')) LIKE '%' || lower(a.city) || '%' OR a.city = '')
    AND (
      (a.free_only = true AND coalesce(p.market_price, -1) = 0)
      OR (a.free_only = false AND (a.max_price IS NULL OR coalesce(p.market_price, 0) <= a.max_price))
    )
    AND (
      a.keyword = ''
      OR lower(coalesce(p.market_title, '') || ' ' || coalesce(p.content, '')) LIKE '%' || lower(a.keyword) || '%'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.recipient_id = a.user_id AND n.post_id = p.id AND n.type = 'search_alert'
    )
  RETURNING id
)
SELECT count(*) FROM inserted;
"""

def main():
    out = subprocess.check_output(
        ["docker", "exec", "supabase-db", "psql", "-U", "postgres", "-d", "postgres", "-Atc", SQL],
        text=True,
    ).strip()
    print(f"SEARCH_ALERTS_MATCHED={out}")

if __name__ == "__main__":
    main()
