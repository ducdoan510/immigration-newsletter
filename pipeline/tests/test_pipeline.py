"""Unit tests for the US Tech Immigration Tracker & Weekly Digest pipeline."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from pipeline.collectors.dol_flag import parse_dol_flag_html
from pipeline.collectors.tagger import (
    classify_visa_tags,
    is_tech_immigration_relevant,
    score_and_dedupe_signals,
)
from pipeline.collectors.visa_bulletin import (
    collect_visa_bulletin,
    compute_date_delta,
    evaluate_priority_date,
    parse_dos_cell,
)
from pipeline.config import RuntimeConfig
from pipeline.emailer import render_digest_html, render_digest_markdown
from pipeline.models import SignalItem
from pipeline.summarizer import generate_weekly_digest


class TestVisaBulletin(unittest.TestCase):
    def test_parse_dos_cell(self) -> None:
        self.assertEqual(parse_dos_cell("C"), "C")
        self.assertEqual(parse_dos_cell("U"), "U")
        self.assertEqual(parse_dos_cell("01APR25"), "2025-04-01")
        self.assertEqual(parse_dos_cell("15JUN24"), "2024-06-15")
        self.assertEqual(parse_dos_cell("01NOV13"), "2013-11-01")

    def test_compute_date_delta(self) -> None:
        held = compute_date_delta("2025-04-01", "2025-04-01")
        self.assertEqual(held["direction"], "held")
        self.assertEqual(held["days"], 0)

        adv = compute_date_delta("2025-01-01", "2025-04-01")
        self.assertEqual(adv["direction"], "forward")
        self.assertEqual(adv["days"], 90)
        self.assertEqual(adv["label"], "+3 mo")

        retro = compute_date_delta("C", "2025-01-01")
        self.assertEqual(retro["direction"], "retrogress")

        reopened = compute_date_delta("U", "2013-11-01")
        self.assertEqual(reopened["direction"], "forward")
        self.assertEqual(reopened["label"], "Reopened")

    def test_evaluate_priority_date(self) -> None:
        self.assertTrue(evaluate_priority_date("2024-01-01", "C")["eligible"])
        self.assertFalse(evaluate_priority_date("2024-01-01", "U")["eligible"])
        self.assertTrue(evaluate_priority_date("2025-03-01", "2025-04-01")["eligible"])
        # Equal to cutoff is NOT eligible under DOS rules (must be strictly earlier)
        self.assertFalse(evaluate_priority_date("2025-04-01", "2025-04-01")["eligible"])
        self.assertFalse(evaluate_priority_date("2025-06-01", "2025-04-01")["eligible"])

    def test_collect_from_history(self) -> None:
        vb = collect_visa_bulletin(attempt_live_update=False)
        self.assertEqual(vb["latest"]["month"], "2026-12")
        self.assertIn("EB-2", vb["deltas"]["final_action"])
        self.assertEqual(vb["deltas"]["final_action"]["EB-2"]["ROW"]["direction"], "held")
        self.assertEqual(vb["deltas"]["final_action"]["EB-5"]["CHINA"]["direction"], "forward")
        # Multi-country backlog & EB-2 vs EB-3 spread analytics
        analytics = vb["backlog_analytics"]["by_country"]
        self.assertEqual(analytics["INDIA"]["eb2_vs_eb3"]["leader"], "EB-3")
        self.assertEqual(analytics["CHINA"]["eb2_vs_eb3"]["leader"], "EB-3")
        self.assertEqual(analytics["ROW"]["eb2_vs_eb3"]["leader"], "EB-2")
        self.assertGreater(analytics["INDIA"]["categories"]["EB-2"]["backlog_years"], 10.0)


class TestTaggerAndScoring(unittest.TestCase):
    def test_classify_multiple_visa_types(self) -> None:
        tags = classify_visa_tags(
            "USCIS Updates F-1 STEM OPT, Day 1 CPT RFE Guidance, H-1B Cap-Gap, and J-1 Waiver Notice"
        )
        self.assertIn("F-1", tags)
        self.assertIn("Day 1 CPT", tags)
        self.assertIn("H-1B", tags)
        self.assertIn("J-1", tags)

        l1_o1 = classify_visa_tags(
            "L-1A Intracompany Transfer, H-4 EAD Renewal, EB-5 Investor, and O-1A for Founders"
        )
        self.assertIn("L-1", l1_o1)
        self.assertIn("H-4 EAD", l1_o1)
        self.assertIn("EB-5", l1_o1)
        self.assertIn("O-1", l1_o1)

        from pipeline.collectors.tagger import classify_region_tags

        self.assertIn("VIETNAM", classify_region_tags("U.S. Consulate Ho Chi Minh City F-1 and H-1B Visa Stamping Update"))

    def test_relevance_filter(self) -> None:
        self.assertTrue(is_tech_immigration_relevant("PERM Labor Certification Delays Hit Tech Employers"))
        self.assertTrue(is_tech_immigration_relevant("Day 1 CPT Universities Face Higher USCIS RFE Scrutiny"))
        self.assertFalse(is_tech_immigration_relevant("Local Weather Forecast for Downtown Seattle"))

    def test_dedupe_and_score(self) -> None:
        items = [
            SignalItem(
                id="1",
                title="December 2026 Visa Bulletin Released for India and China EB-2",
                url="https://example.com/vb?utm=1",
                source="Murthy Law Firm",
                source_type="law_firm",
                published_at="2026-11-28T10:00:00+00:00",
            ),
            SignalItem(
                id="2",
                title="December 2026 Visa Bulletin Released for India and China EB-2",
                url="https://example.com/vb?utm=2",
                source="Duplicate Feed",
                source_type="news",
                published_at="2026-11-28T09:00:00+00:00",
            ),
            SignalItem(
                id="3",
                title="USCIS Final Rule on H-1B Modernization",
                url="https://federalregister.gov/d/123",
                source="Federal Register",
                source_type="official",
                published_at="2026-11-28T11:00:00+00:00",
            ),
        ]
        ranked = score_and_dedupe_signals(items, ["H-1B", "EB-2", "Day 1 CPT"])
        self.assertEqual(len(ranked), 2)
        self.assertEqual({r.id for r in ranked}, {"1", "3"})
        vb_item = next(r for r in ranked if r.id == "1")
        self.assertIn("INDIA", vb_item.region_tags)
        self.assertIn("CHINA", vb_item.region_tags)


class TestDolFlagParser(unittest.TestCase):
    def test_parse_dol_flag_html(self) -> None:
        sample_html = """
        <html><body>
          <h2>PERM Processing Times (as of 10/31/2026)</h2>
          <table>
            <tr><th>Processing Queue</th><th>OEWS Receipt Date</th><th>Non-OEWS Receipt Date</th></tr>
            <tr><td>H-1B</td><td>July 2026</td><td>July 2026</td></tr>
            <tr><td>PERM</td><td>August 2026</td><td>July 2026</td></tr>
          </table>
          <table>
            <tr><th>Determinations</th><th>Reporting Period</th><th>Calendar Days</th></tr>
            <tr><td></td><td>Last 30 Days</td><td>300</td></tr>
            <tr><td>Analyst Review</td><td>Last 90 Days</td><td>315</td></tr>
          </table>
        </body></html>
        """
        snap = parse_dol_flag_html(sample_html, fetched_at="2026-11-29T00:00:00+00:00")
        self.assertTrue(snap.live_fetch_ok)
        self.assertEqual(snap.as_of_label, "10/31/2026")
        self.assertEqual(snap.pwd_queues["PERM"]["oews_receipt_date"], "August 2026")
        self.assertEqual(snap.perm_analyst_days["Last 90 Days"], 315)


class TestSummarizerAndRenderer(unittest.TestCase):
    def test_fallback_digest_and_renderers(self) -> None:
        cfg = RuntimeConfig()
        vb = collect_visa_bulletin(attempt_live_update=False)
        dol = parse_dol_flag_html(
            "<table><tr><th>Determinations</th><th>Reporting Period</th><th>Calendar Days</th></tr>"
            "<tr><td>Analyst Review</td><td>Last 90 Days</td><td>315</td></tr></table>"
        )
        signals = score_and_dedupe_signals(
            [
                SignalItem(
                    id="a",
                    title="USCIS Issues Updated H-1B, F-1 STEM OPT, and Day 1 CPT Guidance",
                    url="https://example.com/a",
                    source="Federal Register",
                    source_type="official",
                    published_at="2026-11-28T00:00:00+00:00",
                )
            ],
            cfg.profile.tracked_visas,
        )
        digest = generate_weekly_digest(cfg, "2026-W49", vb, dol, signals)
        self.assertEqual(digest["generation_mode"], "structured_fallback")
        self.assertTrue(digest["headline"])
        spotlight_codes = {s["country"] for s in digest["country_spotlights"]}
        self.assertTrue({"ROW", "INDIA", "CHINA", "MEXICO", "PHILIPPINES"}.issubset(spotlight_codes))
        section_ids = {s["id"] for s in digest["sections"]}
        self.assertIn("eb5_investor", section_ids)
        md = render_digest_markdown(digest, dashboard_url="https://example.com")
        html_doc = render_digest_html(digest, dashboard_url="https://example.com")
        self.assertIn("Country-by-Country Briefs", md)
        self.assertIn("EB-5 Set-Asides", md)
        self.assertIn("India", html_doc)
        self.assertIn("China", html_doc)
        self.assertIn("Day 1 CPT", html_doc)
        self.assertIn("EB-5 Set-Aside", html_doc)
        self.assertIn("315 days", html_doc)


if __name__ == "__main__":
    unittest.main()
