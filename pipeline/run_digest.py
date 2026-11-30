"""Main CLI entrypoint to run collectors, build the weekly digest, and optionally send email."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pipeline.collectors.dol_flag import collect_dol_flag
from pipeline.collectors.federal_register import collect_federal_register
from pipeline.collectors.news_feeds import collect_hacker_news, collect_law_firm_and_news
from pipeline.collectors.tagger import score_and_dedupe_signals
from pipeline.collectors.visa_bulletin import collect_visa_bulletin
from pipeline.config import DATA_DIR, DIGESTS_DIR, load_config
from pipeline.emailer import render_digest_html, render_digest_markdown, send_digest_email
from pipeline.summarizer import generate_weekly_digest


def current_iso_week_id(now: datetime | None = None) -> str:
    dt = now or datetime.now(timezone.utc)
    iso_year, iso_week, _ = dt.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def _update_digest_index(digests_dir: Path, digest: dict[str, Any]) -> list[dict[str, Any]]:
    index_path = digests_dir / "index.json"
    entries: list[dict[str, Any]] = []
    if index_path.exists():
        try:
            entries = json.loads(index_path.read_text(encoding="utf-8")).get("issues", [])
        except Exception:
            entries = []

    issue_id = digest["issue_id"]
    entry = {
        "issue_id": issue_id,
        "generated_at": digest["generated_at"],
        "headline": digest["headline"],
        "executive_summary": digest["executive_summary"],
        "visa_bulletin_label": digest["visa_bulletin_highlight"]["label"],
        "generation_mode": digest["generation_mode"],
        "total_signals": digest["stats"]["total_signals"],
        "json_path": f"digests/{issue_id}.json",
        "md_path": f"digests/{issue_id}.md",
        "html_path": f"digests/{issue_id}.html",
    }

    entries = [e for e in entries if e.get("issue_id") != issue_id]
    entries.insert(0, entry)
    entries.sort(key=lambda e: e.get("issue_id", ""), reverse=True)

    index_path.write_text(
        json.dumps({"issues": entries}, indent=2) + "\n",
        encoding="utf-8",
    )
    return entries


def run_pipeline(
    send_email: bool = False,
    issue_id: str | None = None,
    skip_live_dos: bool = False,
) -> dict[str, Any]:
    cfg = load_config()
    now = datetime.now(timezone.utc)
    resolved_issue = issue_id or current_iso_week_id(now)

    print(f"[1/6] Loading Visa Bulletin history & checking DOS updates ({resolved_issue})...")
    vb_data = collect_visa_bulletin(attempt_live_update=not skip_live_dos)

    print("[2/6] Fetching live DOL FLAG PERM & Prevailing Wage processing times...")
    dol_data = collect_dol_flag()

    print("[3/6] Querying Federal Register API (DHS, USCIS, DOL, DOS, ICE)...")
    fr_signals = collect_federal_register(lookback_days=cfg.digest.lookback_days)

    print("[4/6] Fetching law firm alerts, curated news RSS, and Hacker News...")
    news_signals = collect_law_firm_and_news(lookback_days=cfg.digest.lookback_days)
    hn_signals = collect_hacker_news(lookback_days=cfg.digest.lookback_days)

    all_raw = fr_signals + news_signals + hn_signals
    signals = score_and_dedupe_signals(all_raw, cfg.profile.tracked_visas, now=now)
    signals = signals[: cfg.digest.max_feed_items]

    print(
        f"      Collected {len(signals)} unique signals "
        f"(Federal Register: {len(fr_signals)}, News/Firms: {len(news_signals)}, HN: {len(hn_signals)})"
    )

    print("[5/6] Generating weekly digest briefing...")
    digest = generate_weekly_digest(cfg, resolved_issue, vb_data, dol_data, signals)
    md_text = render_digest_markdown(digest, dashboard_url=cfg.dashboard_url)
    html_text = render_digest_html(digest, dashboard_url=cfg.dashboard_url)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    DIGESTS_DIR.mkdir(parents=True, exist_ok=True)

    (DIGESTS_DIR / f"{resolved_issue}.json").write_text(
        json.dumps(digest, indent=2) + "\n", encoding="utf-8"
    )
    (DIGESTS_DIR / f"{resolved_issue}.md").write_text(md_text, encoding="utf-8")
    (DIGESTS_DIR / f"{resolved_issue}.html").write_text(html_text, encoding="utf-8")
    issues_index = _update_digest_index(DIGESTS_DIR, digest)

    snapshot = {
        "updated_at": now.isoformat(),
        "latest_issue_id": resolved_issue,
        "default_profile": {
            "name": cfg.profile.name,
            "chargeability": cfg.profile.chargeability,
            "focus_chargeabilities": cfg.profile.focus_chargeabilities,
            "primary_eb_category": cfg.profile.primary_eb_category,
            "priority_date": cfg.profile.priority_date,
            "tracked_visas": cfg.profile.tracked_visas,
        },
        "visa_bulletin": vb_data,
        "dol_flag": dol_data.to_dict(),
        "signals": [s.to_dict() for s in signals],
        "latest_digest": digest,
        "issues_index": issues_index,
    }
    (DATA_DIR / "latest_snapshot.json").write_text(
        json.dumps(snapshot, indent=2) + "\n", encoding="utf-8"
    )

    email_result: dict[str, Any] = {"sent": False, "provider": "skipped"}
    if send_email:
        print(f"[6/6] Sending digest email via provider={cfg.email_provider}...")
        email_result = send_digest_email(cfg, digest, md_text, html_text)
        print(f"      Email delivery result: {email_result}")
    else:
        print("[6/6] Email delivery skipped (pass --send-email to deliver).")

    return {
        "issue_id": resolved_issue,
        "signals_count": len(signals),
        "generation_mode": digest["generation_mode"],
        "dol_live_ok": dol_data.live_fetch_ok,
        "email": email_result,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run the Personal US Tech Immigration Tracker & Weekly Digest pipeline."
    )
    parser.add_argument(
        "--send-email",
        action="store_true",
        help="Deliver the generated digest via EMAIL_PROVIDER (resend or smtp).",
    )
    parser.add_argument(
        "--issue-id",
        default="",
        help="Override ISO week issue identifier (e.g., 2026-W48).",
    )
    parser.add_argument(
        "--skip-live-dos",
        action="store_true",
        help="Skip live HTTP check against travel.state.gov and use local history.",
    )
    args = parser.parse_args()

    result = run_pipeline(
        send_email=args.send_email,
        issue_id=args.issue_id or None,
        skip_live_dos=args.skip_live_dos,
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
