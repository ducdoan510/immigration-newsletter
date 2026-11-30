import { COUNTRY_LABELS, formatCutoff, resolveDosCountry } from './formatters.js';

export const TRACK_GROUP_DEFINITIONS = [
  {
    id: 'green_card_eb',
    title: 'Employment Green Cards, PERM & Visa Bulletin (EB-1 / EB-2 / EB-3)',
    tags: ['EB-1', 'EB-2', 'EB-3', 'PERM', 'Visa Bulletin'],
    triggerVisas: ['EB-1', 'EB-2', 'EB-3', 'PERM'],
  },
  {
    id: 'eb5_investor',
    title: 'EB-5 Investor Green Card & Set-Asides (Unreserved, Rural & TEA)',
    tags: ['EB-5'],
    triggerVisas: ['EB-5'],
  },
  {
    id: 'work_visas',
    title: 'Work Visas & Spousal Work Auth (H-1B, H-4 EAD, L-1 & O-1)',
    tags: ['H-1B', 'H-4 EAD', 'L-1', 'O-1'],
    triggerVisas: ['H-1B', 'H-4 EAD', 'L-1', 'O-1'],
  },
  {
    id: 'student_exchange',
    title: 'Students, Day 1 CPT & Exchange Visitors (F-1, OPT/STEM OPT, Day 1 CPT & J-1)',
    tags: ['F-1', 'Day 1 CPT', 'J-1'],
    triggerVisas: ['F-1', 'Day 1 CPT', 'J-1'],
  },
  {
    id: 'policy_enforcement',
    title: 'Official Policy, Federal Register & Consular Updates',
    tags: ['Policy'],
    triggerVisas: ['Policy'],
  },
];

const SPECIFIC_REGIONS = new Set(['VIETNAM', 'INDIA', 'CHINA', 'MEXICO', 'PHILIPPINES']);

/**
 * Determine whether a signal is relevant to the active Profile's country.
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
  // Exclude articles tagged exclusively to other specific countries
  const onlyOtherCountries = regions.every((r) => SPECIFIC_REGIONS.has(r) && r !== chargeability);
  return !onlyOtherCountries;
}

/**
 * Determine whether a signal matches the user's tracked visa categories.
 */
export function isSignalRelevantToVisas(signal, trackedVisas) {
  if (!trackedVisas || trackedVisas.length === 0) return true;
  const trackedSet = new Set(trackedVisas);
  const tags = signal.visa_tags || [];
  if (tags.some((t) => trackedSet.has(t))) return true;
  // Treat Visa Bulletin signals as relevant if any EB category is tracked
  if (
    tags.includes('Visa Bulletin') &&
    ['EB-1', 'EB-2', 'EB-3', 'EB-5'].some((eb) => trackedSet.has(eb))
  ) {
    return true;
  }
  return false;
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

  // If a specific country is selected, float country-specific stories above general ones while preserving score order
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
 * Build profile-filtered briefing sections directly from filtered signals,
 * keeping existing editorial summaries for matching sections and omitting untracked categories.
 */
export function buildProfileSections(filteredSignals, digestSections, profile) {
  const trackedSet = new Set(profile?.tracked_visas || []);
  const summaryById = Object.fromEntries(
    (digestSections || []).map((sec) => [sec.id, sec.summary || ''])
  );

  const assigned = new Set();
  const sections = [];

  for (const def of TRACK_GROUP_DEFINITIONS) {
    const enabled = def.triggerVisas.some((v) => trackedSet.has(v));
    if (!enabled) continue;

    const tagSet = new Set(def.tags);
    const items = [];
    for (const s of filteredSignals) {
      if (assigned.has(s.id)) continue;
      if ((s.visa_tags || []).some((t) => tagSet.has(t))) {
        items.push(s);
        assigned.add(s.id);
        if (items.length >= 6) break;
      }
    }

    sections.push({
      id: def.id,
      title: def.title,
      summary: summaryById[def.id] || '',
      items,
    });
  }

  return sections;
}

/**
 * Build country-focused takeaways & executive summary when a single country is active,
 * or return the full global digest copy when profile.chargeability === 'ALL'.
 */
export function buildProfileBriefingCopy(snapshot, profile, filteredSignals) {
  const digest = snapshot.latest_digest;
  const vb = snapshot.visa_bulletin;
  const dol = snapshot.dol_flag;
  const charge = profile.chargeability || 'ALL';
  const trackedSet = new Set(profile.tracked_visas || []);

  if (charge === 'ALL') {
    return {
      headline: digest.headline,
      executiveSummary: digest.executive_summary,
      takeaways: digest.top_takeaways || [],
      checklist: digest.action_checklist || [],
    };
  }

  const dosCountry = resolveDosCountry(charge);
  const label = COUNTRY_LABELS[charge] || charge;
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

  const rowNote =
    charge === 'VIETNAM'
      ? 'Vietnam follows the official DOS Rest of World (ROW) Visa Bulletin column across all employment-based categories.'
      : '';

  const headline = `${label} Briefing — ${vb.latest.label} ${primaryCat} at ${formatCutoff(faVal)} (${vb.latest.uscis_chart} Open)`;

  const executiveSummary = [
    `Tailored for ${label} (${primaryCat} focus).`,
    rowNote,
    `For ${vb.latest.label}, USCIS accepts I-485 applications under ${vb.latest.uscis_chart} — putting ${primaryCat} at ${formatCutoff(dffVal)} for filing and ${formatCutoff(faVal)} for final approval (${primaryStats?.backlog_label || '—'} cutoff gap).`,
    perm90 && (trackedSet.has('PERM') || trackedSet.has('EB-2') || trackedSet.has('EB-3'))
      ? `DOL PERM Analyst Review averages ${perm90} days (90d window), with PERM Prevailing Wage processing ${permPwd || '—'} filings.`
      : '',
    `Showing ${filteredSignals.length} verified signals matching your country and ${profile.tracked_visas.length} tracked visa categories.`,
  ]
    .filter(Boolean)
    .join(' ');

  const takeaways = [
    `${label} Visa Bulletin (${vb.latest.label}): ${primaryCat} Final Action is ${formatCutoff(faVal)} and Dates for Filing is ${formatCutoff(dffVal)} (USCIS active chart: ${vb.latest.uscis_chart}).`,
    `Other EB tracks for ${label}: EB-1 is ${formatCutoff(eb1Val)}, EB-3 is ${formatCutoff(eb3Val)}${trackedSet.has('EB-5') ? `, EB-5 Unreserved is ${formatCutoff(eb5Val)} (Set-Asides Current)` : ''}.`,
  ];

  if (analytics?.eb2_vs_eb3?.note) {
    takeaways.push(`EB-2 vs EB-3 Spread (${label}): ${analytics.eb2_vs_eb3.note}`);
  }
  if (perm90 && (trackedSet.has('PERM') || trackedSet.has('H-1B') || trackedSet.has('EB-2') || trackedSet.has('EB-3'))) {
    takeaways.push(
      `DOL FLAG (${dol?.as_of_label || 'Latest'}): PERM Analyst Review averages ${perm90} days; Prevailing Wage (OEWS) processing PERM (${permPwd || '—'}) and H-1B (${h1bPwd || '—'}).`
    );
  }
  const warningNote = (vb.latest.notes || []).find((n) => n.toLowerCase().includes('warning'));
  if (warningNote) {
    takeaways.push(warningNote);
  } else if (filteredSignals[0]) {
    takeaways.push(`Top matching signal [${filteredSignals[0].source}]: ${filteredSignals[0].title}`);
  }

  const checklist = [
    `Compare your ${primaryCat} priority date against ${formatCutoff(dffVal)} (${vb.latest.uscis_chart}) for ${label} before preparing an I-485 filing.`,
  ];
  if (trackedSet.has('PERM') || trackedSet.has('EB-2') || trackedSet.has('EB-3')) {
    checklist.push(
      `Factor in DOL Prevailing Wage (${permPwd || 'current queue'}) plus ~${perm90 ? (perm90 / 30.4).toFixed(1) : '10.5'} months for PERM Analyst Review when planning sponsorship.`
    );
  }
  if (trackedSet.has('EB-5')) {
    checklist.push(
      `EB-5 Set-Asides (Rural, High-Unemployment TEA, Infrastructure) remain Current for ${label}, permitting concurrent I-526E + I-485 filing.`
    );
  }
  if (trackedSet.has('F-1') || trackedSet.has('Day 1 CPT') || trackedSet.has('H-1B') || trackedSet.has('J-1') || trackedSet.has('L-1')) {
    checklist.push(
      `Verify visa stamp validity, I-94 expiration, and SEVIS/CPT or employer compliance notices ahead of international travel.`
    );
  }

  return {
    headline,
    executiveSummary,
    takeaways,
    checklist,
  };
}
