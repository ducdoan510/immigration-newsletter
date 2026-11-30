import { CHARGEABILITY_MODES, formatShortDate } from '../utils/formatters';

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
  onSelectChargeability,
  onOpenProfile,
  latestIssueId,
  updatedAt,
  signalCount,
}) {
  return (
    <header className="masthead">
      <div className="masthead-top">
        <div className="brand-block">
          <span className="brand-kicker">
            US Tech Immigration Intelligence · All Tracks · Issue {latestIssueId || 'Latest'}
          </span>
          <h1 className="brand-title">Immigration Tracker &amp; Weekly Digest</h1>
        </div>

        <div className="masthead-actions">
          <div className="country-switcher" role="group" aria-label="Select country of chargeability">
            {CHARGEABILITY_MODES.map((m) => (
              <button
                key={m.code}
                id={`country-switch-${m.code.toLowerCase()}`}
                type="button"
                className={`country-switch-btn ${profile.chargeability === m.code ? 'is-active' : ''}`}
                onClick={() => onSelectChargeability(m.code)}
                title={`View ${m.label}`}
              >
                {m.short}
              </button>
            ))}
          </div>

          <button
            id="open-profile-btn"
            type="button"
            className="profile-summary-btn"
            onClick={onOpenProfile}
          >
            <span className="profile-summary-mono">{profile.primary_eb_category}</span>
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
                {item.id === 'signals' && signalCount > 0 ? ` (${signalCount})` : ''}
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
