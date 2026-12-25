#!/usr/bin/env python3
"""
Sends a weekly Monday marketing & sales digest to every store owner who enabled marketing_config.digest.
Reads RESEND_API_KEY from environment or /home/deploy/.tradister_lead.env (never hardcoded).
"""
import html
import json
import os
import subprocess
import sys
import urllib.request

SENDER = os.environ.get("BROADCAST_FROM", "Allonssy <kashif@tradister-cloud.com>")


def load_resend_key() -> str:
    key = os.environ.get("RESEND_API_KEY", "").strip()
    if key:
        return key
    for env_path in ("/home/deploy/.tradister_lead.env", "/home/deploy/projects/allonssy/.env"):
        if os.path.exists(env_path):
            with open(env_path, "r", encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if line.startswith("RESEND_API_KEY="):
                        return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def psql_json(sql: str):
    out = subprocess.check_output(
        ["docker", "exec", "-i", "supabase-db", "psql", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"],
        input=sql.encode("utf-8"),
    ).decode("utf-8").strip()
    return json.loads(out) if out else []


def send_resend(api_key: str, to_email: str, subject: str, html_body: str) -> None:
    payload = json.dumps({
        "from": SENDER,
        "to": [to_email],
        "subject": subject,
        "html": html_body,
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=payload,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "AllonssyMailer/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        resp.read()


def main() -> int:
    api_key = load_resend_key()
    if not api_key:
        print("RESEND_API_KEY missing; skipping.", file=sys.stderr)
        return 0

    stores = psql_json("""
        SELECT coalesce(json_agg(q), '[]'::json) FROM (
          SELECT s.id, s.name, s.slug, s.marketing_config->'digest'->>'email' AS digest_email,
                 (SELECT count(*) FROM public.restaurant_orders o WHERE o.store_id=s.id AND o.status<>'cancelled' AND NOT o.is_refund AND o.created_at>=now()-interval '7 days') AS orders_7d,
                 (SELECT coalesce(sum(o.total_price),0) FROM public.restaurant_orders o WHERE o.store_id=s.id AND o.status<>'cancelled' AND NOT o.is_refund AND o.created_at>=now()-interval '7 days') AS revenue_7d,
                 (SELECT count(*) FROM public.restaurant_analytics_events e WHERE e.store_id=s.id AND e.event_type='page_view' AND e.created_at>=now()-interval '7 days') AS visits_7d,
                 (SELECT count(*) FROM public.restaurant_subscribers sub WHERE sub.store_id=s.id AND sub.created_at>=now()-interval '7 days') AS new_subs_7d
          FROM public.restaurant_stores s
          WHERE s.is_active
            AND coalesce((s.marketing_config->'digest'->>'enabled')::boolean, false) = true
            AND nullif(trim(coalesce(s.marketing_config->'digest'->>'email', '')), '') IS NOT NULL
        ) q;
    """)
    for st in stores:
        admin_url = f"https://{st['slug']}.allonssy.com/admin?tab=marketing"
        html_body = f"""
        <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
          <h2 style="margin:0 0 8px">📊 Résumé hebdomadaire · {html.escape(st['name'])}</h2>
          <p style="color:#64748b;margin:0 0 18px">Vos 7 derniers jours sur Allonssy :</p>
          <ul style="font-size:15px;line-height:1.8;color:#0f172a;padding-left:18px">
            <li><strong>Visites site :</strong> {st['visits_7d']}</li>
            <li><strong>Commandes :</strong> {st['orders_7d']}</li>
            <li><strong>Chiffre d'affaires :</strong> {float(st['revenue_7d']):.2f} €</li>
            <li><strong>Nouveaux abonnés VIP :</strong> {st['new_subs_7d']}</li>
          </ul>
          <a href="{html.escape(admin_url)}" style="display:inline-block;margin-top:16px;background:#0f766e;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">Ouvrir mon Marketing Suite →</a>
        </div>"""
        try:
            send_resend(api_key, st["digest_email"], f"Votre semaine sur {st['name']} ({float(st['revenue_7d']):.2f} €)", html_body)
            print(f"Sent digest for {st['slug']} to {st['digest_email']}")
        except Exception as exc:
            print(f"Failed digest for {st['slug']}: {exc}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
