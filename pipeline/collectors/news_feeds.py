"""Collectors for immigration law firm RSS feeds, Google News RSS, and Hacker News."""

from __future__ import annotations

import email.utils
import html as html_lib
import json
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

from pipeline.collectors.tagger import (
    classify_visa_tags,
    is_tech_immigration_relevant,
    make_signal_id,
)
from pipeline.models import SignalItem

LAW_FIRM_FEEDS = [
    ("Murthy Law Firm", "https://www.murthy.com/feed/", "law_firm"),
    ("BAL Global", "https://www.bal.com/feed/", "law_firm"),
    ("Visa Lawyer Blog", "https://www.visalawyerblog.com/feed/", "law_firm"),
    ("Immigration Impact", "https://immigrationimpact.com/feed/", "news"),
]

GOOGLE_NEWS_QUERIES = [
    (
        "USCIS & Visa Bulletin News",
        '("USCIS" OR "Visa Bulletin" OR "PERM labor certification" OR "EB-2" OR "EB-3" OR "EB-1") when:14d',
        "news",
    ),
    (
        "H-1B & L-1 Work Visa News",
        '("H-1B visa" OR "H-1B lottery" OR "H-4 EAD" OR "L-1 visa" OR "O-1 visa") when:14d',
        "news",
    ),
    (
        "F-1, OPT, Day 1 CPT & J-1 News",
        '("F-1 visa" OR "STEM OPT" OR "Day 1 CPT" OR "Curricular Practical Training" OR "J-1 visa" OR "SEVIS") when:21d',
        "news",
    ),
    (
        "Day 1 CPT & RFE Watch",
        '("Day 1 CPT" OR ("Curricular Practical Training" AND ("USCIS" OR "RFE" OR "F-1"))) when:30d',
        "news",
    ),
    (
        "EB-1, EB-2 NIW & O-1 News",
        '("EB-1A" OR "EB-2 NIW" OR "National Interest Waiver" OR "O-1 visa" OR "O-1A") when:21d',
        "news",
    ),
    (
        "India Green Card, H-1B & Stamping News",
        '("India" AND ("Visa Bulletin" OR "EB-2 India" OR "EB-3 India" OR "H-4 EAD" OR "H-1B stamping" OR "green card backlog")) when:21d',
        "news",
    ),
    (
        "China Green Card, F-1 & EB-5 News",
        '("China" OR "Chinese") AND ("Visa Bulletin" OR "EB-2" OR "EB-5" OR "H-1B" OR "F-1 visa" OR "USCIS") when:21d',
        "news",
    ),
    (
        "EB-5 Investor & Set-Aside News",
        '("EB-5 visa" OR "EB-5 investor" OR "EB-5 rural" OR "I-526E" OR "EB-5 regional center") when:30d',
        "news",
    ),
    (
        "Vietnam US Visa, Consular & EB-5 News",
        '("Vietnam" OR "Vietnamese") AND ("US visa" OR "H-1B" OR "F-1 visa" OR "EB-5" OR "EB-2" OR "EB-3" OR "USCIS" OR "green card") when:30d',
        "news",
    ),
]

HN_QUERIES = [
    "H-1B",
    "USCIS",
    "O-1 visa",
    "green card",
    "F-1 visa",
    "Day 1 CPT",
    "EB-5",
]

STRIP_TAGS_RE = re.compile(r"<[^>]+>")


def _clean_text(raw: str, max_len: int = 320) -> str:
    text = html_lib.unescape(STRIP_TAGS_RE.sub(" ", raw or ""))
    text = " ".join(text.split()).strip()
    if len(text) > max_len:
        return text[: max_len - 3].rstrip() + "..."
    return text


def _parse_pub_date(raw: str) -> datetime | None:
    if not raw:
        return None
    try:
        dt = email.utils.parsedate_to_datetime(raw.strip())
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        pass
    try:
        dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _first_el(parent: ET.Element, *tags: str) -> ET.Element | None:
    for tag in tags:
        el = parent.find(tag)
        if el is not None:
            return el
    return None


def _fetch_rss_feed(
    source_name: str,
    feed_url: str,
    source_type: str,
    cutoff_dt: datetime,
    max_per_feed: int = 12,
    require_tech_filter: bool = True,
) -> list[SignalItem]:
    req = urllib.request.Request(
        feed_url,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "application/rss+xml, application/xml, text/xml, */*",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            xml_bytes = resp.read()
    except Exception:
        return []

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return []

    items_out: list[SignalItem] = []

    # Handle standard RSS <item> and Atom <entry>
    entries = root.findall(".//item")
    if not entries:
        entries = root.findall(".//{http://www.w3.org/2005/Atom}entry")

    for entry in entries:
        title_el = _first_el(entry, "title", "{http://www.w3.org/2005/Atom}title")
        link_el = _first_el(entry, "link", "{http://www.w3.org/2005/Atom}link")
        desc_el = _first_el(
            entry,
            "description",
            "{http://www.w3.org/2005/Atom}summary",
            "{http://www.w3.org/2005/Atom}content",
        )
        date_el = _first_el(
            entry,
            "pubDate",
            "{http://www.w3.org/2005/Atom}published",
            "{http://www.w3.org/2005/Atom}updated",
        )
        source_el = entry.find("source")

        title = _clean_text(title_el.text if title_el is not None else "", max_len=240)
        url = ""
        if link_el is not None:
            url = (link_el.text or link_el.attrib.get("href") or "").strip()

        summary = _clean_text(desc_el.text if desc_el is not None else "", max_len=300)
        pub_dt = _parse_pub_date(date_el.text if date_el is not None and date_el.text else "")

        if not title or not url:
            continue
        if pub_dt and pub_dt < cutoff_dt:
            continue
        if require_tech_filter and not is_tech_immigration_relevant(title, summary):
            continue

        resolved_source = source_name
        if source_el is not None and source_el.text:
            resolved_source = source_el.text.strip()
            # Avoid Google News duplicate source suffix in title
            suffix = f" - {resolved_source}"
            if title.endswith(suffix):
                title = title[: -len(suffix)].strip()

        # Google News descriptions often just repeat the title and publisher
        if resolved_source != source_name and title.lower() in summary.lower():
            summary = ""

        items_out.append(
            SignalItem(
                id=make_signal_id(resolved_source, title, url),
                title=title,
                url=url,
                source=resolved_source,
                source_type=source_type,
                published_at=pub_dt.isoformat() if pub_dt else "",
                summary=summary,
                visa_tags=classify_visa_tags(title, summary),
            )
        )
        if len(items_out) >= max_per_feed:
            break

    return items_out


def collect_law_firm_and_news(lookback_days: int = 14) -> list[SignalItem]:
    """Fetch law firm alerts and curated Google News immigration feeds."""
    now = datetime.now(timezone.utc)
    # Give law firm blogs slightly wider window (30 days) since alerts publish weekly
    firm_cutoff = now - timedelta(days=max(lookback_days, 30))
    news_cutoff = now - timedelta(days=lookback_days)

    collected: list[SignalItem] = []

    for name, url, stype in LAW_FIRM_FEEDS:
        collected.extend(
            _fetch_rss_feed(
                name,
                url,
                stype,
                cutoff_dt=firm_cutoff,
                max_per_feed=10,
                require_tech_filter=True,
            )
        )

    for label, query, stype in GOOGLE_NEWS_QUERIES:
        rss_url = (
            "https://news.google.com/rss/search?"
            + urllib.parse.urlencode(
                {"q": query, "hl": "en-US", "gl": "US", "ceid": "US:en"}
            )
        )
        collected.extend(
            _fetch_rss_feed(
                label,
                rss_url,
                stype,
                cutoff_dt=news_cutoff,
                max_per_feed=10,
                require_tech_filter=True,
            )
        )

    return collected


def collect_hacker_news(lookback_days: int = 21) -> list[SignalItem]:
    """Fetch high-signal Hacker News discussions on US tech immigration via Algolia API."""
    cutoff_ts = int(
        (datetime.now(timezone.utc) - timedelta(days=max(lookback_days, 21))).timestamp()
    )
    collected: list[SignalItem] = []

    for query in HN_QUERIES:
        url = (
            "https://hn.algolia.com/api/v1/search_by_date?"
            + urllib.parse.urlencode(
                {
                    "query": query,
                    "tags": "story",
                    "numericFilters": f"created_at_i>{cutoff_ts},points>5",
                    "hitsPerPage": "8",
                }
            )
        )
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "TechImmigrationDigest/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception:
            continue

        for hit in data.get("hits", []):
            title = (hit.get("title") or "").strip()
            story_url = (hit.get("url") or "").strip()
            obj_id = hit.get("objectID") or ""
            hn_link = f"https://news.ycombinator.com/item?id={obj_id}" if obj_id else ""
            link = story_url or hn_link
            created_at = hit.get("created_at") or ""
            points = int(hit.get("points") or 0)
            num_comments = int(hit.get("num_comments") or 0)

            if not title or not link:
                continue
            if not is_tech_immigration_relevant(title):
                continue

            collected.append(
                SignalItem(
                    id=make_signal_id("hacker_news", title, link),
                    title=title,
                    url=link,
                    source="Hacker News",
                    source_type="community",
                    published_at=created_at,
                    summary=f"{points} points · {num_comments} comments on Hacker News",
                    visa_tags=classify_visa_tags(title),
                    points=points,
                    comments_url=hn_link,
                )
            )

    return collected
