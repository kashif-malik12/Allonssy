#!/usr/bin/env python3
"""
Real-time new post notification daemon for Allonssy.
Alerts kashif@tradsiter.com via Resend SMTP whenever a new post/need/market item is created.
"""
from __future__ import annotations

import html
import json
import os
import smtplib
import subprocess
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path
import re
import unicodedata

HOME = Path.home()
SUPABASE_ENV = HOME / "supabase-project" / ".env"
STATE_DIR = HOME / "monitoring"
STATE_FILE = STATE_DIR / "last_notified_post_ts.txt"
# Notification recipients (supporting comma-separated list or fallback)
RECIPIENTS = [
    r.strip() for r in os.environ.get(
        "ALERT_EMAIL_TO",
        "kashif@tradister.com,ali.kashifmalik@gmail.com"
    ).split(",") if r.strip()
]
APP_URL = "https://app.allonssy.com"

POST_TYPE_LABELS = {
    "service_request": "Demande de service / Entraide",
    "service_offer": "Offre de service",
    "market": "Article Marketplace (Achat/Vente)",
    "post": "Publication locale",
    "lost_found": "Objet perdu / trouvé",
    "food_ad": "Annonce restaurant / food",
}

def clean_utf8(text: str | None) -> str:
    if not text:
        return ""
    try:
        if "Ã" in text or "Â" in text:
            text = text.encode("latin1").decode("utf-8")
    except Exception:
        pass
    return text.strip()

def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"')
    return values

def get_last_ts() -> str:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    if not STATE_FILE.exists():
        # Initialize to current UTC time so we don't spam for past seeded posts
        now_iso = datetime.now(timezone.utc).isoformat()
        STATE_FILE.write_text(now_iso, encoding="utf-8")
        return now_iso
    return STATE_FILE.read_text(encoding="utf-8").strip()

def set_last_ts(ts: str) -> None:
    STATE_FILE.write_text(ts, encoding="utf-8")

def query_new_posts(since_ts: str) -> list[dict]:
    # Query postgres container
    sql = f"""
    SELECT json_agg(p) FROM (
        SELECT 
            posts.id,
            posts.post_type,
            posts.market_title,
            posts.market_price,
            posts.content,
            posts.location_name,
            posts.created_at,
            profiles.full_name AS author_name,
            profiles.email AS author_email,
            profiles.phone AS author_phone,
            profiles.city AS author_city
        FROM posts
        LEFT JOIN profiles ON posts.user_id = profiles.id
        WHERE posts.created_at > '{since_ts}'::timestamptz
          AND posts.external_source IS NULL
          AND posts.is_unclaimed = false
          AND (profiles.email IS NULL OR profiles.email NOT LIKE '%@allonssy.com')
          AND posts.id::text NOT LIKE '66666666-%'
          AND posts.id::text NOT LIKE '55555555-%'
          AND posts.id::text NOT LIKE '44444444-%'
          AND posts.id::text NOT LIKE '33333333-%'
          AND posts.id::text NOT LIKE '22222222-%'
          AND posts.id::text NOT LIKE '00000000-%'
        ORDER BY posts.created_at ASC
    ) p;
    """
    cmd = [
        "docker", "exec", "-i", "supabase-db",
        "psql", "-U", "postgres", "-d", "postgres",
        "-t", "-A", "-c", sql
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    raw = (res.stdout or "").strip()
    if not raw or raw == "null" or raw == "":
        return []
    try:
        return json.loads(raw)
    except Exception as e:
        print(f"JSON parse error: {e}, raw: {raw[:200]}")
        return []

def send_alert_email(post: dict) -> None:
    env = read_env(SUPABASE_ENV)
    smtp_host = env.get("SMTP_HOST", "smtp.resend.com")
    smtp_port = int(env.get("SMTP_PORT", "465"))
    smtp_user = env.get("SMTP_USER", "resend")
    smtp_pass = env.get("SMTP_PASS")
    sender = env.get("SMTP_ADMIN_EMAIL", "hello@allonssy.com")
    sender_name = env.get("SMTP_SENDER_NAME", "Allonssy Alertes")

    if not smtp_pass:
        print("Missing SMTP password, cannot send email")
        return

    ptype = post.get("post_type") or "post"
    ptype_label = POST_TYPE_LABELS.get(ptype, ptype)
    city = clean_utf8(post.get("location_name") or post.get("author_city") or "Grand Paris Sud")
    
    content = clean_utf8(post.get("content", "")).strip()
    raw_title = clean_utf8(post.get("market_title") or "").strip()
    if raw_title:
        title = raw_title
    else:
        lines = [line.strip() for line in content.splitlines() if line.strip()]
        if lines:
            first = lines[0]
            if len(first) > 95:
                title = first[:90].rsplit(" ", 1)[0] + "..."
            else:
                title = first
        else:
            title = ptype_label

    author_name = clean_utf8(post.get("author_name") or "Utilisateur anonyme")
    author_email = clean_utf8(post.get("author_email") or "Non renseigné")
    author_phone = clean_utf8(post.get("author_phone") or "Non renseigné")
    price = post.get("market_price")
    price_str = f"{price} €" if price is not None else "Non spécifié"
    post_id = post.get("id")
    
    # Generate clean, descriptive French slug URL
    clean_title = unicodedata.normalize('NFKD', title).encode('ascii', 'ignore').decode('utf-8').lower()
    clean_title = re.sub(r'[^a-z0-9]+', '-', clean_title).strip('-')[:45] or "post"

    if ptype == 'market':
        post_url = f"{APP_URL}/bonplan/{clean_title}--{post_id}"
    elif ptype in ('service_request', 'service_offer'):
        post_url = f"{APP_URL}/entraide/{clean_title}--{post_id}"
    else:
        post_url = f"{APP_URL}/post/{clean_title}--{post_id}"

    subject = f"🔔 [Allonssy] Nouveau {ptype_label} à {city} : {title}"

    text_body = f"""Bonjour Kashif,

Un nouveau post vient d'être publié sur Allonssy !

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
TYPE        : {ptype_label}
VILLE       : {city}
TITRE       : {title}
PRIX        : {price_str}
AUTEUR      : {author_name}
EMAIL       : {author_email}
TÉLÉPHONE   : {author_phone}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

DESCRIPTION :
{content}

👉 LIEN DIRECT POUR RÉPONDRE OU INTERAGIR :
{post_url}

--
Allonssy Real-Time Engine
"""

    html_body = f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F5F1E8; padding: 20px; color: #12211D;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.08);">
    <div style="background: #0F766E; padding: 20px 24px; color: #ffffff;">
      <h2 style="margin: 0; font-size: 20px;">🔔 Nouveau contenu sur Allonssy !</h2>
      <p style="margin: 4px 0 0; opacity: 0.9; font-size: 14px;">{ptype_label} • {html.escape(city)}</p>
    </div>
    
    <div style="padding: 24px;">
      <h3 style="margin: 0 0 14px; color: #0F766E; font-size: 18px; line-height: 1.4; word-break: break-word;">{html.escape(title)}</h3>
      
      <div style="background: #F8F9FA; border: 1px solid #E5E7EB; padding: 16px; border-radius: 12px; font-size: 14.5px; line-height: 1.6; margin: 0 0 20px; white-space: pre-wrap; color: #1F2937; word-break: break-word;">{html.escape(content)}</div>
      
      <div style="background: #F0FDFA; border: 1px solid #CCFBF1; border-radius: 12px; padding: 14px 18px; margin-bottom: 24px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13.5px; table-layout: fixed;">
          <tr>
            <td style="padding: 6px 0; width: 125px; color: #0F766E; font-weight: 700;">Prix / Tarif :</td>
            <td style="padding: 6px 0; font-weight: 700; color: #111827; word-break: break-word;">{html.escape(price_str)}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; width: 125px; color: #0F766E; font-weight: 700;">Auteur :</td>
            <td style="padding: 6px 0; font-weight: 600; color: #111827; word-break: break-word;">{html.escape(author_name)}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; width: 125px; color: #0F766E; font-weight: 700;">Email :</td>
            <td style="padding: 6px 0; color: #374151; word-break: break-word;">{html.escape(author_email)}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; width: 125px; color: #0F766E; font-weight: 700;">Téléphone :</td>
            <td style="padding: 6px 0; color: #374151; word-break: break-word;">{html.escape(author_phone)}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; width: 125px; color: #0F766E; font-weight: 700;">Lieu :</td>
            <td style="padding: 6px 0; color: #374151; word-break: break-word;">{html.escape(city)}</td>
          </tr>
        </table>
      </div>

      <div style="text-align: center;">
        <a href="{post_url}" style="display: inline-block; background: #0F766E; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 12px; font-weight: bold; font-size: 15px; box-shadow: 0 2px 6px rgba(15,118,110,0.3);">👉 Voir le post &amp; Répondre</a>
      </div>
    </div>
    
    <div style="background: #EFE9DC; padding: 12px 24px; text-align: center; font-size: 12px; color: #666;">
      Allonssy Real-Time Engine • Ris-Orangis, Grigny & Évry
    </div>
  </div>
</body>
</html>
"""

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{sender_name} <{sender}>"
    msg["To"] = ", ".join(RECIPIENTS)
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=20) as s:
        s.login(smtp_user, smtp_pass)
        s.send_message(msg)

    print(f"Sent alert for post {post_id} to {RECIPIENTS}")

def main():
    since_ts = get_last_ts()
    new_posts = query_new_posts(since_ts)
    if not new_posts:
        return

    latest_ts = since_ts
    for post in new_posts:
        try:
            send_alert_email(post)
        except Exception as e:
            print(f"Error sending alert for {post.get('id')}: {e}")
        p_ts = post.get("created_at")
        if p_ts and p_ts > latest_ts:
            latest_ts = p_ts

    set_last_ts(latest_ts)
    print(f"Processed {len(new_posts)} new posts. Cursor updated to {latest_ts}")

if __name__ == "__main__":
    main()
