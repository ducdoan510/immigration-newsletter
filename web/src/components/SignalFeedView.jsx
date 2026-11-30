import { useMemo, useState } from 'react';
import { COUNTRY_LABELS, formatShortDate } from '../utils/formatters';

const SOURCE_TYPE_OPTIONS = [
  { id: 'all', label: 'All Sources' },
  { id: 'official', label: 'Official (Federal Register)' },
  { id: 'law_firm', label: 'Law Firms (Murthy / BAL)' },
  { id: 'news', label: 'Curated News' },
  { id: 'community', label: 'Tech Community (HN)' },
];

export default function SignalFeedView({
  filteredSignals,
  totalSignalCount,
  profile,
  onOpenProfile,
  onSelectChargeability,
}) {
  const [search, setSearch] = useState('');
  const [selectedSourceType, setSelectedSourceType] = useState('all');

  const charge = profile.chargeability || 'ALL';
  const countryLabel = charge === 'ALL' ? 'All Countries' : COUNTRY_LABELS[charge] || charge;

  const visibleSignals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (filteredSignals || []).filter((s) => {
      if (selectedSourceType !== 'all' && s.source_type !== selectedSourceType) {
        return false;
      }
      if (q) {
        const hay = `${s.title} ${s.summary || ''} ${s.source} ${s.agency || ''} ${(s.visa_tags || []).join(' ')} ${(s.region_tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [filteredSignals, search, selectedSourceType]);

  return (
    <div>
      <section className="sheet feed-controls" aria-label="Search immigration signals">
        <div className="feed-search-row">
          <input
            id="signal-search-input"
            type="search"
            className="search-input"
            placeholder={`Search within ${countryLabel} signals (keywords, agencies, forms)...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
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

        {/* Read-only summary of the active global Profile filter (no duplicate visa/region pickers) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            fontSize: '0.82rem',
            color: 'var(--ink-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span className="field-label" style={{ marginRight: '2px' }}>
              Active Profile Filter:
            </span>
            <span className="badge badge-navy">{countryLabel}</span>
            <span className="badge badge-neutral">
              {(profile.tracked_visas || []).length} visa tracks
            </span>
            {charge !== 'ALL' && (
              <span style={{ color: 'var(--ink-muted)', fontSize: '0.78rem' }}>
                (Showing {countryLabel} + applicable US-wide rules; hiding other-country-only news)
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {charge !== 'ALL' && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                onClick={() => onSelectChargeability('ALL')}
              >
                Show All Countries
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 10px', fontSize: '0.76rem' }}
              onClick={onOpenProfile}
            >
              Edit Profile Filters
            </button>
          </div>
        </div>
      </section>

      <div className="section-rule">
        <h2>
          {charge === 'ALL'
            ? 'All Monitored Signals'
            : `Signals for ${countryLabel}`}
        </h2>
        <span className="section-rule-meta">
          Showing {visibleSignals.length} of {filteredSignals.length} profile-matched ({totalSignalCount} total)
        </span>
      </div>

      <section className="sheet feed-list" aria-label="Signal results">
        {visibleSignals.map((item) => (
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

        {visibleSignals.length === 0 && (
          <div style={{ padding: '36px 24px', textAlign: 'center', color: 'var(--ink-muted)' }}>
            No signals match your search and active Profile filters. Try clearing the search box or adjusting your tracked visas in Profile.
          </div>
        )}
      </section>
    </div>
  );
}
