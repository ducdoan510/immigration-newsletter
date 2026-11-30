import { COUNTRY_LABELS, formatCutoff, resolveDosCountry } from './formatters.js';

export const SPECIFIC_VISA_TAGS = new Set([
  'H-1B',
  'H-4 EAD',
  'F-1',
  'Day 1 CPT',
  'J-1',
  'L-1',
  'O-1',
  'EB-1',
  'EB-2',
  'EB-3',
  'EB-5',
  'PERM',
]);

export const TRACK_GROUP_DEFINITIONS = [
  {
    id: 'green_card_eb',
    shortLabel: 'Green Card & PERM',
    tags: ['EB-1', 'EB-2', 'EB-3', 'PERM', 'Visa Bulletin'],
    triggerVisas: ['EB-1', 'EB-2', 'EB-3', 'PERM'],
  },
  {
    id: 'eb5_investor',
    shortLabel: 'EB-5 Investor',
    tags: ['EB-5'],
    triggerVisas: ['EB-5'],
  },
  {
    id: 'work_visas',
    shortLabel: 'Work Visas',
    tags: ['H-1B', 'H-4 EAD', 'L-1', 'O-1'],
    triggerVisas: ['H-1B', 'H-4 EAD', 'L-1', 'O-1'],
  },
  {
    id: 'student_exchange',
    shortLabel: 'Students & CPT',
    tags: ['F-1', 'Day 1 CPT', 'J-1'],
    triggerVisas: ['F-1', 'Day 1 CPT', 'J-1'],
  },
  {
    id: 'policy_enforcement',
    shortLabel: 'USCIS & Policy',
    tags: ['Policy'],
    triggerVisas: ['Policy'],
  },
];

const SPECIFIC_REGIONS = new Set(['VIETNAM', 'INDIA', 'CHINA', 'MEXICO', 'PHILIPPINES']);

/**
 * Country relevance filter:
 * - ALL: everything passes.
 * - ROW: global/US-wide signals (ALL) pass; country-specific articles (India-only, China-only, etc.) are hidden.
 * - VIETNAM / INDIA / CHINA / MEXICO / PHILIPPINES: matching country OR global/US-wide signals pass;
 *   articles exclusively about *other* countries are hidden.
 */
export function isSignalRelevantToCountry(signal, chargeability) {
  if (!chargeability || chargeability === 'ALL') return true;
  const regions = signal.region_tags && signal.region_tags.length ? signal.region_tags : ['ALL'];
  if (chargeability === 'ROW') {
    return regions.includes('ALL');
  }
  if (regions.includes(chargeability)) return true;
  if (regions.includes('ALL')) return true;
  const onlyOtherCountries = regions.every((r) => SPECIFIC_REGIONS.has(r) && r !== chargeability);
  return !onlyOtherCountries;
}

/**
 * Strict visa relevance filter:
 * - If a signal mentions specific visa categories (e.g., F-1, EB-5, H-1B), at least one of those
 *   specific visas MUST be selected in trackedVisas. Generic 'Policy' will NOT leak unchecked visas.
 * - If a signal is a Visa Bulletin update without a single EB tag, it matches if any EB category is tracked.
 * - If a signal is purely general Policy (no specific visa tags), it matches when 'Policy' is tracked.
 */
export function isSignalRelevantToVisas(signal, trackedVisas) {
  if (!trackedVisas || trackedVisas.length === 0) return true;
  const trackedSet = new Set(trackedVisas);
  const tags = signal.visa_tags || [];

  const specificTags = tags.filter((t) => SPECIFIC_VISA_TAGS.has(t));
  if (specificTags.length > 0) {
    return specificTags.some((t) => trackedSet.has(t));
  }

  if (tags.includes('Visa Bulletin')) {
    return ['EB-1', 'EB-2', 'EB-3', 'EB-5'].some((eb) => trackedSet.has(eb));
  }

  return trackedSet.has('Policy');
}

/**
 * Filter and prioritize signals strictly according to the active Profile.
 */
export function filterSignalsByProfile(signals, profile) {
  const charge = profile?.chargeability || 'ALL';
  const tracked = profile?.tracked_visas || [];

  const matched = (signals || []).filter(
    (s) => isSignalRelevantToCountry(s, charge) && isSignalRelevantToVisas(s, tracked)
  );

  if (charge !== 'ALL' && charge !== 'ROW') {
    return [...matched].sort((a, b) => {
      const aDirect = (a.region_tags || []).includes(charge) ? 1 : 0;
      const bDirect = (b.region_tags || []).includes(charge) ? 1 : 0;
      if (aDirect !== bDirect) return bDirect - aDirect;
      return (b.relevance_score || 0) - (a.relevance_score || 0);
    });
  }

  return matched;
}

/**
 * Pick a concise Top-N executive story list (default 5) diversified across the user's enabled tracks.
 * Keeps Weekly Briefing genuinely brief — full list lives in Signal Feed.
 */
export function pickTopBriefingStories(filteredSignals, profile, maxStories = 5) {
  const trackedSet = new Set(profile?.tracked_visas || []);
  const picked = [];
  const usedIds = new Set();

  // Pass 1: pick the single highest-ranked story from each enabled track group for breadth
  for (const def of TRACK_GROUP_DEFINITIONS) {
    if (!def.triggerVisas.some((v) => trackedSet.has(v))) continue;
    const tagSet = new Set(def.tags);
    const match = filteredSignals.find(
      (s) => !usedIds.has(s.id) && (s.visa_tags || []).some((t) => tagSet.has(t))
    );
    if (match) {
      picked.push({ ...match, _trackLabel: def.shortLabel });
      usedIds.add(match.id);
      if (picked.length >= maxStories) return picked;
    }
  }

  // Pass 2: fill any remaining slots up to maxStories with top-ranked remaining stories
  for (const s of filteredSignals) {
    if (usedIds.has(s.id)) continue;
    const matchedGroup = TRACK_GROUP_DEFINITIONS.find((def) =>
      (s.visa_tags || []).some((t) => def.tags.includes(t))
    );
    picked.push({ ...s, _trackLabel: matchedGroup?.shortLabel || 'Top Signal' });
    usedIds.add(s.id);
    if (picked.length >= maxStories) break;
  }

  return picked;
}

function inferInsight(signal) {
  const titleL = (signal.title || '').toLowerCase();
  const tags = signal.visa_tags || [];
  const primaryTag = tags.find((t) => SPECIFIC_VISA_TAGS.has(t)) || 'Policy';

  if (/\b(injunction|blocks?|blocked|judge|circuit|court|lawsuit)\b/.test(titleL)) {
    return {
      theme: `Court Ruling · ${primaryTag}`,
      why: 'Active litigation directly affects enforcement — verify guidance with your employer or DSO before changing status.',
    };
  }
  if (
    signal.source_type === 'official' ||
    /\b(proposes|proposed rule|final rule|modernizing|removal of|removing deference|fees?)\b/.test(titleL)
  ) {
    return {
      theme: `Federal Rulemaking · ${primaryTag}`,
      why: 'Formal agency rule change — watch effective dates, comment windows, and stricter renewal or recruitment standards.',
    };
  }
  if (/\b(denied|denial|rfe|scrutiny|audit|uphill|battle|restrictions)\b/.test(titleL)) {
    return {
      theme: `Adjudication & Risk · ${primaryTag}`,
      why: 'Signals higher USCIS or legislative scrutiny — strengthen documentation and avoid assuming routine approvals.',
    };
  }
  if (tags.includes('EB-5')) {
    return {
      theme: 'EB-5 Window',
      why: 'RIA reserved set-asides remain Current across all countries, keeping concurrent I-526E + I-485 filing open.',
    };
  }
  return {
    theme: `Policy Watch · ${primaryTag}`,
    why: `Key development tracked from ${signal.source}.`,
  };
}

/**
 * Build story-driven, actionable briefing copy (headline, executive summary, key takeaways, checklist)
 * without repeating raw Visa Bulletin dates or DOL day counts already shown in the KPI Strip.
 */
export function buildProfileBriefingCopy(snapshot, profile, filteredSignals) {
  const digest = snapshot.latest_digest;
  const vb = snapshot.visa_bulletin;
  const dol = snapshot.dol_flag;
  const charge = profile.chargeability || 'ALL';
  const trackedSet = new Set(profile.tracked_visas || []);
  const dosCountry = resolveDosCountry(charge);
  const label = charge === 'ALL' ? 'All Countries' : COUNTRY_LABELS[charge] || charge;
  const primaryCat = profile.primary_eb_category || 'EB-2';
  const analytics = vb.backlog_analytics?.by_country?.[dosCountry];
  const dffVal = vb.latest.dates_for_filing?.[primaryCat]?.[dosCountry];
  const perm90 = dol?.perm_analyst_days?.['Last 90 Days'];
  const permPwd = dol?.pwd_queues?.PERM?.oews_receipt_date;

  // Build up to 4 story-backed Key Takeaways (diverse across visa tracks & themes, skipping generic VB recap spam)
  const takeaways = [];
  const usedTags = new Set();
  const usedTitles = new Set();

  for (const s of filteredSignals) {
    if ((s.visa_tags || []).includes('Visa Bulletin') && s.source_type === 'news') {
      continue;
    }
    const primaryTag = (s.visa_tags || []).find((t) => SPECIFIC_VISA_TAGS.has(t)) || 'Policy';
    const norm = (s.title || '').toLowerCase().slice(0, 40);
    if (usedTitles.has(norm)) continue;
    if (usedTags.has(primaryTag) && takeaways.length >= 2) continue;

    const { theme, why } = inferInsight(s);
    takeaways.push({
      theme,
      headline: s.title,
      why,
      source: s.source,
      url: s.url,
    });
    usedTags.add(primaryTag);
    usedTitles.add(norm);
    if (takeaways.length >= 4) break;
  }

  // Add 1 strategic Visa Bulletin / filing-window takeaway (the "so what", not raw date dump)
  const hasRetrogressionWarning = (vb.latest.notes || []).some((n) =>
    n.toLowerCase().includes('warning')
  );
  if (hasRetrogressionWarning && ['EB-1', 'EB-2', 'EB-3', 'EB-5'].some((eb) => trackedSet.has(eb))) {
    takeaways.push({
      theme: `Filing Window Risk · ${vb.latest.label}`,
      headline: `USCIS kept ${vb.latest.uscis_chart} open this month, while DOS warned retrogression may follow`,
      why:
        charge === 'INDIA' || charge === 'CHINA'
          ? `${analytics?.eb2_vs_eb3?.note || ''} Eligible applicants should file complete I-485 packages now rather than wait.`.trim()
          : 'If your priority date qualifies under the filing chart, submit a complete I-485 now before a potential pullback.',
      source: 'DOS Visa Bulletin',
      url: vb.latest.source_url,
    });
  }

  const allVisasSelected = trackedSet.size >= SPECIFIC_VISA_TAGS.size;
  const leadStory = takeaways[0];
  const headline =
    charge === 'ALL' && allVisasSelected
      ? digest.headline
      : leadStory
      ? `${label} Brief: ${leadStory.headline.length > 74 ? `${leadStory.headline.slice(0, 71).trimEnd()}...` : leadStory.headline}`
      : `${label} Weekly Immigration Brief (${vb.latest.label})`;

  const executiveSummary =
    charge === 'ALL' && allVisasSelected
      ? digest.executive_summary
      : [
          `What matters this week for ${label} across your ${trackedSet.size} tracked visa categories:`,
          leadStory ? `led by "${leadStory.headline}" (${leadStory.source}).` : '',
          charge === 'VIETNAM'
            ? 'Vietnam follows DOS Rest of World (ROW) Visa Bulletin cutoffs, where Dates for Filing remains open alongside a DOS retrogression caution.'
            : `USCIS kept ${vb.latest.uscis_chart} open for ${vb.latest.label}, while court rulings and agency rulemaking drive the biggest practical shifts.`,
        ]
          .filter(Boolean)
          .join(' ');

  const checklist = [
    `If your ${primaryCat} priority date beats ${formatCutoff(dffVal)} (${vb.latest.uscis_chart}), file a complete I-485 now before any DOS retrogression.`,
  ];
  if (trackedSet.has('Policy') || trackedSet.has('H-4 EAD') || trackedSet.has('F-1')) {
    checklist.push(
      'File EAD renewals early (H-4 EAD, OPT, or I-485 EAD) — do not rely on automatic extensions under recent USCIS rulemaking.'
    );
  }
  if (trackedSet.has('PERM') || trackedSet.has('EB-2') || trackedSet.has('EB-3')) {
    checklist.push(
      `Review DOL's proposed PERM labor-market overhaul and plan ~${perm90 ? (perm90 / 30.4).toFixed(1) : '10.5'} mo PERM review on top of PWD (${permPwd || 'current queue'}).`
    );
  }
  if (trackedSet.has('EB-5')) {
    checklist.push(
      `EB-5 Rural, TEA, and Infrastructure set-asides remain Current for ${label} — concurrent I-526E + I-485 filing stays open.`
    );
  }

  return {
    headline,
    executiveSummary,
    takeaways: takeaways.slice(0, 5),
    checklist,
  };
}
