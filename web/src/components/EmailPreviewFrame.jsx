import { useEffect, useRef, useState } from 'react';

function sanitizeEmailBody(rawHtml) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll('script, iframe, object, embed').forEach((el) => el.remove());
  doc.querySelectorAll('a[href]').forEach((a) => {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });
  return doc.body ? doc.body.innerHTML : rawHtml;
}

export default function EmailPreviewFrame({ htmlPath, maxHeight }) {
  const hostRef = useRef(null);
  const shadowRef = useRef(null);
  const [loaded, setLoaded] = useState({ path: '', html: '', error: '' });

  const isLoading = Boolean(htmlPath) && loaded.path !== htmlPath;
  const htmlBody = loaded.path === htmlPath ? loaded.html : '';
  const errorMsg = loaded.path === htmlPath ? loaded.error : '';

  useEffect(() => {
    if (!htmlPath) return;
    let cancelled = false;
    fetch(`./data/${htmlPath}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((raw) => {
        if (!cancelled) {
          setLoaded({ path: htmlPath, html: sanitizeEmailBody(raw), error: '' });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded({
            path: htmlPath,
            html: '',
            error: `Unable to load Email HTML (${err.message}).`,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [htmlPath]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!shadowRef.current) {
      shadowRef.current = host.shadowRoot || host.attachShadow({ mode: 'open' });
    }
    const shadow = shadowRef.current;
    if (htmlBody) {
      shadow.innerHTML = `
        <style>
          :host { display: block; width: 100%; background: #F8F7F4; }
          * { box-sizing: border-box; }
        </style>
        <div>${htmlBody}</div>
      `;
    } else {
      shadow.innerHTML = '';
    }
  }, [htmlBody]);

  if (errorMsg) {
    return (
      <div className="email-preview-state" style={{ color: 'var(--crimson)' }}>
        {errorMsg}
      </div>
    );
  }

  return (
    <div
      className="email-preview-surface"
      style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}
    >
      {isLoading && (
        <div className="email-preview-state">Loading Email HTML preview...</div>
      )}
      <div ref={hostRef} aria-label="Rendered HTML Email Preview" />
    </div>
  );
}
