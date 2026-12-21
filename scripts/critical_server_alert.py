#!/usr/bin/env python3
from __future__ import annotations

import datetime
import os
import shutil
import smtplib
import subprocess
import time
from email.message import EmailMessage
from pathlib import Path


HOME = Path.home()
SUPABASE_ENV = HOME / "supabase-project" / ".env"
STATE_DIR = HOME / "monitoring"
STATE_FILE = STATE_DIR / "critical_alert_state.txt"
LOG_FILE = STATE_DIR / "critical_alert.log"
COOLDOWN_SECONDS = int(os.environ.get("ALERT_COOLDOWN_SECONDS", "1800"))
DISK_THRESHOLD = int(os.environ.get("ALERT_DISK_PERCENT", "90"))
RECIPIENT = os.environ.get("ALERT_EMAIL_TO", "kashif@tradister.com")
FORCE_ALERT = os.environ.get("FORCE_ALERT", "0") == "1"


def get_cet_timestamp() -> str:
    now_cet = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=1)
    return now_cet.strftime("%Y-%m-%d %H:%M:%S CET")


def log_msg(msg: str) -> None:
    print(f"[{get_cet_timestamp()}] {msg}")


def rotate_log_if_needed() -> None:
    try:
        if LOG_FILE.exists() and LOG_FILE.stat().st_size > 2 * 1024 * 1024:
            lines = LOG_FILE.read_text(encoding="utf-8", errors="replace").splitlines()
            if len(lines) > 2000:
                LOG_FILE.write_text("\n".join(lines[-2000:]) + "\n", encoding="utf-8")
    except Exception:
        pass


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


def run(command: list[str]) -> tuple[int, str]:
    try:
        result = subprocess.run(
            command,
            check=False,
            capture_output=True,
            text=True,
            timeout=30,
        )
        output = ((result.stdout or "") + (result.stderr or "")).strip()
        return result.returncode, output
    except Exception as exc:
        return 1, str(exc)


def check_url(url: str, expected: set[int], retries: int = 2) -> str | None:
    last_status = "000"
    for attempt in range(retries + 1):
        code, output = run(
            ["curl", "-k", "-L", "-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "15", url]
        )
        status = output.strip() if output else "000"
        if code == 0 and status.isdigit() and int(status) in expected:
            return None
        last_status = status
        if attempt < retries:
            time.sleep(3)

    # If external check failed, verify if local Caddy / Kong web service is actually running
    if "app.allonssy.com" in url:
        code_local, out_local = run(
            ["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "5", "-H", "Host: app.allonssy.com", "http://127.0.0.1/"]
        )
        if code_local == 0 and out_local.strip() in ("200", "308"):
            log_msg(f"Notice: external check for {url} returned {last_status}, but local Caddy web server is healthy and responding.")
            return None

    if "supabase.allonssy.com" in url:
        code_local, out_local = run(
            ["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "5", "http://127.0.0.1:8000/"]
        )
        if code_local == 0 and out_local.strip() in ("401", "200"):
            log_msg(f"Notice: external check for {url} returned {last_status}, but local Kong gateway is healthy.")
            return None

    return f"url check failed after {retries+1} attempts: {url} -> {last_status}"


def docker_issues() -> list[str]:
    issues: list[str] = []
    code, output = run(["docker", "ps", "--format", "{{.Names}}|{{.Status}}"])
    if code != 0:
        return [f"docker ps failed: {output or code}"]
    for line in output.splitlines():
        if not line.strip():
            continue
        name, _, status = line.partition("|")
        lowered = status.lower()
        if "unhealthy" in lowered or "restarting" in lowered:
            issues.append(f"container unhealthy: {name} -> {status}")
    required = {
        "supabase-db",
        "supabase-auth",
        "supabase-kong",
        "supabase-storage",
        "supabase-rest",
        "supabase-edge-functions",
        "french-tender-automator-db-1",
        "french-tender-automator-backend-1",
        "french-tender-automator-frontend-1",
        "french-tender-automator-worker-1",
        "tradister-plan",
        "tradister-compte",
        "host-caddy",
        "cloudflared",
    }
    present = {line.partition("|")[0] for line in output.splitlines() if line.strip()}
    missing = sorted(required - present)
    for name in missing:
        issues.append(f"required container missing: {name}")
    return issues


def disk_issue() -> str | None:
    total, used, free = shutil.disk_usage("/")
    used_pct = int((used / total) * 100)
    if used_pct >= DISK_THRESHOLD:
        return f"disk usage high: {used_pct}% used on /"
    return None


def collect_issues() -> list[str]:
    issues: list[str] = []
    issues.extend(docker_issues())
    for possible in [
        disk_issue(),
        check_url("https://app.allonssy.com", {200}),
        check_url("https://supabase.allonssy.com", {401}),
        check_url("https://supabase.allonssy.com/storage/v1/status", {200}),
        check_url("https://tradister.com", {200}),
        check_url("https://plan.tradister.com", {200}),
        check_url("https://compte.tradister.com", {200}),
        check_url("https://tenders.tradister.com/api/health", {200}),
    ]:
        if possible:
            issues.append(possible)
    return issues


def should_send(now: int) -> bool:
    if FORCE_ALERT:
        return True
    if not STATE_FILE.exists():
        return True
    try:
        last_sent = int(STATE_FILE.read_text(encoding="utf-8").strip() or "0")
    except ValueError:
        return True
    return (now - last_sent) >= COOLDOWN_SECONDS


def mark_sent(now: int) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(str(now), encoding="utf-8")


def send_email(issues: list[str]) -> None:
    env = read_env(SUPABASE_ENV)
    smtp_host = env.get("SMTP_HOST")
    smtp_port = int(env.get("SMTP_PORT", "465"))
    smtp_user = env.get("SMTP_USER")
    smtp_pass = env.get("SMTP_PASS")
    sender = env.get("SMTP_ADMIN_EMAIL", "hello@allonssy.com")
    sender_name = env.get("SMTP_SENDER_NAME", "Allonssy")
    if not smtp_host or not smtp_user or not smtp_pass:
        raise SystemExit("missing SMTP config")

    body = f"Critical server alert ({get_cet_timestamp()})\n\n" + "\n".join(f"- {item}" for item in issues)
    msg = EmailMessage()
    msg["Subject"] = "Allonssy critical server alert"
    msg["From"] = f"{sender_name} <{sender}>"
    msg["To"] = RECIPIENT
    msg.set_content(body)

    with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=30) as server:
        server.login(smtp_user, smtp_pass)
        server.send_message(msg)


def main() -> int:
    rotate_log_if_needed()
    now = int(time.time())
    issues = collect_issues()
    if FORCE_ALERT:
        issues = issues or ["forced test alert"]
    if not issues:
        log_msg("no critical issues (all services healthy)")
        return 0
    for issue in issues:
        log_msg(f"ALERT TRIGGER: {issue}")
    if not should_send(now):
        log_msg("issues detected but cooldown active")
        return 0
    send_email(issues)
    mark_sent(now)
    log_msg(f"sent critical alert to {RECIPIENT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
