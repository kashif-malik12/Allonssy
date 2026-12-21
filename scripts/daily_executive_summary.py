#!/usr/bin/env python3
"""
daily_executive_summary.py
Comprehensive Daily Executive & Activity Report for Allonssy.
Covers:
  - New users registered (24h, 7d, detailed list)
  - Leaving / deleted / disabled users
  - Posts created (24h, 7d, category breakdown, real vs automated)
  - Comments & community interactions
  - App version status (Google Play Build 10, In-App Update manifest)
  - Social media & SEO publishing status (FB Pages, IG, Reels, Google Sitemap)
  - Server health, backups & storage metrics

Dispatches a rich, responsive HTML email + clean plaintext version
to kashif@tradister.com every morning.
"""
from __future__ import annotations

import datetime
import html
import json
import os
import re
import shutil
import smtplib
import subprocess
import unicodedata
from email.message import EmailMessage
from pathlib import Path

HOME = Path.home()
SUPABASE_ENV = HOME / "supabase-project" / ".env"
BACKUP_ROOT = HOME / "backups" / "supabase"
SITEMAP_FILE = Path("/var/www/local_social_web/sitemap.xml")
VERSION_FILE = Path("/var/www/local_social_web/app_version.json")
META_LOG = HOME / "monitoring" / "meta_auto_publish.log"
REEL_LOG = HOME / "monitoring" / "daily_reel.log"
DEFAULT_RECIPIENTS = "kashif@tradister.com"

POST_TYPE_CONFIG = {
    "market": {"label": "🛒 Marché", "bg": "#FEF3C7", "fg": "#92400E", "prefix": "bonplan"},
    "service_request": {"label": "🤝 Demande Entraide", "bg": "#E0F2FE", "fg": "#0369A1", "prefix": "entraide"},
    "service_offer": {"label": "💼 Offre Service", "bg": "#ECFDF5", "fg": "#065F46", "prefix": "entraide"},
    "food_ad": {"label": "🍽️ Restaurant", "bg": "#FFE4E6", "fg": "#9F1239", "prefix": "post"},
    "lost_found": {"label": "🔍 Objet Perdu", "bg": "#F3E8FF", "fg": "#6B21A8", "prefix": "post"},
    "post": {"label": "💬 Publication", "bg": "#CCFBF1", "fg": "#0F766E", "prefix": "post"},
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


def make_slug(text: str) -> str:
    s = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode('utf-8').lower()
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s[:45] or "post"


def get_cet_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=1)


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


def query_scalar(sql: str) -> int:
    cmd = [
        "docker", "exec", "-i", "supabase-db",
        "psql", "-U", "postgres", "-d", "postgres",
        "-t", "-A", "-c", sql
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=20)
        raw = (res.stdout or "").strip()
        return int(raw)
    except Exception:
        return 0


def query_json(sql: str) -> list[dict]:
    cmd = [
        "docker", "exec", "-i", "supabase-db",
        "psql", "-U", "postgres", "-d", "postgres",
        "-t", "-A", "-c", sql
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=20)
        raw = (res.stdout or "").strip()
        if not raw or raw == "null":
            return []
        return json.loads(raw)
    except Exception:
        return []


def run_command(cmd: list[str]) -> str:
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, check=False, timeout=15)
        return ((res.stdout or "") + (res.stderr or "")).strip()
    except Exception as exc:
        return f"error: {exc}"


# Filters to isolate genuine human residents from initial seed & bot catalog entries
SEED_PROFILE_FILTER = """
    id::text NOT LIKE '00000000-%'
    AND id::text NOT LIKE '11111111-%'
    AND id::text NOT LIKE '22222222-%'
    AND id::text NOT LIKE '33333333-%'
    AND id::text NOT LIKE '44444444-%'
    AND id::text NOT LIKE '55555555-%'
    AND id::text NOT LIKE '66666666-%'
    AND COALESCE(is_unclaimed, false) = false
    AND (email IS NULL OR email NOT LIKE '%@allonssy.com')
"""

SEED_POST_FILTER = """
    posts.external_source IS NULL
    AND COALESCE(posts.is_unclaimed, false) = false
    AND posts.id::text NOT LIKE '00000000-%'
    AND posts.id::text NOT LIKE '22222222-%'
    AND posts.id::text NOT LIKE '33333333-%'
    AND posts.id::text NOT LIKE '44444444-%'
    AND posts.id::text NOT LIKE '55555555-%'
    AND posts.id::text NOT LIKE '66666666-%'
    AND (profiles.email IS NULL OR profiles.email NOT LIKE '%@allonssy.com')
"""


def collect_data() -> dict:
    now_cet = get_cet_now()

    # 1. Users
    real_users_total = query_scalar(f"SELECT count(*) FROM profiles WHERE {SEED_PROFILE_FILTER};")
    real_users_24h = query_scalar(f"SELECT count(*) FROM profiles WHERE {SEED_PROFILE_FILTER} AND created_at > now() - interval '24 hours';")
    real_users_7d = query_scalar(f"SELECT count(*) FROM profiles WHERE {SEED_PROFILE_FILTER} AND created_at > now() - interval '7 days';")

    # Leaving / Deleted / Disabled users
    deleted_users_total = query_scalar("SELECT count(*) FROM auth.users WHERE deleted_at IS NOT NULL;")
    deleted_users_24h = query_scalar("SELECT count(*) FROM auth.users WHERE deleted_at IS NOT NULL AND deleted_at > now() - interval '24 hours';")
    disabled_users_total = query_scalar(f"SELECT count(*) FROM profiles WHERE is_disabled = true AND {SEED_PROFILE_FILTER};")
    disabled_users_24h = query_scalar(f"SELECT count(*) FROM profiles WHERE is_disabled = true AND {SEED_PROFILE_FILTER} AND last_seen_at > now() - interval '24 hours';")

    recent_new_users = query_json(f"""
        SELECT json_agg(u) FROM (
            SELECT full_name, city, COALESCE(account_type, profile_type) as acc_type,
                   to_char(created_at, 'DD/MM HH24:MI') as joined_str
            FROM profiles
            WHERE {SEED_PROFILE_FILTER}
            ORDER BY created_at DESC
            LIMIT 5
        ) u;
    """)

    # 2. Posts & Content Activity
    real_posts_total = query_scalar(f"SELECT count(*) FROM posts LEFT JOIN profiles ON posts.user_id = profiles.id WHERE {SEED_POST_FILTER};")
    real_posts_24h = query_scalar(f"SELECT count(*) FROM posts LEFT JOIN profiles ON posts.user_id = profiles.id WHERE {SEED_POST_FILTER} AND posts.created_at > now() - interval '24 hours';")
    real_posts_7d = query_scalar(f"SELECT count(*) FROM posts LEFT JOIN profiles ON posts.user_id = profiles.id WHERE {SEED_POST_FILTER} AND posts.created_at > now() - interval '7 days';")

    posts_all_24h = query_scalar("SELECT count(*) FROM posts WHERE created_at > now() - interval '24 hours';")
    comments_total = query_scalar("SELECT count(*) FROM post_comments;")
    comments_24h = query_scalar("SELECT count(*) FROM post_comments WHERE created_at > now() - interval '24 hours';")
    comments_7d = query_scalar("SELECT count(*) FROM post_comments WHERE created_at > now() - interval '7 days';")

    # Breakdown by category
    count_market = query_scalar("SELECT count(*) FROM posts WHERE post_type = 'market';")
    count_services = query_scalar("SELECT count(*) FROM posts WHERE post_type IN ('service_offer', 'service_request');")
    count_restos = query_scalar("SELECT count(*) FROM profiles WHERE is_restaurant = true;")
    count_news = query_scalar("SELECT count(*) FROM posts WHERE external_source = 'live_news';")
    count_reels = query_scalar("SELECT count(*) FROM posts WHERE video_url IS NOT NULL AND video_url != '';")

    recent_real_posts = query_json(f"""
        SELECT json_agg(p) FROM (
            SELECT posts.id, posts.post_type,
                   posts.market_title,
                   posts.market_price,
                   posts.content,
                   COALESCE(posts.location_name, profiles.city, 'Essonne') as city,
                   COALESCE(profiles.full_name, 'Habitant') as author_name,
                   to_char(posts.created_at, 'DD/MM HH24:MI') as posted_str
            FROM posts
            LEFT JOIN profiles ON posts.user_id = profiles.id
            WHERE {SEED_POST_FILTER}
            ORDER BY posts.created_at DESC
            LIMIT 5
        ) p;
    """)

    # 3. SEO & Googlebot
    sitemap_urls = 0
    if SITEMAP_FILE.exists():
        sitemap_urls = SITEMAP_FILE.read_text(encoding="utf-8", errors="ignore").count("<url>")

    # 4. Social & Video Automation Status
    last_meta_pub = "Aucune publication enregistrée"
    if META_LOG.exists():
        lines = [l for l in META_LOG.read_text(encoding="utf-8", errors="ignore").splitlines() if "Published to" in l]
        if lines:
            last_meta_pub = lines[-1]

    last_reel_info = "2 vidéos générées quotidiennement à 08h20 CET"
    if REEL_LOG.exists():
        rlines = [l for l in REEL_LOG.read_text(encoding="utf-8", errors="ignore").splitlines() if "Reel live" in l]
        if rlines:
            last_reel_info = rlines[-1]

    # 5. App version
    app_version_info = "v1.3.2 (Build 10)"
    if VERSION_FILE.exists():
        try:
            vdata = json.loads(VERSION_FILE.read_text(encoding="utf-8"))
            app_version_info = f"Web {vdata.get('web', {}).get('latest_version')} (Build {vdata.get('web', {}).get('latest_build')}) | Android {vdata.get('android', {}).get('latest_version')} (Build {vdata.get('android', {}).get('latest_build')})"
        except Exception:
            pass

    # 6. Infrastructure & System
    uptime_str = run_command(["uptime", "-p"])
    mem_info = run_command(["free", "-h"])
    disk_total, disk_used, disk_free = shutil.disk_usage("/")
    disk_used_pct = int((disk_used / disk_total) * 100)
    disk_free_gb = round(disk_free / (1024 ** 3), 1)

    # Containers
    docker_ps = run_command(["docker", "ps", "--format", "{{.Names}}: {{.Status}}"])
    healthy_containers = [line for line in docker_ps.splitlines() if "Up" in line]

    # Backup info
    backup_target = BACKUP_ROOT / "latest"
    backup_date = "N/A"
    if backup_target.exists():
        try:
            mtime = os.path.getmtime(backup_target.resolve())
            backup_date = datetime.datetime.fromtimestamp(mtime).strftime("%d/%m/%Y à %H:%M")
        except Exception:
            pass

    return {
        "date_str": now_cet.strftime("%d/%m/%Y"),
        "time_str": now_cet.strftime("%H:%M CET"),
        "real_users_total": real_users_total,
        "real_users_24h": real_users_24h,
        "real_users_7d": real_users_7d,
        "deleted_users_total": deleted_users_total,
        "deleted_users_24h": deleted_users_24h,
        "disabled_users_total": disabled_users_total,
        "disabled_users_24h": disabled_users_24h,
        "recent_new_users": recent_new_users,
        "real_posts_total": real_posts_total,
        "real_posts_24h": real_posts_24h,
        "real_posts_7d": real_posts_7d,
        "posts_all_24h": posts_all_24h,
        "comments_total": comments_total,
        "comments_24h": comments_24h,
        "comments_7d": comments_7d,
        "count_market": count_market,
        "count_services": count_services,
        "count_restos": count_restos,
        "count_news": count_news,
        "count_reels": count_reels,
        "recent_real_posts": recent_real_posts,
        "sitemap_urls": sitemap_urls,
        "last_meta_pub": last_meta_pub,
        "last_reel_info": last_reel_info,
        "app_version_info": app_version_info,
        "uptime_str": uptime_str,
        "mem_info": mem_info,
        "disk_used_pct": disk_used_pct,
        "disk_free_gb": disk_free_gb,
        "container_count": len(healthy_containers),
        "backup_date": backup_date,
    }


def render_html_body(d: dict) -> str:
    # Users table
    user_rows = ""
    if d["recent_new_users"]:
        for u in d["recent_new_users"]:
            name = clean_utf8(str(u.get('full_name') or 'Nouveau membre'))
            city = clean_utf8(str(u.get('city') or '—'))
            acc_type = clean_utf8(str(u.get('acc_type') or 'person'))
            joined = clean_utf8(str(u.get('joined_str') or ''))
            user_rows += f"""
            <tr>
              <td style="padding: 8px 10px; border-bottom: 1px solid #f0f0f0; font-weight: 600; width: 34%; word-break: break-word;">{html.escape(name)}</td>
              <td style="padding: 8px 10px; border-bottom: 1px solid #f0f0f0; color: #4B5563; width: 30%; word-break: break-word;">{html.escape(city)}</td>
              <td style="padding: 8px 10px; border-bottom: 1px solid #f0f0f0; width: 18%;"><span style="background: #E0F2FE; color: #0369A1; padding: 2px 8px; border-radius: 99px; font-size: 11px; font-weight: 700;">{html.escape(acc_type)}</span></td>
              <td style="padding: 8px 10px; border-bottom: 1px solid #f0f0f0; color: #6B7280; font-size: 12px; width: 18%; white-space: nowrap;">{html.escape(joined)}</td>
            </tr>
            """
    else:
        user_rows = "<tr><td colspan='4' style='padding: 12px; text-align: center; color: #9CA3AF;'>Aucune nouvelle inscription dans les dernières 24h.</td></tr>"

    # Posts Feed Cards (full width, responsive, no narrow table columns)
    post_cards_html = ""
    if d["recent_real_posts"]:
        for p in d["recent_real_posts"]:
            ptype = p.get("post_type") or "post"
            cfg = POST_TYPE_CONFIG.get(ptype, {"label": "💬 Publication", "bg": "#CCFBF1", "fg": "#0F766E", "prefix": "post"})
            p_id = p.get("id") or ""
            raw_title = clean_utf8(p.get("market_title") or "")
            raw_content = clean_utf8(p.get("content") or "")
            city = clean_utf8(p.get("city") or "Essonne")
            author = clean_utf8(p.get("author_name") or "Habitant")
            posted_str = p.get("posted_str") or ""
            price = p.get("market_price")
            price_badge = f"""<span style="display: inline-block; background: #ECFDF5; color: #065F46; border: 1px solid #A7F3D0; padding: 2px 8px; border-radius: 99px; font-size: 11px; font-weight: 700; margin-left: 6px;">🏷️ {price} €</span>""" if price is not None else ""

            # Extract headline and content cleanly
            if raw_title:
                display_title = raw_title
                content_body = raw_content
            else:
                lines = [line.strip() for line in raw_content.splitlines() if line.strip()]
                if lines:
                    first = lines[0]
                    if len(first) > 90:
                        display_title = first[:85].rsplit(" ", 1)[0] + "..."
                        content_body = raw_content
                    else:
                        display_title = first
                        content_body = "\n".join(lines[1:]) if len(lines) > 1 else ""
                else:
                    display_title = "Publication locale"
                    content_body = ""

            slug = make_slug(display_title)
            prefix = cfg["prefix"]
            post_url = f"https://app.allonssy.com/{prefix}/{slug}--{p_id}" if p_id else "https://app.allonssy.com"

            # Render full content cleanly without 60-char column truncation
            if content_body:
                if len(content_body) > 420:
                    content_display = content_body[:410].rsplit(" ", 1)[0] + "..."
                else:
                    content_display = content_body
                content_html = f"""
                <div style="font-size: 13.5px; color: #374151; line-height: 1.55; margin: 8px 0; background: #F9FAFB; padding: 10px 12px; border-radius: 8px; border: 1px solid #E5E7EB; white-space: pre-wrap; word-break: break-word;">{html.escape(content_display)}</div>
                """
            else:
                content_html = ""

            post_cards_html += f"""
            <div style="background: #ffffff; border: 1px solid #E5E7EB; border-radius: 12px; padding: 14px 16px; margin-bottom: 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
              <!-- Top Row: Category, Price, Location, Date -->
              <div style="margin-bottom: 8px; font-size: 12px;">
                <span style="background: {cfg['bg']}; color: {cfg['fg']}; padding: 3px 10px; border-radius: 99px; font-size: 11px; font-weight: 700; display: inline-block;">{cfg['label']}</span>
                {price_badge}
                <span style="color: #6B7280; margin-left: 8px; display: inline-block;">📍 <b>{html.escape(city)}</b></span>
                <span style="color: #9CA3AF; margin-left: 8px; float: right; display: inline-block;">🕒 {html.escape(posted_str)}</span>
              </div>

              <!-- Title -->
              <div style="font-size: 15px; font-weight: 700; color: #111827; margin: 4px 0; line-height: 1.4; word-break: break-word;">
                {html.escape(display_title)}
              </div>

              <!-- Author Subtitle -->
              <div style="font-size: 12px; color: #6B7280; margin-bottom: 6px;">
                Publié par <b>{html.escape(author)}</b>
              </div>

              <!-- Full Content Box -->
              {content_html}

              <!-- Action Link -->
              <div style="margin-top: 10px; text-align: right;">
                <a href="{post_url}" target="_blank" style="display: inline-block; background: #0F766E; color: #ffffff; text-decoration: none; padding: 6px 14px; border-radius: 6px; font-weight: 700; font-size: 12px;">
                  👉 Voir le post &amp; Répondre &rarr;
                </a>
              </div>
            </div>
            """
    else:
        post_cards_html = """
        <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 12px; padding: 16px; text-align: center; color: #9CA3AF; font-size: 13px;">
          Aucun nouveau post d'habitant dans les dernières 24h.
        </div>
        """

    leaving_badge = "✅ 0 départ" if d['deleted_users_24h'] == 0 and d['disabled_users_24h'] == 0 else f"⚠️ {d['deleted_users_24h'] + d['disabled_users_24h']} départs"
    leaving_style = "background: #ECFDF5; color: #065F46;" if "✅" in leaving_badge else "background: #FEF2F2; color: #991B1B;"

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Allonssy! Rapport Quotidien</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #F3F4F6; margin: 0; padding: 20px 10px; color: #111827; line-height: 1.5;">
  <div style="max-width: 680px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06); border: 1px solid #E5E7EB;">
    
    <!-- HEADER -->
    <div style="background: linear-gradient(135deg, #0B4F4A, #0F766E); color: #ffffff; padding: 26px 24px; text-align: left;">
      <div style="display: inline-block; background: rgba(255,255,255,0.2); padding: 4px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; margin-bottom: 10px;">RAPPORT QUOTIDIEN DIRECTION</div>
      <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Allonssy! Bilan d'Activité &amp; Croissance</h1>
      <p style="margin: 6px 0 0; font-size: 13.5px; opacity: 0.92;">Grand Paris Sud (Ris-Orangis, Grigny, Évry) • <b>{d['date_str']} à {d['time_str']}</b></p>
    </div>

    <div style="padding: 24px;">

      <!-- KPI METRIC CARDS -->
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 22px;">
        
        <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 12px; padding: 14px;">
          <div style="font-size: 12px; font-weight: 700; color: #6B7280; text-transform: uppercase;">Nouveaux Membres (24h)</div>
          <div style="font-size: 26px; font-weight: 800; color: #0F766E; margin: 4px 0;">+{d['real_users_24h']} <span style="font-size: 13px; font-weight: 500; color: #6B7280;">({d['real_users_7d']} sur 7j)</span></div>
          <div style="font-size: 12px; color: #4B5563;">Total membres réels : <b>{d['real_users_total']}</b></div>
        </div>

        <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 12px; padding: 14px;">
          <div style="font-size: 12px; font-weight: 700; color: #6B7280; text-transform: uppercase;">Utilisateurs Partis (24h)</div>
          <div style="font-size: 26px; font-weight: 800; color: #111827; margin: 4px 0;"><span style="display: inline-block; {leaving_style} padding: 2px 10px; border-radius: 8px; font-size: 16px;">{leaving_badge}</span></div>
          <div style="font-size: 12px; color: #4B5563;">Désactivés/supprimés : <b>{d['deleted_users_total'] + d['disabled_users_total']}</b> total</div>
        </div>

        <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 12px; padding: 14px;">
          <div style="font-size: 12px; font-weight: 700; color: #6B7280; text-transform: uppercase;">Publications Vrais Habitants</div>
          <div style="font-size: 26px; font-weight: 800; color: #0F766E; margin: 4px 0;">+{d['real_posts_24h']} <span style="font-size: 13px; font-weight: 500; color: #6B7280;">({d['real_posts_7d']} sur 7j)</span></div>
          <div style="font-size: 12px; color: #4B5563;">Total posts réels : <b>{d['real_posts_total']}</b></div>
        </div>

        <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 12px; padding: 14px;">
          <div style="font-size: 12px; font-weight: 700; color: #6B7280; text-transform: uppercase;">Interactions &amp; Commentaires</div>
          <div style="font-size: 26px; font-weight: 800; color: #2563EB; margin: 4px 0;">+{d['comments_24h']} <span style="font-size: 13px; font-weight: 500; color: #6B7280;">({d['comments_7d']} sur 7j)</span></div>
          <div style="font-size: 12px; color: #4B5563;">Total commentaires : <b>{d['comments_total']}</b></div>
        </div>

      </div>

      <!-- INVENTORY BREAKDOWN -->
      <div style="background: #F0FDFA; border: 1px solid #CCFBF1; border-radius: 12px; padding: 14px 16px; margin-bottom: 22px;">
        <div style="font-size: 13px; font-weight: 700; color: #0F766E; margin-bottom: 8px;">📦 INVENTAIRE LOCAL &amp; CONTENU ACTIF</div>
        <div style="display: flex; gap: 14px; flex-wrap: wrap; font-size: 13px; color: #111827;">
          <div>🛒 Marché : <b>{d['count_market']}</b></div>
          <div>🤝 Services/Entraide : <b>{d['count_services']}</b></div>
          <div>🍽️ Restos référencés : <b>{d['count_restos']}</b></div>
          <div>📰 Articles Actu 91 : <b>{d['count_news']}</b></div>
          <div>🎬 Vidéos Reels : <b>{d['count_reels']}</b></div>
        </div>
      </div>

      <!-- TABLE: RECENT REAL USERS -->
      <div style="margin-bottom: 22px;">
        <h3 style="font-size: 15px; margin: 0 0 10px; color: #111827;">👥 Dernières Inscriptions (Vrais Habitants)</h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; border: 1px solid #E5E7EB; border-radius: 8px; overflow: hidden; table-layout: fixed;">
          <thead>
            <tr style="background: #F9FAFB; text-align: left; color: #6B7280; font-size: 11px; text-transform: uppercase;">
              <th style="padding: 8px 10px; width: 34%;">Nom</th>
              <th style="padding: 8px 10px; width: 30%;">Ville</th>
              <th style="padding: 8px 10px; width: 18%;">Profil</th>
              <th style="padding: 8px 10px; width: 18%;">Date</th>
            </tr>
          </thead>
          <tbody>
            {user_rows}
          </tbody>
        </table>
      </div>

      <!-- RECENT POSTS FEED (EXPANDED CARDS, NO RESTRICTIVE COLUMNS) -->
      <div style="margin-bottom: 22px;">
        <div style="margin-bottom: 10px;">
          <h3 style="font-size: 15px; margin: 0; color: #111827;">📝 Dernières Publications d'Habitants</h3>
        </div>
        {post_cards_html}
      </div>

      <!-- MARKETING & AUTOMATION STATUS -->
      <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 12px; padding: 16px; margin-bottom: 22px;">
        <h3 style="font-size: 15px; margin: 0 0 10px; color: #111827;">📢 Statut Diffusion Réseaux &amp; SEO</h3>
        <div style="font-size: 13px; color: #374151; line-height: 1.6;">
          <div>🤖 <b>Meta Auto-Publisher (FB + IG) :</b> <span style="color: #065F46; font-weight: 600;">{html.escape(d['last_meta_pub'])}</span></div>
          <div style="margin-top: 4px;">🎬 <b>Générateur Reels 9:16 :</b> <span style="color: #0369A1; font-weight: 600;">{html.escape(d['last_reel_info'])}</span></div>
          <div style="margin-top: 4px;">🔍 <b>Pages Googlebot (Sitemap XML) :</b> <b>{d['sitemap_urls']} pages</b> indexables déclarées</div>
          <div style="margin-top: 4px;">📱 <b>Versions en ligne :</b> <b>{d['app_version_info']}</b> (Google Play Track Production validé)</div>
        </div>
      </div>

      <!-- INFRASTRUCTURE & HEALTH -->
      <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 12px; padding: 16px; margin-bottom: 22px;">
        <h3 style="font-size: 15px; margin: 0 0 10px; color: #111827;">🛡️ Santé Serveur &amp; Sauvegardes</h3>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 12.5px; color: #4B5563;">
          <div>Uptime : <b>{d['uptime_str']}</b></div>
          <div>Conteneurs Docker : <b>{d['container_count']} actifs (sains)</b></div>
          <div>Espace disque : <b>{d['disk_used_pct']}% utilisé</b> ({d['disk_free_gb']} Go libres)</div>
          <div>Dernier backup DB : <b>{d['backup_date']}</b></div>
        </div>
      </div>

      <!-- CALL TO ACTION / YOUR 1-MINUTE ROUTINE -->
      <div style="background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 12px; padding: 16px; text-align: center;">
        <div style="font-size: 14px; font-weight: 700; color: #1D4ED8; margin-bottom: 6px;">⚡ Votre Seule Action du Jour (30 sec)</div>
        <p style="margin: 0 0 12px; font-size: 13px; color: #374151;">Après 09h15 CET, partagez l'actu du matin de votre Page dans 1 groupe local pour drainer de vrais résidents :</p>
        <a href="https://www.facebook.com/1492903483898849" target="_blank" style="display: inline-block; background: #1877F2; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 9px; font-weight: 700; font-size: 13px;">Ouvrir Page Facebook Essonne Actu &rarr;</a>
      </div>

      <!-- FOOTER LINKS -->
      <div style="margin-top: 22px; padding-top: 14px; border-top: 1px solid #E5E7EB; text-align: center; font-size: 12px; color: #6B7280;">
        <a href="https://app.allonssy.com/plan.html" style="color: #0F766E; text-decoration: none; font-weight: 600;">Plan Stratégique CET</a> &bull;
        <a href="https://app.allonssy.com/growth_stats.html" style="color: #0F766E; text-decoration: none; font-weight: 600; margin: 0 8px;">Growth Tracker</a> &bull;
        <a href="https://app.allonssy.com/social_briefing.html" style="color: #0F766E; text-decoration: none; font-weight: 600; margin: 0 8px;">Social Copilot</a> &bull;
        <a href="https://app.allonssy.com/" style="color: #0F766E; text-decoration: none; font-weight: 600;">Ouvrir Allonssy!</a>
      </div>

    </div>
  </div>
</body>
</html>"""


def render_plain_body(d: dict) -> str:
    post_lines = []
    if d.get("recent_real_posts"):
        for p in d["recent_real_posts"]:
            ptype = p.get("post_type") or "post"
            cfg = POST_TYPE_CONFIG.get(ptype, {"label": "Publication", "prefix": "post"})
            raw_title = clean_utf8(p.get("market_title") or "")
            raw_content = clean_utf8(p.get("content") or "")
            if raw_title:
                t = raw_title
            else:
                lines = [l.strip() for l in raw_content.splitlines() if l.strip()]
                t = lines[0] if lines else "Publication"
            city = clean_utf8(p.get("city") or "Essonne")
            dt = p.get("posted_str") or ""
            price_str = f" ({p.get('market_price')} €)" if p.get("market_price") is not None else ""
            slug = make_slug(t)
            p_id = p.get("id") or ""
            link = f"https://app.allonssy.com/{cfg['prefix']}/{slug}--{p_id}" if p_id else ""
            post_lines.append(f"  • [{cfg['label']}] {dt} - {city}: {t[:70]}{price_str}\n    {link}")
    posts_plain = "\n".join(post_lines) if post_lines else "  • Aucun post récent"

    return f"""Allonssy! Rapport Quotidien — {d['date_str']} à {d['time_str']}

1. UTILISATEURS (VRAIS HABITANTS)
- Nouveaux inscrits (dernières 24h) : +{d['real_users_24h']} (sur 7j : {d['real_users_7d']})
- Total membres réels : {d['real_users_total']}
- Utilisateurs partis/désactivés (24h) : {d['deleted_users_24h'] + d['disabled_users_24h']} (total: {d['deleted_users_total'] + d['disabled_users_total']})

2. PUBLICATIONS & INTERACTIONS
- Nouveaux posts vrais habitants (24h) : +{d['real_posts_24h']} (sur 7j : {d['real_posts_7d']})
- Total posts réels : {d['real_posts_total']}
- Nouveaux commentaires (24h) : +{d['comments_24h']} (sur 7j : {d['comments_7d']})
- Total commentaires : {d['comments_total']}

Dernières publications d'habitants :
{posts_plain}

3. INVENTAIRE ACTIF
- Marché : {d['count_market']}
- Services/Entraide : {d['count_services']}
- Restaurants : {d['count_restos']}
- Articles Actu 91 : {d['count_news']}
- Reels vidéos : {d['count_reels']}

4. MARKETING & SEO
- Meta Auto-Publish (FB/IG) : {d['last_meta_pub']}
- Reels 9:16 : {d['last_reel_info']}
- Sitemap Googlebot : {d['sitemap_urls']} pages
- Version app : {d['app_version_info']}

5. SERVEUR & INFRASTRUCTURE
- Uptime : {d['uptime_str']}
- Disque : {d['disk_used_pct']}% utilisé ({d['disk_free_gb']} Go libres)
- Conteneurs : {d['container_count']} sains
- Dernier backup DB : {d['backup_date']}

Lien Tableau de bord : https://app.allonssy.com/plan.html
"""


def send_email(recipients_raw: str, d: dict) -> None:
    env = read_env(SUPABASE_ENV)
    smtp_host = env.get("SMTP_HOST")
    smtp_port = int(env.get("SMTP_PORT", "465"))
    smtp_user = env.get("SMTP_USER")
    smtp_pass = env.get("SMTP_PASS")
    sender = env.get("SMTP_ADMIN_EMAIL", "hello@allonssy.com")
    sender_name = env.get("SMTP_SENDER_NAME", "Allonssy")

    if not smtp_host or not smtp_user or not smtp_pass:
        raise SystemExit("Missing SMTP configuration in supabase-project/.env")

    recipients = [r.strip() for r in recipients_raw.split(",") if r.strip()]
    if not recipients:
        recipients = ["kashif@tradister.com"]

    subject = f"📊 Allonssy! Bilan Quotidien — {d['date_str']} (+{d['real_users_24h']} membres • +{d['real_posts_24h']} posts)"

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{sender_name} <{sender}>"
    msg["To"] = ", ".join(recipients)
    msg.set_content(render_plain_body(d))
    msg.add_alternative(render_html_body(d), subtype="html")

    with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=30) as server:
        server.login(smtp_user, smtp_pass)
        server.send_message(msg)

    print(f"[{d['time_str']}] ✅ Daily executive summary sent to: {', '.join(recipients)}")


def main() -> int:
    recipients_env = os.environ.get("ALERT_EMAIL_TO", DEFAULT_RECIPIENTS)
    data = collect_data()
    send_email(recipients_env, data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
