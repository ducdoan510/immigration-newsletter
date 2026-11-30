import { useState } from 'react';
import {
  ALL_VISA_TRACKS,
  CHARGEABILITY_MODES,
  EB_CATEGORY_LABELS,
  serializeProfileYaml,
} from '../utils/formatters';

export default function ProfileDrawer({ profile, defaultProfile, onUpdate, onClose }) {
  const [copied, setCopied] = useState(false);

  const selectableVisas = ALL_VISA_TRACKS.filter((v) => v !== 'Visa Bulletin');

  const toggleVisa = (visa) => {
    const current = new Set(profile.tracked_visas || []);
    if (current.has(visa)) {
      if (current.size > 1) current.delete(visa);
    } else {
      current.add(visa);
    }
    onUpdate({ ...profile, tracked_visas: Array.from(current) });
  };

  const selectAllVisas = () => {
    onUpdate({ ...profile, tracked_visas: selectableVisas });
  };

  const handleCopyYaml = async () => {
    const yamlText = serializeProfileYaml(profile);
    try {
      await navigator.clipboard.writeText(yamlText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadYaml = () => {
    const yamlText = serializeProfileYaml(profile);
    const blob = new Blob([yamlText], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'profile.yaml';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Configure global reader profile filter"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel">
        <div className="drawer-header">
          <h2>Profile Filters</h2>
          <button
            id="close-profile-btn"
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Done
          </button>
        </div>

        <div className="drawer-body">
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
            Your Profile acts as the <strong>single global filter</strong> across{' '}
            <strong>Weekly Briefing</strong>, <strong>Visa Bulletin</strong>, and{' '}
            <strong>Signal Feed</strong>. Selecting a country filters out news specific to other
            countries while keeping country-specific and US-wide rules that apply to you.
          </p>

          <div className="field-group">
            <label className="field-label" htmlFor="profile-chargeability">
              Country of Chargeability
            </label>
            <select
              id="profile-chargeability"
              className="field-select"
              value={profile.chargeability}
              onChange={(e) => onUpdate({ ...profile, chargeability: e.target.value })}
            >
              {CHARGEABILITY_MODES.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="profile-eb-cat">
              Primary Green Card Category
            </label>
            <select
              id="profile-eb-cat"
              className="field-select"
              value={profile.primary_eb_category}
              onChange={(e) => onUpdate({ ...profile, primary_eb_category: e.target.value })}
            >
              {Object.entries(EB_CATEGORY_LABELS).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="profile-priority-date">
              Priority Date (Optional)
            </label>
            <input
              id="profile-priority-date"
              type="date"
              className="field-input"
              value={profile.priority_date || ''}
              onChange={(e) => onUpdate({ ...profile, priority_date: e.target.value })}
            />
          </div>

          <div className="field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label">
                Tracked Visa Categories ({(profile.tracked_visas || []).length}/{selectableVisas.length})
              </span>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                onClick={selectAllVisas}
              >
                Select All
              </button>
            </div>
            <div className="chip-row">
              {selectableVisas.map((visa) => {
                const active = (profile.tracked_visas || []).includes(visa);
                return (
                  <button
                    key={visa}
                    type="button"
                    className={`filter-chip ${active ? 'is-selected' : ''}`}
                    onClick={() => toggleVisa(visa)}
                  >
                    {visa}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              marginTop: 'auto',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                id="copy-profile-yaml-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleCopyYaml}
              >
                {copied ? 'Copied profile.yaml' : 'Copy profile.yaml'}
              </button>
              <button
                id="download-profile-yaml-btn"
                type="button"
                className="btn btn-secondary"
                onClick={handleDownloadYaml}
              >
                Download YAML
              </button>
            </div>
            <button
              id="reset-profile-btn"
              type="button"
              className="btn btn-secondary"
              onClick={() => onUpdate(defaultProfile)}
            >
              Reset to All Countries &amp; All Tracks
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
