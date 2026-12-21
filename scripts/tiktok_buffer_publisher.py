#!/usr/bin/env python3
"""
tiktok_buffer_publisher.py
Automatically publishes Allonssy's daily vertical 9:16 MP4 reels to TikTok (@allonssy8) via Buffer API.

Posts 100% verified real content:
  - Breaking local Essonne/Grand Paris Sud news discussions
  - Real local commerce & community spotlights

Never posts fake or unverified marketplace bargains.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HOME = Path.home()
ALLONSSY_ENV = HOME / "projects" / "allonssy" / ".env"
SUPABASE_ENV = HOME / "supabase-project" / ".env"
MONITOR_DIR = HOME / "monitoring"
MANIFEST_FILE = MONITOR_DIR / "latest_reels.json"
STATE_FILE = MONITOR_DIR / "tiktok_buffer_state.json"
LOG_FILE = MONITOR_DIR / "tiktok_buffer_publish.log"
GENERATE_SCRIPT = HOME / "bin" / "generate_daily_reel.py"
BUFFER_API_URL = "https://api.buffer.com"


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def load_config() -> tuple[str, str]:
    env_a = read_env(ALLONSSY_ENV)
    env_s = read_env(SUPABASE_ENV)
    token = (
        os.environ.get("BUFFER_ACCESS_TOKEN")
        or env_a.get("BUFFER_ACCESS_TOKEN")
        or env_s.get("BUFFER_ACCESS_TOKEN", "")
    )
    channel_id = (
        os.environ.get("BUFFER_TIKTOK_CHANNEL_ID")
        or env_a.get("BUFFER_TIKTOK_CHANNEL_ID")
        or env_s.get("BUFFER_TIKTOK_CHANNEL_ID", "")
    )
    return token, channel_id


def log(msg: str) -> None:
    line = f"[{datetime.now().isoformat()}] {msg}"
    print(line)
    try:
        MONITOR_DIR.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def load_state() -> dict:
    if STATE_FILE.exists():
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"published_post_ids": [], "history": []}


def save_state(state: dict) -> None:
    MONITOR_DIR.mkdir(parents=True, exist_ok=True)
    state["published_post_ids"] = state.get("published_post_ids", [])[-200:]
    state["history"] = state.get("history", [])[-200:]
    STATE_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def buffer_graphql(token: str, query: str, variables: dict | None = None) -> dict:
    payload = {"query": query}
    if variables is not None:
        payload["variables"] = variables
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        BUFFER_API_URL,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "Allonssy-Buffer-Publisher/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", "ignore")
        raise RuntimeError(f"Buffer HTTP {e.code}: {err_body}") from e

    if data.get("errors"):
        raise RuntimeError(f"Buffer GraphQL errors: {data['errors']}")
    return data.get("data", {})


def build_tiktok_caption(reel: dict) -> str:
    kind = reel.get("kind", "actu")
    title = (reel.get("title") or "Découvrez la vie locale").strip()
    city = (reel.get("city") or "Grand Paris Sud").strip()
    city_tag = "".join(ch for ch in city if ch.isalnum())

    if kind == "actu":
        return (
            f"📰 ACTU LOCALE EN ESSONNE : {title}\n\n"
            f"Qu'en pensez-vous ? Réagissez en commentaire ou rejoignez vos voisins sur Allonssy (lien en bio) 👇\n\n"
            f"#Allonssy #Actu91 #{city_tag or 'Essonne'} #RisOrangis #Evry #Grigny #Essonne #GrandParisSud #PourToi"
        )

    # Real community & local commerce spotlight
    return (
        f"📍 VIE LOCALE & COMMERCE : {title}\n\n"
        f"Soutenez vos commerces et artisans de proximité ! Retrouvez les bonnes adresses du quartier sur Allonssy (lien en bio / Google Play) 👇\n\n"
        f"#Allonssy #CommerceDeProximite #RisOrangis #Evry #Grigny #Essonne #GrandParisSud #Commerces91 #PourToi"
    )


def ensure_reels(published_ids: set[str]) -> list[dict]:
    reels: list[dict] = []
    if MANIFEST_FILE.exists():
        try:
            manifest = json.loads(MANIFEST_FILE.read_text(encoding="utf-8"))
            reels = [r for r in manifest.get("reels", []) if r.get("post_id") not in published_ids and r.get("kind") in ("actu", "communaute")]
        except Exception as e:
            log(f"Manifest read warning: {e}")

    if not reels and GENERATE_SCRIPT.exists():
        log("No unposted verified reels in manifest; running generate_daily_reel.py...")
        res = subprocess.run([sys.executable, str(GENERATE_SCRIPT)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            log(f"generate_daily_reel.py failed ({res.returncode}): {res.stderr[-300:]}")
        elif MANIFEST_FILE.exists():
            manifest = json.loads(MANIFEST_FILE.read_text(encoding="utf-8"))
            reels = [r for r in manifest.get("reels", []) if r.get("post_id") not in published_ids and r.get("kind") in ("actu", "communaute")]

    return reels


def publish_reel_to_buffer(
    token: str,
    channel_id: str,
    reel: dict,
    mode: str,
) -> dict:
    caption = build_tiktok_caption(reel)
    mutation = """
    mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess {
          post {
            id
            status
            text
          }
        }
        ... on InvalidInputError {
          message
        }
        ... on UnexpectedError {
          message
        }
        ... on RestProxyError {
          message
        }
      }
    }
    """
    post_input = {
        "channelId": channel_id,
        "text": caption,
        "schedulingType": "automatic",
        "mode": mode,
        "needsApproval": False,
        "assets": [
            {
                "video": {
                    "url": reel["video_url"],
                    "metadata": {"thumbnailOffset": 1},
                }
            }
        ],
        "metadata": {
            "tiktok": {
                "isAiGenerated": False,
            }
        },
    }
    res = buffer_graphql(token, mutation, {"input": post_input})
    action = res.get("createPost") or {}
    if "message" in action:
        raise RuntimeError(f"Buffer createPost error: {action['message']}")
    post = action.get("post")
    if not post:
        raise RuntimeError(f"Unexpected Buffer response: {res}")
    return post


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish Allonssy daily reels to TikTok via Buffer")
    parser.add_argument("--dry-run", action="store_true", help="Print payload without posting to Buffer")
    parser.add_argument("--limit", type=int, default=2, help="Max reels to publish per run (default: 2)")
    args = parser.parse_args()

    token, channel_id = load_config()
    if not token or not channel_id:
        log("ERROR: Missing BUFFER_ACCESS_TOKEN or BUFFER_TIKTOK_CHANNEL_ID.")
        return 1

    state = load_state()
    published_ids = set(state.get("published_post_ids", []))
    reels = ensure_reels(published_ids)[: args.limit]

    if not reels:
        log("No new unposted verified reels available to publish.")
        return 0

    log(f"Publishing {len(reels)} verified reel(s) to TikTok Buffer channel {channel_id}...")
    failures = 0
    for idx, reel in enumerate(reels):
        mode = "shareNow" if idx == 0 else "addToQueue"
        if args.dry_run:
            log(f"[DRY-RUN] Would post {reel['kind']} ({reel['post_id']}) mode={mode} url={reel['video_url']}")
            continue

        try:
            post = publish_reel_to_buffer(token, channel_id, reel, mode=mode)
            log(f"✅ Published/queued TikTok via Buffer ({mode}): post={post.get('id')} status={post.get('status')} reel={reel['post_id']}")
            published_ids.add(reel["post_id"])
            state.setdefault("published_post_ids", []).append(reel["post_id"])
            state.setdefault("history", []).append({
                "published_at": datetime.now(timezone.utc).isoformat(),
                "post_id": reel["post_id"],
                "kind": reel.get("kind"),
                "video_url": reel["video_url"],
                "buffer_post_id": post.get("id"),
                "buffer_status": post.get("status"),
                "mode": mode,
            })
            save_state(state)
        except Exception as e:
            failures += 1
            log(f"❌ Failed publishing reel {reel.get('post_id')} ({mode}): {e}")

    return 1 if failures and failures == len(reels) else 0


if __name__ == "__main__":
    raise SystemExit(main())
