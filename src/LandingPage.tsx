import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  RefreshCw, LogIn, LogOut, User, X, ShieldCheck, Search, Settings as SettingsIcon, Menu, LayoutGrid,
  History, Mic, Archive, Scissors, Radio, ListMusic, Users, BarChart3, FileSpreadsheet, SquarePlus,
  Layers, Headphones, Download, Star, MoreHorizontal, Link as LinkIcon, Check, ArrowRight,
  type LucideIcon,
} from 'lucide-react';
import { ARTIST_LIST } from './artists/registry';
import type { ArtistConfig } from './artists/types';
import { useSettings, LOADING_SCREENS } from './SettingsContext';
import { Img } from './utils';
import { useHasActiveAudio } from './player/audioStore';
import { fetchGlobalVisitCounts, getUserVisitCounts, type VisitCounts } from './visits';
import { AlertsBell } from './components/AlertsBell';
import { applyCloudTrackerData } from './dataSync';
import './LandingPage.css';

type SortMode = 'featured' | 'az' | 'popular' | 'yours';
const SORT_OPTIONS: { id: SortMode; label: string; title: string }[] = [
  { id: 'featured', label: 'Featured', title: 'Featured order' },
  { id: 'az', label: 'A–Z', title: 'Alphabetical' },
  { id: 'popular', label: 'Popular', title: 'Most visited by everyone' },
  { id: 'yours', label: 'Yours', title: 'Your most visited' },
];

// Handles the Spotify PKCE OAuth callback that redirects back to unvaulted.cc/?code=...
// Exchanges the code for tokens and forwards them back to whichever tracker initiated the flow.
function useSpotifyCallback() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const stateParam = params.get('state');
    if (!code || !stateParam) return;

    window.history.replaceState({}, '', window.location.pathname);

    let parsed: { v?: string; r?: string };
    try { parsed = JSON.parse(atob(stateParam)); } catch { return; }

    const codeVerifier = parsed.v;
    const returnTo = parsed.r;
    if (!codeVerifier || !returnTo) return;

    // Allow any tracker running on unvaulted.cc, plus legacy origins and local dev
    const ALLOWED = [
      'https://unvaulted.cc',
      'https://vaultgold.net',
      'https://yzyarchives.org',
      'https://yzy-gold.childsmax56.workers.dev',
      'https://vamp-gold.childsmax56.workers.dev',
      'https://kdot-gold.childsmax56.workers.dev',
      'https://drizzy-gold.childsmax56.workers.dev',
      'http://127.0.0.1:5173',
      'http://localhost:5173',
      'http://localhost:5183',
    ];
    if (!ALLOWED.some(o => returnTo.startsWith(o))) return;

    fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${window.location.origin}/`,
        client_id: 'c9bdd79bf657487d8973f4c1510523ea',
        code_verifier: codeVerifier,
      }),
    })
      .then(r => r.json())
      .then((data: { access_token?: string; refresh_token?: string; expires_in?: number }) => {
        if (!data.access_token) return;
        const hash = new URLSearchParams({
          spotify_access_token: data.access_token,
          spotify_refresh_token: data.refresh_token || '',
          spotify_expires_in: String(data.expires_in || 3600),
        });
        window.location.href = returnTo + '/#' + hash.toString();
      })
      .catch(() => {});
  }, []);
}

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      style={{
        width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer',
        background: on ? '#FFD700' : 'rgba(255,255,255,0.1)',
        position: 'relative', flexShrink: 0, transition: 'background 0.2s',
      }}
    >
      <div style={{
        width: 20, height: 20, borderRadius: '50%', background: '#fff',
        position: 'absolute', top: 2, left: on ? 22 : 2, transition: 'left 0.2s',
      }} />
    </button>
  );
}

function LandingSettingsPanel({ onClose }: { onClose: () => void }) {
  const { settings, updateSettings, resetSettings } = useSettings();
  const [confirmReset, setConfirmReset] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [vgUser, setVgUser] = useState<VGUser | null>(getVGUser);
  const [showSignIn, setShowSignIn] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginVal, setLoginVal] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [authError, setAuthError] = useState('');
  const row: React.CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '14px 16px', background: '#111', border: '1px solid rgba(255,255,255,0.06)',
    borderRadius: 12,
  };
  const label: React.CSSProperties = { fontSize: 14, fontWeight: 500, color: 'rgba(255,255,255,0.9)' };
  const sublabel: React.CSSProperties = { fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 2 };

  const handleReset = () => {
    if (confirmReset) { resetSettings(); setConfirmReset(false); }
    else { setConfirmReset(true); setTimeout(() => setConfirmReset(false), 3000); }
  };

  const doSync = async () => {
    setSyncing(true);
    setSyncMsg('');
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) { setSyncing(false); setSyncMsg('Sign in to sync'); return; }

    const meRes = await fetch(`${VG_API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (!meRes.ok) { setSyncing(false); setSyncMsg('Sync failed'); return; }
    const me = await meRes.json();
    const linked = me.linked ?? {};

    const synced: string[] = [];
    const spotifyExpired = linked.spotify?.expires_at && Date.now() > linked.spotify.expires_at - 30 * 1000;
    if (linked.spotify?.access_token && !spotifyExpired) {
      localStorage.setItem('spotify_access_token', linked.spotify.access_token);
      localStorage.setItem('spotify_refresh_token', linked.spotify.refresh_token);
      localStorage.setItem('spotify_expires_at', String(linked.spotify.expires_at));
      synced.push('Spotify');
    } else if (linked.spotify && spotifyExpired) {
      setSyncing(false);
      setSyncMsg('Spotify session expired — re-link Spotify at unvaulted.cc/account');
      setTimeout(() => setSyncMsg(''), 6000);
      return;
    }
    if (linked.lastfm?.session_key) {
      localStorage.setItem('lastfm_session_key', linked.lastfm.session_key);
      if (linked.lastfm.username) localStorage.setItem('lastfm_username', linked.lastfm.username);
      synced.push('Last.fm');
    }

    const dataRes = await fetch(`${VG_API}/api/sync`, { headers: { Authorization: `Bearer ${token}` } });
    if (dataRes.ok) {
      const allData = await dataRes.json() as Record<string, {
        favorites: { songName: string; eraName: string; url: string }[];
        playlists: { id: string; name: string; cover?: string; songs: { songName: string; eraName: string; url: string }[] }[];
      }>;
      let totalFavs = 0;
      let totalPls = 0;
      for (const [trackerId, data] of Object.entries(allData)) {
        const prefix = TRACKER_PREFIXES[trackerId];
        if (!prefix) continue;
        applyCloudTrackerData(trackerId, prefix, data);
        totalFavs += data.favorites?.length ?? 0;
        totalPls += data.playlists?.length ?? 0;
      }
      if (totalFavs > 0 || totalPls > 0) {
        synced.push(`${totalFavs} favorite${totalFavs !== 1 ? 's' : ''} & ${totalPls} playlist${totalPls !== 1 ? 's' : ''}`);
        window.dispatchEvent(new CustomEvent('vg-data-synced'));
      }
    }

    setSyncing(false);
    setSyncMsg(synced.length ? `Synced ${synced.join(' & ')}` : 'No services linked yet');
    setTimeout(() => setSyncMsg(''), 3000);
  };

  const doLogin = async () => {
    setAuthError('');
    const res = await fetch(`${VG_API}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: loginVal, password }),
    });
    const data = await res.json();
    if (!res.ok) return setAuthError(data.error || 'Sign in failed');
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    setVgUser(data.user);
    setShowSignIn(false);
  };

  const doRegister = async () => {
    setAuthError('');
    const res = await fetch(`${VG_API}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
    });
    const data = await res.json();
    if (!res.ok) return setAuthError(data.error || 'Registration failed');
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    setVgUser(data.user);
    setShowSignIn(false);
  };

  const doVGGoogle = () => {
    window.location.href = `${VG_API}/api/auth/google/connect?return_to=${encodeURIComponent(window.location.origin)}`;
  };

  const doVGSignOut = async () => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) await fetch(`${VG_API}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setVgUser(null);
  };

  return (
    <>
      <div
        onClick={onClose}
        style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 100 }}
      />
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, width: 340, maxWidth: '90vw',
        background: '#0a0a0a', borderLeft: '1px solid rgba(255,255,255,0.08)',
        zIndex: 101, overflowY: 'auto', padding: '24px 20px',
        display: 'flex', flexDirection: 'column', gap: 12,
        fontFamily: "'Inter', system-ui, sans-serif",
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>Settings</span>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.5)', fontSize: 20, lineHeight: 1 }}
          >✕</button>
        </div>

        <div style={row}>
          <div><div style={label}>Theme Color</div></div>
          <input
            type="color"
            value={settings.themeColor}
            onChange={e => updateSettings({ themeColor: e.target.value })}
            style={{ width: 36, height: 28, border: 'none', borderRadius: 6, cursor: 'pointer', background: 'none', padding: 0 }}
          />
        </div>

        <div style={row}>
          <div style={label}>Font Size</div>
          <div style={{ display: 'flex', gap: 4, background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: 4 }}>
            {(['small', 'medium', 'large'] as const).map(s => (
              <button
                key={s}
                onClick={() => updateSettings({ globalFontSize: s })}
                style={{
                  padding: '4px 10px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 500,
                  background: settings.globalFontSize === s ? '#FFD700' : 'transparent',
                  color: settings.globalFontSize === s ? '#000' : 'rgba(255,255,255,0.5)',
                  transition: 'background 0.15s, color 0.15s',
                }}
              >{s[0].toUpperCase() + s.slice(1)}</button>
            ))}
          </div>
        </div>

        <div style={{ ...row, flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
          <div style={label}>Loading Screen</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, width: '100%' }}>
            {LOADING_SCREENS.map(s => (
              <button
                key={s.id}
                onClick={() => updateSettings({ loadingScreen: s.id })}
                style={{
                  padding: '4px 10px', borderRadius: 6, border: '1px solid',
                  borderColor: settings.loadingScreen === s.id ? '#FFD700' : 'rgba(255,255,255,0.1)',
                  background: settings.loadingScreen === s.id ? 'rgba(255,215,0,0.12)' : 'transparent',
                  color: settings.loadingScreen === s.id ? '#FFD700' : 'rgba(255,255,255,0.5)',
                  fontSize: 12, cursor: 'pointer', transition: 'all 0.15s',
                }}
              >{s.label}</button>
            ))}
          </div>
        </div>

        <div style={row}>
          <div style={label}>Tags as Emojis</div>
          <Toggle on={settings.tagsAsEmojis} onToggle={() => updateSettings({ tagsAsEmojis: !settings.tagsAsEmojis })} />
        </div>

        <div style={row}>
          <div>
            <div style={label}>Startup Shuffle</div>
            <div style={sublabel}>Shuffle on first load</div>
          </div>
          <Toggle on={settings.startupShuffle} onToggle={() => updateSettings({ startupShuffle: !settings.startupShuffle })} />
        </div>

        {vgUser ? (
          <>
            <div style={{ ...row, justifyContent: 'flex-start', gap: 10 }}>
              <User size={16} color="rgba(255,255,255,0.5)" />
              <div style={label}>Signed in as {vgUser.username}</div>
            </div>
            <button
              onClick={doSync}
              disabled={syncing}
              style={{
                marginTop: 8, padding: '12px 16px', borderRadius: 12, border: 'none',
                background: '#FFD700', color: '#000', fontSize: 14, fontWeight: 700,
                cursor: 'pointer', opacity: syncing ? 0.5 : 1, transition: 'opacity 0.2s',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              }}
            >
              <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'Syncing...' : 'Sync Services'}
            </button>
            {syncMsg && (
              <p style={{ fontSize: 12, textAlign: 'center', color: syncMsg.includes('failed') ? '#ef4444' : '#4ade80', margin: 0 }}>
                {syncMsg}
              </p>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => {
                  const token = localStorage.getItem(TOKEN_KEY);
                  const params = token && vgUser
                    ? `?vg_token=${encodeURIComponent(token)}&vg_user=${encodeURIComponent(JSON.stringify(vgUser))}`
                    : '';
                  window.open(`${VG_API}/account${params}`, '_blank');
                }}
                style={{
                  flex: 1, padding: '10px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)',
                  background: 'transparent', color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: 500,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
              >
                Manage Account
              </button>
              <button
                onClick={doVGSignOut}
                style={{
                  padding: '10px 14px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)',
                  background: 'transparent', color: 'rgba(255,255,255,0.4)', fontSize: 13, fontWeight: 500,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
              >
                <LogOut size={13} />
              </button>
            </div>
          </>
        ) : (
          <div style={{ ...row, flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
            <div>
              <div style={label}>Sync Spotify & Last.fm</div>
              <div style={sublabel}>In order to gain access to Spotify and Last.fm, sign into your UNVAULTED account here.</div>
            </div>
            <button
              onClick={() => setShowSignIn(true)}
              style={{
                width: '100%', padding: '10px 16px', borderRadius: 10, border: 'none',
                background: '#FFD700', color: '#000', fontSize: 13, fontWeight: 700,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}
            >
              <LogIn size={14} /> Sign in to UNVAULTED
            </button>
          </div>
        )}

        <button
          onClick={handleReset}
          style={{
            marginTop: 8, padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.1)',
            background: confirmReset ? 'rgba(239,68,68,0.15)' : 'transparent',
            color: confirmReset ? '#ef4444' : 'rgba(255,255,255,0.4)',
            fontSize: 14, fontWeight: 500, cursor: 'pointer', transition: 'all 0.2s',
          }}
        >
          {confirmReset ? 'Click again to confirm reset' : 'Reset All Settings'}
        </button>
      </div>

      {showSignIn && (
        <div
          onClick={() => setShowSignIn(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 200, display: 'flex', alignItems: 'center',
            justifyContent: 'center', padding: 16, background: 'rgba(0,0,0,0.8)',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#111', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 14,
              width: '100%', maxWidth: 380, padding: 24,
              fontFamily: "'Inter', system-ui, sans-serif",
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <span style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>UNVAULTED Account</span>
              <button
                onClick={() => setShowSignIn(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 4, marginBottom: 20, borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
              {(['login', 'register'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => { setAuthTab(t); setAuthError(''); }}
                  style={{
                    padding: '0 8px 10px', background: 'none', border: 'none', cursor: 'pointer',
                    fontSize: 13, fontWeight: 700, marginBottom: -1,
                    borderBottom: `2px solid ${authTab === t ? '#FFD700' : 'transparent'}`,
                    color: authTab === t ? '#FFD700' : 'rgba(255,255,255,0.4)',
                  }}
                >
                  {t === 'login' ? 'Sign In' : 'Create Account'}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {authTab === 'register' && (
                <div>
                  <input
                    placeholder="Choose a username"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    autoComplete="username"
                    style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: '10px 12px', color: '#fff', fontSize: 13, outline: 'none' }}
                  />
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>
                    Your custom display name — 3–32 characters, letters, numbers, _ . -
                  </div>
                </div>
              )}
              {authTab === 'register' && (
                <input
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  autoComplete="email"
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: '10px 12px', color: '#fff', fontSize: 13, outline: 'none' }}
                />
              )}
              {authTab === 'login' && (
                <input
                  placeholder="Username or email"
                  value={loginVal}
                  onChange={e => setLoginVal(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && doLogin()}
                  autoComplete="username"
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: '10px 12px', color: '#fff', fontSize: 13, outline: 'none' }}
                />
              )}
              <input
                type="password"
                placeholder={authTab === 'register' ? 'Password (min. 8 characters)' : 'Password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && (authTab === 'login' ? doLogin() : doRegister())}
                autoComplete={authTab === 'login' ? 'current-password' : 'new-password'}
                style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: '10px 12px', color: '#fff', fontSize: 13, outline: 'none' }}
              />

              <button
                onClick={authTab === 'login' ? doLogin : doRegister}
                style={{
                  width: '100%', padding: '11px 0', borderRadius: 8, border: 'none',
                  background: '#FFD700', color: '#000', fontSize: 13, fontWeight: 700,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
              >
                {authTab === 'login' ? <LogIn size={14} /> : <User size={14} />}
                {authTab === 'login' ? 'Sign In' : 'Create Account'}
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '4px 0' }}>
                <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.1)' }} />
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>or</span>
                <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.1)' }} />
              </div>

              <button
                onClick={doVGGoogle}
                style={{
                  width: '100%', padding: '11px 0', borderRadius: 8, border: 'none',
                  background: '#fff', color: '#000', fontSize: 13, fontWeight: 700,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}
              >
                <GoogleIcon /> Continue with Google
              </button>

              {authError && <p style={{ fontSize: 12, color: '#ef4444', textAlign: 'center', margin: 0 }}>{authError}</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const VG_API = 'https://unvaulted.cc';
const TOKEN_KEY = 'vg_token';
const USER_KEY = 'vg_user';

// slug → localStorage prefix for every tracker
const TRACKER_PREFIXES: Record<string, string> = {
  yzygold: 'yzygold_',
  vampgold: 'vampgold_',
  kdotgold: 'kdotgold_',
  drizzygold: 'drizzygold_',
  xgold: 'xgold_',
  twizzygold: 'twizzygold_',
  uzigold: 'uzigold_',
  pushagold: 'pushagold_',
  shadygold: 'shadygold_',
  travisgold: 'travisgold_',
  cactigold: 'cactigold_',
  dregold: 'dregold_',
  luckigold: 'luckigold_',
};

interface VGUser { id: string; username: string; email: string; }

function getVGUser(): VGUser | null {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}

function GoogleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/>
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z"/>
      <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"/>
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 6.29C4.672 4.163 6.656 3.58 9 3.58z"/>
    </svg>
  );
}

function useVGAuth() {
  const [user, setUser] = useState<VGUser | null>(getVGUser);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('vg_token');
    const userRaw = params.get('vg_user');
    if (!token || !userRaw) return;
    window.history.replaceState({}, '', window.location.pathname);
    try {
      const vgUser = JSON.parse(decodeURIComponent(userRaw));
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(vgUser));
      setUser(vgUser);
    } catch {}
  }, []);

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (!e.data?.vaultgold) return;
      if (e.data.vaultgold === 'signed_in' && e.data.token && e.data.user) {
        localStorage.setItem(TOKEN_KEY, e.data.token);
        localStorage.setItem(USER_KEY, JSON.stringify(e.data.user));
        setUser(e.data.user);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const signInWithGoogle = () => {
    window.location.href = `${VG_API}/api/auth/google/connect?return_to=${encodeURIComponent(window.location.origin)}`;
  };

  const signOut = () => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) fetch(`${VG_API}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setUser(null);
  };

  const signIn = (token: string, vgUser: VGUser) => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(vgUser));
    setUser(vgUser);
  };

  return { user, signIn, signInWithGoogle, signOut };
}

// Whether the signed-in user is a site moderator (owner or yeditsgold admin),
// which unlocks the Admin button linking to /admin.
function useIsAdmin(user: VGUser | null): boolean {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!user || !token) { setIsAdmin(false); return; }
    let cancelled = false;
    fetch('/api/yeditsgold-admin-check', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    })
      .then(r => r.ok ? r.json() : {})
      .then((d: { admin?: boolean }) => { if (!cancelled) setIsAdmin(!!d.admin); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user]);
  return isAdmin;
}

const SHEET_URLS: Record<string, string> = {
  yzygold:    'https://docs.google.com/spreadsheets/d/12nGHPPh5dVTfLuBLVQYzC3QgPxKfvp-jgCoNccvEasM/edit?gid=199908479#gid=199908479',
  yegold:     'https://docs.google.com/spreadsheets/d/1shKl9S-r5d1vgzYGSEyWflyyn0LS_AKJ7Ydjsczbb0Y/edit?gid=34972268#gid=34972268',
  yecomgold:  'https://docs.google.com/spreadsheets/d/1JcJOHsNdCo7rBS6dbOUbBGjeq_CS8x0FqdW9_cnTozs/edit?gid=199908479#gid=199908479',
  promogold:  'https://docs.google.com/spreadsheets/d/1zKk5p9lDA40p0EXrvtfNTyUzUTVUW1kCpqy7BF0WyWo/edit?gid=34972268#gid=34972268',
  vampgold:   'https://docs.google.com/spreadsheets/d/1Irtfvymu26CShYowLMMfD-rM0o9CJqE6-BBSlYsAaF4/edit?gid=0#gid=0',
  wolfgold:   'https://docs.google.com/spreadsheets/d/19GJTNp7PxK1OtyVBmGelZSMm5i8Fy82EGtcFdIkBpsY/edit?gid=1246511510#gid=1246511510',
  drizzygold: 'https://docs.google.com/spreadsheets/d/1v55XAPLzw1iuWxH1OQKajCIYPhW2BXcLoV4mXDZ55DI/edit?gid=755606328#gid=755606328',
  frankgold:  'https://franktracker.net/',
  xgold:      'https://docs.google.com/spreadsheets/d/1vMEIba05N8zD2iSh_knAkAMzyrm9rtreu1NJeyNZj0I/edit',
  travisgold: 'https://docs.google.com/spreadsheets/d/18Ht_QECCPW3zPkuBmGeJDTRMjFEinRlWyAtbkBivjPo/edit?gid=199908479#gid=199908479',
  cactigold:  'https://docs.google.com/spreadsheets/d/1gJqbQrb3dIWF-PLMsKkNUrftpQb8zxsZFDAIpSvT5Fo/edit?gid=846204501#gid=846204501',
  kdotgold:   'https://docs.google.com/spreadsheets/d/1i4OQglDHiiqMDthqfUFPutGmpZzK7n63LaoWApqhQXI/edit?gid=1169728352#gid=1169728352',
  twizzygold: 'https://docs.google.com/spreadsheets/d/1FUzAZyTCgFTVxQ--qbCAS2bUk4dsAw6ASxwjURPHbyI',
  uzigold:    'https://docs.google.com/spreadsheets/d/1zqqdIds1iwnx4lh29iF1IlraeuqfGhxH9qLNlWOnryo/edit?gid=1160569231#gid=1160569231',
  dregold:    'https://docs.google.com/spreadsheets/d/10_QK8xP-WCdrfO6RaIkhdDtYUXaM966e6D1xWD__iIo/edit?gid=1520634709#gid=1520634709',
  pushagold:  'https://docs.google.com/spreadsheets/d/1bZ66RGgo5i_RorCtSTh4xX2tXwag2R-Zu3MsEGzrp1A/edit?gid=44489322#gid=44489322',
  juicegold:  'https://docs.google.com/spreadsheets/d/1tD3ytt5wPx4zfcefXi5ATeYhIiDaugWjMS46nZrP568/edit?gid=0#gid=0',
  shadygold:  'https://docs.google.com/spreadsheets/d/1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA/edit?gid=1792554832#gid=1792554832',
  aapgold:    'https://docs.google.com/spreadsheets/d/1rbt_VyQyHEfVRv_XmVBNrwMyF0uMx7FF-1T8-N0wf0E/edit?gid=1701548408#gid=1701548408',
  sosagold:   'https://docs.google.com/spreadsheets/d/1oDE9gTnEG7ufPQIOMjLTegfI47qtgNCxngmxxHZL4qA/edit#gid=1792554832',
  dongold:    'https://docs.google.com/spreadsheets/d/1qsO4SuzzB17d5orqbKWHsaQsRdk0lzTSF9rV2FwQf-Q/edit?gid=1535277716#gid=1535277716',
  luckigold:  'https://docs.google.com/spreadsheets/d/1zoRNpy7Lvr-JzPqtQLLWRVVDbgKygpBaDf4cC-Lt6k4/edit#gid=306146520',
  mfgold:     'https://docs.google.com/spreadsheets/u/1/d/1zEbzMVXFXzuY4wLdPvdQA23lb3RwCSOKqWtHsllXNk8/edit?usp=drivesdk',
  mjgold:     'https://docs.google.com/spreadsheets/d/1i59TKrIZ1OvFFPJFuOMw1VXlvyzaVOH0Wb0vVJp9BTw/edit#gid=1792554832',
  slimegold:  'https://docs.google.com/spreadsheets/d/12zc2reK5y8XP6SQhv1ujQtiG9VpJy7yDWwDuE-S-wpc/edit?gid=0#gid=0',
  colegold:   'https://docs.google.com/spreadsheets/d/1hjMtB-acUEpXYkR6TWQVeVoUzSLrAVIdy1lMoM6aFFw/edit',
  fiftygold:  'https://docs.google.com/spreadsheets/d/1UBHQ067bIEDH3TapHIt3MCdwDNRe30Qv0VdBP9JLgFM/edit?gid=1520634709#gid=1520634709',
  keemgold:   'https://docs.google.com/spreadsheets/d/1_SNZQS-AAXVleukgKlraegaozkLOu8WMHbUwmPm61hc/edit',
  denzelgold: 'https://docs.google.com/spreadsheets/d/1Pyi72FNT6KWuQE3g4BmIDCV26HMfKFcE650Duyia43o/edit?gid=788157788#gid=788157788',
  lonelygold: 'https://docs.google.com/spreadsheets/d/1J16EyxHqZD4m0VZ6g6SoY_1GC21TU7P2kk9FeteSKvE/edit?gid=2018221909#gid=2018221909',
  jojigold:   'https://docs.google.com/spreadsheets/d/1FPlWbXnx94y5FODJ2qniLf0BzViNSAmj6Xdfw1ZNwQ4/edit#gid=766670282',
  teccagold:  'https://docs.google.com/spreadsheets/d/15UwihAVwPeS6eIE1FE1J6v7xiBYFkculVrzhMSIcEew/edit?gid=0#gid=0',
  macgold:    'https://docs.google.com/spreadsheets/d/17TycQCSpIm-6DyWId4ve8fVaM7Ewg3lgV1DDNRwauh0/edit?gid=1466156873#gid=1466156873',
  smokegold:  'https://docs.google.com/spreadsheets/d/1-Kd8molYeR1WpmWR81DqmSCGng3g-AVmZfgd752kh3M/edit#gid=0',
  futuregold: 'https://docs.google.com/spreadsheets/d/1alPlu5jpMv5-HbyKkBX-gH5SC4QPZH90StbAaUA9o0k/edit',
  gorillazgold: 'https://docs.google.com/spreadsheets/d/1jauTeMKDULPud0hGD-gPeD-HM70HiBSedrLyOyAqUh0/edit?gid=339324838#gid=339324838',
  cudigold:   'https://docs.google.com/spreadsheets/d/1fj9HcbyLbu5NGwJzbl1lExQud3FNKv-JUU6NY4OKM9Y/edit',
  rihannagold: 'https://docs.google.com/spreadsheets/d/1HMqjw55sCPUGyI_UBc-JcO881FHzUTX08NvQY9oa61k/edit',
  jayzgold:   'https://docs.google.com/spreadsheets/d/18GwItf2M92QimNMAbUCfFsxCkiHlkf8DPJPLWHAcoxQ/edit?gid=1202580443#gid=1202580443',
  kengold:    'https://docs.google.com/spreadsheets/d/1OARID98xCqRaBr8gyQCvI3aD4jKQDGgtedyRaiP_pyo/edit?gid=1367980602#gid=1367980602',
  szagold:        'https://docs.google.com/spreadsheets/d/1mPq6ZvoQ1_kWqIH9JS8I2VbBb8WboFYyeMP2yqjtz7s/edit',
  ushergold:      'https://docs.google.com/spreadsheets/d/10b5EFPYc5Qhn3A7arsruyeVOYdU4Ab9TuQqELV9joa8/edit',
  wutanggold:     'https://docs.google.com/spreadsheets/d/1dA2h1kQffOmUUeCy6YMu8IYdGGqnhnWuabKdK7emyyU/edit?gid=1275210512#gid=1275210512',
  clipsegold:     'https://docs.google.com/spreadsheets/d/1XUtY5ris3U5R9sRBTOQdTxTNhvCbmjNAQbmLHGHTMGQ/edit?gid=1520634709#gid=1520634709',
  daxgold:        'https://docs.google.com/spreadsheets/d/1t1IuCgKrx3QjCt9CLrcu3FqA32qGAF8TeQjhCQHO4AY/edit?gid=199908479#gid=199908479',
  deathgripsgold: 'https://docs.google.com/spreadsheets/d/1Eh-9UyWUtyEpi_ELEhq5pD41ivFJHuQcvz2wFR2ml9g/edit?gid=0#gid=0',
  delasoulgold:   'https://docs.google.com/spreadsheets/d/19KA4hq1j8sVhTEt4gqWWn6Potw9N_IGGJ2bwgZeVYHI/edit?gid=1493533867#gid=1493533867',
  premiergold:    'https://docs.google.com/spreadsheets/d/1RaAzCb3IAg0FZas9dsAMqU785xw1sDYIvx3-SVFEVsY/edit?gid=306146520#gid=306146520',
  dmxgold:        'https://docs.google.com/spreadsheets/d/101y0kCIzwGoT0YmGHIchehUpO7tzAdjXSZZVRrEobOg/edit?gid=1792554832#gid=1792554832',
  dualipagold:    'https://docs.google.com/spreadsheets/d/1gi_foSEziQ48hTlq8hBqIwZCHz6hma1rYXr8qykBq6c/edit?gid=698378858#gid=698378858',
  earlgold:       'https://docs.google.com/spreadsheets/d/1EKEnvdiwSudiPJSePPzfCXIQ_W-AYeAIY6_r-a12bdM/edit?gid=793972257#gid=793972257',
  olivertreegold: 'https://docs.google.com/spreadsheets/d/1rhvQ9F8VRAj-jOyTLsvhORsVCyvcMRXJuGoDR1-z4jY/edit?gid=1170668970#gid=1170668970',
  fiviogold:      'https://docs.google.com/spreadsheets/d/1K8WDS6pL7uOPvf7j78Om5kO1k0-h-beqMZaXpMAUy74/edit?gid=0#gid=0',
  jpegmafiagold:  'https://docs.google.com/spreadsheets/d/1IhfNqEOtwczA6JH52gv2feerMqlJEbaDV4bxaIr7gkI/edit?gid=2012820373#gid=2012820373',
  migosgold:      'https://docs.google.com/spreadsheets/d/1MgVRlGs5DL7keB_I6YPEj4FYLOHb8DVJbxN5-h6yxOE/edit?gid=335484962#gid=335484962',
  nbayoungboygold: 'https://docs.google.com/spreadsheets/d/1-eJxsD-YciRGsQ6367NQ8zKdVJKEq8pirJPcwncgSwg/edit?gid=0#gid=0',
  vincegold:      'https://docs.google.com/spreadsheets/d/1_NjFkevi7tbhqAGHSfgaEsKrzRgvPePUeCLv0GG2GgU/edit?gid=306146520#gid=306146520',
  xzibitgold:     'https://docs.google.com/spreadsheets/d/1EVBoDCk8uZ5ft1wRpTsqJlHxfdYDnFVbbD5bRMR6qpw/edit?gid=1520634709#gid=1520634709',
  thundercatgold: 'https://docs.google.com/spreadsheets/d/1KN1eE89gaCsf8Lh_mnjxjfrz7HNQd7V833uxMPibZkU/edit?gid=321437127#gid=321437127',
  mattproxygold:  'https://docs.google.com/spreadsheets/d/1MVUvj_xStfCGpRJEBzhsmMfoTbeIFKtnJZMIJmk-Jek/htmlview',
  ninegold:       'https://docs.google.com/spreadsheets/d/16JZhKfPIpxjmGvvmgE8fV8H5LWLMFFvV5yvy6UZJccI/htmlview',
  aaliyahgold:    'https://docs.google.com/spreadsheets/d/1QJR4Ku4Si5kLUL1P_vi9hCkkjDQvDWqafWiYc1v_Z8E/edit',
  antclemonsgold: 'https://docs.google.com/spreadsheets/d/11Ta0gixhRv9uUq-_O9nID_rjUf3oembw57f2sblMP3k/edit?gid=1295931150#gid=1295931150',
  badbunnygold:   'https://docs.google.com/spreadsheets/d/1O5RFNuOF4-K7xWCYMRQXy3Y_WkYOWu6o9zClsw8lPi4/edit?gid=1545615123#gid=1545615123',
  chancegold:     'https://docs.google.com/spreadsheets/d/1GdfybfLFKseuArE_Mz9iO4AatmAYWIKahn_vwGR-nTc/edit?gid=997745212#gid=997745212',
  gambinogold:    'https://docs.google.com/spreadsheets/d/1eyBjj7qPxIT_P93RaSPZf5hTJemGi5jMqSJF777OsdE/edit?gid=1792554832#gid=1792554832',
  chrisbrowngold: 'https://docs.google.com/spreadsheets/d/1o2M9juqyzh7EUCHm0ApKx0XSnGda6ZiM1kGrOp0EfMM/edit?gid=883120125#gid=883120125',
  coldplaygold:   'https://docs.google.com/spreadsheets/d/1i4xfiqtONMps_FL9n_2O5UmpKKio6HUCh5y6zQniyPk/edit',
  daftpunkgold:   'https://docs.google.com/spreadsheets/d/1ua9PA27-_LdSddNcU5i4PsvrzI7NMLalsOsXlDTsjuw/edit',
  dannybrowngold: 'https://docs.google.com/spreadsheets/d/1ybtg3wbiB63eHKGv8_ZFek3qQIoRbB8DUYAWObfeDZI/edit',
  doechiigold:    'https://docs.google.com/spreadsheets/d/1P2inSuDEuS_kp45qDAXJpb_hmj__Lj409bytyp4xiw8/edit',
  gibbsgold:      'https://docs.google.com/spreadsheets/d/1CCe1DI9VIp0J4MQyTsdMuOriZ9ucmCVMw6nS9j8e4N0/edit',
  gunnagold:      'https://docs.google.com/spreadsheets/d/1P_BA-CIy05lDl9j1H06awxNqvXYJcD-KeBPVdgTO7Eo/edit?gid=1630289126#gid=1630289126',
  icecubegold:    'https://docs.google.com/spreadsheets/d/1bsNrVejh4H27uafX6jpnllbAuiVqRnDUMegKdTYAFQA/edit?gid=1360798347#gid=1360798347',
  jamesblakegold: 'https://docs.google.com/spreadsheets/d/1_bPMUWLNzeMY0CtVEE3PHkuCsZL80wnA-6joAUfx7p4/edit?gid=2092886681#gid=2092886681',
  lauryngold:     'https://docs.google.com/spreadsheets/d/1mq4kMsy_ntvh-yI3i2YsriW_PgFRXeaJWg5nS1v-5mU/edit?gid=1520634709#gid=1520634709',
  nasgold:        'https://docs.google.com/spreadsheets/d/1TnALmkQdRX_spdUMLLamizAZYD3rERO_iGGzCqD-A6M/edit',
  stevelacygold:  'https://docs.google.com/spreadsheets/d/1xqnIw0wymufIjKfoaXGDC-KAVuF81S5quMCCX7lYQyc/edit?gid=944094987#gid=944094987',
  trippiegold:    'https://docs.google.com/spreadsheets/d/1hZdGFBZmukWGH4IlnH0NJvphwEct2XEMJT_moTFhTvc/edit?gid=1555572772#gid=1555572772',
  weekndgold:     'https://docs.google.com/spreadsheets/d/1luU-KL_vKt72goUpSO2F0qMvXyqaT_q8VwYNjPeLgTg/edit?gid=766670282#gid=766670282',
  westsidegold:   'https://docs.google.com/spreadsheets/d/1_dFPF4tSdIuwRUj_UXUFz5qeNVJm-9lCl3zhIGXt0wI/edit?gid=514066493#gid=514066493',
  tydollagold:    'https://docs.google.com/spreadsheets/d/11Kk3Mi8iiFmXEFV8vzcmTrnjcMkfgImABCavXhC4D48/edit?gid=2000110692#gid=2000110692',
  d4vdgold:       'https://docs.google.com/spreadsheets/d/1N6_EyCC6AM_cpFkIJivCN0kWzEwJRev7vQCmFAChnjk/edit?gid=1194098099#gid=1194098099',
};

// ─── Navigation ───────────────────────────────────────────────────────────────

interface NavLink { href: string; label: string; desc: string; icon: LucideIcon }

const NAV: Record<string, NavLink> = {
  changelog: { href: '/changes', label: 'Changelog', desc: 'Every new song & link, with alerts', icon: History },
  producers: { href: '/producers', label: 'Producers & features', desc: 'Every beat and verse, across artists', icon: Mic },
  archive:   { href: '/archive', label: 'Tracker archive', desc: 'Old copies, the Leaktionary, templates', icon: Archive },
  yedits:    { href: '/yeditsgold', label: 'YEdits Gold', desc: 'Fan edits', icon: Scissors },
  foryou:    { href: '/foryou', label: 'For you', desc: 'A feed picked from what you play', icon: Radio },
  playlists: { href: '/playlists', label: 'Playlists', desc: 'Favorites from every tracker', icon: ListMusic },
  rooms:     { href: '/rooms', label: 'Listening rooms', desc: 'Shared queue & chat', icon: Users },
  stats:     { href: '/listening', label: 'Your stats', desc: 'What you’ve been playing', icon: BarChart3 },
  mytracker: { href: '/my-tracker', label: 'My tracker', desc: 'Link your own Google Sheet', icon: FileSpreadsheet },
  build:     { href: '/community', label: 'Build a tracker', desc: 'Create one & browse community trackers', icon: SquarePlus },
  tierlist:  { href: '/tierlist', label: 'Tier list', desc: 'Rank songs from any artist', icon: Layers },
  leakle:    { href: '/guess', label: 'Leakle', desc: 'Guess the song from a snippet', icon: Headphones },
};

const NAV_GROUPS: { label: string; items: NavLink[] }[] = [
  { label: 'Browse', items: [NAV.changelog, NAV.producers, NAV.archive, NAV.yedits] },
  { label: 'Listen', items: [NAV.foryou, NAV.playlists, NAV.rooms, NAV.stats] },
  { label: 'Make', items: [NAV.mytracker, NAV.build, NAV.tierlist] },
  { label: 'Play', items: [NAV.leakle] },
];

const QUICK_LINKS = [NAV.changelog, NAV.playlists, NAV.rooms, NAV.leakle];

const SOCIALS = [
  { href: 'https://discord.gg/KXUaqbxjqz', label: 'Discord' },
  { href: 'https://www.reddit.com/r/unvaulted/', label: 'Reddit' },
  { href: 'https://www.tiktok.com/@vault.gold', label: 'TikTok' },
  { href: 'https://x.com/unvaultedcc', label: 'X' },
];

function Socials({ className }: { className?: string }) {
  return (
    <div className={className}>
      {SOCIALS.map(s => <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a>)}
    </div>
  );
}

// Closes a popover on an outside click or Escape.
function useDismiss(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, ref, close]);
}

// Keeps an absolutely positioned dropdown inside the viewport: shifts it
// sideways if it overflows either edge (e.g. a right-aligned menu on a
// left-column card on mobile), and flips it above its anchor if it would land
// under the mobile tab bar.
function useMenuPosition(
  open: boolean,
  menuRef: React.RefObject<HTMLDivElement | null>,
  anchorRef: React.RefObject<HTMLDivElement | null>,
) {
  const [pos, setPos] = useState<{ shift: number; up: boolean }>({ shift: 0, up: false });
  useLayoutEffect(() => {
    if (!open) { setPos({ shift: 0, up: false }); return; }
    const el = menuRef.current;
    if (!el) return;
    const pad = 8;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const r = el.getBoundingClientRect();
    let shift = 0;
    if (r.left < pad) shift = pad - r.left;
    else if (r.right > vw - pad) shift = vw - pad - r.right;
    const tabbar = document.querySelector('.lp-tabbar');
    const tabbarH = tabbar && getComputedStyle(tabbar).display !== 'none' ? tabbar.getBoundingClientRect().height : 0;
    const anchorTop = anchorRef.current?.getBoundingClientRect().top ?? 0;
    const up = r.bottom > vh - tabbarH - pad && anchorTop - r.height > pad;
    setPos({ shift, up });
  }, [open, menuRef, anchorRef]);
  return {
    className: `lp-menu${pos.up ? ' up' : ''}`,
    style: pos.shift ? { transform: `translateX(${pos.shift}px)` } : undefined,
  };
}

// ─── Tracker cards ────────────────────────────────────────────────────────────

const FAVORITES_KEY = 'vg_favorite_artists';
function useFavoriteArtists() {
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]'); } catch { return []; }
  });
  const toggleFavorite = (slug: string) => {
    setFavorites(prev => {
      const next = prev.includes(slug) ? prev.filter(s => s !== slug) : [...prev, slug];
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      return next;
    });
  };
  return { favorites, toggleFavorite };
}

function TrackerCard({ config, isFavorite, onToggleFavorite }: {
  config: ArtistConfig;
  isFavorite: boolean;
  onToggleFavorite: (slug: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, ref, closeMenu);

  const menuRef = useRef<HTMLDivElement>(null);
  const menuPos = useMenuPosition(menuOpen, menuRef, ref);

  const href = `/${config.slug}`;
  const sheet = SHEET_URLS[config.slug];
  const alts = config.alternateTrackers ?? [];

  const copyLink = () => {
    navigator.clipboard.writeText(`${window.location.origin}${href}`).then(() => {
      setCopied(true);
      setTimeout(() => { setCopied(false); setMenuOpen(false); }, 1000);
    });
  };

  return (
    <div className={`lp-card${menuOpen ? ' menu-open' : ''}`} ref={ref}>
      <Link className="lp-card-img" to={href} aria-label={config.artistLabel}>
        {config.artistPhotoUrl ? (
          <Img w={400} src={config.artistPhotoUrl} alt="" style={{ objectPosition: config.photoObjectPosition ?? 'top center' }} />
        ) : (
          <span className="lp-card-fallback" style={{ color: config.accentColor }}>{config.artistLabel}</span>
        )}
      </Link>
      <div className="lp-card-meta">
        <Link className="lp-card-name" to={href} title={config.artistLabel}>{config.artistLabel}</Link>
        <button
          className={`lp-card-star${isFavorite ? ' on' : ''}`}
          onClick={() => onToggleFavorite(config.slug)}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? `Remove ${config.artistLabel} from favorites` : `Add ${config.artistLabel} to favorites`}
          title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
        >
          <Star size={15} />
        </button>
        <button
          className="lp-card-more"
          onClick={() => setMenuOpen(o => !o)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={`More options for ${config.artistLabel}`}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
      {alts.length > 0 && (
        <div className="lp-card-alts">+{alts.length} alt tracker{alts.length > 1 ? 's' : ''}</div>
      )}
      {menuOpen && (
        <div
          ref={menuRef}
          className={menuPos.className}
          role="menu"
          style={menuPos.style}
        >
          <button role="menuitem" onClick={() => { onToggleFavorite(config.slug); setMenuOpen(false); }}>
            <Star size={15} /> {isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          </button>
          {sheet && (
            <a role="menuitem" href={sheet} target="_blank" rel="noopener noreferrer" onClick={() => setMenuOpen(false)}>
              <FileSpreadsheet size={15} /> Open spreadsheet
            </a>
          )}
          <button role="menuitem" onClick={copyLink}>
            {copied ? <Check size={15} /> : <LinkIcon size={15} />} {copied ? 'Copied' : 'Copy link'}
          </button>
          {alts.length > 0 && (
            <>
              <hr />
              <div className="lp-menu-label">Alternate trackers</div>
              {alts.map(alt => (
                <Link role="menuitem" key={alt.slug} to={`/${alt.slug}`}>
                  <Layers size={15} /> {alt.label}
                </Link>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function FeaturedTracker({ config }: { config: ArtistConfig }) {
  const href = `/${config.slug}`;
  const sheet = SHEET_URLS[config.slug];
  const alts = config.alternateTrackers ?? [];
  return (
    <div className="lp-featured">
      <Link className="lp-featured-photo" to={href} aria-label={config.artistLabel}>
        {config.artistPhotoUrl && (
          <Img w={900} eager src={config.artistPhotoUrl} alt="" style={{ objectPosition: config.photoObjectPosition ?? 'center 20%' }} />
        )}
      </Link>
      <div className="lp-featured-body">
        <div className="lp-eyebrow">Featured tracker</div>
        <h1>{config.artistLabel}</h1>
        {alts.length > 0 && (
          <div className="lp-alt-links">
            Also tracked as{' '}
            {alts.map((alt, i) => (
              <span key={alt.slug}>
                <Link to={`/${alt.slug}`}>{alt.label}</Link>
                {i < alts.length - 2 ? ', ' : i === alts.length - 2 ? ' and ' : ''}
              </span>
            ))}
          </div>
        )}
        <div className="lp-featured-actions">
          <Link className="lp-btn lp-btn-primary" to={href}>Open tracker <ArrowRight size={15} /></Link>
          {sheet && (
            <a className="lp-btn lp-btn-ghost" href={sheet} target="_blank" rel="noopener noreferrer">
              <FileSpreadsheet size={15} /> Spreadsheet
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

const authInputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)',
  border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: '10px 12px',
  color: '#fff', fontSize: 13, outline: 'none',
};

function AuthModal({ onGoogle, onSignedIn, onClose }: {
  onGoogle: () => void;
  onSignedIn: (token: string, user: VGUser) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [loginVal, setLoginVal] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const switchTab = (t: 'login' | 'register') => { setTab(t); setError(''); };

  const submit = async () => {
    if (busy) return;
    setError('');
    if (tab === 'register' && !agreed) return setError('Please agree to the Terms of Service and Privacy Policy');
    setBusy(true);
    try {
      const res = await fetch(`${VG_API}/api/auth/${tab}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tab === 'login' ? { login: loginVal, password } : { username, email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || (tab === 'login' ? 'Sign in failed' : 'Registration failed'));
      onSignedIn(data.token, data.user);
      onClose();
    } catch {
      setError('Network error — please try again');
    } finally {
      setBusy(false);
    }
  };

  const google = () => {
    if (!agreed) return setError('Please agree to the Terms of Service and Privacy Policy');
    onClose();
    onGoogle();
  };

  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') submit(); };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 1000,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          position: 'relative', background: '#111', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 14,
          padding: '24px 24px 20px', maxWidth: 400, width: '100%',
        }}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          style={{ position: 'absolute', top: 14, right: 14, background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)' }}
        >
          <X size={16} />
        </button>
        <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700, color: '#fff' }}>
          {tab === 'login' ? 'Sign in to UNVAULTED' : 'Create your account'}
        </h2>
        <p style={{ margin: '0 0 18px', fontSize: 13, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5 }}>
          Track your vault rankings, sync favorites and playlists, and claim your profile.
        </p>

        <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
          {(['login', 'register'] as const).map(t => (
            <button
              key={t}
              onClick={() => switchTab(t)}
              style={{
                padding: '0 8px 10px', background: 'none', border: 'none', cursor: 'pointer',
                fontSize: 13, fontWeight: 700, marginBottom: -1,
                borderBottom: `2px solid ${tab === t ? '#C9A224' : 'transparent'}`,
                color: tab === t ? '#C9A224' : 'rgba(255,255,255,0.4)',
              }}
            >
              {t === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tab === 'login' ? (
            <input
              placeholder="Username or email"
              value={loginVal}
              onChange={e => setLoginVal(e.target.value)}
              onKeyDown={onEnter}
              autoComplete="username"
              autoFocus
              style={authInputStyle}
            />
          ) : (
            <>
              <div>
                <input
                  placeholder="Choose a username"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  onKeyDown={onEnter}
                  autoComplete="username"
                  autoFocus
                  style={authInputStyle}
                />
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>
                  3–32 characters, letters, numbers, _ . -
                </div>
              </div>
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                onKeyDown={onEnter}
                autoComplete="email"
                style={authInputStyle}
              />
            </>
          )}
          <input
            type="password"
            placeholder={tab === 'register' ? 'Password (min. 8 characters)' : 'Password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            onKeyDown={onEnter}
            autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
            style={authInputStyle}
          />

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', margin: '2px 0' }}>
            <input
              type="checkbox"
              checked={agreed}
              onChange={e => setAgreed(e.target.checked)}
              style={{ marginTop: 2, accentColor: '#C9A224', width: 15, height: 15, flexShrink: 0 }}
            />
            <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', lineHeight: 1.5 }}>
              I agree to the{' '}
              <a href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: '#C9A224', textDecoration: 'underline' }}>Terms of Service</a>
              {' '}and{' '}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#C9A224', textDecoration: 'underline' }}>Privacy Policy</a>
            </span>
          </label>

          <button
            onClick={submit}
            disabled={busy}
            style={{
              width: '100%', padding: '11px 0', borderRadius: 10,
              background: 'rgba(201,162,36,0.15)', color: '#C9A224',
              border: '1px solid rgba(201,162,36,0.3)',
              fontSize: 14, fontWeight: 600, letterSpacing: '0.04em',
              cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            {tab === 'login' ? <LogIn size={14} /> : <User size={14} />}
            {busy ? 'Please wait…' : tab === 'login' ? 'Sign In' : 'Create Account'}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '2px 0' }}>
            <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.1)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>or</span>
            <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.1)' }} />
          </div>

          <button
            onClick={google}
            style={{
              width: '100%', padding: '11px 0', borderRadius: 10, border: 'none',
              background: '#fff', color: '#000', fontSize: 14, fontWeight: 600,
              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            <GoogleIcon /> Continue with Google
          </button>

          {error && <p style={{ fontSize: 12, color: '#ef4444', textAlign: 'center', margin: 0 }}>{error}</p>}

          <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', textAlign: 'center', margin: '4px 0 0' }}>
            {tab === 'login' ? "Don't have an account? " : 'Already have an account? '}
            <button
              onClick={() => switchTab(tab === 'login' ? 'register' : 'login')}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#C9A224', fontSize: 12, fontWeight: 600 }}
            >
              {tab === 'login' ? 'Create one' : 'Sign in'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}

function UserMenu({ user, isAdmin, onSignOut }: { user: VGUser; isAdmin: boolean; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuPos = useMenuPosition(open, menuRef, ref);
  return (
    <div className="lp-user" ref={ref}>
      <button className="lp-user-btn" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="menu" title={user.username}>
        <span className="lp-avatar">{user.username.slice(0, 1)}</span>
        <span className="lp-hide-sm">{user.username}</span>
      </button>
      {open && (
        <div ref={menuRef} className={menuPos.className} role="menu" style={menuPos.style}>
          <a role="menuitem" href={`/u/${encodeURIComponent(user.username)}`}><User size={15} /> Your profile</a>
          {isAdmin && <a role="menuitem" href="/admin"><ShieldCheck size={15} /> Admin</a>}
          <hr />
          <button role="menuitem" onClick={() => { setOpen(false); onSignOut(); }}><LogOut size={15} /> Sign out</button>
        </div>
      )}
    </div>
  );
}

function MoreSheet({ onClose, onOpenSettings }: { onClose: () => void; onOpenSettings: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="lp-scrim" onClick={onClose} />
      <div className="lp-sheet" role="dialog" aria-label="All features">
        {NAV_GROUPS.map(group => (
          <div className="lp-sheet-group" key={group.label}>
            <h3>{group.label}</h3>
            {group.items.map(item => (
              <a key={item.href} className="lp-sheet-item" href={item.href}>
                <span className="lp-ic"><item.icon size={16} /></span>{item.label}
              </a>
            ))}
          </div>
        ))}
        <div className="lp-sheet-foot">
          <button className="lp-sheet-item" onClick={() => { onClose(); onOpenSettings(); }}>
            <span className="lp-ic"><SettingsIcon size={16} /></span>Settings
          </button>
          <a className="lp-sheet-item" href="/download">
            <span className="lp-ic"><Download size={16} /></span>Get the app
          </a>
          <Socials className="lp-socials" />
        </div>
      </div>
    </>
  );
}

export function LandingPage() {
  useSpotifyCallback();
  const [showSettings, setShowSettings] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('featured');
  const [globalVisits, setGlobalVisits] = useState<VisitCounts>({});
  const [userVisits] = useState<VisitCounts>(getUserVisitCounts);
  const { user, signIn, signInWithGoogle, signOut } = useVGAuth();
  const isAdmin = useIsAdmin(user);
  const { favorites, toggleFavorite } = useFavoriteArtists();
  const isFavorite = (slug: string) => favorites.includes(slug);
  const hasAudio = useHasActiveAudio();
  const searchRef = useRef<HTMLInputElement>(null);
  const closeMore = useCallback(() => setShowMore(false), []);

  // "/" jumps to search, like most sites with a search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== '/' || t?.closest('input, textarea, [contenteditable="true"]')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const query = searchQuery.trim().toLowerCase();
  const matchesQuery = (c: ArtistConfig) => {
    if (!query) return true;
    // Hidden (easter-egg) artists never match their own name/slug — they only
    // surface when the typed query contains one of their secret passphrases.
    if (c.hidden)
      return (c.searchAliases ?? []).some(a => query.includes(a.toLowerCase()));
    return (
      c.artistLabel.toLowerCase().includes(query) ||
      c.SITE_NAME.toLowerCase().includes(query) ||
      c.slug.toLowerCase().includes(query)
    );
  };

  // Search includes hidden (easter-egg) artists so typing "d4vd" surfaces them;
  // the grid below is built from the visible-only list.
  const searchResults = query
    ? ARTIST_LIST.filter(matchesQuery).sort((a, b) => Number(isFavorite(b.slug)) - Number(isFavorite(a.slug)))
    : null;

  // Load global visit counts once, but only when a sort that needs them is
  // first selected (keeps the default view request-free).
  const [visitsLoaded, setVisitsLoaded] = useState(false);
  useEffect(() => {
    if (sortMode !== 'popular' || visitsLoaded) return;
    setVisitsLoaded(true);
    fetchGlobalVisitCounts().then(setGlobalVisits);
  }, [sortMode, visitsLoaded]);

  const gridList = ARTIST_LIST.filter(c => !c.hidden);
  const featured = gridList[0];
  const favoriteConfigs = gridList.filter(c => isFavorite(c.slug));

  // A stable sort keeps the original (featured) order as the tiebreaker.
  const sortedList = (() => {
    if (sortMode === 'az') return [...gridList].sort((a, b) => a.artistLabel.localeCompare(b.artistLabel));
    if (sortMode === 'popular') return [...gridList].sort((a, b) => (globalVisits[b.slug] ?? 0) - (globalVisits[a.slug] ?? 0));
    if (sortMode === 'yours') return [...gridList].sort((a, b) => (userVisits[b.slug] ?? 0) - (userVisits[a.slug] ?? 0));
    return gridList.filter(c => c !== featured); // the featured tracker already has the banner
  })();

  const card = (config: ArtistConfig) => (
    <TrackerCard key={config.slug} config={config} isFavorite={isFavorite(config.slug)} onToggleFavorite={toggleFavorite} />
  );

  return (
    <div className={`lp${hasAudio ? ' lp-has-audio' : ''}`}>
      {showSettings && <LandingSettingsPanel onClose={() => setShowSettings(false)} />}
      {showConsent && <AuthModal onGoogle={signInWithGoogle} onSignedIn={signIn} onClose={() => setShowConsent(false)} />}
      {showMore && <MoreSheet onClose={closeMore} onOpenSettings={() => setShowSettings(true)} />}

      <header className="lp-topbar">
        <Link className="lp-brand" to="/">
          <img src="/logo.png" alt="UNVAULTED" onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
        </Link>
        <label className="lp-search">
          <Search size={16} />
          <input
            ref={searchRef}
            type="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { setSearchQuery(''); e.currentTarget.blur(); } }}
            placeholder="Search artists"
            aria-label="Search artists"
            autoComplete="off"
          />
          <span className="lp-kbd lp-hide-sm">/</span>
        </label>
        <div className="lp-actions">
          <AlertsBell className="lp-icon-btn" />
          <button className="lp-icon-btn lp-hide-sm" onClick={() => setShowSettings(true)} aria-label="Settings" title="Settings">
            <SettingsIcon size={16} />
          </button>
          {/* On phones the tab bar holds "More", but it hides while the player
              is up, so the top bar takes over. */}
          {hasAudio && (
            <button className="lp-icon-btn lp-show-sm" onClick={() => setShowMore(true)} aria-label="All features">
              <Menu size={18} />
            </button>
          )}
          {user ? (
            <UserMenu user={user} isAdmin={isAdmin} onSignOut={signOut} />
          ) : (
            <button className="lp-btn lp-btn-primary" onClick={() => setShowConsent(true)}>Sign in</button>
          )}
        </div>
      </header>

      <div className="lp-shell">
        <nav className="lp-sidebar" aria-label="Features">
          <div className="lp-nav-group">
            <Link className="lp-nav-item active" to="/" aria-current="page">
              <LayoutGrid size={16} /> Trackers <span className="lp-nav-count">{gridList.length}</span>
            </Link>
          </div>
          {NAV_GROUPS.map(group => (
            <div className="lp-nav-group" key={group.label}>
              <div className="lp-nav-label">{group.label}</div>
              {group.items.map(item => (
                <a key={item.href} className="lp-nav-item" href={item.href}>
                  <item.icon size={16} /> {item.label}
                </a>
              ))}
            </div>
          ))}
          <div className="lp-sidebar-foot">
            <a className="lp-nav-item" href="/download"><Download size={16} /> Get the app</a>
            <Socials className="lp-socials" />
          </div>
        </nav>

        <main className="lp-main">
          <div className="lp-page">
            {query ? (
              <section className="lp-section">
                <div className="lp-section-head">
                  <h2>Results</h2>
                  <span className="lp-section-sub">{searchResults!.length}</span>
                </div>
                {searchResults!.length === 0 ? (
                  <div className="lp-empty">No artists match “{searchQuery.trim()}”.</div>
                ) : (
                  <div className="lp-grid">{searchResults!.map(card)}</div>
                )}
              </section>
            ) : (
              <>
                {featured && (
                  <section className="lp-section">
                    <FeaturedTracker config={featured} />
                  </section>
                )}

                <section className="lp-section lp-quick-section">
                  <div className="lp-quick">
                    {QUICK_LINKS.map(item => (
                      <a key={item.href} href={item.href}>
                        <span className="lp-ic"><item.icon size={16} /></span>
                        <span><div className="lp-t">{item.label}</div><div className="lp-d">{item.desc}</div></span>
                      </a>
                    ))}
                  </div>
                </section>

                {favoriteConfigs.length > 0 && (
                  <section className="lp-section">
                    <div className="lp-section-head"><h2>Your favorites</h2></div>
                    <div className="lp-grid">{favoriteConfigs.map(card)}</div>
                  </section>
                )}

                <section className="lp-section">
                  <div className="lp-section-head">
                    <h2>All trackers</h2>
                    <span className="lp-section-sub">{gridList.length}</span>
                    <div className="lp-section-right">
                      <div className="lp-sort" role="group" aria-label="Sort trackers">
                        {SORT_OPTIONS.map(opt => (
                          <button
                            key={opt.id}
                            className={sortMode === opt.id ? 'on' : ''}
                            aria-pressed={sortMode === opt.id}
                            title={opt.title}
                            onClick={() => setSortMode(opt.id)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="lp-grid">{sortedList.map(card)}</div>
                </section>
              </>
            )}

            <footer className="lp-footer">
              <span>© 2026 UNVAULTED</span>
              <a href="/terms">Terms</a>
              <a href="/privacy">Privacy</a>
              <a href="/download">Get the app</a>
              {SOCIALS.map(s => <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a>)}
            </footer>
          </div>
        </main>
      </div>

      <nav className="lp-tabbar" aria-label="Main">
        <Link className="active" to="/" aria-current="page"><LayoutGrid size={20} />Trackers</Link>
        <a href={NAV.foryou.href}><Radio size={20} />For you</a>
        <a href={NAV.playlists.href}><ListMusic size={20} />Playlists</a>
        <a href={NAV.changelog.href}><History size={20} />Changes</a>
        <button onClick={() => setShowMore(true)} aria-label="All features"><Menu size={20} />More</button>
      </nav>

    </div>
  );
}
