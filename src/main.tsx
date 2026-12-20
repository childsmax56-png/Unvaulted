import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, useParams, Navigate, useLocation } from 'react-router-dom';
import App from './App.tsx';
import { LandingPage } from './LandingPage.tsx';
import './index.css';
import { SettingsProvider } from './SettingsContext.tsx';
import { DownloadManagerProvider } from './DownloadManagerContext.tsx';
import { DownloadProgressWidget } from './components/DownloadProgressWidget.tsx';

import { ErrorBoundary } from './ErrorBoundary.tsx';
import { setActiveConfig, activeConfig } from './artists/activeConfig.ts';
import { getArtistConfig } from './artists/registry.ts';
import { buildCommunityConfig } from './artists/communityConfigBase.ts';
import { recordArtistVisit } from './visits.ts';
import { MyTrackerPage } from './MyTrackerPage.tsx';
import { SnippetGamePage } from './SnippetGamePage.tsx';
import { YeditsPage } from './YeditsPage.tsx';
import { ListeningStatsPage } from './ListeningStatsPage.tsx';
import { ForYouPage } from './ForYouPage.tsx';
import { TierListPage } from './TierListPage.tsx';
import { TermsPage } from './TermsPage.tsx';
import { PrivacyPage } from './PrivacyPage.tsx';
import { DownloadPage } from './DownloadPage.tsx';
import { CreateTrackerPage } from './CreateTrackerPage.tsx';
import { CommunityPage } from './CommunityPage.tsx';
import { PlaylistsPage } from './PlaylistsPage.tsx';
import { ProducersPage } from './ProducersPage.tsx';
import { TrackerArchivePage } from './TrackerArchivePage.tsx';
import { ChangesPage } from './ChangesPage.tsx';
import { MostPlayedPage } from './MostPlayedPage.tsx';
import { AlertsPage } from './AlertsPage.tsx';
import { ListenTogetherDialog } from './rooms/ListenTogetherDialog.tsx';
import { RoomPage } from './RoomPage.tsx';
import { AdminPage } from './AdminPage.tsx';
import { ProfilePage } from './ProfilePage.tsx';
import { GlobalPlaylistProvider } from './GlobalPlaylistContext.tsx';
import { GlobalMiniPlayer } from './player/GlobalMiniPlayer.tsx';
import { GlobalPlayer } from './player/GlobalPlayer.tsx';
import { GlobalSpotifyHost } from './player/GlobalSpotifyHost.tsx';

// Top-level path segments that are app routes, not trackers. Anything else is a
// tracker slug (official registry first, then the community fallback).
const RESERVED_TOP_SEGMENTS = new Set([
  'my-tracker', 'game', 'guess', 'yedits', 'yeditsgold', 'listening', 'tierlist',
  'terms', 'privacy', 'download', 'create-tracker', 'community', 'playlists',
  'foryou', 'admin', 'u', 'producers', 'archive', 'changes', 'alerts', 'rooms',
  'most-played',
]);

// iOS WebKit doesn't always clamp/reset the window scroll on client-side route
// changes, so a page can open already scrolled past its header. Always start
// a new route at the top.
if (typeof history !== 'undefined' && 'scrollRestoration' in history) history.scrollRestoration = 'manual';
function ScrollToTopOnRouteChange() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

// Renders the persistent mini player on any route where the per-artist <App>
// is NOT mounted (landing page, /my-tracker, etc.). On artist routes App shows
// its own full PlayerBar, so this hides itself to avoid a duplicate bar.
function GlobalPlayerMount() {
  const location = useLocation();
  const firstSegment = location.pathname.split('/').filter(Boolean)[0];
  // Official trackers and community slugs both mount <App>; only reserved app
  // routes (and the landing page) show the standalone mini player.
  const onArtistRoute = !!firstSegment && !RESERVED_TOP_SEGMENTS.has(firstSegment);
  if (onArtistRoute) return null;
  // Rooms drive playback themselves and keep the simple mini player; everywhere
  // else gets the trackers' full player.
  const inRoom = firstSegment === 'rooms';
  return <><GlobalSpotifyHost />{inRoom ? <GlobalMiniPlayer /> : <GlobalPlayer />}</>;
}

// Mounts the shared tracker <App> for a community (DB-backed) tracker after
// fetching its runtime config. Used when the slug isn't an official tracker.
function CommunityArtistRoute({ slug }: { slug: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'notfound'>('loading');

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    const token = localStorage.getItem('vg_token');
    fetch(`/api/community/config/${slug}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('not found'))))
      .then((payload) => {
        if (cancelled) return;
        setActiveConfig(buildCommunityConfig(payload));
        setState('ready');
      })
      .catch(() => { if (!cancelled) setState('notfound'); });
    return () => { cancelled = true; };
  }, [slug]);

  if (state === 'loading') {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontFamily: 'system-ui, sans-serif' }}>
        Loading tracker…
      </div>
    );
  }
  if (state === 'notfound') return <Navigate to="/" replace />;

  return (
    <ErrorBoundary key={slug}>
      <SettingsProvider storagePrefix={activeConfig.STORAGE_PREFIX}>
        <App key={slug} />
      </SettingsProvider>
    </ErrorBoundary>
  );
}

// Records one visit whenever an artist tracker mounts. Rendered inside the
// keyed ErrorBoundary so it re-runs on every artist change.
function ArtistVisitTracker({ slug }: { slug: string }) {
  useEffect(() => {
    recordArtistVisit(slug);
  }, [slug]);
  return null;
}

function ArtistRoute() {
  const { artist } = useParams<{ artist: string }>();

  const config = artist ? getArtistConfig(artist) : undefined;

  // Unknown slug → try the community-tracker fallback (fetches a runtime config).
  if (!config) {
    if (!artist) return <Navigate to="/" replace />;
    return <CommunityArtistRoute slug={artist} />;
  }

  // Set the active config before the App mounts — the key forces a full remount
  // on artist change so all components read the freshly set config.
  setActiveConfig(config);

  return (
    <ErrorBoundary key={artist}>
      <ArtistVisitTracker slug={config.slug} />
      <SettingsProvider storagePrefix={config.STORAGE_PREFIX}>
        <App key={artist} />
      </SettingsProvider>
    </ErrorBoundary>
  );
}

// Standalone pages (no tracker shell) don't reserve space for the iOS status
// bar, so in the installed PWA (black-translucent status bar + viewport-fit=cover)
// their headers rendered underneath the clock/notch. Pad them down by the safe
// area and paint a solid strip behind the status bar so scrolled content
// doesn't show through it.
function SafeTop({ children }: { children: ReactNode }) {
  return (
    <div style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div aria-hidden style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 'env(safe-area-inset-top)', background: '#000', zIndex: 9000, pointerEvents: 'none' }} />
      {children}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DownloadManagerProvider>
      <GlobalPlaylistProvider>
      <BrowserRouter>
        <ScrollToTopOnRouteChange />
        <Routes>
          <Route path="/" element={<SettingsProvider><LandingPage /></SettingsProvider>} />
          <Route path="/my-tracker" element={<SettingsProvider><MyTrackerPage /></SettingsProvider>} />
          <Route path="/guess" element={<SnippetGamePage />} />
          <Route path="/yedits/*" element={<SafeTop><YeditsPage /></SafeTop>} />
          <Route path="/yeditsgold/*" element={<Navigate to="/yedits" replace />} />
          <Route path="/listening" element={<SafeTop><SettingsProvider><ListeningStatsPage /></SettingsProvider></SafeTop>} />
          <Route path="/foryou" element={<SettingsProvider><ForYouPage /></SettingsProvider>} />
          <Route path="/tierlist" element={<SafeTop><SettingsProvider><TierListPage /></SettingsProvider></SafeTop>} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/download" element={<DownloadPage />} />
          <Route path="/community" element={<SafeTop><SettingsProvider><CommunityPage /></SettingsProvider></SafeTop>} />
          <Route path="/admin" element={<SafeTop><AdminPage /></SafeTop>} />
          <Route path="/u/:username" element={<SafeTop><SettingsProvider><ProfilePage /></SettingsProvider></SafeTop>} />
          <Route path="/playlists" element={<SafeTop><SettingsProvider><PlaylistsPage /></SettingsProvider></SafeTop>} />
          <Route path="/producers" element={<SafeTop><SettingsProvider><ProducersPage /></SettingsProvider></SafeTop>} />
          <Route path="/producers/:key" element={<SafeTop><SettingsProvider><ProducersPage /></SettingsProvider></SafeTop>} />
          <Route path="/archive" element={<SafeTop><TrackerArchivePage /></SafeTop>} />
          <Route path="/archive/:tab" element={<SafeTop><TrackerArchivePage /></SafeTop>} />
          <Route path="/changes" element={<SafeTop><ChangesPage /></SafeTop>} />
          <Route path="/changes/:slug" element={<SafeTop><ChangesPage /></SafeTop>} />
          <Route path="/most-played" element={<SafeTop><MostPlayedPage /></SafeTop>} />
          <Route path="/most-played/:slug" element={<SafeTop><MostPlayedPage /></SafeTop>} />
          <Route path="/alerts" element={<SafeTop><AlertsPage /></SafeTop>} />
          {/* The old lobby: rooms now start from any song, album or video. */}
          <Route path="/rooms" element={<Navigate to="/" replace />} />
          <Route path="/rooms/:code" element={<SafeTop><RoomPage /></SafeTop>} />
          <Route path="/create-tracker" element={<SafeTop><SettingsProvider><CreateTrackerPage /></SettingsProvider></SafeTop>} />
          <Route path="/create-tracker/:id" element={<SafeTop><SettingsProvider><CreateTrackerPage /></SettingsProvider></SafeTop>} />
          <Route path="/:artist/*" element={<ArtistRoute />} />
        </Routes>
        <GlobalPlayerMount />
        <ListenTogetherDialog />
      </BrowserRouter>
      </GlobalPlaylistProvider>
      <DownloadProgressWidget />
    </DownloadManagerProvider>
  </StrictMode>,
);
