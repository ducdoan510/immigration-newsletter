"""Configuration loader for profile.yaml and environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = REPO_ROOT / "config" / "profile.yaml"
DATA_DIR = REPO_ROOT / "data"
DIGESTS_DIR = DATA_DIR / "digests"


@dataclass
class ProfileConfig:
    name: str = "US Tech Immigration Digest — All Tracks"
    chargeability: str = "ALL"
    focus_chargeabilities: list[str] = field(
        default_factory=lambda: ["ROW", "INDIA", "CHINA", "MEXICO", "PHILIPPINES"]
    )
    primary_eb_category: str = "EB-2"
    priority_date: str = ""
    tracked_visas: list[str] = field(
        default_factory=lambda: [
            "H-1B",
            "H-4 EAD",
            "F-1",
            "Day 1 CPT",
            "J-1",
            "L-1",
            "O-1",
            "EB-1",
            "EB-2",
            "EB-3",
            "EB-5",
            "PERM",
            "Policy",
        ]
    )


@dataclass
class DigestConfig:
    lookback_days: int = 14
    max_featured_stories: int = 16
    max_feed_items: int = 120
    email_subject_prefix: str = "[US Tech Immigration Digest]"


@dataclass
class RuntimeConfig:
    profile: ProfileConfig = field(default_factory=ProfileConfig)
    digest: DigestConfig = field(default_factory=DigestConfig)
    llm_provider: str = "auto"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    email_provider: str = "none"
    email_from: str = ""
    email_to: str = ""
    resend_api_key: str = ""
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    dashboard_url: str = "https://ducdoan510.github.io/immigration-newsletter/"


def _load_dotenv(env_path: Path) -> None:
    """Load simple KEY=VALUE lines from .env if present (without overriding env)."""
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def _parse_simple_yaml(text: str) -> dict[str, Any]:
    """Minimal pure-stdlib YAML parser supporting nested mappings and string lists."""
    try:
        import yaml  # type: ignore

        loaded = yaml.safe_load(text)
        return loaded if isinstance(loaded, dict) else {}
    except ImportError:
        pass

    result: dict[str, Any] = {}
    current_section: dict[str, Any] | None = None
    current_list_key: str | None = None

    for raw_line in text.splitlines():
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue

        indent = len(raw_line) - len(raw_line.lstrip(" "))
        if indent == 0 and stripped.endswith(":"):
            section_name = stripped[:-1].strip()
            result[section_name] = {}
            current_section = result[section_name]
            current_list_key = None
            continue

        if stripped.startswith("- ") and current_section is not None and current_list_key:
            item = stripped[2:].strip().strip('"').strip("'")
            current_section[current_list_key].append(item)
            continue

        if ":" in stripped and current_section is not None:
            key, raw_val = stripped.split(":", 1)
            key = key.strip()
            val = raw_val.strip()
            if not val:
                current_section[key] = []
                current_list_key = key
            else:
                current_list_key = None
                if (val.startswith('"') and val.endswith('"')) or (
                    val.startswith("'") and val.endswith("'")
                ):
                    current_section[key] = val[1:-1]
                elif val.isdigit():
                    current_section[key] = int(val)
                elif val.lower() in ("true", "false"):
                    current_section[key] = val.lower() == "true"
                else:
                    current_section[key] = val

    return result


def load_config(config_path: Path | None = None) -> RuntimeConfig:
    """Load profile.yaml plus optional .env and environment variables."""
    _load_dotenv(REPO_ROOT / ".env")
    path = config_path or DEFAULT_CONFIG_PATH

    raw: dict[str, Any] = {}
    if path.exists():
        raw = _parse_simple_yaml(path.read_text(encoding="utf-8"))

    prof_raw = raw.get("profile", {}) if isinstance(raw.get("profile"), dict) else {}
    dig_raw = raw.get("digest", {}) if isinstance(raw.get("digest"), dict) else {}

    profile = ProfileConfig(
        name=str(prof_raw.get("name", ProfileConfig.name)),
        chargeability=str(prof_raw.get("chargeability", ProfileConfig.chargeability)).upper(),
        focus_chargeabilities=[
            str(c).upper()
            for c in (
                prof_raw.get("focus_chargeabilities") or ProfileConfig().focus_chargeabilities
            )
        ],
        primary_eb_category=str(
            prof_raw.get("primary_eb_category", ProfileConfig.primary_eb_category)
        ).upper(),
        priority_date=str(prof_raw.get("priority_date", "") or "").strip(),
        tracked_visas=list(prof_raw.get("tracked_visas") or ProfileConfig().tracked_visas),
    )

    digest = DigestConfig(
        lookback_days=int(dig_raw.get("lookback_days", DigestConfig.lookback_days)),
        max_featured_stories=int(
            dig_raw.get("max_featured_stories", DigestConfig.max_featured_stories)
        ),
        max_feed_items=int(dig_raw.get("max_feed_items", DigestConfig.max_feed_items)),
        email_subject_prefix=str(
            dig_raw.get("email_subject_prefix", DigestConfig.email_subject_prefix)
        ),
    )

    return RuntimeConfig(
        profile=profile,
        digest=digest,
        llm_provider=os.getenv("LLM_PROVIDER", "auto").strip().lower(),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
        openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
        openai_model=os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip(),
        email_provider=os.getenv("EMAIL_PROVIDER", "none").strip().lower(),
        email_from=os.getenv("EMAIL_FROM", "").strip(),
        email_to=os.getenv("EMAIL_TO", "").strip(),
        resend_api_key=os.getenv("RESEND_API_KEY", "").strip(),
        smtp_host=os.getenv("SMTP_HOST", "smtp.gmail.com").strip(),
        smtp_port=int(os.getenv("SMTP_PORT", "587") or 587),
        smtp_user=os.getenv("SMTP_USER", "").strip(),
        smtp_password=os.getenv("SMTP_PASSWORD", "").strip(),
        dashboard_url=os.getenv(
            "DASHBOARD_URL", "https://ducdoan510.github.io/immigration-newsletter/"
        ).strip(),
    )
