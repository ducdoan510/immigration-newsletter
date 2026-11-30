import { useMemo, useState } from 'react';
import {
  COUNTRY_LABELS,
  EB_CATEGORY_LABELS,
  checkPriorityDate,
  formatCutoff,
  resolveDosCountry,
} from '../utils/formatters';

const CATEGORIES = ['EB-1', 'EB-2', 'EB-3', 'EB-3-OW', 'EB-4', 'EB-5'];
const COUNTRIES = ['ROW', 'CHINA', 'INDIA', 'MEXICO', 'PHILIPPINES'];

const SERIES_COLORS = {
  ROW: '#1A365D',
  CHINA: '#B45309',
  INDIA: '#166534',
  MEXICO: '#475569',
  PHILIPPINES: '#7C2D12',
};

function cutoffToYearFloat(val, bulletinMonth) {
  if (!val || val === 'U') return null;
  if (val === 'C') {
    const [y, m] = bulletinMonth.split('-').map(Number);
    return y + (m - 1) / 12;
  }
  const [y, m, d] = val.split('-').map(Number);
  if (!y || !m) return null;
  return y + (m - 1) / 12 + ((d || 1) - 1) / 365;
}

function CutoffTrendChart({ history, category, countriesToPlot, chartType, customLabel }) {
  const seriesList = useMemo(() => {
    return countriesToPlot.map((country) => {
      const points = (history || []).map((b) => {
        const raw = b[chartType]?.[category]?.[country];
        return {
          month: b.month,
          label: b.label.replace(' 202', " '2"),
          raw,
          yVal: cutoffToYearFloat(raw, b.month),
        };
      });
      return {
        country,
        label:
          countriesToPlot.length === 1 && customLabel
            ? customLabel
            : COUNTRY_LABELS[country] || country,
        color: SERIES_COLORS[country] || '#1A365D',
        points,
      };
    });
  }, [history, category, countriesToPlot, chartType, customLabel]);

  const allNumeric = seriesList.flatMap((s) =>
    s.points.filter((p) => p.yVal !== null).map((p) => p.yVal)
  );
  const months = history || [];

  if (allNumeric.length < 2 || months.length < 2) {
    return (
      <p style={{ color: 'var(--ink-muted)', fontSize: '0.86rem' }}>
        Not enough dated cutoffs to render a progression chart for this selection.
      </p>
    );
  }

  const width = 780;
  const height = 250;
  const pad = { top: 24, right: 32, bottom: 38, left: 60 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const rawMin = Math.min(...allNumeric);
  const rawMax = Math.max(...allNumeric);
  const minY = Math.floor(rawMin) - (rawMax - rawMin < 1 ? 0.25 : 0.5);
  const maxY = Math.ceil(rawMax) + (rawMax - rawMin < 1 ? 0.25 : 0.5);
  const spanY = Math.max(0.5, maxY - minY);

  const xPos = (i) => pad.left + (i / (months.length - 1)) * innerW;
  const yPos = (val) => pad.top + innerH - ((val - minY) / spanY) * innerH;

  const yTicks = 4;
  const tickValues = Array.from({ length: yTicks + 1 }, (_, i) => minY + (spanY * i) / yTicks);

  return (
    <div>
      <div className="chart-legend">
        {seriesList.map((s) => (
          <span key={s.country} className="legend-item">
            <span className="legend-swatch" style={{ background: s.color }} />
            <span>{s.label}</span>
          </span>
        ))}
        <span style={{ color: 'var(--ink-muted)', fontSize: '0.74rem' }}>
          (Hover dots for exact cutoffs; gaps indicate &ldquo;Unavailable&rdquo;)
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="trend-svg"
        role="img"
        aria-label={`${category} Visa Bulletin historical progression`}
      >
        {tickValues.map((tv, idx) => {
          const y = yPos(tv);
          const yr = Math.floor(tv);
          const mo = Math.min(11, Math.max(0, Math.floor((tv - yr) * 12)));
          const monthShort = [
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ][mo];
          return (
            <g key={idx}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#E5E0D5"
                strokeDasharray="3,3"
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="10.5"
                fill="#677280"
                fontFamily="JetBrains Mono, monospace"
              >
                {monthShort} {yr}
              </text>
            </g>
          );
        })}

        {months.map((b, idx) => (
          <text
            key={b.month}
            x={xPos(idx)}
            y={height - 12}
            textAnchor="middle"
            fontSize="10.5"
            fill="#525D6A"
            fontFamily="JetBrains Mono, monospace"
          >
            {b.label.replace(' 202', " '2")}
          </text>
        ))}

        {seriesList.map((series) => {
          const segments = [];
          let cur = [];
          series.points.forEach((p, idx) => {
            if (p.yVal === null) {
              if (cur.length) segments.push(cur);
              cur = [];
            } else {
              cur.push({ ...p, x: xPos(idx), y: yPos(p.yVal) });
            }
          });
          if (cur.length) segments.push(cur);

          return (
            <g key={series.country}>
              {segments.map((seg, sIdx) => (
                <polyline
                  key={sIdx}
                  fill="none"
                  stroke={series.color}
                  strokeWidth="2.3"
                  points={seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                />
              ))}
              {series.points.map((p, idx) =>
                p.yVal !== null ? (
                  <circle
                    key={p.month}
                    cx={xPos(idx)}
                    cy={yPos(p.yVal)}
                    r="4"
                    fill={series.color}
                    stroke="#FFFFFF"
                    strokeWidth="1.6"
                  >
                    <title>
                      {series.label} · {p.label}: {formatCutoff(p.raw)}
                    </title>
                  </circle>
                ) : null
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function VisaBulletinView({
  snapshot,
  profile,
  onUpdateProfile,
  onOpenProfile,
}) {
  const vb = snapshot.visa_bulletin;
  const [chartType, setChartType] = useState('final_action');

  const charge = profile.chargeability || 'ALL';
  const isAllMode = charge === 'ALL';
  const dosCountry = resolveDosCountry(charge);
  const countryLabel = isAllMode ? 'Rest of World' : COUNTRY_LABELS[charge] || charge;
  const primaryCat = profile.primary_eb_category || 'EB-2';

  const activeChartData = vb.latest[chartType] || {};
  const activeDeltas = vb.deltas?.[chartType] || {};
  const analytics = vb.backlog_analytics?.by_country || {};
  const singleCountryAnalytics = analytics[dosCountry];

  const faCutoff = vb.latest.final_action?.[primaryCat]?.[dosCountry];
  const dffCutoff = vb.latest.dates_for_filing?.[primaryCat]?.[dosCountry];
  const faCheck = checkPriorityDate(profile.priority_date, faCutoff);
  const dffCheck = checkPriorityDate(profile.priority_date, dffCutoff);

  const countriesToPlot = isAllMode ? ['ROW', 'CHINA', 'INDIA'] : [dosCountry];

  return (
    <div>
      <div className="vb-header-row">
        <div>
          <span className="brand-kicker">
            U.S. Department of State · Fiscal Year {vb.latest.fiscal_year}
          </span>
          <h2
            style={{
              margin: '4px 0 6px',
              fontFamily: 'var(--font-serif)',
              fontSize: '1.85rem',
              letterSpacing: '-0.02em',
            }}
          >
            {vb.latest.label} Visa Bulletin
            {!isAllMode ? ` — ${countryLabel}` : ' (All Countries)'}
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span className="badge badge-forward">
              USCIS I-485 Chart: {vb.latest.uscis_chart}
            </span>
            {charge === 'VIETNAM' && (
              <span className="badge badge-navy">
                Vietnam uses DOS Rest of World (ROW) cutoffs
              </span>
            )}
            <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              Comparing against {vb.previous_label} ·{' '}
              <a href={vb.latest.source_url} target="_blank" rel="noreferrer">
                Official DOS Bulletin ↗
              </a>
            </span>
          </div>
        </div>

        <div className="vb-controls">
          {isAllMode && (
            <div className="segmented" role="group" aria-label="Visa Bulletin chart selector">
              <button
                id="chart-final-action-btn"
                type="button"
                className={`segmented-btn ${chartType === 'final_action' ? 'is-active' : ''}`}
                onClick={() => setChartType('final_action')}
              >
                Final Action Dates
              </button>
              <button
                id="chart-filing-btn"
                type="button"
                className={`segmented-btn ${chartType === 'dates_for_filing' ? 'is-active' : ''}`}
                onClick={() => setChartType('dates_for_filing')}
              >
                Dates for Filing
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Priority Date Checker driven strictly by active Profile (no duplicate Country/EB dropdowns) */}
      <section
        className="sheet"
        style={{
          padding: '18px 22px',
          marginBottom: '22px',
          display: 'grid',
          gridTemplateColumns: 'minmax(200px, 1fr) minmax(180px, 220px) minmax(240px, 1.5fr)',
          gap: '16px',
          alignItems: 'center',
        }}
        aria-label="Priority Date Eligibility Checker"
      >
        <div>
          <span className="field-label">Active Profile Track</span>
          <div style={{ marginTop: '4px', fontWeight: 600, fontSize: '0.94rem' }}>
            {EB_CATEGORY_LABELS[primaryCat]} · {countryLabel}
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ marginTop: '8px', padding: '4px 10px', fontSize: '0.74rem' }}
            onClick={onOpenProfile}
          >
            Change Track in Profile
          </button>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="checker-pd">
            Your Priority Date
          </label>
          <input
            id="checker-pd"
            type="date"
            className="field-input"
            value={profile.priority_date || ''}
            onChange={(e) => onUpdateProfile({ ...profile, priority_date: e.target.value })}
          />
        </div>

        <div className={`eligibility-result ${dffCheck.status}`}>
          <strong>
            I-485 Filing ({vb.latest.uscis_chart}):{' '}
            {vb.latest.uscis_chart === 'Dates for Filing' ? dffCheck.title : faCheck.title}
          </strong>
          <div style={{ marginTop: '3px', fontSize: '0.78rem' }}>
            Filing: {formatCutoff(dffCutoff)} · Final Action: {formatCutoff(faCutoff)}
            {profile.priority_date && ` — ${dffCheck.detail}`}
          </div>
        </div>
      </section>

      {/* Single-Country Focused Table vs Full 5-Country Matrix (when ALL is active) */}
      {isAllMode ? (
        <>
          <section className="sheet data-table-wrap" aria-label="Employment-Based Cutoff Table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Category</th>
                  {COUNTRIES.map((c) => (
                    <th key={c}>{COUNTRY_LABELS[c]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((cat) => (
                  <tr key={cat} className={cat === primaryCat ? 'is-profile-row' : ''}>
                    <td>
                      <strong>{cat}</strong>
                      <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                        {EB_CATEGORY_LABELS[cat].replace(`${cat} `, '')}
                      </div>
                    </td>
                    {COUNTRIES.map((country) => {
                      const val = activeChartData?.[cat]?.[country] || '—';
                      const delta = activeDeltas?.[cat]?.[country];
                      return (
                        <td key={country}>
                          <span
                            className="cell-date"
                            style={
                              val === 'C'
                                ? { color: 'var(--forest)' }
                                : val === 'U'
                                ? { color: 'var(--crimson)' }
                                : undefined
                            }
                          >
                            {formatCutoff(val)}
                          </span>
                          {delta && (
                            <span className={`cell-delta ${delta.direction}`}>
                              {delta.label}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr style={{ background: 'var(--forest-soft)' }}>
                  <td>
                    <strong style={{ color: 'var(--forest)' }}>EB-5 Set-Asides</strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)' }}>
                      Rural 20% · High-Unemp. 10% · Infra 2%
                    </div>
                  </td>
                  {COUNTRIES.map((country) => (
                    <td key={country}>
                      <span className="cell-date" style={{ color: 'var(--forest)' }}>
                        Current (C)
                      </span>
                      <span className="cell-delta forward">Concurrent I-485</span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </section>

          {Object.keys(analytics).length > 0 && (
            <section className="sheet chart-panel" aria-label="Multi-country backlog comparison">
              <div className="section-rule">
                <h3>Backlog Gap, 12-Month Velocity &amp; EB-2 vs EB-3 Spread ({primaryCat})</h3>
                <span className="section-rule-meta">
                  {vb.backlog_analytics?.baseline_label} → {vb.latest.label}
                </span>
              </div>

              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Chargeability</th>
                      <th>{primaryCat} Final Action</th>
                      <th>{primaryCat} Filing</th>
                      <th>Cutoff Backlog Gap</th>
                      <th>12-Mo Net Move</th>
                      <th>EB-2 vs EB-3 Spread</th>
                    </tr>
                  </thead>
                  <tbody>
                    {COUNTRIES.map((c) => {
                      const rowStats = analytics[c]?.categories?.[primaryCat];
                      const spread = analytics[c]?.eb2_vs_eb3;
                      return (
                        <tr key={c}>
                          <td>
                            <strong>{COUNTRY_LABELS[c]}</strong>
                          </td>
                          <td>
                            <span className="cell-date">{formatCutoff(rowStats?.final_action)}</span>
                          </td>
                          <td>
                            <span className="cell-date">{formatCutoff(rowStats?.dates_for_filing)}</span>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                rowStats?.backlog_label === 'Current'
                                  ? 'badge-forward'
                                  : rowStats?.backlog_years >= 5
                                  ? 'badge-warn'
                                  : 'badge-neutral'
                              }`}
                            >
                              {rowStats?.backlog_label || '—'}
                            </span>
                          </td>
                          <td>
                            <span className={`cell-delta ${rowStats?.ytd_delta?.direction || 'held'}`}>
                              {rowStats?.ytd_delta?.label || '—'}
                            </span>
                          </td>
                          <td style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                            {spread?.note || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      ) : (
        <section className="sheet data-table-wrap" aria-label={`${countryLabel} Visa Bulletin Table`}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Final Action (Approval)</th>
                <th>Dates for Filing (I-485)</th>
                <th>Backlog Gap</th>
                <th>12-Mo Net Move</th>
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map((cat) => {
                const faVal = vb.latest.final_action?.[cat]?.[dosCountry] || '—';
                const dffVal = vb.latest.dates_for_filing?.[cat]?.[dosCountry] || '—';
                const faDelta = vb.deltas?.final_action?.[cat]?.[dosCountry];
                const dffDelta = vb.deltas?.dates_for_filing?.[cat]?.[dosCountry];
                const catStats = singleCountryAnalytics?.categories?.[cat];
                return (
                  <tr key={cat} className={cat === primaryCat ? 'is-profile-row' : ''}>
                    <td>
                      <strong>{cat}</strong>
                      {cat === primaryCat && (
                        <span className="badge badge-navy" style={{ marginLeft: '6px' }}>
                          Profile
                        </span>
                      )}
                      <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                        {EB_CATEGORY_LABELS[cat].replace(`${cat} `, '')}
                      </div>
                    </td>
                    <td>
                      <span
                        className="cell-date"
                        style={
                          faVal === 'C'
                            ? { color: 'var(--forest)' }
                            : faVal === 'U'
                            ? { color: 'var(--crimson)' }
                            : undefined
                        }
                      >
                        {formatCutoff(faVal)}
                      </span>
                      {faDelta && (
                        <span className={`cell-delta ${faDelta.direction}`}>
                          {faDelta.label} vs {vb.previous_label}
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className="cell-date"
                        style={
                          dffVal === 'C'
                            ? { color: 'var(--forest)' }
                            : dffVal === 'U'
                            ? { color: 'var(--crimson)' }
                            : undefined
                        }
                      >
                        {formatCutoff(dffVal)}
                      </span>
                      {dffDelta && (
                        <span className={`cell-delta ${dffDelta.direction}`}>
                          {dffDelta.label}
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          catStats?.backlog_label === 'Current'
                            ? 'badge-forward'
                            : catStats?.backlog_years >= 5
                            ? 'badge-warn'
                            : 'badge-neutral'
                        }`}
                      >
                        {catStats?.backlog_label || '—'}
                      </span>
                    </td>
                    <td>
                      <span className={`cell-delta ${catStats?.ytd_delta?.direction || 'held'}`}>
                        {catStats?.ytd_delta?.label || '—'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              <tr style={{ background: 'var(--forest-soft)' }}>
                <td>
                  <strong style={{ color: 'var(--forest)' }}>EB-5 Set-Asides</strong>
                  <div style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)' }}>
                    Rural 20% · High-Unemp. 10% · Infra 2%
                  </div>
                </td>
                <td>
                  <span className="cell-date" style={{ color: 'var(--forest)' }}>
                    Current (C)
                  </span>
                </td>
                <td>
                  <span className="cell-date" style={{ color: 'var(--forest)' }}>
                    Current (C)
                  </span>
                  <span className="cell-delta forward">Concurrent I-485</span>
                </td>
                <td>
                  <span className="badge badge-forward">Current</span>
                </td>
                <td>
                  <span className="cell-delta held">No backlog</span>
                </td>
              </tr>
            </tbody>
          </table>

          {singleCountryAnalytics?.eb2_vs_eb3?.note && (
            <div
              style={{
                padding: '12px 16px',
                background: 'var(--bg-inset)',
                borderTop: '1px solid var(--border-subtle)',
                fontSize: '0.84rem',
                color: 'var(--ink-secondary)',
              }}
            >
              <strong>EB-2 vs EB-3 ({countryLabel}):</strong> {singleCountryAnalytics.eb2_vs_eb3.note}
            </div>
          )}
        </section>
      )}

      {/* Historical Trend Chart automatically driven by active Profile */}
      <section className="sheet chart-panel" aria-label="Historical Visa Bulletin Movement">
        <div className="section-rule">
          <h3>
            12-Month Cutoff Progression — {primaryCat}{' '}
            {isAllMode ? '(ROW vs China vs India)' : `(${countryLabel})`}
          </h3>
          {!isAllMode && (
            <div className="segmented">
              <button
                type="button"
                className={`segmented-btn ${chartType === 'final_action' ? 'is-active' : ''}`}
                onClick={() => setChartType('final_action')}
              >
                Final Action
              </button>
              <button
                type="button"
                className={`segmented-btn ${chartType === 'dates_for_filing' ? 'is-active' : ''}`}
                onClick={() => setChartType('dates_for_filing')}
              >
                Dates for Filing
              </button>
            </div>
          )}
        </div>

        <CutoffTrendChart
          history={vb.history}
          category={primaryCat}
          countriesToPlot={countriesToPlot}
          chartType={chartType}
          customLabel={!isAllMode ? countryLabel : null}
        />

        <div
          style={{
            marginTop: '14px',
            paddingTop: '12px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '0.84rem',
            color: 'var(--ink-secondary)',
          }}
        >
          {(vb.latest.notes || []).map((note, idx) => (
            <div key={idx}>• {note}</div>
          ))}
        </div>
      </section>
    </div>
  );
}
