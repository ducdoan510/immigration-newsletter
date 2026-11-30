"""Live parser for U.S. Department of Labor FLAG processing times (PERM & PWD)."""

from __future__ import annotations

import re
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any

from pipeline.models import DolProcessingSnapshot

DOL_FLAG_URL = "https://flag.dol.gov/processingtimes"


class _TableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.in_table = False
        self.in_cell = False
        self.tables: list[list[list[str]]] = []
        self._table: list[list[str]] = []
        self._row: list[str] = []
        self._cell: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "table":
            self.in_table = True
            self._table = []
        elif tag == "tr" and self.in_table:
            self._row = []
        elif tag in ("td", "th") and self.in_table:
            self.in_cell = True
            self._cell = []

    def handle_endtag(self, tag: str) -> None:
        if tag in ("td", "th") and self.in_cell:
            self.in_cell = False
            self._row.append(" ".join("".join(self._cell).split()))
        elif tag == "tr" and self.in_table:
            if any(self._row):
                self._table.append(self._row)
        elif tag == "table" and self.in_table:
            self.in_table = False
            if self._table:
                self.tables.append(self._table)

    def handle_data(self, data: str) -> None:
        if self.in_cell:
            self._cell.append(data)


def parse_dol_flag_html(html: str, fetched_at: str | None = None) -> DolProcessingSnapshot:
    """Extract PWD queues, PERM analyst review days, and remaining backlog from DOL FLAG HTML."""
    ts = fetched_at or datetime.now(timezone.utc).isoformat()
    as_of_match = re.search(r"as of\s+([0-9]{1,2}/[0-9]{1,2}/202\d)", html, re.I)
    as_of_label = as_of_match.group(1) if as_of_match else "Latest published"

    parser = _TableParser()
    parser.feed(html)

    pwd_queues: dict[str, dict[str, str]] = {}
    perm_analyst_days: dict[str, int] = {}
    perm_remaining: list[dict[str, Any]] = []
    h1b_remaining: list[dict[str, Any]] = []

    for table in parser.tables:
        if not table:
            continue
        header = " ".join(table[0]).lower()

        # Table 1: Prevailing Wage Determination queue receipt dates
        if "processing queue" in header and "oews" in header:
            for row in table[1:]:
                if len(row) >= 3 and row[0] in ("PERM", "H-1B", "CW-1", "H-2B"):
                    pwd_queues[row[0]] = {
                        "oews_receipt_date": row[1],
                        "non_oews_receipt_date": row[2],
                    }

        # Table: Remaining Requests by Receipt Month (H-1B or PERM)
        if len(table) >= 3 and len(table[0]) == 1 and table[0][0] in ("PERM", "H-1B"):
            queue_name = table[0][0]
            target = perm_remaining if queue_name == "PERM" else h1b_remaining
            for row in table[2:]:
                if len(row) >= 2:
                    count_digits = re.sub(r"[^0-9]", "", row[1])
                    if count_digits:
                        target.append(
                            {
                                "month": row[0],
                                "remaining_requests": int(count_digits),
                            }
                        )

        # Table: PERM Analyst Review Calendar Days
        if "determinations" in header and "reporting period" in header:
            for row in table[1:]:
                if len(row) >= 3:
                    period = row[1].strip()
                    days_str = re.sub(r"[^0-9]", "", row[2])
                    if period and days_str:
                        perm_analyst_days[period] = int(days_str)

    notes: list[str] = []
    if "Last 90 Days" in perm_analyst_days:
        days = perm_analyst_days["Last 90 Days"]
        notes.append(
            f"PERM Analyst Review averaging {days} calendar days (~{days / 30.4:.1f} months) over the last 90 days."
        )
    if "PERM" in pwd_queues:
        notes.append(
            f"PERM Prevailing Wage (OEWS) currently processing {pwd_queues['PERM']['oews_receipt_date']} filings."
        )
    if "H-1B" in pwd_queues:
        notes.append(
            f"H-1B Prevailing Wage (OEWS) currently processing {pwd_queues['H-1B']['oews_receipt_date']} filings."
        )

    return DolProcessingSnapshot(
        fetched_at=ts,
        as_of_label=as_of_label,
        source_url=DOL_FLAG_URL,
        live_fetch_ok=bool(pwd_queues or perm_analyst_days),
        pwd_queues=pwd_queues,
        perm_analyst_days=perm_analyst_days,
        perm_remaining_by_month=perm_remaining,
        h1b_remaining_by_month=h1b_remaining,
        notes=notes,
    )


def collect_dol_flag() -> DolProcessingSnapshot:
    """Fetch live DOL FLAG processing times with graceful failure handling."""
    now_iso = datetime.now(timezone.utc).isoformat()
    req = urllib.request.Request(
        DOL_FLAG_URL,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; TechImmigrationDigest/1.0)",
            "Accept": "text/html",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
        return parse_dol_flag_html(html, fetched_at=now_iso)
    except Exception as exc:
        return DolProcessingSnapshot(
            fetched_at=now_iso,
            as_of_label="Unavailable",
            source_url=DOL_FLAG_URL,
            live_fetch_ok=False,
            notes=[f"DOL FLAG live fetch temporarily unavailable: {exc}"],
        )
