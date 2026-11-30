import { useEffect, useState } from 'react';
import { formatShortDate } from '../utils/formatters';
import EmailPreviewFrame from './EmailPreviewFrame';

export default function ArchiveView({ snapshot }) {
  const issues = snapshot.issues_index || [];
  const [selectedId, setSelectedId] = useState(issues[0]?.issue_id || snapshot.latest_issue_id);
  const [viewMode, setViewMode] = useState('email'); // 'email' | 'markdown'
  const [loadedMd, setLoadedMd] = useState({ path: '', text: '' });

  const activeIssue = issues.find((i) => i.issue_id === selectedId) || issues[0];
  const activeMdPath = activeIssue?.md_path || '';
  const activeHtmlPath = activeIssue?.html_path || '';
  const loadingMd = viewMode === 'markdown' && Boolean(activeMdPath) && loadedMd.path !== activeMdPath;
  const markdownText = loadedMd.path === activeMdPath ? loadedMd.text : '';

  useEffect(() => {
    if (!activeMdPath || viewMode !== 'markdown') return;
    let cancelled = false;
    fetch(`./data/${activeMdPath}`)
      .then((res) => (res.ok ? res.text() : 'Unable to load Markdown archive.'))
      .then((txt) => {
        if (!cancelled) setLoadedMd({ path: activeMdPath, text: txt });
      })
      .catch(() => {
        if (!cancelled) setLoadedMd({ path: activeMdPath, text: 'Unable to load Markdown archive.' });
      });
    return () => {
      cancelled = true;
    };
  }, [activeMdPath, viewMode]);

  if (!activeIssue) {
    return (
      <div className="sheet" style={{ padding: '32px', textAlign: 'center', color: 'var(--ink-muted)' }}>
        No archived weekly digests found yet. Run <code>python3 -m pipeline.run_digest</code> to generate your first issue.
      </div>
    );
  }

  return (
    <div className="archive-layout">
      <aside className="sheet" aria-label="Past digest issues">
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
          <span className="field-label">Weekly Issues ({issues.length})</span>
        </div>
        {issues.map((issue) => (
          <button
            key={issue.issue_id}
            type="button"
            className={`archive-item ${issue.issue_id === activeIssue.issue_id ? 'is-active' : ''}`}
            onClick={() => setSelectedId(issue.issue_id)}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="profile-summary-mono">{issue.issue_id}</span>
              <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                {formatShortDate(issue.generated_at)}
              </span>
            </div>
            <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--ink-primary)' }}>
              {issue.headline}
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
              {issue.visa_bulletin_label} · {issue.total_signals} signals
            </div>
          </button>
        ))}
      </aside>

      <section className="sheet archive-reader">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '16px',
          }}
        >
          <div>
            <span className="brand-kicker">
              Issue {activeIssue.issue_id} · Full All-Country Archive Edition · Mode:{' '}
              {activeIssue.generation_mode}
            </span>
            <h2
              style={{
                margin: '4px 0 0',
                fontFamily: 'var(--font-serif)',
                fontSize: '1.4rem',
              }}
            >
              {activeIssue.headline}
            </h2>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="segmented" role="tablist" aria-label="Archive format selector">
              <button
                id="archive-email-html-btn"
                type="button"
                role="tab"
                aria-selected={viewMode === 'email'}
                className={`segmented-btn ${viewMode === 'email' ? 'is-active' : ''}`}
                onClick={() => setViewMode('email')}
              >
                Email HTML
              </button>
              <button
                id="archive-markdown-btn"
                type="button"
                role="tab"
                aria-selected={viewMode === 'markdown'}
                className={`segmented-btn ${viewMode === 'markdown' ? 'is-active' : ''}`}
                onClick={() => setViewMode('markdown')}
              >
                Markdown
              </button>
            </div>
            <a
              href={`./data/${activeHtmlPath}`}
              download={`${activeIssue.issue_id}.html`}
              className="btn btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              Download .html
            </a>
            <a
              href={`./data/${activeMdPath}`}
              download={`${activeIssue.issue_id}.md`}
              className="btn btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              Download .md
            </a>
          </div>
        </div>

        {viewMode === 'email' ? (
          <EmailPreviewFrame htmlPath={activeHtmlPath} />
        ) : (
          <pre className="markdown-pre">
            {loadingMd ? 'Loading Markdown archive...' : markdownText}
          </pre>
        )}
      </section>
    </div>
  );
}
