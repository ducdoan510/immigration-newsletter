import { useMemo, useState } from 'react';
import { ALL_VISA_TRACKS, formatShortDate } from '../utils/formatters';

const SOURCE_TYPE_OPTIONS = [
  { id: 'all', label: 'All Sources' },
  { id: 'official', label: 'Official (Federal Register)' },
  { id: 'law_firm', label: 'Law Firms (Murthy / BAL)' },
  { id: 'news', label: 'Curated News' },
  { id: 'community', label: 'Tech Community (HN)' },
];

const REGION_OPTIONS = [
  { id: 'ALL', label: 'All Regions' },
  { id: 'VIETNAM', label: 'Vietnam' },
  { id: 'INDIA', label: 'India' },
  { id: 'CHINA', label: 'China' },
  { id: 'MEXICO', label: 'Mexico' },
  { id: 'PHILIPPINES', label: 'Philippines' },
];

export default function SignalFeedView({ snapshot, profile }) {
  const [search, setSearch] = useState('');
  const [selectedVisa, setSelectedVisa] = useState('ALL');
  const [selectedSourceType, setSelectedSourceType] = useState('all');
  const [regionOverride, setRegionOverride] = useState(null);

  const headerRegion =
    profile.chargeability && ['INDIA', 'CHINA'].includes(profile.chargeability)
      ? profile.chargeability
      : 'ALL';
  const selectedRegion = regionOverride ?? headerRegion;

  const signals = useMemo(() => snapshot.signals || [], [snapshot.signals]);

  const visaCounts = useMemo(() => {
    const counts = {};
    for (const s of signals) {
      for (const t of s.visa_tags || []) {
        counts[t] = (counts[t] || 0) + 1;
      }
    }
    return counts;
  }, [signals]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const mySet = new Set(profile.tracked_visas || []);

    return signals.filter((s) => {
      if (selectedSourceType !== 'all' && s.source_type !== selectedSourceType) {
        return false;
      }
      if (selectedRegion !== 'ALL') {
        const regions = s.region_tags || [];
        if (!regions.includes(selectedRegion)) return false;
      }
      if (selectedVisa === 'MY_PROFILE') {
        if (!(s.visa_tags || []).some((t) => mySet.has(t))) return false;
      } else if (selectedVisa !== 'ALL') {
        if (!(s.visa_tags || []).includes(selectedVisa)) return false;
      }
      if (q) {
        const hay = `${s.title} ${s.summary || ''} ${s.source} ${s.agency || ''} ${(s.visa_tags || []).join(' ')} ${(s.region_tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [signals, search, selectedVisa, selectedSourceType, selectedRegion, profile.tracked_visas]);

  return (
    <div>
      <section className="sheet feed-controls" aria-label="Filter immigration signals">
        <div className="feed-search-row">
          <input
            id="signal-search-input"
            type="search"
            className="search-input"
            placeholder="Search H-1B, H-4 EAD, F-1 STEM OPT, Day 1 CPT, J-1, L-1, O-1, PERM, India, China..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            id="signal-region-select"
            className="field-select"
            aria-label="Filter by region or country"
            value={selectedRegion}
            onChange={(e) => setRegionOverride(e.target.value)}
          >
            {REGION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            id="signal-source-select"
            className="field-select"
            aria-label="Filter by source type"
            value={selectedSourceType}
            onChange={(e) => setSelectedSourceType(e.target.value)}
          >
            {SOURCE_TYPE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="chip-row" role="group" aria-label="Filter by visa category">
          <button
            type="button"
            className={`filter-chip ${selectedVisa === 'ALL' ? 'is-selected' : ''}`}
            onClick={() => setSelectedVisa('ALL')}
          >
            All ({signals.length})
          </button>
          <button
            type="button"
            className={`filter-chip ${selectedVisa === 'MY_PROFILE' ? 'is-selected' : ''}`}
            onClick={() => setSelectedVisa('MY_PROFILE')}
          >
            My Tracked Visas
          </button>
          {ALL_VISA_TRACKS.map((visa) => (
            <button
              key={visa}
              type="button"
              className={`filter-chip ${selectedVisa === visa ? 'is-selected' : ''}`}
              onClick={() => setSelectedVisa(visa)}
            >
              {visa} {visaCounts[visa] ? `(${visaCounts[visa]})` : ''}
            </button>
          ))}
        </div>
      </section>

      <div className="section-rule">
        <h2>Live Monitored Signals</h2>
        <span className="section-rule-meta">
          Showing {filtered.length} of {signals.length} verified items
        </span>
      </div>

      <section className="sheet feed-list" aria-label="Signal results">
        {filtered.map((item) => (
          <article key={item.id} className="feed-card">
            <div className="feed-card-top">
              <div className="feed-source-meta">
                <span
                  className={`badge ${
                    item.source_type === 'official'
                      ? 'badge-navy'
                      : item.source_type === 'law_firm'
                      ? 'badge-forward'
                      : item.source_type === 'community'
                      ? 'badge-warn'
                      : 'badge-neutral'
                  }`}
                >
                  {item.source}
                </span>
                {item.document_type && (
                  <span className="badge badge-neutral">{item.document_type}</span>
                )}
                {item.published_at && <span>{formatShortDate(item.published_at)}</span>}
              </div>

              <div className="chip-row">
                {(item.region_tags || [])
                  .filter((r) => r !== 'ALL')
                  .map((region) => (
                    <span key={region} className="badge badge-warn">
                      {region}
                    </span>
                  ))}
                {(item.visa_tags || []).map((tag) => (
                  <span key={tag} className="badge badge-neutral">
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <a href={item.url} target="_blank" rel="noreferrer" className="feed-title">
              {item.title}
            </a>

            {item.summary && (
              <p className="story-summary" style={{ marginTop: 0 }}>
                {item.summary}
              </p>
            )}

            {item.comments_url && (
              <div style={{ fontSize: '0.78rem', marginTop: '2px' }}>
                <a href={item.comments_url} target="_blank" rel="noreferrer">
                  Read Hacker News discussion ↗
                </a>
              </div>
            )}
          </article>
        ))}

        {filtered.length === 0 && (
          <div style={{ padding: '36px 24px', textAlign: 'center', color: 'var(--ink-muted)' }}>
            No signals match your current filters. Try switching Region to &ldquo;All Regions&rdquo; or Visa Track to &ldquo;All&rdquo;.
          </div>
        )}
      </section>
    </div>
  );
}
