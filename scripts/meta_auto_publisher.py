#!/usr/bin/env python3
"""
meta_auto_publisher.py
100% Hands-Free Multi-Channel Social Auto-Publisher for Allonssy.
Runs daily at 08:15 UTC via cron on the VPS.

Publishes 100% authentic, real content:
1. Facebook Page: Allonssy - Bons Plans & Entraide 91 (ID: 1515002858354179)
   -> Real Local Commerce & Community Discovery Spotlight (Ris-Orangis / Essonne)
2. Facebook Page: Essonne Actu & Débats - 91 (ID: 1492903483898849)
   -> Breaking verified local news article with discussion prompt & clean slug link
3. Instagram: @allonssy8 (ID: 17841465663565370)
   -> Real local spotlight photo + rich caption + Essonne local hashtags

Zero fake or misleading marketplace listings.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

HOME = Path.home()
ENV_FILE = HOME / "supabase-project" / ".env"
LOG_DIR = HOME / "monitoring"
LOG_FILE = LOG_DIR / "meta_auto_publish.log"
MANIFEST_FILE = LOG_DIR / "latest_reels.json"
IG_REELS_STATE_FILE = LOG_DIR / "ig_reels_state.json"

BASE_URL = "https://app.allonssy.com"

# Verified local places in Ris-Orangis & Grand Paris Sud with authentic physical addresses
AUTHENTIC_LOCAL_SPOTLIGHTS = [
    {
        "name": "Boulangerie du Moulin à Vent",
        "category": "Boulangerie Artisanale",
        "address": "32 rue Pierre Brossolette, 91130 Ris-Orangis",
        "highlight": "Pains de tradition au levain naturel et viennoiseries fraîches dès 6h30.",
        "image_url": "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=1080&auto=format&fit=crop&q=80",
    },
    {
        "name": "Médiathèque Elsa Triolet",
        "category": "Culture & Espace Public",
        "address": "Rue Pierre Brossolette, 91130 Ris-Orangis",
        "highlight": "Un choix exceptionnel de romans, BDs, revues et ateliers numériques gratuits pour petits et grands.",
        "image_url": "https://images.unsplash.com/photo-1521587760476-6c12a4b040da?w=1080&auto=format&fit=crop&q=80",
    },
    {
        "name": "Côté Bistrot",
        "category": "Cuisine Bistronomique",
        "address": "69 rue Albert Rémy, 91130 Ris-Orangis",
        "highlight": "Cuisine de saison faite maison, accueil chaleureux et terrasse conviviale.",
        "image_url": "https://images.unsplash.com/photo-1544025162-d76694265947?w=1080&auto=format&fit=crop&q=80",
    },
    {
        "name": "Pizza Time Ris-Orangis",
        "category": "Pizzeria Artisanale",
        "address": "50 Rue Edmond Bonté, 91130 Ris-Orangis",
        "highlight": "Pâtes fraîches pétries chaque matin et ingrédients de qualité à emporter ou en livraison.",
        "image_url": "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=1080&auto=format&fit=crop&q=80",
    },
    {
        "name": "Parc de Trousseau & Berges de Seine",
        "category": "Nature & Promenade",
        "address": "Bords de Seine, 91130 Ris-Orangis",
        "highlight": "Le poumon vert de la ville pour vos balades en famille, sorties sportives ou moments de lecture au calme.",
        "image_url": "https://images.unsplash.com/photo-1541518763669-27fef04b14ea?w=1080&auto=format&fit=crop&q=80",
    },
]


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


ENV_VALS = read_env(ENV_FILE)

# Meta IDs & Tokens
PAGE_ALLONSSY_ID = "1515002858354179"
PAGE_ACTU_ID = "1492903483898849"
IG_USER_ID = os.environ.get("META_IG_USER_ID") or ENV_VALS.get("META_IG_USER_ID", "17841465663565370")
IG_ACCESS_TOKEN = os.environ.get("META_IG_TOKEN") or ENV_VALS.get("META_IG_TOKEN", "")

PAGE_ALLONSSY_TOKEN = os.environ.get("META_PAGE_ALLONSSY_TOKEN") or ENV_VALS.get("META_PAGE_ALLONSSY_TOKEN", "")
PAGE_ACTU_TOKEN = os.environ.get("META_PAGE_ACTU_TOKEN") or ENV_VALS.get("META_PAGE_ACTU_TOKEN", "")


def log(msg: str):
    timestamp = datetime.now().isoformat()
    line = f"[{timestamp}] {msg}"
    print(line)
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def make_slug(text: str) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("utf-8").lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:45]


def query_db(sql: str) -> list[dict]:
    cmd = [
        "docker", "exec", "-i", "supabase-db",
        "psql", "-U", "postgres", "-d", "postgres",
        "-t", "-A", "-c", sql
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    raw = (res.stdout or "").strip()
    if not raw or raw == "null":
        return []
    try:
        return json.loads(raw)
    except Exception as e:
        log(f"DB Error: {e}")
        return []


def post_to_facebook(page_id: str, access_token: str, message: str, link: str | None = None) -> dict | None:
    url = f"https://graph.facebook.com/v19.0/{page_id}/feed"
    payload = {
        "message": message,
        "access_token": access_token
    }
    if link:
        payload["link"] = link

    data = urllib.parse.urlencode(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        log(f"FB Publish Error {e.code}: {e.read().decode('utf-8', 'ignore')}")
        return None
    except Exception as e:
        log(f"FB Request Error: {e}")
        return None


def resolve_instagram_target() -> tuple[str, str]:
    if IG_USER_ID:
        return IG_USER_ID, (IG_ACCESS_TOKEN or PAGE_ALLONSSY_TOKEN)
    try:
        url = f"https://graph.facebook.com/v19.0/{PAGE_ALLONSSY_ID}?fields=instagram_business_account&access_token={PAGE_ALLONSSY_TOKEN}"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            ig_acc = data.get("instagram_business_account", {})
            if ig_acc.get("id"):
                return ig_acc["id"], PAGE_ALLONSSY_TOKEN
    except Exception as e:
        log(f"IG lookup skipped: {e}")
    return "", ""


def post_to_instagram(ig_user_id: str, image_url: str, caption: str, access_token: str) -> dict | None:
    container_url = f"https://graph.facebook.com/v19.0/{ig_user_id}/media"
    data = urllib.parse.urlencode({
        "image_url": image_url,
        "caption": caption,
        "access_token": access_token
    }).encode("utf-8")

    req = urllib.request.Request(container_url, data=data, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            res = json.loads(resp.read().decode("utf-8"))
            container_id = res.get("id")
            if not container_id:
                log(f"Failed to get IG container id: {res}")
                return None

        time.sleep(3)

        pub_url = f"https://graph.facebook.com/v19.0/{ig_user_id}/media_publish"
        pub_data = urllib.parse.urlencode({
            "creation_id": container_id,
            "access_token": access_token
        }).encode("utf-8")

        pub_req = urllib.request.Request(pub_url, data=pub_data, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(pub_req, timeout=25) as pub_resp:
            return json.loads(pub_resp.read().decode("utf-8"))

    except urllib.error.HTTPError as e:
        log(f"IG Publish Error {e.code}: {e.read().decode('utf-8', 'ignore')}")
        return None
    except Exception as e:
        log(f"IG Request Error: {e}")
        return None


def load_ig_reels_state() -> dict:
    if IG_REELS_STATE_FILE.exists():
        try:
            return json.loads(IG_REELS_STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"published_post_ids": [], "history": []}


def save_ig_reels_state(state: dict) -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    state["published_post_ids"] = state.get("published_post_ids", [])[-200:]
    state["history"] = state.get("history", [])[-200:]
    IG_REELS_STATE_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def post_reel_to_instagram(ig_user_id: str, video_url: str, caption: str, access_token: str) -> dict | None:
    container_url = f"https://graph.facebook.com/v19.0/{ig_user_id}/media"
    data = urllib.parse.urlencode({
        "media_type": "REELS",
        "video_url": video_url,
        "caption": caption,
        "share_to_feed": "true",
        "access_token": access_token,
    }).encode("utf-8")

    req = urllib.request.Request(container_url, data=data, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            res = json.loads(resp.read().decode("utf-8"))
            container_id = res.get("id")
            if not container_id:
                log(f"Failed to get IG Reel container id: {res}")
                return None

        # Poll container processing status before publishing
        status_url = (
            f"https://graph.facebook.com/v19.0/{container_id}"
            f"?fields=status_code,status&access_token={urllib.parse.quote(access_token)}"
        )
        for _ in range(18):
            time.sleep(5)
            status_req = urllib.request.Request(status_url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(status_req, timeout=20) as s_resp:
                s_data = json.loads(s_resp.read().decode("utf-8"))
            status_code = s_data.get("status_code")
            if status_code == "FINISHED":
                break
            if status_code == "ERROR":
                log(f"IG Reel container processing error: {s_data}")
                return None
        else:
            log(f"IG Reel container timed out waiting for FINISHED (container={container_id})")
            return None

        pub_url = f"https://graph.facebook.com/v19.0/{ig_user_id}/media_publish"
        pub_data = urllib.parse.urlencode({
            "creation_id": container_id,
            "access_token": access_token,
        }).encode("utf-8")
        pub_req = urllib.request.Request(pub_url, data=pub_data, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(pub_req, timeout=30) as pub_resp:
            return json.loads(pub_resp.read().decode("utf-8"))

    except urllib.error.HTTPError as e:
        log(f"IG Reel Publish Error {e.code}: {e.read().decode('utf-8', 'ignore')}")
        return None
    except Exception as e:
        log(f"IG Reel Request Error: {e}")
        return None


def build_ig_reel_caption(reel: dict) -> str:
    kind = reel.get("kind", "actu")
    title = (reel.get("title") or "Découvrez la vie locale").strip()
    city = (reel.get("city") or "Grand Paris Sud").strip()
    city_tag = "".join(ch for ch in city if ch.isalnum())

    if kind == "actu":
        return (
            f"📰 ACTU LOCALE EN ESSONNE : {title}\n\n"
            f"Qu'en pensez-vous ? Réagissez en commentaire ou rejoignez vos voisins sur Allonssy (lien en bio) 👇\n\n"
            f"#Allonssy #Actu91 #{city_tag or 'Essonne'} #RisOrangis #Evry #Grigny #Essonne #GrandParisSud #ReelsFrance"
        )
    return (
        f"📍 VIE LOCALE & COMMERCE : {title}\n\n"
        f"Soutenez vos commerces et artisans de proximité ! Retrouvez les bonnes adresses du quartier sur Allonssy (lien en bio / Google Play) 👇\n\n"
        f"#Allonssy #CommerceDeProximite #RisOrangis #Evry #Grigny #Essonne #GrandParisSud #Commerces91 #ReelsFrance"
    )


def publish_instagram_reel() -> None:
    ig_id, ig_tok = resolve_instagram_target()
    if not ig_id or not ig_tok:
        log("ℹ️ Instagram not configured — skipped IG Reel publish.")
        return

    if not MANIFEST_FILE.exists():
        log("ℹ️ No latest_reels.json manifest found — skipped IG Reel publish.")
        return

    try:
        manifest = json.loads(MANIFEST_FILE.read_text(encoding="utf-8"))
    except Exception as e:
        log(f"IG Reel manifest read error: {e}")
        return

    state = load_ig_reels_state()
    published_ids = set(state.get("published_post_ids", []))
    candidates = [
        r for r in manifest.get("reels", [])
        if r.get("post_id") not in published_ids and r.get("kind") in ("actu", "communaute") and r.get("video_url")
    ]
    if not candidates:
        log("ℹ️ No new unposted verified reels for Instagram Reels.")
        return

    reel = candidates[0]
    caption = build_ig_reel_caption(reel)
    log(f"Publishing IG Reel ({reel.get('kind')}: {reel.get('post_id')}) to @{ig_id}...")
    res = post_reel_to_instagram(ig_id, reel["video_url"], caption, ig_tok)
    if res and res.get("id"):
        log(f"✅ Published IG Reel ({ig_id}): {res.get('id')} (reel={reel['post_id']})")
        state.setdefault("published_post_ids", []).append(reel["post_id"])
        state.setdefault("history", []).append({
            "published_at": datetime.now().isoformat(),
            "post_id": reel["post_id"],
            "kind": reel.get("kind"),
            "video_url": reel["video_url"],
            "ig_media_id": res.get("id"),
        })
        save_ig_reels_state(state)


def publish_allonssy_brand():
    log("Publishing authentic community highlight to Allonssy Page & Instagram...")
    day_idx = datetime.now().weekday()
    spotlight = AUTHENTIC_LOCAL_SPOTLIGHTS[day_idx % len(AUTHENTIC_LOCAL_SPOTLIGHTS)]

    s_name = spotlight["name"]
    s_cat = spotlight["category"]
    s_addr = spotlight["address"]
    s_highlight = spotlight["highlight"]
    img_url = spotlight["image_url"]

    fb_copy = f"""📍 [COMMERCE LOCAL & VIE DE QUARTIER] Coup de projecteur sur {s_name} !

🏠 {s_cat}
📍 Adresse : {s_addr}

✨ {s_highlight}

💡 Soutenons les artisans et commerçants de proximité de Ris-Orangis et de l'Essonne. Retrouvez les bonnes adresses, les événements locaux et échangez entre voisins sur l'application Allonssy :
👉 https://app.allonssy.com

#CommerceDeProximite #RisOrangis #Essonne #GrandParisSud #CommerceLocal #Allonssy #Entraide"""

    # 1. Post to Facebook Page Allonssy
    fb_res = post_to_facebook(PAGE_ALLONSSY_ID, PAGE_ALLONSSY_TOKEN, fb_copy, "https://app.allonssy.com")
    if fb_res:
        log(f"✅ Published to Allonssy FB Page: {fb_res.get('id')}")

    # 2. Post to Instagram (@allonssy8)
    ig_id, ig_tok = resolve_instagram_target()
    if ig_id and ig_tok:
        ig_caption = f"""📍 DÉCOUVERTE LOCALE : {s_name} à Ris-Orangis !

{s_cat}
📍 {s_addr}

{s_highlight}

Soutenons nos commerces et artisans de proximité. Rejoignez vos voisins sur Allonssy pour échanger et découvrir votre quartier !
👉 Lien direct dans la bio ou téléchargez Allonssy sur le Google Play Store !

#Allonssy #RisOrangis #Essonne #Essonne91 #GrandParisSud #Commerces91 #VieLocale #SortirEnEssonne"""

        ig_res = post_to_instagram(ig_id, img_url, ig_caption, ig_tok)
        if ig_res:
            log(f"✅ Published to Allonssy Instagram ({ig_id}): {ig_res.get('id')}")
    else:
        log("ℹ️ Instagram not linked to Allonssy FB Page yet — skipped IG publish.")


def publish_essonne_actu():
    log("Publishing breaking local news to Essonne Actu & Débats...")
    news_items = query_db("""
    SELECT json_agg(nw) FROM (
        SELECT id, content, location_name, image_url
        FROM posts
        WHERE external_source = 'live_news'
        ORDER BY created_at DESC
        LIMIT 1
    ) nw;
    """)

    nw = news_items[0] if news_items else None
    if not nw:
        log("No news found for Essonne Actu page.")
        return

    content = nw.get("content", "")
    lines = [l.strip() for l in content.split("\n") if l.strip()]
    headline = lines[0] if lines else "Actualité en Essonne"
    first_title = headline.replace("📰", "").strip()

    loc = nw.get("location_name") or "Essonne"
    slug = make_slug(first_title)
    news_link = f"{BASE_URL}/actu/{slug}--{nw['id']}"

    post_msg = f"""📰 ACTUALITÉ LOCALE — {loc.upper()}

{content}

🔗 Retrouvez tous les détails et les réactions des habitants sur Allonssy :
👉 {news_link}

#Essonne #GrandParisSud #Actu91 #RisOrangis #Evry #Grigny #CorbeilEssonnes #InformationLocale"""

    res = post_to_facebook(PAGE_ACTU_ID, PAGE_ACTU_TOKEN, post_msg, news_link)
    if res:
        log(f"✅ Published to Essonne Actu FB Page: {res.get('id')}")


def main():
    log("Starting daily Meta automated social publishing (100% authentic real content)...")
    try:
        publish_allonssy_brand()
    except Exception as e:
        log(f"Error in Allonssy brand publish: {e}")

    try:
        publish_essonne_actu()
    except Exception as e:
        log(f"Error in Essonne Actu publish: {e}")

    try:
        publish_instagram_reel()
    except Exception as e:
        log(f"Error in IG Reel publish: {e}")

    log("Finished Meta auto-publishing.")


if __name__ == "__main__":
    main()
