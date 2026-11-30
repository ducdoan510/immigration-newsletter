"""Visa Bulletin collector, HTML parser, and month-over-month delta calculator."""

from __future__ import annotations

import json
import re
import urllib.request
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from pipeline.config import DATA_DIR

HISTORY_PATH = DATA_DIR / "visa_bulletin_history.json"
DOS_BASE = "https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin"

MONTH_NAMES = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
]

DOS_DATE_RE = re.compile(r"^(\d{2})([A-Z]{3})(\d{2})$")
DOS_MONTH_MAP = {
    "JAN": 1,
    "FEB": 2,
    "MAR": 3,
    "APR": 4,
    "MAY": 5,
    "JUN": 6,
    "JUL": 7,
    "AUG": 8,
    "SEP": 9,
    "OCT": 10,
    "NOV": 11,
    "DEC": 12,
}

EB_CATEGORIES = ["EB-1", "EB-2", "EB-3", "EB-3-OW", "EB-4", "EB-5"]
COUNTRIES = ["ROW", "CHINA", "INDIA", "MEXICO", "PHILIPPINES"]


class _SimpleTableParser(HTMLParser):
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


def parse_dos_cell(raw: str) -> str:
    """Convert DOS Visa Bulletin cell value ('C', 'U', '01APR25') to ISO date or C/U."""
    val = raw.strip().upper()
    if val in ("C", "CURRENT"):
        return "C"
    if val in ("U", "UNAVAILABLE"):
        return "U"
    m = DOS_DATE_RE.match(val)
    if m:
        day = int(m.group(1))
        mon = DOS_MONTH_MAP.get(m.group(2), 1)
        yy = int(m.group(3))
        year = 2000 + yy if yy < 80 else 1900 + yy
        return f"{year:04d}-{mon:02d}-{day:02d}"
    return val


def _extract_eb_chart(table: list[list[str]]) -> dict[str, dict[str, str]]:
    """Map an Employment-Based HTML table from DOS into our normalized dict."""
    chart: dict[str, dict[str, str]] = {}
    for row in table:
        if len(row) < 6:
            continue
        label = row[0].lower()
        key = None
        if label.startswith("1st") or "eb-1" in label:
            key = "EB-1"
        elif label.startswith("2nd") or "eb-2" in label:
            key = "EB-2"
        elif label.startswith("3rd") or "eb-3" in label:
            key = "EB-3"
        elif "other workers" in label:
            key = "EB-3-OW"
        elif label.startswith("4th") or "eb-4" in label:
            key = "EB-4"
        elif "5th unreserved" in label or ("unreserved" in label and "5th" in label):
            key = "EB-5"
        if key and key not in chart:
            chart[key] = {
                "ROW": parse_dos_cell(row[1]),
                "CHINA": parse_dos_cell(row[2]),
                "INDIA": parse_dos_cell(row[3]),
                "MEXICO": parse_dos_cell(row[4]),
                "PHILIPPINES": parse_dos_cell(row[5]),
            }
    return chart


def _next_month_tuple(ym: str) -> tuple[int, int]:
    year, month = map(int, ym.split("-"))
    if month == 12:
        return year + 1, 1
    return year, month + 1


def try_fetch_dos_bulletin(year: int, month: int) -> dict[str, Any] | None:
    """Attempt to fetch and parse an official DOS Visa Bulletin page for (year, month)."""
    fy = year + 1 if month >= 10 else year
    month_slug = MONTH_NAMES[month - 1]
    url = f"{DOS_BASE}/{fy}/visa-bulletin-for-{month_slug}-{year}.html"

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            if resp.status != 200:
                return None
            html = resp.read().decode("utf-8", errors="ignore")
    except Exception:
        return None

    parser = _SimpleTableParser()
    parser.feed(html)

    eb_tables = [
        t for t in parser.tables if t and any("employment" in c.lower() for c in t[0])
    ]
    if len(eb_tables) < 2:
        return None

    final_action = _extract_eb_chart(eb_tables[0])
    dates_for_filing = _extract_eb_chart(eb_tables[1])
    if len(final_action) < 4 or len(dates_for_filing) < 4:
        return None

    return {
        "month": f"{year:04d}-{month:02d}",
        "label": f"{month_slug.capitalize()} {year}",
        "fiscal_year": fy,
        "released_date": datetime.now(timezone.utc).date().isoformat(),
        "uscis_chart": "Verify on USCIS.gov",
        "source_url": url,
        "notes": [
            f"Automatically ingested from official U.S. Department of State {month_slug.capitalize()} {year} Visa Bulletin."
        ],
        "final_action": final_action,
        "dates_for_filing": dates_for_filing,
    }


def compute_date_delta(prev_val: str, curr_val: str) -> dict[str, Any]:
    """Compute human-readable and numeric movement between two cutoff values."""
    if prev_val == curr_val:
        return {"direction": "held", "days": 0, "label": "No change"}
    if curr_val == "C" and prev_val != "C":
        return {"direction": "forward", "days": 9999, "label": "Became Current"}
    if prev_val == "C" and curr_val not in ("C", "U"):
        return {"direction": "retrogress", "days": -9999, "label": "Retrogressed from C"}
    if curr_val == "U":
        return {"direction": "retrogress", "days": -9999, "label": "Became Unavailable"}
    if prev_val == "U" and curr_val not in ("C", "U"):
        return {"direction": "forward", "days": 9999, "label": "Reopened"}

    try:
        d_prev = date.fromisoformat(prev_val)
        d_curr = date.fromisoformat(curr_val)
        diff = (d_curr - d_prev).days
    except ValueError:
        return {"direction": "held", "days": 0, "label": "Updated"}

    if diff == 0:
        return {"direction": "held", "days": 0, "label": "No change"}

    abs_days = abs(diff)
    sign = "+" if diff > 0 else "-"
    if abs_days >= 28:
        months = round(abs_days / 30.4375, 1)
        label = f"{sign}{int(months) if months.is_integer() else months} mo"
    elif abs_days >= 7:
        weeks = round(abs_days / 7)
        label = f"{sign}{weeks} wk"
    else:
        label = f"{sign}{abs_days} d"

    return {
        "direction": "forward" if diff > 0 else "retrogress",
        "days": diff,
        "label": label,
    }


def evaluate_priority_date(priority_date: str, cutoff: str) -> dict[str, Any]:
    """Check whether a priority date (YYYY-MM-DD) is current against a cutoff."""
    if not priority_date:
        return {"status": "unset", "eligible": False, "gap_days": None}
    if cutoff == "C":
        return {"status": "current", "eligible": True, "gap_days": 0}
    if cutoff == "U":
        return {"status": "unavailable", "eligible": False, "gap_days": None}
    try:
        pd = date.fromisoformat(priority_date)
        co = date.fromisoformat(cutoff)
        gap = (pd - co).days  # negative means earlier than cutoff -> eligible
        if gap < 0:
            return {"status": "current", "eligible": True, "gap_days": gap}
        return {"status": "waiting", "eligible": False, "gap_days": gap}
    except ValueError:
        return {"status": "invalid", "eligible": False, "gap_days": None}


def _parse_iso_safe(val: str) -> date | None:
    if not val or val in ("C", "U"):
        return None
    try:
        return date.fromisoformat(val)
    except ValueError:
        return None


def compute_backlog_analytics(bulletins: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute backlog gap, 12-month net movement, filing lead, and EB-2 vs EB-3 spread for every country."""
    latest = bulletins[-1]
    baseline = bulletins[0]
    y, m = map(int, latest["month"].split("-"))
    bulletin_ref = date(y, m, 1)

    by_country: dict[str, dict[str, Any]] = {}
    for country in COUNTRIES:
        categories_metrics: dict[str, Any] = {}
        for cat in EB_CATEGORIES:
            fa_curr = latest.get("final_action", {}).get(cat, {}).get(country, "U")
            dff_curr = latest.get("dates_for_filing", {}).get(cat, {}).get(country, "U")
            fa_base = baseline.get("final_action", {}).get(cat, {}).get(country, "U")

            fa_date = _parse_iso_safe(fa_curr)
            dff_date = _parse_iso_safe(dff_curr)

            if fa_curr == "C":
                backlog_years = 0.0
                backlog_label = "Current"
            elif fa_curr == "U" or fa_date is None:
                backlog_years = None
                backlog_label = "Unavailable"
            else:
                gap_days = max(0, (bulletin_ref - fa_date).days)
                backlog_years = round(gap_days / 365.25, 1)
                if backlog_years < 1.0:
                    backlog_label = f"{round(gap_days / 30.4375)} mo"
                else:
                    backlog_label = f"{backlog_years:.1f} yrs"

            filing_lead_months = None
            if fa_date and dff_date:
                filing_lead_months = round((dff_date - fa_date).days / 30.4375, 1)
            elif dff_curr == "C" and fa_curr == "C":
                filing_lead_months = 0.0

            ytd_delta = compute_date_delta(fa_base, fa_curr)

            categories_metrics[cat] = {
                "final_action": fa_curr,
                "dates_for_filing": dff_curr,
                "backlog_years": backlog_years,
                "backlog_label": backlog_label,
                "filing_lead_months": filing_lead_months,
                "ytd_from": fa_base,
                "ytd_delta": ytd_delta,
            }

        # EB-2 vs EB-3 arbitrage / spread insight (especially important for India & China)
        eb2_fa = _parse_iso_safe(categories_metrics["EB-2"]["final_action"])
        eb3_fa = _parse_iso_safe(categories_metrics["EB-3"]["final_action"])
        eb2_vs_eb3: dict[str, Any] = {"leader": "tie", "months": 0.0, "note": ""}
        if categories_metrics["EB-2"]["final_action"] == "C" and eb3_fa:
            eb2_vs_eb3 = {
                "leader": "EB-2",
                "months": round((bulletin_ref - eb3_fa).days / 30.4375, 1),
                "note": "EB-2 is Current while EB-3 has a cutoff.",
            }
        elif eb2_fa and eb3_fa:
            diff_mo = round((eb3_fa - eb2_fa).days / 30.4375, 1)
            if diff_mo > 0.3:
                eb2_vs_eb3 = {
                    "leader": "EB-3",
                    "months": diff_mo,
                    "note": f"EB-3 Final Action leads EB-2 by +{diff_mo} mo (downgrade watch).",
                }
            elif diff_mo < -0.3:
                eb2_vs_eb3 = {
                    "leader": "EB-2",
                    "months": abs(diff_mo),
                    "note": f"EB-2 Final Action leads EB-3 by +{abs(diff_mo)} mo.",
                }
            else:
                eb2_vs_eb3 = {
                    "leader": "tie",
                    "months": 0.0,
                    "note": "EB-2 and EB-3 Final Action cutoffs are effectively aligned.",
                }

        by_country[country] = {
            "categories": categories_metrics,
            "eb2_vs_eb3": eb2_vs_eb3,
        }

    return {
        "baseline_month": baseline["month"],
        "baseline_label": baseline["label"],
        "latest_month": latest["month"],
        "latest_label": latest["label"],
        "by_country": by_country,
    }


def collect_visa_bulletin(
    history_path: Path = HISTORY_PATH,
    attempt_live_update: bool = True,
) -> dict[str, Any]:
    """Load Visa Bulletin history, optionally fetch next month from DOS, and compute deltas."""
    if not history_path.exists():
        raise FileNotFoundError(f"Missing Visa Bulletin history file at {history_path}")

    data = json.loads(history_path.read_text(encoding="utf-8"))
    bulletins: list[dict[str, Any]] = data.get("bulletins", [])
    bulletins.sort(key=lambda b: b["month"])

    live_checked = False
    new_bulletin_ingested = False

    if attempt_live_update and bulletins:
        live_checked = True
        latest_ym = bulletins[-1]["month"]
        next_y, next_m = _next_month_tuple(latest_ym)
        fetched = try_fetch_dos_bulletin(next_y, next_m)
        if fetched:
            bulletins.append(fetched)
            data["bulletins"] = bulletins
            history_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            new_bulletin_ingested = True

    latest = bulletins[-1]
    previous = bulletins[-2] if len(bulletins) >= 2 else latest

    deltas: dict[str, dict[str, dict[str, Any]]] = {
        "final_action": {},
        "dates_for_filing": {},
    }
    notable_moves: list[dict[str, Any]] = []

    for chart_key in ("final_action", "dates_for_filing"):
        for cat in EB_CATEGORIES:
            deltas[chart_key][cat] = {}
            for country in COUNTRIES:
                prev_v = previous.get(chart_key, {}).get(cat, {}).get(country, "U")
                curr_v = latest.get(chart_key, {}).get(cat, {}).get(country, "U")
                delta = compute_date_delta(prev_v, curr_v)
                deltas[chart_key][cat][country] = delta
                if delta["direction"] != "held":
                    notable_moves.append(
                        {
                            "chart": "Final Action"
                            if chart_key == "final_action"
                            else "Dates for Filing",
                            "category": cat,
                            "country": country,
                            "from": prev_v,
                            "to": curr_v,
                            "delta": delta,
                        }
                    )

    backlog_analytics = compute_backlog_analytics(bulletins)

    return {
        "latest": latest,
        "previous_label": previous["label"],
        "previous_month": previous["month"],
        "deltas": deltas,
        "notable_moves": notable_moves,
        "backlog_analytics": backlog_analytics,
        "history": bulletins,
        "live_checked": live_checked,
        "new_bulletin_ingested": new_bulletin_ingested,
    }
