#!/usr/bin/env python3
"""
Dispatches queued tenant email broadcasts from public.restaurant_email_broadcasts via Resend.
Reads RESEND_API_KEY from environment or /home/deploy/.tradister_lead.env (never hardcoded).
Run manually or via cron every 2-5 minutes on home-web.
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


def send_resend(api_key: str, to_email: str, subject: str, html_body: str, text_body: str) -> None:
    payload = json.dumps({
        "from": SENDER,
        "to": [to_email],
        "subject": subject,
        "html": html_body,
        "text": text_body,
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


def sql_str(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


def main() -> int:
    api_key = load_resend_key()
    if not api_key:
        print("RESEND_API_KEY not found in env; skipping.", file=sys.stderr)
        return 0

    jobs = psql_json("""
        SELECT coalesce(json_agg(q), '[]'::json) FROM (
          SELECT b.id, b.store_id, b.subject, b.body_text, b.target_source, b.promo_code,
                 s.name AS store_name, s.slug AS store_slug, s.accent_color
          FROM public.restaurant_email_broadcasts b
          JOIN public.restaurant_stores s ON s.id = b.store_id
          WHERE b.status = 'queued'
          ORDER BY b.created_at ASC
          LIMIT 5
        ) q;
    """)
    if not jobs:
        return 0

    for job in jobs:
        bid = job["id"]
        sid = job["store_id"]
        src = job.get("target_source") or "all"
        where_src = "" if src == "all" else f"AND source = {sql_str(src)}"
        psql_json(f"UPDATE public.restaurant_email_broadcasts SET status='sending' WHERE id={sql_str(bid)}::uuid; SELECT '[]'::json;")

        recipients = psql_json(f"""
            SELECT coalesce(json_agg(q), '[]'::json) FROM (
              SELECT DISTINCT lower(email) AS email, coalesce(name, '') AS name, unsubscribe_token
              FROM public.restaurant_subscribers
              WHERE store_id = {sql_str(sid)}::uuid
                AND consented
                AND email IS NOT NULL
                {where_src}
              LIMIT 500
            ) q;
        """)
        store_url = f"https://{job['store_slug']}.allonssy.com/"
        accent = job.get("accent_color") or "#0f766e"
        sent = 0
        err_msg = None
        for r in recipients:
            unsub_url = f"{store_url}?unsub={r['unsubscribe_token']}"
            promo_block = (
                f"<p style='margin:16px 0;padding:12px 16px;background:#f1f5f9;border-radius:10px;"
                f"font-family:monospace;font-size:15px;font-weight:700;text-align:center'>"
                f"Code promo : {html.escape(job['promo_code'])}</p>"
                if job.get("promo_code") else ""
            )
            html_body = f"""
            <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
              <h2 style="margin:0 0 12px;color:{html.escape(accent)}">{html.escape(job['store_name'])}</h2>
              <div style="font-size:15px;line-height:1.55;color:#1e293b;white-space:pre-line">{html.escape(job['body_text'])}</div>
              {promo_block}
              <p style="margin:22px 0"><a href="{html.escape(store_url)}" style="display:inline-block;background:{html.escape(accent)};color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">Commander / Voir la carte →</a></p>
              <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0">
              <p style="font-size:11px;color:#64748b;margin:0">Envoyé via Allonssy pour {html.escape(job['store_name'])}. <a href="{html.escape(unsub_url)}" style="color:#64748b">Se désinscrire</a></p>
            </div>"""
            text_body = f"{job['store_name']}\n\n{job['body_text']}\n\n{store_url}\n\nUnsubscribe: {unsub_url}"
            try:
                send_resend(api_key, r["email"], job["subject"], html_body, text_body)
                sent += 1
            except Exception as exc:
                err_msg = str(exc)[:300]

        status = "sent" if (sent > 0 or len(recipients) == 0) else "failed"
        err_sql = "NULL" if not err_msg else sql_str(err_msg)
        psql_json(f"""
            UPDATE public.restaurant_email_broadcasts
            SET status={sql_str(status)},
                recipient_count={len(recipients)},
                sent_count={sent},
                error_message={err_sql},
                sent_at=now()
            WHERE id={sql_str(bid)}::uuid;
            SELECT '[]'::json;
        """)
        print(f"Broadcast {bid}: {status} ({sent}/{len(recipients)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
