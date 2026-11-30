"""LLM-powered (Gemini / OpenAI) weekly digest summarizer with multi-country deterministic fallback."""

from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timezone
from typing import Any

from pipeline.config import RuntimeConfig
from pipeline.models import DolProcessingSnapshot, SignalItem

COUNTRY_DISPLAY = {
    "ROW": "Rest of World",
    "INDIA": "India",
    "CHINA": "China (Mainland)",
    "MEXICO": "Mexico",
    "PHILIPPINES": "Philippines",
}

TRACK_GROUPS: list[tuple[str, str, set[str]]] = [
    (
        "green_card_eb",
        "Employment Green Cards, PERM & Visa Bulletin (EB-1 / EB-2 / EB-3)",
        {"EB-1", "EB-2", "EB-3", "PERM", "Visa Bulletin"},
    ),
    (
        "eb5_investor",
        "EB-5 Investor Green Card & Set-Asides (Unreserved, Rural & TEA)",
        {"EB-5"},
    ),
    (
        "work_visas",
        "Work Visas & Spousal Work Auth (H-1B, H-4 EAD, L-1 & O-1)",
        {"H-1B", "H-4 EAD", "L-1", "O-1"},
    ),
    (
        "student_exchange",
        "Students, Day 1 CPT & Exchange Visitors (F-1, OPT/STEM OPT, Day 1 CPT & J-1)",
        {"F-1", "Day 1 CPT", "J-1"},
    ),
    (
        "policy_enforcement",
        "Official Policy, Federal Register & Consular Updates",
        {"Policy"},
    ),
]


def _group_signals(signals: list[SignalItem]) -> dict[str, list[SignalItem]]:
    grouped: dict[str, list[SignalItem]] = {key: [] for key, _, _ in TRACK_GROUPS}
    assigned: set[str] = set()

    for key, _, tag_set in TRACK_GROUPS:
        for s in signals:
            if s.id in assigned:
                continue
            if any(t in tag_set for t in s.visa_tags):
                grouped[key].append(s)
                assigned.add(s.id)
                if len(grouped[key]) >= 6:
                    break

    if len(grouped["policy_enforcement"]) < 4:
        for s in signals:
            if s.source_type == "official" and s not in grouped["policy_enforcement"]:
                grouped["policy_enforcement"].append(s)
                if len(grouped["policy_enforcement"]) >= 6:
                    break

    return grouped


def _build_country_spotlights(
    vb_data: dict[str, Any],
    signals: list[SignalItem],
    countries: list[str],
) -> list[dict[str, Any]]:
    """Build structured country-by-country Visa Bulletin & signal spotlights."""
    analytics = vb_data.get("backlog_analytics", {}).get("by_country", {})
    latest_vb = vb_data["latest"]
    deltas_fa = vb_data.get("deltas", {}).get("final_action", {})
    baseline_label = vb_data.get("backlog_analytics", {}).get("baseline_label", "Jan 2026")

    spotlights: list[dict[str, Any]] = []
    for code in countries:
        c_data = analytics.get(code)
        if not c_data:
            continue
        cats = c_data["categories"]
        eb1 = cats.get("EB-1", {})
        eb2 = cats.get("EB-2", {})
        eb3 = cats.get("EB-3", {})
        eb5 = cats.get("EB-5", {})
        spread = c_data.get("eb2_vs_eb3", {})

        regional_signals = [
            s for s in signals if code in (s.region_tags or [])
        ]

        # Build concise headline takeaway per country
        if code == "INDIA":
            note = (
                f"EB-1 Final Action sits at {eb1.get('final_action')} ({eb1.get('backlog_label')} gap); "
                f"EB-2 holds at {eb2.get('final_action')} ({eb2.get('backlog_label')}) while EB-3 is at "
                f"{eb3.get('final_action')}. {spread.get('note', '')} "
                f"Filing cutoff (Jan 15, 2015 for EB-2/EB-3; Jul 1, 2024 for EB-1) remains open via USCIS {latest_vb['uscis_chart']}."
            )
        elif code == "CHINA":
            eb5_delta = deltas_fa.get("EB-5", {}).get("CHINA", {}).get("label", "No change")
            note = (
                f"EB-1 holds at {eb1.get('final_action')} (12-mo move: {eb1.get('ytd_delta', {}).get('label', '—')}); "
                f"EB-2 at {eb2.get('final_action')} ({eb2.get('backlog_label')}) and EB-3 at {eb3.get('final_action')}. "
                f"{spread.get('note', '')} EB-5 Unreserved moved ({eb5_delta}) to {eb5.get('final_action')}."
            )
        elif code == "ROW":
            note = (
                f"EB-1 and EB-5 remain Current (C). EB-2 Final Action holds at {eb2.get('final_action')} "
                f"(Filing: {eb2.get('dates_for_filing')}, {eb2.get('backlog_label')} gap) and EB-3 at "
                f"{eb3.get('final_action')} (Filing: {eb3.get('dates_for_filing')}). {spread.get('note', '')}"
            )
        else:
            note = (
                f"EB-1 is {eb1.get('final_action')}; EB-2 holds at {eb2.get('final_action')} "
                f"(Filing: {eb2.get('dates_for_filing')}); EB-3 sits at {eb3.get('final_action')} "
                f"(12-mo move since {baseline_label}: {eb3.get('ytd_delta', {}).get('label', '—')})."
            )

        spotlights.append(
            {
                "country": code,
                "label": COUNTRY_DISPLAY.get(code, code),
                "eb1_fa": eb1.get("final_action", "—"),
                "eb1_dff": eb1.get("dates_for_filing", "—"),
                "eb2_fa": eb2.get("final_action", "—"),
                "eb2_dff": eb2.get("dates_for_filing", "—"),
                "eb2_backlog": eb2.get("backlog_label", "—"),
                "eb2_ytd": eb2.get("ytd_delta", {}).get("label", "—"),
                "eb3_fa": eb3.get("final_action", "—"),
                "eb3_dff": eb3.get("dates_for_filing", "—"),
                "eb3_backlog": eb3.get("backlog_label", "—"),
                "eb5_fa": eb5.get("final_action", "—"),
                "eb2_vs_eb3": spread,
                "summary": note.strip(),
                "regional_signal_count": len(regional_signals),
            }
        )
    return spotlights


def _build_llm_prompt(
    cfg: RuntimeConfig,
    issue_id: str,
    vb_data: dict[str, Any],
    dol_data: DolProcessingSnapshot,
    spotlights: list[dict[str, Any]],
    signals: list[SignalItem],
) -> str:
    latest_vb = vb_data["latest"]

    top_signals_payload = [
        {
            "title": s.title,
            "source": s.source,
            "source_type": s.source_type,
            "published_at": s.published_at[:10] if s.published_at else "",
            "visa_tags": s.visa_tags,
            "region_tags": s.region_tags,
            "summary": s.summary,
            "url": s.url,
        }
        for s in signals[: cfg.digest.max_featured_stories + 8]
    ]

    context = {
        "issue_id": issue_id,
        "audience": "All US tech immigration readers across Rest of World, India, China, Mexico, and Philippines",
        "tracked_visas": cfg.profile.tracked_visas,
        "visa_bulletin": {
            "label": latest_vb["label"],
            "uscis_chart": latest_vb["uscis_chart"],
            "notable_moves": vb_data["notable_moves"][:10],
            "notes": latest_vb.get("notes", []),
            "country_spotlights": spotlights,
        },
        "dol_flag": {
            "as_of": dol_data.as_of_label,
            "pwd_queues": dol_data.pwd_queues,
            "perm_analyst_days": dol_data.perm_analyst_days,
        },
        "signals": top_signals_payload,
    }

    return (
        "You are an expert US tech immigration analyst writing a concise, factual, high-signal weekly briefing "
        "for a diverse global tech readership — including Indian, Chinese, Rest-of-World, Mexican, and Filipino "
        "engineers, researchers, students, and founders tracking H-1B, H-4 EAD, F-1/OPT, Day 1 CPT, J-1, L-1, O-1, PERM, "
        "EB-1, EB-2/NIW, EB-3, and EB-5.\n\n"
        "Using ONLY the grounded JSON context below, return a valid JSON object (no markdown fences) with this exact schema:\n"
        "{\n"
        '  "headline": "Sharp 8-14 word editorial headline capturing this week\'s biggest policy, court, or adjudication development",\n'
        '  "executive_summary": "2-3 crisp sentences synthesizing the real-world shift this week (court rulings, agency rulemaking, filing-window risks) WITHOUT repeating raw tables of cutoff dates.",\n'
        '  "top_takeaways": ["4 to 5 punchy, high-signal bullets formatted as \'Theme: What happened — why it matters / what to do.\' Focus on court rulings, Federal Register rules, adjudication shifts, and retrogression risks. Do NOT list raw Visa Bulletin dates or DOL day counts already shown in the KPI cards."],\n'
        '  "track_summaries": {\n'
        '    "green_card_eb": "2-sentence synthesis for EB-1/EB-2/EB-3, PERM rulemaking, and filing-window strategy",\n'
        '    "eb5_investor": "2-sentence synthesis for EB-5 Set-Aside concurrent filing, Unreserved demand, and regional center news",\n'
        '    "work_visas": "2-sentence synthesis for H-1B, H-4 EAD, L-1, and O-1",\n'
        '    "student_exchange": "2-sentence synthesis for F-1/OPT/STEM OPT, Day 1 CPT court/RFE developments, and J-1",\n'
        '    "policy_enforcement": "2-sentence synthesis for Federal Register, USCIS, DHS, and consular policy"\n'
        "  },\n"
        '  "action_checklist": ["4 concrete, practical steps visa holders should take this week"]\n'
        "}\n\n"
        "Do not invent dates, rules, or numbers not present in the context. Never give individualized legal advice.\n\n"
        f"CONTEXT:\n{json.dumps(context, indent=2)}"
    )


def _call_gemini(prompt: str, api_key: str, model: str) -> dict[str, Any] | None:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        text = body["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text)
    except Exception:
        return None


def _call_openai(prompt: str, api_key: str, model: str) -> dict[str, Any] | None:
    url = "https://api.openai.com/v1/chat/completions"
    payload = {
        "model": model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": "You produce concise, strictly grounded US immigration intelligence JSON briefings.",
            },
            {"role": "user", "content": prompt},
        ],
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        text = body["choices"][0]["message"]["content"]
        return json.loads(text)
    except Exception:
        return None


def _infer_takeaway_theme(s: SignalItem) -> tuple[str, str]:
    title_l = s.title.lower()
    if any(k in title_l for k in ("injunction", "blocks", "blocked", "judge", "circuit", "court", "lawsuit")):
        return "Court Ruling", "Monitor legal posture and employer/DSO guidance before making status changes."
    if s.source_type == "official" or any(k in title_l for k in ("proposes", "proposed rule", "final rule", "modernizing", "removal of", "removing deference", "fees")):
        return "Federal Rulemaking", "Check comment deadlines, effective dates, and whether pending filings are affected."
    if any(k in title_l for k in ("denied", "denial", "rfe", "scrutiny", "audit")):
        return "Adjudication Trend", "Tighten evidentiary documentation and avoid assuming routine approvals."
    if "EB-5" in s.visa_tags:
        return "EB-5 Window", "Reserved set-asides remain Current across all countries, keeping concurrent I-485 filing open."
    if "Day 1 CPT" in s.visa_tags or "F-1" in s.visa_tags:
        return "F-1 / CPT Watch", "Confirm SEVIS authorization and DSO documentation before renewing work status."
    return "Policy Watch", f"Reported by {s.source}."


def _build_deterministic_narrative(
    vb_data: dict[str, Any],
    dol_data: DolProcessingSnapshot,
    spotlights: list[dict[str, Any]],
    grouped: dict[str, list[SignalItem]],
    signals: list[SignalItem],
) -> dict[str, Any]:
    """Story-driven, actionable weekly briefing generated without an LLM API key."""
    latest_vb = vb_data["latest"]
    by_code = {s["country"]: s for s in spotlights}
    india = by_code.get("INDIA", {})
    china = by_code.get("CHINA", {})

    # Pick up to 4 distinct high-impact story takeaways (diverse across themes/tags)
    takeaways: list[str] = []
    used_themes: set[str] = set()
    used_primary_tags: set[str] = set()

    for s in signals:
        if "Visa Bulletin" in s.visa_tags and s.source_type == "news":
            continue
        theme, implication = _infer_takeaway_theme(s)
        primary_tag = next((t for t in s.visa_tags if t != "Policy"), "Policy")
        if primary_tag in used_primary_tags and theme in used_themes:
            continue
        takeaways.append(f"{theme} ({primary_tag}): {s.title} — {implication}")
        used_themes.add(theme)
        used_primary_tags.add(primary_tag)
        if len(takeaways) >= 4:
            break

    # Add 1 actionable Visa Bulletin window/risk takeaway (not a dry list of dates)
    has_warning = any("warning" in n.lower() for n in latest_vb.get("notes", []))
    if has_warning:
        takeaways.append(
            f"Filing Window Risk ({latest_vb['label']}): USCIS kept {latest_vb['uscis_chart']} open this month, "
            "but DOS warned retrogression may follow — file complete I-485 packages now if your priority date qualifies."
        )
    else:
        takeaways.append(
            f"Filing Strategy ({latest_vb['label']}): USCIS accepts {latest_vb['uscis_chart']} for all employment-based cases; "
            f"EB-3 continues leading EB-2 on Final Action for both India ({india.get('eb3_fa', '—')}) and China ({china.get('eb3_fa', '—')})."
        )

    lead_story = next(
        (s for s in signals if "Visa Bulletin" not in s.visa_tags),
        signals[0] if signals else None,
    )
    headline = (
        f"PERM Overhaul, Court Rulings & {latest_vb['label']} Retrogression Warning Shape Tech Visas"
        if any("perm" in s.title.lower() for s in signals[:15])
        and any("block" in s.title.lower() or "injunction" in s.title.lower() for s in signals[:15])
        else (
            f"{lead_story.title[:82]} — Plus {latest_vb['label']} Filing Window"
            if lead_story
            else f"{latest_vb['label']} US Tech Immigration Weekly Briefing"
        )
    )

    exec_summary = (
        f"Beyond a quiet {latest_vb['label']} Visa Bulletin where USCIS kept {latest_vb['uscis_chart']} open "
        f"(while DOS warned of potential retrogression ahead), the real movement this week is in courts and federal rulemaking: "
        f"key shifts span PERM labor-market rules, F-1/CPT limits, EB-1A scrutiny, and EAD renewal policy across {len(signals)} tracked updates."
    )

    def _summarize_group(items: list[SignalItem], fallback: str) -> str:
        if not items:
            return fallback
        lead = items[0]
        others = len(items) - 1
        extra = f" Plus {others} additional tracked update{'s' if others != 1 else ''}." if others > 0 else ""
        return f"Led by {lead.source}: \"{lead.title}\".{extra}"

    eb5_fa = latest_vb.get("final_action", {}).get("EB-5", {})
    eb5_dff = latest_vb.get("dates_for_filing", {}).get("EB-5", {})

    track_summaries = {
        "green_card_eb": (
            f"{latest_vb['label']} EB-1/EB-2/EB-3 cutoffs held across ROW, India, China, Mexico, and Philippines. "
            + _summarize_group(
                grouped["green_card_eb"],
                "Monitoring Visa Bulletin retrogression guidance, EB-2/EB-3 downgrade spreads, and PERM timelines.",
            )
        ),
        "eb5_investor": (
            f"EB-5 Set-Asides (Rural 20%, High-Unemployment TEA 10%, Infrastructure 2%) remain Current (C) for all countries — enabling concurrent I-485/EAD/AP filings for eligible U.S.-based investors. "
            f"EB-5 Unreserved Final Action sits at {eb5_fa.get('CHINA', '—')} for China (Filing: {eb5_dff.get('CHINA', '—')}), {eb5_fa.get('INDIA', '—')} for India (Filing: {eb5_dff.get('INDIA', '—')}), and Current for ROW. "
            + _summarize_group(
                grouped["eb5_investor"],
                "Tracking I-526E processing times, RIA regional center compliance, and set-aside visa demand.",
            )
        ),
        "work_visas": _summarize_group(
            grouped["work_visas"],
            "Monitoring H-1B cap & lottery rules, H-4 EAD extensions, L-1 intracompany transfers, and O-1A evidentiary trends.",
        ),
        "student_exchange": _summarize_group(
            grouped["student_exchange"],
            "Tracking F-1 SEVIS compliance, OPT/STEM OPT fees and work authorization rules, Day 1 CPT RFE trends, and J-1 guidance.",
        ),
        "policy_enforcement": _summarize_group(
            grouped["policy_enforcement"],
            "Federal Register, USCIS, DHS, and consular visa stamping feeds scanned for new rules and processing notices.",
        ),
    }

    checklist = [
        f"If your priority date beats the {latest_vb['label']} {latest_vb['uscis_chart']} cutoff, prepare a complete I-485 filing now before potential retrogression.",
        "If renewing an EAD (H-4 EAD, OPT, or I-485 EAD), file early — do not rely on automatic extensions given recent USCIS rulemaking.",
        "Employers & PERM candidates: review the proposed DOL PERM labor-market test changes and budget ~14–15 months combined for PWD + PERM.",
        "F-1/OPT, Day 1 CPT, J-1, H-1B, and L-1 holders: verify SEVIS/CPT documentation, consular stamping wait times, and I-94 expiration dates before travel.",
    ]

    return {
        "headline": headline,
        "executive_summary": exec_summary,
        "top_takeaways": takeaways[:5],
        "track_summaries": track_summaries,
        "action_checklist": checklist,
    }


def generate_weekly_digest(
    cfg: RuntimeConfig,
    issue_id: str,
    vb_data: dict[str, Any],
    dol_data: DolProcessingSnapshot,
    signals: list[SignalItem],
) -> dict[str, Any]:
    """Build the complete multi-country structured weekly digest, using Gemini/OpenAI if configured."""
    grouped = _group_signals(signals)
    focus_countries = cfg.profile.focus_chargeabilities or [
        "ROW",
        "INDIA",
        "CHINA",
        "MEXICO",
        "PHILIPPINES",
    ]
    spotlights = _build_country_spotlights(vb_data, signals, focus_countries)
    prompt = _build_llm_prompt(cfg, issue_id, vb_data, dol_data, spotlights, signals)

    llm_result: dict[str, Any] | None = None
    generation_mode = "structured_fallback"

    provider = cfg.llm_provider
    if provider in ("auto", "gemini") and cfg.gemini_api_key:
        llm_result = _call_gemini(prompt, cfg.gemini_api_key, cfg.gemini_model)
        if llm_result:
            generation_mode = f"gemini:{cfg.gemini_model}"

    if llm_result is None and provider in ("auto", "openai") and cfg.openai_api_key:
        llm_result = _call_openai(prompt, cfg.openai_api_key, cfg.openai_model)
        if llm_result:
            generation_mode = f"openai:{cfg.openai_model}"

    narrative = (
        llm_result
        if llm_result and isinstance(llm_result.get("headline"), str)
        else _build_deterministic_narrative(vb_data, dol_data, spotlights, grouped, signals)
    )

    sections = []
    track_summaries = narrative.get("track_summaries") or {}
    for key, title, _ in TRACK_GROUPS:
        items = [s.to_dict() for s in grouped.get(key, [])]
        sections.append(
            {
                "id": key,
                "title": title,
                "summary": track_summaries.get(key, ""),
                "items": items,
            }
        )

    latest_vb = vb_data["latest"]
    return {
        "issue_id": issue_id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "generation_mode": generation_mode,
        "profile_snapshot": {
            "name": cfg.profile.name,
            "chargeability": cfg.profile.chargeability,
            "focus_chargeabilities": focus_countries,
            "primary_eb_category": cfg.profile.primary_eb_category,
            "priority_date": cfg.profile.priority_date,
            "tracked_visas": cfg.profile.tracked_visas,
        },
        "headline": narrative.get("headline", f"US Tech Immigration Weekly Digest — {issue_id}"),
        "executive_summary": narrative.get("executive_summary", ""),
        "top_takeaways": narrative.get("top_takeaways", []),
        "action_checklist": narrative.get("action_checklist", []),
        "country_spotlights": spotlights,
        "visa_bulletin_highlight": {
            "label": latest_vb["label"],
            "month": latest_vb["month"],
            "uscis_chart": latest_vb["uscis_chart"],
            "source_url": latest_vb["source_url"],
            "final_action": latest_vb["final_action"],
            "dates_for_filing": latest_vb["dates_for_filing"],
            "notable_moves": vb_data["notable_moves"],
            "notes": latest_vb.get("notes", []),
        },
        "dol_highlight": dol_data.to_dict(),
        "sections": sections,
        "stats": {
            "total_signals": len(signals),
            "official_count": sum(1 for s in signals if s.source_type == "official"),
            "law_firm_count": sum(1 for s in signals if s.source_type == "law_firm"),
            "news_count": sum(1 for s in signals if s.source_type == "news"),
            "community_count": sum(1 for s in signals if s.source_type == "community"),
            "india_signals": sum(1 for s in signals if "INDIA" in (s.region_tags or [])),
            "china_signals": sum(1 for s in signals if "CHINA" in (s.region_tags or [])),
        },
    }
