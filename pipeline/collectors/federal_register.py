"""Official Federal Register API v1 collector for immigration rules and agency notices."""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from pipeline.collectors.tagger import (
    classify_visa_tags,
    is_tech_immigration_relevant,
    make_signal_id,
)
from pipeline.models import SignalItem

FEDERAL_REGISTER_API = "https://www.federalregister.gov/api/v1/documents.json"

TARGET_AGENCIES = [
    "u-s-citizenship-and-immigration-services",
    "homeland-security-department",
    "employment-and-training-administration",
    "state-department",
    "u-s-immigration-and-customs-enforcement",
]


def _query_federal_register(params: list[tuple[str, str]]) -> list[dict]:
    fields = [
        "document_number",
        "title",
        "type",
        "abstract",
        "html_url",
        "publication_date",
        "agencies",
    ]
    full_params = list(params) + [("fields[]", f) for f in fields]
    url = f"{FEDERAL_REGISTER_API}?{urllib.parse.urlencode(full_params)}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "TechImmigrationDigest/1.0 (https://github.com/ducdoan510/immigration-newsletter)",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        return payload.get("results", []) or []
    except Exception:
        return []


def collect_federal_register(lookback_days: int = 90, max_items: int = 25) -> list[SignalItem]:
    """Query Federal Register API for recent US tech/employment/student immigration actions."""
    since = (datetime.now(timezone.utc) - timedelta(days=max(lookback_days, 90))).strftime(
        "%Y-%m-%d"
    )

    # 1. All recent USCIS notices/rules (highest signal agency)
    uscis_docs = _query_federal_register(
        [
            ("per_page", str(max_items)),
            ("order", "newest"),
            ("conditions[publication_date][gte]", since),
            ("conditions[agencies][]", "u-s-citizenship-and-immigration-services"),
        ]
    )

    # 2. Cross-agency rules (DOL PERM, DOS Visas, DHS/ICE F-1/J-1/OPT)
    cross_params: list[tuple[str, str]] = [
        ("per_page", str(max_items)),
        ("order", "newest"),
        ("conditions[publication_date][gte]", since),
        ("conditions[term]", "visa OR PERM OR H-1B OR nonimmigrant OR Optional Practical Training"),
    ]
    for agency in TARGET_AGENCIES:
        cross_params.append(("conditions[agencies][]", agency))
    cross_docs = _query_federal_register(cross_params)

    seen_doc_nums: set[str] = set()
    raw_docs: list[dict] = []
    for doc in uscis_docs + cross_docs:
        dnum = doc.get("document_number") or doc.get("html_url") or ""
        if dnum and dnum not in seen_doc_nums:
            seen_doc_nums.add(dnum)
            raw_docs.append(doc)

    signals: list[SignalItem] = []
    for doc in raw_docs:
        title = (doc.get("title") or "").strip()
        abstract = (doc.get("abstract") or "").strip()
        html_url = (doc.get("html_url") or "").strip()
        pub_date = (doc.get("publication_date") or "").strip()
        doc_type = (doc.get("type") or "Notice").strip()
        agencies = [a.get("name", "") for a in (doc.get("agencies") or []) if a.get("name")]
        agency_label = agencies[0] if agencies else "U.S. Federal Register"

        if not title or not html_url:
            continue
        if title.lower().startswith("agency information collection activities"):
            continue
        if not is_tech_immigration_relevant(title, abstract):
            continue

        tags = classify_visa_tags(title, abstract)
        if "Policy" not in tags:
            tags.append("Policy")

        signals.append(
            SignalItem(
                id=make_signal_id("federal_register", title, html_url),
                title=title,
                url=html_url,
                source="Federal Register",
                source_type="official",
                published_at=pub_date,
                summary=abstract[:360] + ("..." if len(abstract) > 360 else ""),
                visa_tags=tags,
                agency=agency_label,
                document_type=doc_type,
            )
        )

    return signals
