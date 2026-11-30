import { useEffect, useMemo, useState } from 'react';
import Header from './components/Header';
import ProfileDrawer from './components/ProfileDrawer';
import DigestView from './components/DigestView';
import VisaBulletinView from './components/VisaBulletinView';
import SignalFeedView from './components/SignalFeedView';
import ArchiveView from './components/ArchiveView';
import { filterSignalsByProfile } from './utils/profileFilter';

const PROFILE_STORAGE_KEY = 'us_tech_immigration_profile_v2';

export default function App() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('briefing');
  const [profileOpen, setProfileOpen] = useState(false);
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    fetch('./data/latest_snapshot.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        setSnapshot(data);
        const defaults = data.default_profile || {
          name: 'US Tech Immigration Digest — All Tracks',
          chargeability: 'ALL',
          primary_eb_category: 'EB-2',
          priority_date: '',
          tracked_visas: [
            'H-1B',
            'H-4 EAD',
            'F-1',
            'Day 1 CPT',
            'J-1',
            'L-1',
            'O-1',
            'EB-1',
            'EB-2',
            'EB-3',
            'EB-5',
            'PERM',
            'Policy',
          ],
        };
        try {
          const saved = localStorage.getItem(PROFILE_STORAGE_KEY);
          setProfile(saved ? { ...defaults, ...JSON.parse(saved) } : defaults);
        } catch {
          setProfile(defaults);
        }
      })
      .catch((err) => {
        setError(
          `Could not load latest_snapshot.json (${err.message}). Run python3 -m pipeline.run_digest first.`
        );
      });
  }, []);

  const filteredSignals = useMemo(
    () => (snapshot && profile ? filterSignalsByProfile(snapshot.signals || [], profile) : []),
    [snapshot, profile]
  );

  const handleUpdateProfile = (nextProfile) => {
    setProfile(nextProfile);
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
    } catch {
      // Ignore storage quota / private-mode errors
    }
  };

  const handleSelectChargeability = (code) => {
    if (!profile) return;
    handleUpdateProfile({ ...profile, chargeability: code });
  };

  if (error) {
    return (
      <div className="main-container">
        <div className="sheet" style={{ padding: '32px' }}>
          <h1 className="brand-title">US Tech Immigration Tracker</h1>
          <p style={{ color: 'var(--crimson)', marginTop: '12px' }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!snapshot || !profile) {
    return (
      <div className="main-container">
        <div className="sheet" style={{ padding: '40px', textAlign: 'center', color: 'var(--ink-muted)' }}>
          Loading latest US tech immigration snapshot...
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        profile={profile}
        onSelectChargeability={handleSelectChargeability}
        onOpenProfile={() => setProfileOpen(true)}
        latestIssueId={snapshot.latest_issue_id}
        updatedAt={snapshot.updated_at}
        filteredSignalCount={filteredSignals.length}
        totalSignalCount={(snapshot.signals || []).length}
      />

      <main className="main-container">
        {activeTab === 'briefing' && (
          <DigestView
            snapshot={snapshot}
            profile={profile}
            filteredSignals={filteredSignals}
            onSelectChargeability={handleSelectChargeability}
            onOpenProfile={() => setProfileOpen(true)}
            onJumpToTab={setActiveTab}
          />
        )}
        {activeTab === 'visa-bulletin' && (
          <VisaBulletinView
            snapshot={snapshot}
            profile={profile}
            onUpdateProfile={handleUpdateProfile}
            onOpenProfile={() => setProfileOpen(true)}
          />
        )}
        {activeTab === 'signals' && (
          <SignalFeedView
            filteredSignals={filteredSignals}
            totalSignalCount={(snapshot.signals || []).length}
            profile={profile}
            onOpenProfile={() => setProfileOpen(true)}
            onSelectChargeability={handleSelectChargeability}
          />
        )}
        {activeTab === 'archive' && <ArchiveView snapshot={snapshot} />}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>
            Sources: U.S. DOS Visa Bulletin, DOL FLAG, Federal Register API, Murthy Law, BAL Global, Hacker News.
          </span>
          <span>Informational intelligence briefing only — not legal advice.</span>
        </div>
      </footer>

      {profileOpen && (
        <ProfileDrawer
          profile={profile}
          defaultProfile={snapshot.default_profile}
          onUpdate={handleUpdateProfile}
          onClose={() => setProfileOpen(false)}
        />
      )}
    </div>
  );
}
