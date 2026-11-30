import { useState } from 'react';
import {
  COUNTRY_LABELS,
  checkPriorityDate,
  formatCompactCutoff,
  formatCutoff,
  formatShortDate,
  resolveDosCountry,
} from '../utils/formatters';
import EmailPreviewFrame from './EmailPreviewFrame';

export default function DigestView({
  snapshot,
  profile,
  onSelectChargeability,
  onJumpToTab,
}) {
  const [showEmailModal, setShowEmailModal] = useState(false);

  const digest = snapshot.latest_digest;
  const vb = snapshot.visa_bulletin;
  const dol = snapshot.dol_flag;
  const charge = profile.chargeability || 'ALL';
  const isAllMode = charge === 'ALL';
  const dosCountry = resolveDosCountry(charge);
  const primaryCat = profile.primary_eb_category || 'EB-2';

  const perm90 = dol?.perm_analyst_days?.['Last 90 Days'];
  const permPwd = dol?.pwd_queues?.PERM?.oews_receipt_date || '—';
  const h1bPwd = dol?.pwd_queues?.['H-1B']?.oews_receipt_date || '—';

  const spotlights = digest.country_spotlights || [];
  const analyticsByCountry = vb.backlog_analytics?.by_country || {};

  // Single-country lens values when user selects ROW, VIETNAM, INDIA, CHINA, MEXICO, or PHILIPPINES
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
      {/* Executive KPI Strip: adapts smoothly between All-Countries view and single-country view */}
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
        <section className="metrics-strip" aria-label="Country-focused immigration metrics">
          <div className="metric-cell">
            <span className="metric-label">
              {primaryCat} · {COUNTRY_LABELS[charge] || charge} (Final Action)
            </span>
            <span className="metric-value">{formatCutoff(faCutoff)}</span>
            <span className="metric-sub">
              {vb.latest.label} · {faDelta ? faDelta.label : 'Unchanged'} · Backlog:{' '}
              {countryStats?.categories?.[primaryCat]?.backlog_label || '—'}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">
              {primaryCat} Filing Cutoff ({vb.latest.uscis_chart})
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
              EB-1 / EB-3 ({COUNTRY_LABELS[charge] || charge})
            </span>
            <span className="metric-value" style={{ fontSize: '1.05rem' }}>
              {formatCompactCutoff(vb.latest.final_action?.['EB-1']?.[dosCountry])} /{' '}
              {formatCompactCutoff(vb.latest.final_action?.['EB-3']?.[dosCountry])}
            </span>
            <span className="metric-sub">
              EB-5 Unreserved: {formatCompactCutoff(vb.latest.final_action?.['EB-5']?.[dosCountry])}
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
        {/* Main Editorial Briefing Sheet */}
        <article className="sheet briefing-article">
          <div className="briefing-issue-bar">
            <span>
              WEEKLY BRIEFING · ISSUE {digest.issue_id} · {formatShortDate(digest.generated_at)}
            </span>
            <button
              id="preview-email-btn"
              type="button"
              className="btn btn-secondary"
              style={{ padding: '5px 10px', fontSize: '0.76rem' }}
              onClick={() => setShowEmailModal(true)}
            >
              Preview Email HTML
            </button>
          </div>

          <h2 className="briefing-headline">{digest.headline}</h2>
          <p className="briefing-lede">{digest.executive_summary}</p>

          <div className="takeaways-box">
            <h3 className="takeaways-title">Key Takeaways This Week</h3>
            <ul className="takeaways-list">
              {(digest.top_takeaways || []).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          {/* Country-by-Country Spotlight Grid (ROW, India, China prominently surfaced) */}
          {spotlights.length > 0 && (
            <section style={{ marginBottom: '26px' }} aria-label="Country spotlights">
              <div className="section-rule">
                <h3>Chargeability Spotlights — ROW, India &amp; China</h3>
                <span className="section-rule-meta">{vb.latest.label} · Click any country to focus</span>
              </div>

              <div className="spotlight-grid">
                {spotlights.slice(0, 3).map((sp) => {
                  const focused = !isAllMode && dosCountry === sp.country;
                  return (
                    <div
                      key={sp.country}
                      className={`spotlight-card ${focused ? 'is-focused' : ''}`}
                    >
                      <div className="spotlight-top">
                        <span className="spotlight-country">{sp.label}</span>
                        <button
                          type="button"
                          className="filter-chip"
                          style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                          onClick={() =>
                            onSelectChargeability(focused ? 'ALL' : sp.country)
                          }
                        >
                          {focused ? 'Focused' : 'Focus'}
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
                        <span className="badge badge-neutral">
                          EB-2 Gap: {sp.eb2_backlog}
                        </span>
                        {sp.eb2_vs_eb3?.leader === 'EB-3' && (
                          <span className="badge badge-warn">
                            EB-3 +{sp.eb2_vs_eb3.months}m ahead
                          </span>
                        )}
                      </div>

                      <p
                        style={{
                          margin: 0,
                          fontSize: '0.8rem',
                          color: 'var(--ink-secondary)',
                          lineHeight: 1.48,
                        }}
                      >
                        {sp.summary}
                      </p>
                    </div>
                  );
                })}
              </div>

              {spotlights.length > 3 && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: '12px',
                    marginTop: '-14px',
                  }}
                >
                  {spotlights.slice(3).map((sp) => (
                    <div
                      key={sp.country}
                      className={`spotlight-card ${charge === sp.country ? 'is-focused' : ''}`}
                      style={{ padding: '11px 14px' }}
                    >
                      <div className="spotlight-top">
                        <span className="spotlight-country" style={{ fontSize: '0.94rem' }}>
                          {sp.label}
                        </span>
                        <span className="profile-summary-mono" style={{ fontSize: '0.74rem' }}>
                          EB-2: {formatCompactCutoff(sp.eb2_fa)} · EB-3: {formatCompactCutoff(sp.eb3_fa)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {(digest.sections || []).map((section) => (
            <section key={section.id} className="track-section">
              <div className="section-rule">
                <h3>{section.title}</h3>
                <span className="section-rule-meta">{section.items.length} highlighted</span>
              </div>
              {section.summary && <p className="track-summary">{section.summary}</p>}
              <div className="story-list">
                {section.items.map((story) => (
                  <div key={story.id} className="story-row">
                    <a
                      href={story.url}
                      target="_blank"
                      rel="noreferrer"
                      className="story-link"
                    >
                      {story.title}
                    </a>
                    <div className="story-meta">
                      <span
                        className={`badge ${
                          story.source_type === 'official'
                            ? 'badge-navy'
                            : story.source_type === 'law_firm'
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
                      {(story.visa_tags || []).slice(0, 3).map((tag) => (
                        <span key={tag} className="badge badge-neutral">
                          {tag}
                        </span>
                      ))}
                    </div>
                    {story.summary && <p className="story-summary">{story.summary}</p>}
                  </div>
                ))}
                {section.items.length === 0 && (
                  <p className="story-summary">
                    No new high-priority alerts captured in this lookback window.
                  </p>
                )}
              </div>
            </section>
          ))}
        </article>

        {/* Right Intelligence Rail */}
        <aside className="briefing-sidebar">
          <div className="sheet sidebar-panel">
            <h3 className="sidebar-heading">{vb.latest.label} Visa Bulletin Notes</h3>
            <div className="mini-kv-list" style={{ marginBottom: '14px' }}>
              <div className="mini-kv">
                <span className="mini-kv-key">USCIS Filing Chart</span>
                <span className="badge badge-forward">{vb.latest.uscis_chart}</span>
              </div>
              <div className="mini-kv">
                <span className="mini-kv-key">EB-2 ROW / Filing</span>
                <span className="mini-kv-val">
                  {formatCompactCutoff(vb.latest.final_action?.['EB-2']?.ROW)} /{' '}
                  {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-2']?.ROW)}
                </span>
              </div>
              <div className="mini-kv">
                <span className="mini-kv-key">EB-2 China / Filing</span>
                <span className="mini-kv-val">
                  {formatCompactCutoff(vb.latest.final_action?.['EB-2']?.CHINA)} /{' '}
                  {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-2']?.CHINA)}
                </span>
              </div>
              <div className="mini-kv">
                <span className="mini-kv-key">EB-2 India / Filing</span>
                <span className="mini-kv-val">
                  {formatCompactCutoff(vb.latest.final_action?.['EB-2']?.INDIA)} /{' '}
                  {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-2']?.INDIA)}
                </span>
              </div>
            </div>

            {(vb.latest.notes || []).slice(0, 2).map((note, idx) => (
              <p
                key={idx}
                style={{
                  fontSize: '0.82rem',
                  color: note.toLowerCase().includes('warning')
                    ? 'var(--amber)'
                    : 'var(--ink-secondary)',
                  background: note.toLowerCase().includes('warning')
                    ? 'var(--amber-soft)'
                    : 'transparent',
                  padding: note.toLowerCase().includes('warning') ? '8px 10px' : '0',
                  borderRadius: '4px',
                  margin: '8px 0',
                  lineHeight: 1.5,
                }}
              >
                {note}
              </p>
            ))}

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: '10px' }}
              onClick={() => onJumpToTab('visa-bulletin')}
            >
              Open Full Visa Bulletin &amp; Analytics →
            </button>
          </div>

          <div className="sheet sidebar-panel">
            <h3 className="sidebar-heading">EB-5 Investor &amp; Set-Asides</h3>
            <div className="mini-kv-list" style={{ marginBottom: '10px' }}>
              <div className="mini-kv">
                <span className="mini-kv-key">Rural (20%) / TEA (10%) / Infra</span>
                <span className="badge badge-forward">Current (All)</span>
              </div>
              <div className="mini-kv">
                <span className="mini-kv-key">Unreserved — ROW</span>
                <span className="mini-kv-val" style={{ color: 'var(--forest)' }}>
                  {formatCompactCutoff(vb.latest.final_action?.['EB-5']?.ROW)}
                </span>
              </div>
              <div className="mini-kv">
                <span className="mini-kv-key">Unreserved — China (FA / Filing)</span>
                <span className="mini-kv-val">
                  {formatCompactCutoff(vb.latest.final_action?.['EB-5']?.CHINA)} /{' '}
                  {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-5']?.CHINA)}
                </span>
              </div>
              <div className="mini-kv">
                <span className="mini-kv-key">Unreserved — India (FA / Filing)</span>
                <span className="mini-kv-val">
                  {formatCompactCutoff(vb.latest.final_action?.['EB-5']?.INDIA)} /{' '}
                  {formatCompactCutoff(vb.latest.dates_for_filing?.['EB-5']?.INDIA)}
                </span>
              </div>
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '0.8rem',
                color: 'var(--ink-secondary)',
                lineHeight: 1.48,
              }}
            >
              All three RIA reserved set-aside categories remain Current for China, India, and ROW —
              allowing concurrent Form I-526E + I-485/EAD/AP filing for eligible U.S.-based investors.
            </p>
          </div>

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

            <div style={{ marginTop: '12px', fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
              Source:{' '}
              <a href={dol?.source_url} target="_blank" rel="noreferrer">
                flag.dol.gov/processingtimes
              </a>
            </div>
          </div>

          <div className="sheet sidebar-panel">
            <h3 className="sidebar-heading">Weekly Action Checklist</h3>
            <ul className="checklist-items">
              {(digest.action_checklist || []).map((item, idx) => (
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
              <h2>Email Edition Preview ({digest.issue_id})</h2>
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
