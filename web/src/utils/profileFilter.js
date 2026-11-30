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

/**
 * Build concise, profile-focused briefing copy (headline, executive summary, key takeaways, checklist).
 */
export function buildProfileBriefingCopy(snapshot, profile, filteredSignals) {
  const digest = snapshot.latest_digest;
  const vb = snapshot.visa_bulletin;
  const dol = snapshot.dol_flag;
  const charge = profile.chargeability || 'ALL';
  const trackedSet = new Set(profile.tracked_visas || []);
  const allVisasSelected = trackedSet.size >= SPECIFIC_VISA_TAGS.size;

  // Use the full pre-generated editorial copy only when viewing All Countries + All Tracks
  if (charge === 'ALL' && allVisasSelected) {
    return {
      headline: digest.headline,
      executiveSummary: digest.executive_summary,
      takeaways: digest.top_takeaways || [],
      checklist: digest.action_checklist || [],
    };
  }

  const dosCountry = resolveDosCountry(charge);
  const label = charge === 'ALL' ? 'All Countries' : COUNTRY_LABELS[charge] || charge;
  const primaryCat = profile.primary_eb_category || 'EB-2';
  const analytics = vb.backlog_analytics?.by_country?.[dosCountry];
  const primaryStats = analytics?.categories?.[primaryCat];
  const faVal = vb.latest.final_action?.[primaryCat]?.[dosCountry];
  const dffVal = vb.latest.dates_for_filing?.[primaryCat]?.[dosCountry];
  const eb1Val = vb.latest.final_action?.['EB-1']?.[dosCountry];
  const eb3Val = vb.latest.final_action?.['EB-3']?.[dosCountry];
  const eb5Val = vb.latest.final_action?.['EB-5']?.[dosCountry];
  const perm90 = dol?.perm_analyst_days?.['Last 90 Days'];
  const permPwd = dol?.pwd_queues?.PERM?.oews_receipt_date;
  const h1bPwd = dol?.pwd_queues?.['H-1B']?.oews_receipt_date;

  const selectedTrackList = Array.from(trackedSet).join(', ');
  const rowNote =
    charge === 'VIETNAM'
      ? 'Vietnam uses the DOS Rest of World (ROW) Visa Bulletin column across all EB categories.'
      : '';

  const headline =
    charge === 'ALL'
      ? `${vb.latest.label} Briefing — Filtered to ${trackedSet.size} Visa Track${trackedSet.size === 1 ? '' : 's'}`
      : `${label} Brief — ${vb.latest.label} ${primaryCat} at ${formatCutoff(faVal)} (${vb.latest.uscis_chart})`;

  const executiveSummary = [
    `Scoped to ${label} (${selectedTrackList}).`,
    rowNote,
    `For ${vb.latest.label}, USCIS accepts ${vb.latest.uscis_chart} — putting ${primaryCat} at ${formatCutoff(dffVal)} for filing and ${formatCutoff(faVal)} for final action (${primaryStats?.backlog_label || '—'} gap).`,
    perm90 && (trackedSet.has('PERM') || trackedSet.has('EB-2') || trackedSet.has('EB-3'))
      ? `DOL PERM Analyst Review averages ${perm90} days (90d avg), with PERM Prevailing Wage processing ${permPwd || '—'}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const takeaways = [
    `${label} (${vb.latest.label}): ${primaryCat} sits at ${formatCutoff(faVal)} Final Action / ${formatCutoff(dffVal)} Dates for Filing (USCIS chart: ${vb.latest.uscis_chart}).`,
  ];

  const otherEbParts = [];
  if (trackedSet.has('EB-1') && primaryCat !== 'EB-1') otherEbParts.push(`EB-1 ${formatCutoff(eb1Val)}`);
  if (trackedSet.has('EB-3') && primaryCat !== 'EB-3') otherEbParts.push(`EB-3 ${formatCutoff(eb3Val)}`);
  if (trackedSet.has('EB-5')) otherEbParts.push(`EB-5 Unres. ${formatCutoff(eb5Val)} / Set-Asides Current`);
  if (otherEbParts.length > 0) {
    takeaways.push(`Other tracked EB cutoffs (${label}): ${otherEbParts.join(' · ')}.`);
  }

  if (analytics?.eb2_vs_eb3?.note && (trackedSet.has('EB-2') || trackedSet.has('EB-3'))) {
    takeaways.push(`EB-2 vs EB-3 (${label}): ${analytics.eb2_vs_eb3.note}`);
  }
  if (perm90 && (trackedSet.has('PERM') || trackedSet.has('H-1B') || trackedSet.has('EB-2') || trackedSet.has('EB-3'))) {
    takeaways.push(
      `DOL FLAG (${dol?.as_of_label || 'Latest'}): PERM Analyst Review at ${perm90} days; PWD (OEWS) processing PERM (${permPwd || '—'}) & H-1B (${h1bPwd || '—'}).`
    );
  }
  const warningNote = (vb.latest.notes || []).find((n) => n.toLowerCase().includes('warning'));
  if (warningNote) {
    takeaways.push(warningNote);
  } else if (filteredSignals[0]) {
    takeaways.push(`Top story [${filteredSignals[0].source}]: ${filteredSignals[0].title}`);
  }

  const checklist = [
    `Check your ${primaryCat} priority date against ${formatCutoff(dffVal)} (${vb.latest.uscis_chart}) for ${label}.`,
  ];
  if (trackedSet.has('PERM') || trackedSet.has('EB-2') || trackedSet.has('EB-3')) {
    checklist.push(
      `Budget DOL Prevailing Wage (${permPwd || 'current queue'}) plus ~${perm90 ? (perm90 / 30.4).toFixed(1) : '10.5'} months for PERM Analyst Review.`
    );
  }
  if (trackedSet.has('EB-5')) {
    checklist.push(
      `EB-5 Set-Asides (Rural, TEA, Infrastructure) remain Current for ${label} — concurrent I-526E + I-485 filing is open.`
    );
  }
  if (
    trackedSet.has('F-1') ||
    trackedSet.has('Day 1 CPT') ||
    trackedSet.has('H-1B') ||
    trackedSet.has('J-1') ||
    trackedSet.has('L-1')
  ) {
    checklist.push(
      `Confirm visa stamp validity, I-94 dates, and SEVIS/CPT or employer compliance ahead of travel.`
    );
  }

  return {
    headline,
    executiveSummary,
    takeaways: takeaways.slice(0, 5),
    checklist,
  };
}
