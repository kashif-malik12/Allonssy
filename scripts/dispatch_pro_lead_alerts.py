#!/usr/bin/env python3
"""Emails professionals via Resend whenever a new quote/booking lead arrives in public.pro_leads."""
import json, os, subprocess, urllib.request
from pathlib import Path

def load_env_key(name):
    if os.environ.get(name):
        return os.environ[name]
    for env_path in (Path("/home/deploy/projects/allonssy/.env"), Path("/home/deploy/supabase-project/.functions.env")):
        if env_path.exists():
            for line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.startswith(f"{name}="):
                    return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""

SQL_FETCH = """
SELECT coalesce(json_agg(row_to_json(t.*)), '[]'::json)
FROM (
  SELECT l.id, l.site_slug, l.kind, l.customer_name, l.customer_phone, l.customer_email,
         l.preferred_slot, l.message, s.content->>'email' AS owner_email, s.content->>'name' AS biz_name
  FROM public.pro_leads l
  JOIN restaurant_ops.pro_sites s ON s.slug = l.site_slug
  WHERE l.notified_at IS NULL
    AND coalesce(s.content->>'email', '') LIKE '%@%'
  ORDER BY l.created_at ASC
  LIMIT 25
) t;
"""

def send_resend(api_key, to_email, subject, text_body):
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps({
            "from": "Allonssy <kashif@tradister-cloud.com>",
            "to": [to_email],
            "subject": subject,
            "text": text_body,
        }).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json", "User-Agent": "AllonssyProLeads/1.0"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return 200 <= resp.status < 300

def main():
    api_key = load_env_key("RESEND_API_KEY")
    raw = subprocess.check_output(
        ["docker", "exec", "supabase-db", "psql", "-U", "postgres", "-d", "postgres", "-Atc", SQL_FETCH],
        text=True,
    ).strip()
    leads = json.loads(raw) if raw else []
    if not leads:
        print("PRO_LEADS_PENDING=0")
        return
    if not api_key:
        print(f"PRO_LEADS_PENDING={len(leads)} (RESEND_API_KEY not set; skipping send)")
        return
    sent = 0
    for l in leads:
        subj = f"[Allonssy] Nouvelle demande ({l['kind']}) — {l['customer_name']}"
        body = (
            f"Bonjour {l.get('biz_name') or l['site_slug']},\n\n"
            f"Nouvelle demande reçue sur {l['site_slug']}.allonssy.com :\n"
            f"• Type : {l['kind']}\n"
            f"• Client : {l['customer_name']}\n"
            f"• Tél : {l.get('customer_phone') or '—'}\n"
            f"• E-mail : {l.get('customer_email') or '—'}\n"
            f"• Créneau : {l.get('preferred_slot') or '—'}\n"
            f"• Message : {l.get('message') or '—'}\n\n"
            f"Gérer vos demandes : https://{l['site_slug']}.allonssy.com/admin\n"
        )
        try:
            if send_resend(api_key, l["owner_email"], subj, body):
                subprocess.check_call(
                    ["docker", "exec", "supabase-db", "psql", "-U", "postgres", "-d", "postgres", "-c",
                     f"UPDATE public.pro_leads SET notified_at = now() WHERE id = '{l['id']}';"]
                )
                sent += 1
        except Exception as exc:
            print(f"WARN lead {l['id']}: {exc}")
    print(f"PRO_LEADS_SENT={sent}/{len(leads)}")

if __name__ == "__main__":
    main()
