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

function CutoffTrendChart({ history, category, countriesToPlot, chartType }) {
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
        label: COUNTRY_LABELS[country] || country,
        color: SERIES_COLORS[country] || '#1A365D',
        points,
      };
    });
  }, [history, category, countriesToPlot, chartType]);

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

export default function VisaBulletinView({ snapshot, profile, onUpdateProfile }) {
  const vb = snapshot.visa_bulletin;
  const [chartType, setChartType] = useState('final_action');
  const [selectedCat, setSelectedCat] = useState(profile.primary_eb_category || 'EB-2');
  const [checkerCountryOverride, setCheckerCountryOverride] = useState('');
  const [compareMode, setCompareMode] = useState(profile.chargeability === 'ALL');

  const resolvedCountry =
    checkerCountryOverride || resolveDosCountry(profile.chargeability);
  const activeDosColumn =
    profile.chargeability && profile.chargeability !== 'ALL'
      ? resolveDosCountry(profile.chargeability)
      : '';

  const activeChartData = vb.latest[chartType] || {};
  const activeDeltas = vb.deltas?.[chartType] || {};
  const analytics = vb.backlog_analytics?.by_country || {};

  const faCutoff = vb.latest.final_action?.[selectedCat]?.[resolvedCountry];
  const dffCutoff = vb.latest.dates_for_filing?.[selectedCat]?.[resolvedCountry];
  const faCheck = checkPriorityDate(profile.priority_date, faCutoff);
  const dffCheck = checkPriorityDate(profile.priority_date, dffCutoff);

  const countriesToPlot = compareMode ? ['ROW', 'CHINA', 'INDIA'] : [resolvedCountry];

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
            {vb.latest.label} Employment-Based Visa Bulletin
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span className="badge badge-forward">
              USCIS I-485 Chart: {vb.latest.uscis_chart}
            </span>
            {profile.chargeability === 'VIETNAM' && (
              <span className="badge badge-navy">
                Vietnam uses Rest of World (ROW) cutoffs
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
        </div>
      </div>

      {/* Interactive Priority Date Checker */}
      <section className="sheet checker-grid" aria-label="Priority Date Eligibility Checker">
        <div className="field-group">
          <label className="field-label" htmlFor="checker-cat">
            EB Category
          </label>
          <select
            id="checker-cat"
            className="field-select"
            value={selectedCat}
            onChange={(e) => setSelectedCat(e.target.value)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EB_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="checker-country">
            Chargeability
          </label>
          <select
            id="checker-country"
            className="field-select"
            value={resolvedCountry}
            onChange={(e) => setCheckerCountryOverride(e.target.value)}
          >
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {c === 'ROW' ? 'Rest of World (incl. Vietnam)' : COUNTRY_LABELS[c]}
              </option>
            ))}
          </select>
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

      {/* Full Visa Bulletin Matrix Table */}
      <section className="sheet data-table-wrap" aria-label="Employment-Based Cutoff Table">
        <table className="data-table">
          <thead>
            <tr>
              <th>Category</th>
              {COUNTRIES.map((c) => (
                <th
                  key={c}
                  style={
                    c === activeDosColumn
                      ? { color: 'var(--navy)', fontWeight: 700 }
                      : undefined
                  }
                >
                  {c === 'ROW' && profile.chargeability === 'VIETNAM'
                    ? 'Rest of World (Vietnam)'
                    : COUNTRY_LABELS[c]}
                  {c === activeDosColumn ? ' ★' : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CATEGORIES.map((cat) => {
              const isProfileRow = cat === profile.primary_eb_category;
              return (
                <tr key={cat} className={isProfileRow ? 'is-profile-row' : ''}>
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
              );
            })}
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

      {/* Multi-Country Backlog & EB-2 vs EB-3 Arbitrage Analytics */}
      {Object.keys(analytics).length > 0 && (
        <section className="sheet chart-panel" aria-label="Multi-country backlog and velocity comparison">
          <div className="section-rule">
            <h3>Backlog Gap, 12-Month Velocity &amp; EB-2 vs EB-3 Spread ({selectedCat})</h3>
            <span className="section-rule-meta">
              {vb.backlog_analytics?.baseline_label} → {vb.latest.label}
            </span>
          </div>

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Chargeability</th>
                  <th>{selectedCat} Final Action</th>
                  <th>{selectedCat} Filing</th>
                  <th>Cutoff Backlog Gap</th>
                  <th>12-Mo Net Move</th>
                  <th>EB-2 vs EB-3 Spread</th>
                </tr>
              </thead>
              <tbody>
                {COUNTRIES.map((c) => {
                  const rowStats = analytics[c]?.categories?.[selectedCat];
                  const spread = analytics[c]?.eb2_vs_eb3;
                  return (
                    <tr key={c} className={c === activeDosColumn ? 'is-profile-row' : ''}>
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

      {/* Historical Trend Chart (Single Country OR ROW vs China vs India comparison) */}
      <section className="sheet chart-panel" aria-label="Historical Visa Bulletin Movement">
        <div className="section-rule">
          <h3>
            12-Month Cutoff Progression — {selectedCat}{' '}
            {compareMode ? '(ROW vs China vs India)' : `(${COUNTRY_LABELS[resolvedCountry]})`}
          </h3>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${compareMode ? 'is-active' : ''}`}
              onClick={() => setCompareMode(true)}
            >
              Compare ROW · China · India
            </button>
            <button
              type="button"
              className={`segmented-btn ${!compareMode ? 'is-active' : ''}`}
              onClick={() => setCompareMode(false)}
            >
              Single Country ({resolvedCountry})
            </button>
          </div>
        </div>

        <CutoffTrendChart
          history={vb.history}
          category={selectedCat}
          countriesToPlot={countriesToPlot}
          chartType={chartType}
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
