"""Markdown archive renderer, multi-country editorial HTML email renderer, and Resend/SMTP delivery."""

from __future__ import annotations

import html
import json
import smtplib
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any

from pipeline.config import RuntimeConfig


def render_digest_markdown(digest: dict[str, Any], dashboard_url: str = "") -> str:
    """Render a structured multi-country weekly digest to clean GitHub-flavored Markdown."""
    vb = digest["visa_bulletin_highlight"]
    dol = digest["dol_highlight"]
    spotlights = digest.get("country_spotlights", [])

    lines: list[str] = [
        f"# {digest['headline']}",
        "",
        f"**Issue:** `{digest['issue_id']}` · **Generated:** {digest['generated_at'][:10]} · **Coverage:** ROW, India, China, Mexico & Philippines · **Mode:** `{digest['generation_mode']}`",
        "",
        "## Executive Summary",
        "",
        digest["executive_summary"],
        "",
        "## Key Takeaways",
        "",
    ]
    for bullet in digest.get("top_takeaways", []):
        lines.append(f"- {bullet}")

    lines.extend(
        [
            "",
            f"## Visa Bulletin Snapshot — {vb['label']}",
            "",
            f"- **USCIS I-485 Chart:** {vb['uscis_chart']}",
            f"- **Official Source:** {vb['source_url']}",
            "",
            "### Final Action Dates (Approval)",
            "",
            "| Category | ROW | China | India | Mexico | Philippines |",
            "| :--- | :--- | :--- | :--- | :--- | :--- |",
        ]
    )

    for cat in ("EB-1", "EB-2", "EB-3", "EB-5"):
        fa = vb["final_action"].get(cat, {})
        label = "EB-5 Unreserved" if cat == "EB-5" else cat
        lines.append(
            f"| **{label}** | `{fa.get('ROW', '—')}` | `{fa.get('CHINA', '—')}` | `{fa.get('INDIA', '—')}` | `{fa.get('MEXICO', '—')}` | `{fa.get('PHILIPPINES', '—')}` |"
        )
    lines.append("| **EB-5 Set-Asides (Rural 20% / TEA 10% / Infra 2%)** | `C` | `C` | `C` | `C` | `C` |")

    lines.extend(
        [
            "",
            "### Dates for Filing (I-485 Submission)",
            "",
            "| Category | ROW | China | India | Mexico | Philippines |",
            "| :--- | :--- | :--- | :--- | :--- | :--- |",
        ]
    )

    for cat in ("EB-1", "EB-2", "EB-3", "EB-5"):
        dff = vb["dates_for_filing"].get(cat, {})
        label = "EB-5 Unreserved" if cat == "EB-5" else cat
        lines.append(
            f"| **{label}** | `{dff.get('ROW', '—')}` | `{dff.get('CHINA', '—')}` | `{dff.get('INDIA', '—')}` | `{dff.get('MEXICO', '—')}` | `{dff.get('PHILIPPINES', '—')}` |"
        )
    lines.append("| **EB-5 Set-Asides (Rural / TEA / Infra)** | `C` | `C` | `C` | `C` | `C` |")

    if spotlights:
        lines.extend(["", "## Country-by-Country Briefs", ""])
        for sp in spotlights:
            lines.append(f"- **{sp['label']}:** {sp['summary']}")

    if vb.get("notes"):
        lines.append("")
        for note in vb["notes"]:
            lines.append(f"> {note}")

    lines.extend(["", f"## DOL FLAG Processing Times (as of {dol.get('as_of_label', 'N/A')})", ""])
    perm_days = dol.get("perm_analyst_days") or {}
    pwd = dol.get("pwd_queues") or {}
    if perm_days:
        parts = [f"{k}: **{v} days**" for k, v in perm_days.items()]
        lines.append(f"- **PERM Analyst Review:** {' · '.join(parts)}")
    if "PERM" in pwd:
        lines.append(
            f"- **PERM Prevailing Wage (OEWS):** {pwd['PERM'].get('oews_receipt_date', 'N/A')}"
        )
    if "H-1B" in pwd:
        lines.append(
            f"- **H-1B Prevailing Wage (OEWS):** {pwd['H-1B'].get('oews_receipt_date', 'N/A')}"
        )

    lines.extend(["", "## Weekly Signals by Visa Track", ""])
    for section in digest.get("sections", []):
        lines.append(f"### {section['title']}")
        lines.append("")
        if section.get("summary"):
            lines.append(section["summary"])
            lines.append("")
        for item in section.get("items", []):
            tags = " ".join(f"`{t}`" for t in item.get("visa_tags", [])[:3])
            pub = (item.get("published_at") or "")[:10]
            lines.append(f"- **[{item['title']}]({item['url']})** — *{item['source']}* ({pub}) {tags}")
            if item.get("summary"):
                lines.append(f"  > {item['summary']}")
        lines.append("")

    if digest.get("action_checklist"):
        lines.append("## Weekly Action Checklist")
        lines.append("")
        for action in digest["action_checklist"]:
            lines.append(f"- [ ] {action}")
        lines.append("")

    if dashboard_url:
        lines.append("---")
        lines.append(f"Open interactive tracker & archive: {dashboard_url}")
        lines.append("")

    lines.append("*Informational briefing compiled from public sources — not legal advice.*")
    return "\n".join(lines) + "\n"


def render_digest_html(digest: dict[str, Any], dashboard_url: str = "") -> str:
    """Render a clean, multi-country, email-client-safe editorial HTML briefing."""
    vb = digest["visa_bulletin_highlight"]
    dol = digest["dol_highlight"]
    spotlights = digest.get("country_spotlights", [])

    esc = html.escape

    takeaways_html = "".join(
        f'<li style="margin:0 0 8px 0;color:#1F2933;line-height:1.55;">{esc(b)}</li>'
        for b in digest.get("top_takeaways", [])
    )

    def _build_vb_rows(chart_key: str) -> str:
        rows = []
        for cat in ("EB-1", "EB-2", "EB-3", "EB-5"):
            row_data = vb[chart_key].get(cat, {})
            label = "EB-5 Unres." if cat == "EB-5" else cat
            rows.append(
                '<tr style="border-bottom:1px solid #E5E1D8;">'
                f'<td style="padding:8px 8px;font-weight:700;color:#121820;">{esc(label)}</td>'
                f'<td style="padding:8px 8px;font-family:monospace;color:#1A365D;">{esc(str(row_data.get("ROW", "—")))}</td>'
                f'<td style="padding:8px 8px;font-family:monospace;color:#121820;">{esc(str(row_data.get("CHINA", "—")))}</td>'
                f'<td style="padding:8px 8px;font-family:monospace;color:#121820;">{esc(str(row_data.get("INDIA", "—")))}</td>'
                f'<td style="padding:8px 8px;font-family:monospace;color:#525D6A;">{esc(str(row_data.get("MEXICO", "—")))}</td>'
                f'<td style="padding:8px 8px;font-family:monospace;color:#525D6A;">{esc(str(row_data.get("PHILIPPINES", "—")))}</td>'
                "</tr>"
            )
        rows.append(
            '<tr style="border-bottom:1px solid #E5E1D8;background:#F4F9F6;">'
            '<td style="padding:8px 8px;font-weight:700;color:#166534;">EB-5 Set-Aside</td>'
            '<td style="padding:8px 8px;font-family:monospace;color:#166534;font-weight:700;">C</td>'
            '<td style="padding:8px 8px;font-family:monospace;color:#166534;font-weight:700;">C</td>'
            '<td style="padding:8px 8px;font-family:monospace;color:#166534;font-weight:700;">C</td>'
            '<td style="padding:8px 8px;font-family:monospace;color:#166534;font-weight:700;">C</td>'
            '<td style="padding:8px 8px;font-family:monospace;color:#166534;font-weight:700;">C</td>'
            "</tr>"
        )
        return "".join(rows)

    spotlights_html = "".join(
        f'<div style="padding:10px 14px;margin-bottom:8px;background:#FCFBF9;border:1px solid #E5E1D8;border-radius:4px;">'
        f'<div style="font-weight:700;font-size:13px;color:#1A365D;margin-bottom:3px;">{esc(sp["label"])}</div>'
        f'<div style="font-size:13px;color:#3E4C59;line-height:1.5;">{esc(sp["summary"])}</div>'
        f"</div>"
        for sp in spotlights[:3]
    )

    perm_90 = (dol.get("perm_analyst_days") or {}).get("Last 90 Days", "—")
    perm_pwd = (dol.get("pwd_queues") or {}).get("PERM", {}).get("oews_receipt_date", "—")
    h1b_pwd = (dol.get("pwd_queues") or {}).get("H-1B", {}).get("oews_receipt_date", "—")

    sections_html = []
    for section in digest.get("sections", []):
        items_li = []
        for item in section.get("items", []):
            tags_span = " ".join(
                f'<span style="display:inline-block;padding:1px 6px;margin-right:4px;font-size:11px;background:#F1EFE9;color:#1A365D;border-radius:3px;">{esc(t)}</span>'
                for t in item.get("visa_tags", [])[:3]
            )
            pub = esc((item.get("published_at") or "")[:10])
            summary_block = (
                f'<div style="font-size:13px;color:#525D6A;margin-top:3px;line-height:1.45;">{esc(item["summary"])}</div>'
                if item.get("summary")
                else ""
            )
            items_li.append(
                f'<div style="padding:10px 0;border-bottom:1px solid #EFECE6;">'
                f'<a href="{esc(item["url"])}" style="color:#1A365D;text-decoration:none;font-weight:600;font-size:14px;line-height:1.4;">{esc(item["title"])}</a>'
                f'<div style="margin-top:4px;font-size:12px;color:#64748B;">{esc(item["source"])} · {pub} &nbsp;{tags_span}</div>'
                f"{summary_block}"
                f"</div>"
            )
        if not items_li:
            items_li.append(
                '<p style="font-size:13px;color:#64748B;margin:6px 0;">No major new alerts in this window.</p>'
            )

        sections_html.append(
            f'<div style="margin-top:26px;">'
            f'<h2 style="font-family:Georgia,serif;font-size:18px;color:#121820;margin:0 0 6px 0;border-bottom:2px solid #121820;padding-bottom:5px;">{esc(section["title"])}</h2>'
            f'<p style="font-size:14px;color:#3E4C59;margin:8px 0 10px 0;line-height:1.55;">{esc(section.get("summary", ""))}</p>'
            f'{"".join(items_li)}'
            f"</div>"
        )

    checklist_html = "".join(
        f'<li style="margin:0 0 6px 0;color:#1F2933;font-size:14px;line-height:1.5;">{esc(c)}</li>'
        for c in digest.get("action_checklist", [])
    )

    cta_html = (
        f'<div style="margin-top:24px;text-align:center;">'
        f'<a href="{esc(dashboard_url)}" style="display:inline-block;background:#1A365D;color:#FFFFFF;text-decoration:none;padding:11px 22px;border-radius:5px;font-size:14px;font-weight:600;">Open Interactive Tracker &amp; Priority Date Checker →</a>'
        f"</div>"
        if dashboard_url
        else ""
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{esc(digest['headline'])}</title>
</head>
<body style="margin:0;padding:0;background:#F8F7F4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#121820;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8F7F4;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="660" cellspacing="0" cellpadding="0" style="max-width:660px;width:100%;background:#FFFFFF;border:1px solid #E5E1D8;border-radius:6px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px 32px;border-bottom:3px solid #1A365D;background:#FCFBF9;">
              <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#525D6A;font-weight:600;">
                US Tech Immigration Weekly Digest · Issue {esc(digest['issue_id'])}
              </div>
              <h1 style="font-family:Georgia,'Times New Roman',serif;font-size:25px;line-height:1.25;margin:10px 0 10px 0;color:#121820;font-weight:700;">
                {esc(digest['headline'])}
              </h1>
              <div style="font-size:13px;color:#525D6A;">
                Coverage: <strong>ROW · India · China · Mexico · Philippines</strong> · H-1B, H-4 EAD, F-1/OPT, Day 1 CPT, J-1, L-1, O-1, EB-1/2/3/5 &amp; PERM
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px;">
              <p style="font-size:15px;line-height:1.65;color:#1F2933;margin:0 0 18px 0;">
                {esc(digest['executive_summary'])}
              </p>

              <div style="background:#F8F7F4;border-left:3px solid #1A365D;padding:14px 18px;margin:0 0 24px 0;">
                <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;font-weight:700;color:#1A365D;margin-bottom:8px;">Key Takeaways</div>
                <ul style="margin:0;padding-left:18px;font-size:14px;">{takeaways_html}</ul>
              </div>

              <h2 style="font-family:Georgia,serif;font-size:18px;color:#121820;margin:0 0 8px 0;border-bottom:2px solid #121820;padding-bottom:5px;">
                Visa Bulletin — {esc(vb['label'])} (All Chargeabilities)
              </h2>
              <div style="font-size:13px;color:#525D6A;margin-bottom:10px;">
                USCIS I-485 Filing Chart: <strong style="color:#166534;">{esc(vb['uscis_chart'])}</strong>
              </div>

              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#525D6A;margin:10px 0 4px;">Final Action Dates</div>
              <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:12px;margin-bottom:14px;">
                <thead>
                  <tr style="background:#F1EFE9;text-align:left;border-bottom:1px solid #D8D2C5;">
                    <th style="padding:7px 8px;">Track</th>
                    <th style="padding:7px 8px;">ROW</th>
                    <th style="padding:7px 8px;">China</th>
                    <th style="padding:7px 8px;">India</th>
                    <th style="padding:7px 8px;">Mexico</th>
                    <th style="padding:7px 8px;">Philippines</th>
                  </tr>
                </thead>
                <tbody>{_build_vb_rows('final_action')}</tbody>
              </table>

              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#525D6A;margin:10px 0 4px;">Dates for Filing</div>
              <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:12px;margin-bottom:16px;">
                <thead>
                  <tr style="background:#F1EFE9;text-align:left;border-bottom:1px solid #D8D2C5;">
                    <th style="padding:7px 8px;">Track</th>
                    <th style="padding:7px 8px;">ROW</th>
                    <th style="padding:7px 8px;">China</th>
                    <th style="padding:7px 8px;">India</th>
                    <th style="padding:7px 8px;">Mexico</th>
                    <th style="padding:7px 8px;">Philippines</th>
                  </tr>
                </thead>
                <tbody>{_build_vb_rows('dates_for_filing')}</tbody>
              </table>

              <div style="margin:16px 0;">{spotlights_html}</div>

              <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:18px 0 8px 0;background:#FCFBF9;border:1px solid #E5E1D8;">
                <tr>
                  <td style="padding:12px 14px;width:33%;border-right:1px solid #E5E1D8;">
                    <div style="font-size:11px;text-transform:uppercase;color:#64748B;letter-spacing:0.06em;">PERM Review (90d)</div>
                    <div style="font-size:18px;font-weight:700;font-family:monospace;color:#121820;margin-top:3px;">{esc(str(perm_90))} days</div>
                  </td>
                  <td style="padding:12px 14px;width:33%;border-right:1px solid #E5E1D8;">
                    <div style="font-size:11px;text-transform:uppercase;color:#64748B;letter-spacing:0.06em;">PERM PWD (OEWS)</div>
                    <div style="font-size:16px;font-weight:700;font-family:monospace;color:#121820;margin-top:4px;">{esc(str(perm_pwd))}</div>
                  </td>
                  <td style="padding:12px 14px;width:33%;">
                    <div style="font-size:11px;text-transform:uppercase;color:#64748B;letter-spacing:0.06em;">H-1B PWD (OEWS)</div>
                    <div style="font-size:16px;font-weight:700;font-family:monospace;color:#121820;margin-top:4px;">{esc(str(h1b_pwd))}</div>
                  </td>
                </tr>
              </table>

              {''.join(sections_html)}

              <div style="margin-top:26px;background:#F8F7F4;border:1px solid #E5E1D8;padding:16px 20px;border-radius:4px;">
                <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;font-weight:700;color:#121820;margin-bottom:8px;">Weekly Checklist</div>
                <ul style="margin:0;padding-left:18px;">{checklist_html}</ul>
              </div>

              {cta_html}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background:#F1EFE9;font-size:12px;color:#525D6A;line-height:1.5;border-top:1px solid #E5E1D8;">
              Automated weekly briefing compiled from U.S. DOS, DOL FLAG, Federal Register, immigration law firms, and tech community feeds. Informational only — not legal advice.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""


def send_digest_email(
    cfg: RuntimeConfig,
    digest: dict[str, Any],
    markdown_body: str,
    html_body: str,
) -> dict[str, Any]:
    """Send weekly digest via Resend API or SMTP depending on configuration."""
    provider = cfg.email_provider
    if provider == "none" or not cfg.email_to:
        return {"sent": False, "provider": "none", "reason": "Email delivery disabled or EMAIL_TO unset."}

    subject = f"{cfg.digest.email_subject_prefix} {digest['issue_id']} — {digest['headline']}"
    recipients = [addr.strip() for addr in cfg.email_to.split(",") if addr.strip()]

    if provider == "resend":
        if not cfg.resend_api_key or not cfg.email_from:
            return {"sent": False, "provider": "resend", "reason": "Missing RESEND_API_KEY or EMAIL_FROM."}
        payload = {
            "from": cfg.email_from,
            "to": recipients,
            "subject": subject,
            "html": html_body,
            "text": markdown_body,
        }
        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {cfg.resend_api_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                resp_json = json.loads(resp.read().decode("utf-8"))
            return {"sent": True, "provider": "resend", "id": resp_json.get("id")}
        except Exception as exc:
            return {"sent": False, "provider": "resend", "reason": str(exc)}

    if provider == "smtp":
        if not cfg.smtp_user or not cfg.smtp_password:
            return {"sent": False, "provider": "smtp", "reason": "Missing SMTP_USER or SMTP_PASSWORD."}
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = cfg.email_from or cfg.smtp_user
        msg["To"] = ", ".join(recipients)
        msg.attach(MIMEText(markdown_body, "plain", "utf-8"))
        msg.attach(MIMEText(html_body, "html", "utf-8"))
        try:
            with smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, timeout=15) as server:
                server.starttls()
                server.login(cfg.smtp_user, cfg.smtp_password)
                server.sendmail(msg["From"], recipients, msg.as_string())
            return {"sent": True, "provider": "smtp", "recipients": len(recipients)}
        except Exception as exc:
            return {"sent": False, "provider": "smtp", "reason": str(exc)}

    return {"sent": False, "provider": provider, "reason": f"Unsupported EMAIL_PROVIDER: {provider}"}
