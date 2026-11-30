import { useMemo, useState } from 'react';
import {
  COUNTRY_LABELS,
  checkPriorityDate,
  formatCompactCutoff,
  formatCutoff,
  formatShortDate,
  resolveDosCountry,
} from '../utils/formatters';
import {
  buildProfileBriefingCopy,
  pickTopBriefingStories,
} from '../utils/profileFilter';
import EmailPreviewFrame from './EmailPreviewFrame';

export default function DigestView({
  snapshot,
  profile,
  filteredSignals,
  onSelectChargeability,
  onOpenProfile,
  onJumpToTab,
}) {
  const [showEmailModal, setShowEmailModal] = useState(false);

  const digest = snapshot.latest_digest;
  const vb = snapshot.visa_bulletin;
  const dol = snapshot.dol_flag;
  const charge = profile.chargeability || 'ALL';
  const isAllMode = charge === 'ALL';
  const dosCountry = resolveDosCountry(charge);
  const countryLabel = COUNTRY_LABELS[charge] || charge;
  const primaryCat = profile.primary_eb_category || 'EB-2';
  const trackedSet = useMemo(() => new Set(profile.tracked_visas || []), [profile.tracked_visas]);

  const showEb5 = trackedSet.has('EB-5');
  const showPerm =
    trackedSet.has('PERM') ||
    trackedSet.has('EB-2') ||
    trackedSet.has('EB-3') ||
    trackedSet.has('H-1B');

  const perm90 = dol?.perm_analyst_days?.['Last 90 Days'];
  const permPwd = dol?.pwd_queues?.PERM?.oews_receipt_date || '—';
  const h1bPwd = dol?.pwd_queues?.['H-1B']?.oews_receipt_date || '—';

  const spotlights = digest.country_spotlights || [];
  const analyticsByCountry = vb.backlog_analytics?.by_country || {};

  const copy = useMemo(
    () => buildProfileBriefingCopy(snapshot, profile, filteredSignals),
    [snapshot, profile, filteredSignals]
  );

  // Strictly brief: top 5 curated stories across enabled tracks (full archive lives in Signal Feed)
  const topStories = useMemo(
    () => pickTopBriefingStories(filteredSignals, profile, 5),
    [filteredSignals, profile]
  );

  const faCutoff = !isAllMode ? vb.latest.final_action?.[primaryCat]?.[dosCountry] || '—' : null;
  const dffCutoff = !isAllMode ? vb.latest.dates_for_filing?.[primaryCat]?.[dosCountry] || '—' : null;
  const faDelta = !isAllMode ? vb.deltas?.final_action?.[primaryCat]?.[dosCountry] : null;
  const countryStats = !isAllMode ? analyticsByCountry[dosCountry] : null;
  const activeChartCutoff =
    !isAllMode && vb.latest.uscis_chart === 'Dates for Filing' ? dffCutoff : faCutoff;
  const pdCheck =
    !isAllMode && profile.priority_date
      ? checkPriorityDate(profile.priority_date, activeChartCutoff)
      : null;

  const permBacklog = dol?.perm_remaining_by_month || [];
  const maxRemaining = Math.max(1, ...permBacklog.map((r) => r.remaining_requests || 0));

  return (
    <div>
      {/* Executive KPI Strip */}
      {isAllMode ? (
        <section className="metrics-strip" aria-label="Global Visa Bulletin and DOL metrics">
          <div className="metric-cell">
            <span className="metric-label">Rest of World · {primaryCat}</span>
            <span className="metric-value">
              {formatCutoff(vb.latest.final_action?.[primaryCat]?.ROW)}
            </span>
            <span className="metric-sub">
              Filing: {formatCompactCutoff(vb.latest.dates_for_filing?.[primaryCat]?.ROW)} · EB-1 Current
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">China (Mainland) · {primaryCat}</span>
            <span className="metric-value">
              {formatCutoff(vb.latest.final_action?.[primaryCat]?.CHINA)}
            </span>
            <span className="metric-sub">
              EB-3: {formatCompactCutoff(vb.latest.final_action?.['EB-3']?.CHINA)} · EB-1:{' '}
              {formatCompactCutoff(vb.latest.final_action?.['EB-1']?.CHINA)}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">India · {primaryCat}</span>
            <span className="metric-value">
              {formatCutoff(vb.latest.final_action?.[primaryCat]?.INDIA)}
            </span>
            <span className="metric-sub">
              EB-3: {formatCompactCutoff(vb.latest.final_action?.['EB-3']?.INDIA)} · EB-1:{' '}
              {formatCompactCutoff(vb.latest.final_action?.['EB-1']?.INDIA)}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">DOL PERM Review (90d Avg)</span>
            <span className="metric-value">{perm90 ? `${perm90} days` : '—'}</span>
            <span className="metric-sub">
              PWD OEWS: PERM {permPwd} · H-1B {h1bPwd}
            </span>
          </div>
        </section>
      ) : (
        <section className="metrics-strip" aria-label={`${countryLabel} immigration metrics`}>
          <div className="metric-cell">
            <span className="metric-label">
              {primaryCat} · {countryLabel} (Final Action)
            </span>
            <span className="metric-value">{formatCutoff(faCutoff)}</span>
            <span className="metric-sub">
              {vb.latest.label} · {faDelta ? faDelta.label : 'Unchanged'} · Gap:{' '}
              {countryStats?.categories?.[primaryCat]?.backlog_label || '—'}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">
              {primaryCat} Filing ({vb.latest.uscis_chart})
            </span>
            <span className="metric-value">{formatCutoff(dffCutoff)}</span>
            <span className="metric-sub">
              {pdCheck
                ? `${pdCheck.title} for PD ${formatCutoff(profile.priority_date)}`
                : countryStats?.eb2_vs_eb3?.note || 'USCIS accepts Dates for Filing'}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">
              EB-1 / EB-3 ({countryLabel})
            </span>
            <span className="metric-value" style={{ fontSize: '1.05rem' }}>
              {formatCompactCutoff(vb.latest.final_action?.['EB-1']?.[dosCountry])} /{' '}
              {formatCompactCutoff(vb.latest.final_action?.['EB-3']?.[dosCountry])}
            </span>
            <span className="metric-sub">
              {showEb5
                ? `EB-5 Unres.: ${formatCompactCutoff(vb.latest.final_action?.['EB-5']?.[dosCountry])} · Set-Asides: C`
                : `Matching signals: ${filteredSignals.length}`}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">DOL PERM Review (90d Avg)</span>
            <span className="metric-value">{perm90 ? `${perm90} days` : '—'}</span>
            <span className="metric-sub">
              PWD OEWS: PERM {permPwd} · H-1B {h1bPwd}
            </span>
          </div>
        </section>
      )}

      <div className="briefing-layout">
        {/* Main Executive Briefing Sheet — Concise 2-Minute Read */}
        <article className="sheet briefing-article">
          <div className="briefing-issue-bar">
            <span>
              2-MIN EXECUTIVE BRIEF · ISSUE {digest.issue_id} ·{' '}
              {isAllMode ? 'ALL COUNTRIES' : countryLabel.toUpperCase()} ·{' '}
              {formatShortDate(digest.generated_at)}
            </span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                onClick={onOpenProfile}
              >
                Edit Profile
              </button>
              <button
                id="preview-email-btn"
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                onClick={() => setShowEmailModal(true)}
              >
                Email Preview
              </button>
            </div>
          </div>

          <h2 className="briefing-headline">{copy.headline}</h2>
          <p className="briefing-lede">{copy.executiveSummary}</p>

          <div className="takeaways-box">
            <h3 className="takeaways-title">
              {isAllMode ? 'What Changed & Why It Matters' : `Key Insights for ${countryLabel}`}
            </h3>
            <ul className="takeaways-list" style={{ listStyle: 'none', paddingLeft: 0, gap: '12px' }}>
              {copy.takeaways.map((item, idx) =>
                typeof item === 'string' ? (
                  <li key={idx}>{item}</li>
                ) : (
                  <li
                    key={idx}
                    style={{
                      paddingBottom: idx < copy.takeaways.length - 1 ? '10px' : 0,
                      borderBottom:
                        idx < copy.takeaways.length - 1
                          ? '1px solid var(--border-subtle)'
                          : 'none',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginBottom: '3px',
                      }}
                    >
                      <span className="badge badge-navy">{item.theme}</span>
                      {item.source && (
                        <span style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                          {item.source}
                        </span>
                      )}
                    </div>
                    {item.url ? (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontWeight: 600, color: 'var(--ink-primary)', fontSize: '0.93rem' }}
                      >
                        {item.headline}
                      </a>
                    ) : (
                      <strong style={{ fontSize: '0.93rem' }}>{item.headline}</strong>
                    )}
                    {item.why && (
                      <div
                        style={{
                          marginTop: '3px',
                          fontSize: '0.84rem',
                          color: 'var(--ink-secondary)',
                          lineHeight: 1.48,
                        }}
                      >
                        {item.why}
                      </div>
                    )}
                  </li>
                )
              )}
            </ul>
          </div>

          {/* Country Spotlights shown ONLY in All-Countries mode */}
          {isAllMode && spotlights.length > 0 && (
            <section style={{ marginBottom: '26px' }} aria-label="Country spotlights">
              <div className="section-rule">
                <h3>Chargeability Snapshot — ROW, India &amp; China</h3>
                <span className="section-rule-meta">
                  {vb.latest.label} · Click Filter to scope all tabs
                </span>
              </div>

              <div className="spotlight-grid">
                {spotlights.slice(0, 3).map((sp) => (
                  <div key={sp.country} className="spotlight-card">
                    <div className="spotlight-top">
                      <span className="spotlight-country">{sp.label}</span>
                      <button
                        type="button"
                        className="filter-chip"
                        style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                        onClick={() => onSelectChargeability(sp.country)}
                      >
                        Filter
                      </button>
                    </div>

                    <div className="spotlight-dates">
                      <div>
                        <span className="spotlight-metric-k">EB-1 FA</span>
                        <span className="spotlight-metric-v">
                          {formatCompactCutoff(sp.eb1_fa)}
                        </span>
                      </div>
                      <div>
                        <span className="spotlight-metric-k">EB-2 FA</span>
                        <span className="spotlight-metric-v">
                          {formatCompactCutoff(sp.eb2_fa)}
                        </span>
                      </div>
                      <div>
                        <span className="spotlight-metric-k">EB-3 FA</span>
                        <span className="spotlight-metric-v">
                          {formatCompactCutoff(sp.eb3_fa)}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <span className="badge badge-neutral">EB-2 Gap: {sp.eb2_backlog}</span>
                      {sp.eb2_vs_eb3?.leader === 'EB-3' && (
                        <span className="badge badge-warn">
                          EB-3 +{sp.eb2_vs_eb3.months}m ahead
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Strictly Concise Top 5 Must-Read Stories (Full stream lives in Signal Feed) */}
          <section className="track-section" style={{ marginTop: '8px' }}>
            <div className="section-rule">
              <h3>Top {topStories.length} Must-Read Stories</h3>
              <span className="section-rule-meta">
                Curated from {filteredSignals.length} matching signals
              </span>
            </div>

            <div className="story-list">
              {topStories.map((story) => (
                <div key={story.id} className="story-row">
                  <div className="story-meta" style={{ marginTop: 0, marginBottom: '4px' }}>
                    <span className="badge badge-navy">{story._trackLabel}</span>
                    <span
                      className={`badge ${
                        story.source_type === 'law_firm'
                          ? 'badge-forward'
                          : 'badge-neutral'
                      }`}
                    >
                      {story.source}
                    </span>
                    {story.published_at && <span>{formatShortDate(story.published_at)}</span>}
                    {(story.region_tags || [])
                      .filter((r) => r !== 'ALL')
                      .map((region) => (
                        <span key={region} className="badge badge-warn">
                          {region}
                        </span>
                      ))}
                  </div>
                  <a
                    href={story.url}
                    target="_blank"
                    rel="noreferrer"
                    className="story-link"
                  >
                    {story.title}
                  </a>
                  {story.summary && (
                    <p className="story-summary">
                      {story.summary.length > 180
                        ? `${story.summary.slice(0, 177).trimEnd()}...`
                        : story.summary}
                    </p>
                  )}
                </div>
              ))}

              {topStories.length === 0 && (
                <p className="story-summary">
                  No matching stories for your active Profile filters this week. Try enabling more
                  visa tracks in Profile.
                </p>
              )}
            </div>

            {filteredSignals.length > topStories.length && (
              <div
                style={{
                  marginTop: '20px',
                  paddingTop: '16px',
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                  Want the full searchable stream of all{' '}
                  <strong>{filteredSignals.length}</strong> profile-matched updates?
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onJumpToTab('signals')}
                >
                  Open Signal Feed ({filteredSignals.length}) →
                </button>
              </div>
            )}
          </section>
        </article>

        {/* Right Intelligence Rail */}
        <aside className="briefing-sidebar">
          <div className="sheet sidebar-panel">
            <h3 className="sidebar-heading">
              {isAllMode
                ? `${vb.latest.label} Visa Bulletin Notes`
                : `${countryLabel} — ${vb.latest.label}`}
            </h3>
            <div className="mini-kv-list" style={{ marginBottom: '14px' }}>
              <div className="mini-kv">
                <span className="mini-kv-key">USCIS Filing Chart</span>
                <span className="badge badge-forward">{vb.latest.uscis_chart}</span>
              </div>
              {isAllMode ? (
                <>
                  <div className="mini-kv">
                    <span className="mini-kv-key">EB-2 ROW (FA / Filing)</span>
                    <span className="mini-kv-val">
                      {formatCompactCutoff(vb.latest.final_action?.['EB-2']?.ROW)} /{' '}
                      {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-2']?.ROW)}
                    </span>
                  </div>
                  <div className="mini-kv">
                    <span className="mini-kv-key">EB-2 China (FA / Filing)</span>
                    <span className="mini-kv-val">
                      {formatCompactCutoff(vb.latest.final_action?.['EB-2']?.CHINA)} /{' '}
                      {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-2']?.CHINA)}
                    </span>
                  </div>
                  <div className="mini-kv">
                    <span className="mini-kv-key">EB-2 India (FA / Filing)</span>
                    <span className="mini-kv-val">
                      {formatCompactCutoff(vb.latest.final_action?.['EB-2']?.INDIA)} /{' '}
                      {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-2']?.INDIA)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="mini-kv">
                    <span className="mini-kv-key">EB-1 (FA / Filing)</span>
                    <span className="mini-kv-val">
                      {formatCompactCutoff(vb.latest.final_action?.['EB-1']?.[dosCountry])} /{' '}
                      {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-1']?.[dosCountry])}
                    </span>
                  </div>
                  <div className="mini-kv">
                    <span className="mini-kv-key">EB-2 (FA / Filing)</span>
                    <span className="mini-kv-val">
                      {formatCompactCutoff(vb.latest.final_action?.['EB-2']?.[dosCountry])} /{' '}
                      {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-2']?.[dosCountry])}
                    </span>
                  </div>
                  <div className="mini-kv">
                    <span className="mini-kv-key">EB-3 (FA / Filing)</span>
                    <span className="mini-kv-val">
                      {formatCompactCutoff(vb.latest.final_action?.['EB-3']?.[dosCountry])} /{' '}
                      {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-3']?.[dosCountry])}
                    </span>
                  </div>
                </>
              )}
            </div>

            {charge === 'VIETNAM' && (
              <p
                style={{
                  fontSize: '0.8rem',
                  color: 'var(--navy)',
                  background: 'var(--navy-soft)',
                  padding: '8px 10px',
                  borderRadius: '4px',
                  margin: '0 0 10px',
                  lineHeight: 1.45,
                }}
              >
                Vietnam uses the official DOS <strong>Rest of World (ROW)</strong> cutoff column
                across all employment-based categories.
              </p>
            )}

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: '6px' }}
              onClick={() => onJumpToTab('visa-bulletin')}
            >
              Open Full Visa Bulletin →
            </button>
          </div>

          {showEb5 && (
            <div className="sheet sidebar-panel">
              <h3 className="sidebar-heading">
                {isAllMode ? 'EB-5 Investor & Set-Asides' : `EB-5 — ${countryLabel}`}
              </h3>
              <div className="mini-kv-list" style={{ marginBottom: '8px' }}>
                <div className="mini-kv">
                  <span className="mini-kv-key">Rural / TEA / Infra Set-Asides</span>
                  <span className="badge badge-forward">Current (C)</span>
                </div>
                {isAllMode ? (
                  <>
                    <div className="mini-kv">
                      <span className="mini-kv-key">Unreserved — ROW / China / India</span>
                      <span className="mini-kv-val" style={{ fontSize: '0.76rem' }}>
                        C / {formatCompactCutoff(vb.latest.final_action?.['EB-5']?.CHINA)} /{' '}
                        {formatCompactCutoff(vb.latest.final_action?.['EB-5']?.INDIA)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mini-kv">
                      <span className="mini-kv-key">Unreserved (FA / Filing)</span>
                      <span className="mini-kv-val">
                        {formatCompactCutoff(vb.latest.final_action?.['EB-5']?.[dosCountry])} /{' '}
                        {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-5']?.[dosCountry])}
                      </span>
                    </div>
                  </>
                )}
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: '0.78rem',
                  color: 'var(--ink-secondary)',
                  lineHeight: 1.45,
                }}
              >
                RIA reserved set-asides remain Current — concurrent I-526E + I-485/EAD/AP open.
              </p>
            </div>
          )}

          {showPerm && (
            <div className="sheet sidebar-panel">
              <h3 className="sidebar-heading">DOL FLAG PERM Backlog</h3>
              <div className="mini-kv-list">
                {Object.entries(dol?.perm_analyst_days || {}).map(([period, days]) => (
                  <div key={period} className="mini-kv">
                    <span className="mini-kv-key">Analyst Review ({period})</span>
                    <span className="mini-kv-val">{days} days</span>
                  </div>
                ))}
              </div>

              {permBacklog.length > 0 && (
                <div className="backlog-bars" aria-label="PERM remaining requests by receipt month">
                  <span className="field-label" style={{ marginTop: '8px', display: 'block' }}>
                    Remaining PERM Cases by Receipt Month
                  </span>
                  {permBacklog.map((row) => (
                    <div key={row.month} className="backlog-row">
                      <span className="backlog-month">{row.month.replace('202', "'2")}</span>
                      <div className="backlog-track">
                        <div
                          className="backlog-fill"
                          style={{
                            width: `${Math.max(3, (row.remaining_requests / maxRemaining) * 100)}%`,
                          }}
                        />
                      </div>
                      <span className="backlog-count">
                        {row.remaining_requests.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="sheet sidebar-panel">
            <h3 className="sidebar-heading">Action Checklist</h3>
            <ul className="checklist-items">
              {copy.checklist.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {showEmailModal && (
        <div
          className="modal-center-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Weekly Email HTML Preview"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowEmailModal(false);
          }}
        >
          <div className="modal-sheet">
            <div className="drawer-header">
              <h2>Full Global Email Edition ({digest.issue_id})</h2>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowEmailModal(false)}
              >
                Close
              </button>
            </div>
            <EmailPreviewFrame
              htmlPath={`digests/${digest.issue_id}.html`}
              maxHeight="72vh"
            />
          </div>
        </div>
      )}
    </div>
  );
}
