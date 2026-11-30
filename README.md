# US Tech Immigration Tracker & Weekly Digest

An automated intelligence briefing and interactive web tracker for **US tech & employment-based immigration** — designed for a global readership across **Rest of World (ROW), India, China, Mexico, and Philippines**, covering the **Visa Bulletin** (EB-1 / EB-2 / EB-3 / EB-4 / EB-5), **DOL FLAG PERM & Prevailing Wage processing times**, **Federal Register rulemaking**, **immigration law firm alerts**, and **tech community signals** across **H-1B, H-4 EAD, F-1/OPT, Day 1 CPT, J-1, L-1, O-1, EB-1, EB-2/NIW, EB-3, EB-5, and PERM**.

---

## What's Inside

1. **Automated Weekly Digest Pipeline (`pipeline/`)**
   - **Zero mandatory third-party runtime dependencies** (Python 3.12 standard library).
   - **Live data collectors:**
     - **U.S. Department of State Visa Bulletin** (`pipeline/collectors/visa_bulletin.py`): tracks Final Action Dates & Dates for Filing across all 5 chargeability columns, computes month-over-month deltas, 12-month velocity, cutoff backlog gaps, and EB-2 vs EB-3 downgrade/upgrade spreads (key for India & China).
     - **DOL FLAG Processing Times** (`pipeline/collectors/dol_flag.py`): live parser for PERM Analyst Review average days (30/90/180-day), Prevailing Wage Determination (PWD) receipt-month queues (PERM & H-1B), and remaining backlog volume.
     - **Federal Register API v1** (`pipeline/collectors/federal_register.py`): tracks official USCIS, DHS, DOL ETA, DOS, and ICE rules and notices.
     - **Law Firm Alerts, Curated News & Hacker News** (`pipeline/collectors/news_feeds.py`): Murthy Law Firm, BAL Global, Visa Lawyer Blog, Immigration Impact, curated Google News RSS streams (H-1B, H-4 EAD, F-1/STEM OPT, Day 1 CPT & RFE Watch, J-1, L-1, O-1, EB-1/NIW, India & China green card backlogs & visa stamping), and Hacker News Algolia API.
   - **Visa & Region Classification** (`pipeline/collectors/tagger.py`): auto-tags every signal by visa track (`H-1B`, `H-4 EAD`, `F-1`, `Day 1 CPT`, `J-1`, `L-1`, `O-1`, `EB-1`, `EB-2`, `EB-3`, `EB-5`, `PERM`, `Visa Bulletin`, `Policy`) and region (`INDIA`, `CHINA`, `MEXICO`, `PHILIPPINES`, `ALL`).
   - **LLM Summarization + Fallback** (`pipeline/summarizer.py`): supports **Gemini** or **OpenAI** API keys for multi-country executive synthesis, with a grounded deterministic fallback including per-country spotlights when no API key is configured.
   - **Email Delivery & Archive** (`pipeline/emailer.py`): exports Markdown (`.md`), structured JSON (`.json`), and responsive multi-country editorial HTML email (`.html`) into `data/digests/`, and delivers via **Resend** or **SMTP**.

2. **Interactive Web Dashboard (`web/`)**
   - **Masthead Country Switcher**: switch between **All Countries**, **ROW**, **India**, **China**, **Mexico**, and **Philippines** in one click.
   - **Weekly Briefing**: global or country-focused KPI strip, country spotlight cards (ROW, India, China, Mexico, Philippines), track-by-track highlights, DOL FLAG PERM backlog chart, and an in-app **Email HTML Preview** modal.
   - **Visa Bulletin Tracker**: interactive Final Action & Dates for Filing tables with MoM delta badges, live **Priority Date Checker**, 5-country **Backlog Gap & EB-2 vs EB-3 Spread Table**, and an SVG **12-Month Progression Chart** (comparing ROW, China & India side-by-side or zooming into a single country).
   - **Live Signal Feed**: search and filter by Region (`India`, `China`, `Mexico`, `Philippines`), Source Type, and Visa Track (`H-1B`, `H-4 EAD`, `F-1`, `Day 1 CPT`, `J-1`, `L-1`, `O-1`, `EB-1`, `EB-2`, `EB-3`, `EB-5`, `PERM`, `Policy`).
   - **Digest Archive**: browse past weekly issues with Email HTML and Markdown views.

3. **GitHub Actions Automation (`.github/workflows/`)**
   - `weekly-digest.yml`: runs every Sunday at 15:00 UTC (and on-demand via `workflow_dispatch`), refreshes `data/`, commits the new weekly issue, and emails subscribers automatically.
   - `deploy-pages.yml`: builds `web/` and deploys the live dashboard to GitHub Pages whenever `web/` or `data/` updates.

---

## Quick Start (Local)

### 1. Run the weekly digest pipeline

```bash
# Optional: copy .env.example to .env and add GEMINI_API_KEY / OPENAI_API_KEY / RESEND_API_KEY
cp .env.example .env

# Run collectors and generate this week's digest (Markdown, JSON, HTML email)
python3 -m pipeline.run_digest

# Run and also deliver email (requires EMAIL_PROVIDER=resend or smtp in .env)
python3 -m pipeline.run_digest --send-email

# Run pipeline unit tests
python3 -m unittest discover -s pipeline/tests -v
```

### 2. Run the interactive web dashboard

```bash
cd web
npm install
npm run dev
```

`npm run dev` and `npm run build` automatically sync `../data/` into `web/public/data/` so the UI always displays your latest snapshot and digest archive.

---

## Customizing Your Profile

Edit [`config/profile.yaml`](config/profile.yaml) to configure your default edition lens (`ALL` for multi-country readership, or `ROW` / `INDIA` / `CHINA` / `MEXICO` / `PHILIPPINES`), primary EB category, optional priority date, and tracked visa categories:

```yaml
profile:
  name: "US Tech Immigration Digest — All Tracks"
  chargeability: "ALL"          # ALL | ROW | INDIA | CHINA | MEXICO | PHILIPPINES
  focus_chargeabilities:
    - "ROW"
    - "INDIA"
    - "CHINA"
    - "MEXICO"
    - "PHILIPPINES"
  primary_eb_category: "EB-2"   # EB-1 | EB-2 | EB-3 | EB-3-OW | EB-4 | EB-5
  priority_date: ""             # Optional YYYY-MM-DD
  tracked_visas:
    - "H-1B"
    - "H-4 EAD"
    - "F-1"
    - "Day 1 CPT"
    - "J-1"
    - "L-1"
    - "O-1"
    - "EB-1"
    - "EB-2"
    - "EB-3"
    - "EB-5"
    - "PERM"
    - "Policy"
```

---

## Setting Up Automated Weekly Emails & GitHub Pages

1. **Enable GitHub Pages**: In your repo → **Settings → Pages → Source**, select **GitHub Actions**.
2. **Add Repository Secrets** (**Settings → Secrets and variables → Actions → Secrets**):
   - *LLM Summarizer (pick one — optional)*: `GEMINI_API_KEY` or `OPENAI_API_KEY`
   - *Email via Resend*: `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_TO`
   - *Or Email via SMTP*: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`, `EMAIL_TO`
3. **Add Repository Variables** (**Variables** tab):
   - `EMAIL_PROVIDER`: `resend` or `smtp` (defaults to `none` if omitted)
   - `LLM_PROVIDER`: `auto`, `gemini`, or `openai`
4. **Trigger a test run**: Go to **Actions → Weekly Immigration Digest → Run workflow**.

---

*Disclaimer: This project aggregates public U.S. government data, law firm publications, and news for personal informational tracking only. It does not constitute legal advice.*
