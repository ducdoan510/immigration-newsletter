"""Visa category classifier, relevance scorer, and deduplicator for immigration signals."""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timezone
from typing import Iterable

from pipeline.models import SignalItem

# Ordered taxonomy of supported US tech immigration tracks
VISA_TAG_PATTERNS: dict[str, list[re.Pattern[str]]] = {
    "H-1B": [
        re.compile(r"\bh-?1b\b", re.I),
        re.compile(r"\bspecialty\s+occupation\b", re.I),
        re.compile(r"\bcap-?gap\b", re.I),
        re.compile(r"\blca\b", re.I),
    ],
    "H-4 EAD": [
        re.compile(r"\bh-?4\s*ead\b", re.I),
        re.compile(r"\bh-?4\s+(?:visa|spouse|work|extension)", re.I),
    ],
    "F-1": [
        re.compile(r"\bf-?1\b", re.I),
        re.compile(r"\bstem\s+opt\b", re.I),
        re.compile(r"\boptional\s+practical\s+training\b", re.I),
        re.compile(r"\bopt\b(?=\s+(?:ead|rule|program|student|work|extension|visa|authorization|fee))", re.I),
        re.compile(r"\bsevis\b", re.I),
        re.compile(r"\bstudent\s+visa\b", re.I),
        re.compile(r"\binternational\s+student", re.I),
    ],
    "Day 1 CPT": [
        re.compile(r"\bday[\s-]*1\s*cpt\b", re.I),
        re.compile(r"\bcurricular\s+practical\s+training\b", re.I),
        re.compile(r"\bcpt\b(?=\s+(?:student|work|authorization|university|universities|program|rfe|visa|f-?1|school|status|compliance))", re.I),
        re.compile(r"\bf-?1\s+cpt\b", re.I),
    ],
    "J-1": [
        re.compile(r"\bj-?1\b", re.I),
        re.compile(r"\bj-?2\b", re.I),
        re.compile(r"\bexchange\s+visitor\b", re.I),
        re.compile(r"\b212\s*\(\s*e\s*\)\b", re.I),
        re.compile(r"\btwo-?year\s+home\s+residency\b", re.I),
    ],
    "L-1": [
        re.compile(r"\bl-?1[ab]?\b", re.I),
        re.compile(r"\bl-?2[s]?\b", re.I),
        re.compile(r"\bintracompany\s+transfer", re.I),
    ],
    "O-1": [
        re.compile(r"\bo-?1[ab]?\b", re.I),
        re.compile(r"\bextraordinary\s+ability\b", re.I),
    ],
    "EB-1": [
        re.compile(r"\beb-?1[abc]?\b", re.I),
        re.compile(r"\bpriority\s+worker", re.I),
        re.compile(r"\bextraordinary\s+ability\b", re.I),
        re.compile(r"\boutstanding\s+researcher\b", re.I),
    ],
    "EB-2": [
        re.compile(r"\beb-?2\b", re.I),
        re.compile(r"\bniw\b", re.I),
        re.compile(r"\bnational\s+interest\s+waiver\b", re.I),
        re.compile(r"\badvanced\s+degree\b", re.I),
    ],
    "EB-3": [
        re.compile(r"\beb-?3\b", re.I),
        re.compile(r"\bskilled\s+worker", re.I),
        re.compile(r"\bi-?140\b", re.I),
        re.compile(r"\bi-?485\b", re.I),
    ],
    "EB-5": [
        re.compile(r"\beb-?5\b", re.I),
        re.compile(r"\bi-?526e?\b|\bi-?829\b", re.I),
        re.compile(r"\binvestor\s+(?:visa|green\s+card|program)\b", re.I),
        re.compile(r"\bregional\s+center\b", re.I),
        re.compile(r"\btargeted\s+employment\s+area\b|\brural\s+set-?aside\b", re.I),
    ],
    "PERM": [
        re.compile(r"\bperm\b", re.I),
        re.compile(r"\blabor\s+certification\b", re.I),
        re.compile(r"\bprevailing\s+wage\b", re.I),
        re.compile(r"\bpwd\b", re.I),
        re.compile(r"\bdol\s+flag\b", re.I),
    ],
    "Visa Bulletin": [
        re.compile(r"\bvisa\s+bulletin\b", re.I),
        re.compile(r"\bpriority\s+date", re.I),
        re.compile(r"\bfinal\s+action\s+date", re.I),
        re.compile(r"\bdates\s+for\s+filing\b", re.I),
        re.compile(r"\bretrogression\b", re.I),
    ],
    "Policy": [
        re.compile(r"\buscis\b", re.I),
        re.compile(r"\bdhs\b", re.I),
        re.compile(r"\bemployment\s+authorization\b", re.I),
        re.compile(r"\bexecutive\s+order\b", re.I),
        re.compile(r"\bproclamation\b", re.I),
        re.compile(r"\brule\s*making\b|\bfinal\s+rule\b|\bproposed\s+rule\b", re.I),
        re.compile(r"\bpremium\s+processing\b", re.I),
        re.compile(r"\bfiling\s+fee", re.I),
        re.compile(r"\b60-?day\s+grace\b", re.I),
        re.compile(r"\bvisa\s+stamping\b|\bdropbox\b|\bconsular\b|\bembassy\b", re.I),
        re.compile(r"\bgreen\s+card\b", re.I),
    ],
}

REGION_TAG_PATTERNS: dict[str, list[re.Pattern[str]]] = {
    "VIETNAM": [
        re.compile(r"\bvietnam(?:ese)?\b|\bviệt\s+nam\b", re.I),
        re.compile(r"\bhanoi\b|\bho\s+chi\s+minh\b|\bsaigon\b", re.I),
    ],
    "INDIA": [
        re.compile(r"\bindia(?:n|ns)?\b", re.I),
        re.compile(r"\bhyderabad\b|\bchennai\b|\bmumbai\b|\bnew\s+delhi\b|\bkolkata\b", re.I),
        re.compile(r"\bdropbox\b", re.I),
    ],
    "CHINA": [
        re.compile(r"\bchina\b|\bchinese\b|\bprc\b", re.I),
        re.compile(r"\bbeijing\b|\bshanghai\b|\bguangzhou\b|\bshenyang\b", re.I),
        re.compile(r"\bproclamation\s+10043\b|\bcheckee\b|\b221\s*\(\s*g\s*\)\b", re.I),
    ],
    "MEXICO": [
        re.compile(r"\bmexico\b|\bmexican\b|\btn\s+visa\b", re.I),
    ],
    "PHILIPPINES": [
        re.compile(r"\bphilippines\b|\bfilipino\b|\bmanila\b", re.I),
    ],
}

# Tech/employment immigration relevance gate to avoid unrelated border/asylum/non-tech noise
TECH_IMMIGRATION_KEYWORDS = re.compile(
    r"\b("
    r"h-?1b|h-?4|f-?1|j-?1|l-?1[ab]?|o-?1[ab]?|tn\s+visa|e-?2|"
    r"eb-?[1-5][abc]?|i-?526e?|i-?829|regional\s+center|targeted\s+employment\s+area|"
    r"niw|national\s+interest\s+waiver|perm|prevailing\s+wage|"
    r"visa\s+bulletin|priority\s+date|retrogression|adjustment\s+of\s+status|"
    r"i-?140|i-?485|i-?129|i-?765|i-?539|ead|employment\s+authorization|"
    r"optional\s+practical\s+training|curricular\s+practical\s+training|day[\s-]*1\s*cpt|"
    r"stem\s+opt|opt\s+work|sevis|"
    r"uscis|premium\s+processing|employment-?based|work\s+visa|skilled\s+worker|"
    r"specialty\s+occupation|green\s+card|visa\s+stamping|dropbox|consular\s+processing|"
    r"labor\s+certification|grace\s+period|foreign\s+talent|tech\s+worker|"
    r"international\s+student|exchange\s+visitor|nonimmigrant\s+visa|per-?country\s+(?:cap|limit)"
    r")\b",
    re.I,
)

SOURCE_BASE_WEIGHT = {
    "official": 4.2,
    "law_firm": 3.4,
    "news": 2.4,
    "community": 2.0,
}


def make_signal_id(source: str, title: str, url: str) -> str:
    digest = hashlib.sha1(f"{source}|{url}|{title}".encode("utf-8")).hexdigest()
    return digest[:12]


def classify_visa_tags(title: str, summary: str = "") -> list[str]:
    text = f"{title} {summary}"
    tags: list[str] = []
    for tag, patterns in VISA_TAG_PATTERNS.items():
        if any(p.search(text) for p in patterns):
            tags.append(tag)
    if not tags:
        tags.append("Policy")
    return tags


def classify_region_tags(title: str, summary: str = "") -> list[str]:
    text = f"{title} {summary}"
    regions: list[str] = []
    for region, patterns in REGION_TAG_PATTERNS.items():
        if any(p.search(text) for p in patterns):
            regions.append(region)
    if not regions:
        regions.append("ALL")
    return regions


def is_tech_immigration_relevant(title: str, summary: str = "") -> bool:
    text = f"{title} {summary}"
    return bool(TECH_IMMIGRATION_KEYWORDS.search(text))


def _normalize_title(title: str) -> str:
    cleaned = re.sub(r"\s*[-|–—]\s*[^-|–—]{2,40}$", "", title)
    cleaned = re.sub(r"[^a-z0-9\s]", "", cleaned.lower())
    return " ".join(cleaned.split())


def _recency_boost(published_at: str, now: datetime) -> float:
    if not published_at:
        return 0.0
    try:
        iso = published_at.replace("Z", "+00:00")
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        age_days = max(0.0, (now - dt).total_seconds() / 86400.0)
        if age_days <= 3:
            return 2.0
        if age_days <= 7:
            return 1.3
        if age_days <= 14:
            return 0.6
        return 0.0
    except ValueError:
        return 0.0


HIGH_IMPACT_RE = re.compile(
    r"\b(final\s+rule|proposed\s+rule|injunction|blocks?|blocked|federal\s+judge|"
    r"circuit|lawsuit|overhaul|proposes|removal\s+of|removing\s+deference|"
    r"denied\s+more|denial|rfe|fee\s+increase|fees|lottery|modernizing|ban|halts?)\b",
    re.I,
)

GENERIC_VB_RECAP_RE = re.compile(
    r"\b(check\s+details|what\s+the\s+.*visa\s+bulletin\s+means|waiting\s+for\s+a\s+us\s+green\s+card|no\s+relief|brings\s+bad\s+news)\b",
    re.I,
)


def score_and_dedupe_signals(
    items: Iterable[SignalItem],
    tracked_visas: list[str],
    now: datetime | None = None,
) -> list[SignalItem]:
    """Tag, score against user's tracked visas, deduplicate, and sort descending."""
    now_dt = now or datetime.now(timezone.utc)
    tracked_set = {v.upper() for v in tracked_visas}

    seen_urls: set[str] = set()
    seen_titles: set[str] = set()
    enriched: list[SignalItem] = []

    for item in items:
        if not item.title or not item.url:
            continue
        norm_url = item.url.split("?")[0].rstrip("/").lower()
        norm_title = _normalize_title(item.title)
        if norm_url in seen_urls or (norm_title and norm_title in seen_titles):
            continue

        if not item.visa_tags:
            item.visa_tags = classify_visa_tags(item.title, item.summary)
        if not item.region_tags:
            item.region_tags = classify_region_tags(item.title, item.summary)

        base = SOURCE_BASE_WEIGHT.get(item.source_type, 2.0)
        tag_matches = sum(1 for t in item.visa_tags if t.upper() in tracked_set)
        rule_bonus = 1.4 if item.document_type in ("Rule", "Proposed Rule") else 0.0
        impact_bonus = 1.3 if HIGH_IMPACT_RE.search(item.title) else 0.0
        recap_penalty = -1.8 if GENERIC_VB_RECAP_RE.search(item.title) else 0.0
        vb_bonus = 0.6 if ("Visa Bulletin" in item.visa_tags and recap_penalty == 0.0) else 0.0
        region_bonus = 0.45 if any(r in ("INDIA", "CHINA", "VIETNAM") for r in item.region_tags) else 0.0
        community_bonus = min(1.5, (item.points or 0) / 100.0) if item.points else 0.0
        recency = _recency_boost(item.published_at, now_dt)

        item.relevance_score = round(
            base
            + min(2.0, tag_matches * 0.6)
            + rule_bonus
            + impact_bonus
            + vb_bonus
            + region_bonus
            + community_bonus
            + recency
            + recap_penalty,
            2,
        )

        seen_urls.add(norm_url)
        if norm_title:
            seen_titles.add(norm_title)
        enriched.append(item)

    enriched.sort(
        key=lambda x: (x.relevance_score, x.published_at or ""),
        reverse=True,
    )
    return enriched
