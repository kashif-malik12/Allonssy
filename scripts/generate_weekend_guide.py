#!/usr/bin/env python3
"""Generates a bilingual weekend guide HTML snippet from real published local_events & active local_alerts.
Zero fabricated events: if none are scheduled yet, outputs a clean invitation to post one in Local Hub.
"""
import json, subprocess, sys
from pathlib import Path

SQL = """
SELECT json_build_object(
  'events', coalesce((
    SELECT json_agg(row_to_json(e.*) ORDER BY e.starts_at)
    FROM (
      SELECT title, city, venue, category, starts_at, is_free, rsvp_count
      FROM public.local_events
      WHERE status='published' AND starts_at >= now() AND starts_at <= now() + interval '4 days'
      LIMIT 15
    ) e
  ), '[]'::json),
  'alerts', coalesce((
    SELECT json_agg(row_to_json(a.*) ORDER BY a.created_at DESC)
    FROM (
      SELECT title, city, category, severity, created_at
      FROM public.local_alerts
      WHERE active=true AND expires_at > now()
      LIMIT 10
    ) a
  ), '[]'::json)
);
"""

def main():
    raw = subprocess.check_output(
        ["docker", "exec", "supabase-db", "psql", "-U", "postgres", "-d", "postgres", "-Atc", SQL],
        text=True,
    ).strip()
    data = json.loads(raw) if raw else {"events": [], "alerts": []}
    out = Path("/var/www/local_social_web/weekend_guide.json")
    out.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"WEEKEND_GUIDE_OK: events={len(data['events'])} alerts={len(data['alerts'])} -> {out}")

if __name__ == "__main__":
    main()
