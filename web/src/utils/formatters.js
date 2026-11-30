export const COUNTRY_LABELS = {
  ROW: 'Rest of World',
  VIETNAM: 'Vietnam (ROW)',
  CHINA: 'China (Mainland)',
  INDIA: 'India',
  MEXICO: 'Mexico',
  PHILIPPINES: 'Philippines',
};

export const CHARGEABILITY_MODES = [
  { code: 'ALL', short: 'All', label: 'All Countries' },
  { code: 'ROW', short: 'ROW', label: 'Rest of World' },
  { code: 'VIETNAM', short: 'Vietnam', label: 'Vietnam (uses ROW)' },
  { code: 'INDIA', short: 'India', label: 'India' },
  { code: 'CHINA', short: 'China', label: 'China (Mainland)' },
  { code: 'MEXICO', short: 'Mexico', label: 'Mexico' },
  { code: 'PHILIPPINES', short: 'Philippines', label: 'Philippines' },
];

/** Map user-selected chargeability to its official DOS Visa Bulletin column. */
export function resolveDosCountry(code) {
  if (!code || code === 'ALL' || code === 'VIETNAM') return 'ROW';
  return code;
}

export const EB_CATEGORY_LABELS = {
  'EB-1': 'EB-1 Priority Workers',
  'EB-2': 'EB-2 Advanced / NIW',
  'EB-3': 'EB-3 Skilled / Prof.',
  'EB-3-OW': 'EB-3 Other Workers',
  'EB-4': 'EB-4 Special',
  'EB-5': 'EB-5 Unreserved',
};

export const ALL_VISA_TRACKS = [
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
  'Visa Bulletin',
  'Policy',
];

export function formatCutoff(val) {
  if (!val) return '—';
  if (val === 'C') return 'Current (C)';
  if (val === 'U') return 'Unavailable (U)';
  const parts = val.split('-');
  if (parts.length !== 3) return val;
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatCompactCutoff(val) {
  if (!val) return '—';
  if (val === 'C') return 'Current';
  if (val === 'U') return 'Unavail.';
  const parts = val.split('-');
  if (parts.length !== 3) return val;
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  return d.toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function checkPriorityDate(priorityDate, cutoff) {
  if (!priorityDate) {
    return {
      status: 'neutral',
      title: 'Enter your priority date',
      detail: 'Compare against both Final Action and Dates for Filing cutoffs.',
    };
  }
  if (cutoff === 'C') {
    return {
      status: 'eligible',
      title: 'Current (Eligible)',
      detail: 'No priority date cutoff — visa numbers are immediately available.',
    };
  }
  if (cutoff === 'U') {
    return {
      status: 'waiting',
      title: 'Unavailable',
      detail: 'Category is currently unavailable for this month.',
    };
  }
  const pd = Date.parse(`${priorityDate}T00:00:00Z`);
  const co = Date.parse(`${cutoff}T00:00:00Z`);
  if (Number.isNaN(pd) || Number.isNaN(co)) {
    return { status: 'neutral', title: 'Invalid date', detail: 'Use YYYY-MM-DD format.' };
  }
  if (pd < co) {
    const leadDays = Math.round((co - pd) / 86400000);
    return {
      status: 'eligible',
      title: 'Eligible (Current)',
      detail: `Your priority date is ${leadDays} days earlier than the ${formatCutoff(cutoff)} cutoff.`,
    };
  }
  const waitDays = Math.round((pd - co) / 86400000);
  const waitMonths = (waitDays / 30.4375).toFixed(1);
  return {
    status: 'waiting',
    title: 'Not Yet Current',
    detail: `Cutoff sits ${waitMonths} months (${waitDays} days) behind your priority date. Date must be strictly earlier than ${formatCutoff(cutoff)}.`,
  };
}

export function serializeProfileYaml(profile) {
  const visas = (profile.tracked_visas || []).map((v) => `    - "${v}"`).join('\n');
  return `# US Tech Immigration Tracker & Weekly Digest Profile
profile:
  name: "${profile.name || 'US Tech Immigration Digest — All Tracks'}"
  chargeability: "${profile.chargeability || 'ALL'}"
  focus_chargeabilities:
    - "ROW"
    - "INDIA"
    - "CHINA"
    - "MEXICO"
    - "PHILIPPINES"
  primary_eb_category: "${profile.primary_eb_category || 'EB-2'}"
  priority_date: "${profile.priority_date || ''}"
  tracked_visas:
${visas}

digest:
  lookback_days: 14
  max_featured_stories: 16
  max_feed_items: 120
  email_subject_prefix: "[US Tech Immigration Digest]"
`;
}
