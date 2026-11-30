import { COUNTRY_LABELS, formatShortDate } from '../utils/formatters';

const NAV_ITEMS = [
  { id: 'briefing', label: 'Weekly Briefing' },
  { id: 'visa-bulletin', label: 'Visa Bulletin' },
  { id: 'signals', label: 'Signal Feed' },
  { id: 'archive', label: 'Digest Archive' },
];

export default function Header({
  activeTab,
  onSelectTab,
  profile,
  onOpenProfile,
  latestIssueId,
  updatedAt,
  filteredSignalCount,
  totalSignalCount,
}) {
  const activeTrackCount = (profile.tracked_visas || []).length;
  const countryLabel =
    !profile.chargeability || profile.chargeability === 'ALL'
      ? 'All Countries'
      : COUNTRY_LABELS[profile.chargeability] || profile.chargeability;
  const isFiltered =
    profile.chargeability !== 'ALL' || filteredSignalCount !== totalSignalCount;

  return (
    <header className="masthead">
      <div className="masthead-top">
        <div className="brand-block">
          <span className="brand-kicker">
            US Tech Immigration Intelligence · Issue {latestIssueId || 'Latest'}
          </span>
          <h1 className="brand-title">Immigration Tracker &amp; Weekly Digest</h1>
        </div>

        <div className="masthead-actions">
          <button
            id="open-profile-btn"
            type="button"
            className="profile-summary-btn"
            onClick={onOpenProfile}
          >
            <span className="profile-summary-mono">
              {countryLabel} · {profile.primary_eb_category} · {activeTrackCount} tracks
            </span>
            <span className="badge badge-navy">Profile</span>
          </button>
        </div>
      </div>

      <div className="nav-bar-wrap">
        <nav className="nav-bar" aria-label="Primary navigation">
          <div className="nav-tabs" role="tablist">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                id={`nav-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={activeTab === item.id}
                className={`nav-tab ${activeTab === item.id ? 'is-active' : ''}`}
                onClick={() => onSelectTab(item.id)}
              >
                {item.label}
                {item.id === 'signals' && totalSignalCount > 0
                  ? ` (${filteredSignalCount}${isFiltered ? `/${totalSignalCount}` : ''})`
                  : ''}
              </button>
            ))}
          </div>
          <div className="nav-meta">
            Updated {updatedAt ? formatShortDate(updatedAt) : '—'}
          </div>
        </nav>
      </div>
    </header>
  );
}
