"""Data models for immigration signals, metrics, and weekly digests."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class SignalItem:
    id: str
    title: str
    url: str
    source: str
    source_type: str  # "official" | "law_firm" | "news" | "community"
    published_at: str  # ISO-8601 date or datetime string
    summary: str = ""
    visa_tags: list[str] = field(default_factory=list)
    region_tags: list[str] = field(default_factory=list)
    relevance_score: float = 0.0
    agency: str = ""
    document_type: str = ""
    points: int | None = None
    comments_url: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class DolProcessingSnapshot:
    fetched_at: str
    as_of_label: str
    source_url: str
    live_fetch_ok: bool
    pwd_queues: dict[str, dict[str, str]] = field(default_factory=dict)
    perm_analyst_days: dict[str, int] = field(default_factory=dict)
    perm_remaining_by_month: list[dict[str, Any]] = field(default_factory=list)
    h1b_remaining_by_month: list[dict[str, Any]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
