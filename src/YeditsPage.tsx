// /yedits — community edits and comps. The URL carries what's open:
// /yedits/<creator> or /yedits/<creator>/<album>. Playback goes through the
// shared player, so it keeps going when you leave the page.
import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Home, Search, X, ShieldCheck, KeyRound } from 'lucide-react';
import { YeditsAdminPanel } from './components/YeditsAdminPanel';
import { YEditsView, type ClaimInfo } from './components/YEditsView';
import { YeditsTrackerView, TRACKER_TABS, type TrackerTab } from './components/YeditsTrackerView';
import { onAuthChange } from './authEvents';
import { yeditPath } from './yedits';

const ACCENT = '#d4a72c';

interface VGUser { id: string; username: string; email: string; }

function getVGUser(): VGUser | null {
  try { return JSON.parse(localStorage.getItem('vg_user') || 'null'); } catch { return null; }
}
function getVGToken(): string | null { return localStorage.getItem('vg_token'); }

// ─── Claim Modal ──────────────────────────────────────────────────────────────

function ClaimModal({ profileName, onClose }: { profileName: string; onClose: () => void }) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [msg, setMsg] = useState('');

  const submit = async () => {
    const token = getVGToken();
    if (!token) { setMsg('You need to sign in first.'); setStatus('error'); return; }
    setStatus('loading');
    try {
      const res = await fetch('/api/yeditsgold-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, profileName }),
      });
      const ct = res.headers.get('content-type') ?? '';
      const data = ct.includes('application/json')
        ? await res.json() as { ok?: boolean; message?: string; error?: string }
        : { error: `Server error ${res.status}` };
      if (!res.ok) { setMsg(data.error ?? 'Something went wrong.'); setStatus('error'); }
      else { setMsg(data.message ?? 'Claim submitted!'); setStatus('success'); }
    } catch (err) {
      setMsg(`Error: ${err instanceof Error ? err.message : String(err)}`);
      setStatus('error');
    }
  };

  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: "'Inter', system-ui, sans-serif" }}
    >
      <div onClick={e => e.stopPropagation()} style={{ background: '#111', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 16, padding: 28, maxWidth: 380, width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>Claim Profile</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)', display: 'flex' }}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', lineHeight: 1.6, marginBottom: 20 }}>
          Claim <strong style={{ color: '#fff' }}>{profileName}</strong> to get ownership of all projects under this name. Your request will be reviewed before it's approved.
        </p>
        {msg && (
          <p style={{ fontSize: 13, marginBottom: 16, color: status === 'error' ? '#f87171' : '#4ade80' }}>{msg}</p>
        )}
        {status !== 'success' && (
          <button
            onClick={submit}
            disabled={status === 'loading'}
            style={{
              width: '100%', padding: '11px', borderRadius: 10, border: 'none', cursor: 'pointer',
              background: ACCENT, color: '#000', fontSize: 14, fontWeight: 700,
              opacity: status === 'loading' ? 0.6 : 1,
            }}
          >
            {status === 'loading' ? 'Submitting…' : 'Submit Claim'}
          </button>
        )}
        {status === 'success' && (
          <button onClick={onClose} style={{ width: '100%', padding: '11px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', color: 'rgba(255,255,255,0.6)', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Redeem Key Modal ─────────────────────────────────────────────────────────

function RedeemKeyModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [key, setKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const redeem = async () => {
    const token = getVGToken();
    if (!token || !key.trim()) return;
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/yeditsgold-admin-keys', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ key: key.trim() }),
      });
      const data = await res.json() as { ok?: boolean; error?: string };
      if (data.ok) { onSuccess(); }
      else { setError(data.error ?? 'Failed to redeem key'); }
    } catch { setError('Network error'); }
    finally { setLoading(false); }
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', system-ui, sans-serif" }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 16, padding: 28, width: 380, maxWidth: '90vw' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={16} style={{ color: ACCENT }} />
            <h3 style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>Redeem Admin Key</h3>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)', display: 'flex' }}><X size={16} /></button>
        </div>
        <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.45)', marginBottom: 16 }}>Enter the one-time key you received from the site owner.</p>
        <input
          value={key}
          onChange={e => setKey(e.target.value)}
          placeholder="XXXXXX-XXXXXX-XXXXXX-XXXXXX"
          style={{ width: '100%', padding: '10px 14px', borderRadius: 8, background: '#161616', border: `1px solid ${error ? '#f87171' : 'rgba(255,255,255,0.1)'}`, color: '#fff', fontSize: 14, fontFamily: 'monospace', letterSpacing: '0.05em', outline: 'none', boxSizing: 'border-box' }}
          onFocus={e => { e.currentTarget.style.borderColor = `${ACCENT}55`; }}
          onBlur={e => { e.currentTarget.style.borderColor = error ? '#f87171' : 'rgba(255,255,255,0.1)'; }}
          onKeyDown={e => { if (e.key === 'Enter') redeem(); }}
        />
        {error && <p style={{ fontSize: 12, color: '#f87171', marginTop: 8 }}>{error}</p>}
        <button
          onClick={redeem}
          disabled={loading || !key.trim()}
          style={{ marginTop: 16, width: '100%', padding: '11px 0', borderRadius: 10, border: 'none', cursor: loading || !key.trim() ? 'default' : 'pointer', background: ACCENT, color: '#000', fontSize: 14, fontWeight: 700, opacity: loading || !key.trim() ? 0.5 : 1 }}
        >
          {loading ? 'Redeeming…' : 'Redeem Key'}
        </button>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

function decodePath(pathname: string): string {
  return pathname.split('/').slice(2).filter(Boolean).map((seg) => {
    try { return decodeURIComponent(seg); } catch { return seg; }
  }).join('/');
}

export function YeditsPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const path = decodePath(pathname);
  const [searchQuery, setSearchQuery] = useState('');
  const [params, setParams] = useSearchParams();
  // /yedits?view=tracker[&tab=others][&comp=<id>] shows The Ultimate Yedits
  // Tracker, or one of its comps.
  const showTracker = !path && params.get('view') === 'tracker';
  const trackerTab = (TRACKER_TABS.find(t => t.key === params.get('tab'))?.key ?? 'kanye') as TrackerTab;
  const trackerComp = showTracker ? params.get('comp') : null;
  const trackerParams = (tab: TrackerTab, comp: string | null) => ({
    view: 'tracker',
    ...(tab !== 'kanye' ? { tab } : {}),
    ...(comp ? { comp } : {}),
  });
  const setView = (tracker: boolean) => {
    setSearchQuery('');
    setParams(tracker ? { view: 'tracker' } : {}, { replace: true });
  };

  const [claims, setClaims] = useState<Record<string, ClaimInfo>>({});
  const [claimTarget, setClaimTarget] = useState<string | null>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showRedeem, setShowRedeem] = useState(false);
  const [vgUser, setVgUser] = useState<VGUser | null>(getVGUser);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    const name = path.split('/').pop();
    document.title = name ? `${name} · Yedits · unvaulted` : 'Yedits · unvaulted';
  }, [path]);

  useEffect(() => onAuthChange(() => setVgUser(getVGUser())), []);

  useEffect(() => {
    const token = getVGToken();
    if (!token) { setIsAdmin(false); setIsOwner(false); return; }
    fetch('/api/yeditsgold-admin-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(r => r.ok ? r.json() : { admin: false, owner: false })
      .then((d: { admin?: boolean; owner?: boolean }) => {
        setIsAdmin(!!d.admin);
        setIsOwner(!!d.owner);
      })
      .catch(() => { setIsAdmin(false); setIsOwner(false); });
  }, [vgUser]);

  const fetchClaims = useCallback(async () => {
    try {
      const res = await fetch('/api/yeditsgold-claims');
      if (res.ok) setClaims(await res.json());
    } catch { /* claim badges just don't show */ }
  }, []);

  useEffect(() => { fetchClaims(); }, [fetchClaims]);

  const open = useCallback((to: string, replace = false) => {
    setSearchQuery('');
    navigate(to ? yeditPath(to) : '/yedits', { replace });
  }, [navigate]);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white pb-32" style={{ ['--theme-color' as string]: ACCENT }}>
      <header className="sticky top-[env(safe-area-inset-top)] z-20 bg-[#0a0a0a]/95 backdrop-blur border-b border-white/10">
        <div className="flex items-center gap-3 px-4 md:px-8 py-3">
          <button onClick={() => navigate('/')} className="flex items-center gap-1.5 text-white/60 hover:text-white text-sm cursor-pointer" title="Home" aria-label="Home">
            <Home className="w-4 h-4" />
          </button>
          <button onClick={() => open('')} className="text-lg font-black tracking-tight cursor-pointer">Yedits</button>
          <div className="ml-auto flex items-center gap-2 min-w-0">
            <label className="flex items-center gap-2 min-w-0 w-40 sm:w-64 px-3 rounded-lg bg-white/5 border border-white/10 focus-within:border-white/30">
              <Search className="w-3.5 h-3.5 text-white/40 shrink-0" />
              <input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={showTracker ? 'Search tracker' : 'Search yedits'}
                aria-label={showTracker ? 'Search tracker' : 'Search yedits'}
                className="w-full min-w-0 bg-transparent py-2 text-sm outline-none"
              />
            </label>
            {isAdmin ? (
              <button onClick={() => setShowAdmin(true)} title="Admin" aria-label="Admin" className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-[var(--theme-color)] cursor-pointer">
                <ShieldCheck className="w-4 h-4" />
              </button>
            ) : vgUser && (
              <button onClick={() => setShowRedeem(true)} title="Redeem admin key" aria-label="Redeem admin key" className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/50 hover:text-white cursor-pointer">
                <KeyRound className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {!path && !trackerComp && (
        <div className="px-4 md:px-8 pt-4 flex gap-1.5">
          {([['Uploads', false], ['Tracker', true]] as const).map(([label, tracker]) => (
            <button
              key={label}
              onClick={() => setView(tracker)}
              className={`px-3.5 py-1.5 rounded-full text-sm font-semibold cursor-pointer border ${showTracker === tracker ? 'bg-white text-black border-white' : 'border-white/15 text-white/60 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {showTracker ? (
        <YeditsTrackerView
          tab={trackerTab}
          onTab={t => setParams(trackerParams(t, null), { replace: true })}
          compId={trackerComp}
          // Opening a comp is a new history entry, so Back returns to the grid.
          onComp={id => {
            if (id) { setSearchQuery(''); setParams(trackerParams(trackerTab, id)); }
            // Opened from a shared link: there is no grid entry to go back to.
            else if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
            else setParams(trackerParams(trackerTab, null), { replace: true });
          }}
          searchQuery={searchQuery}
        />
      ) : (
        <YEditsView
          searchQuery={searchQuery}
          path={path}
          onOpen={open}
          claims={claims}
          onClaim={setClaimTarget}
          isAdmin={isAdmin}
        />
      )}

      {claimTarget && (
        <ClaimModal profileName={claimTarget} onClose={() => setClaimTarget(null)} />
      )}
      {showAdmin && (
        <YeditsAdminPanel onClose={() => setShowAdmin(false)} onRefreshClaims={fetchClaims} isOwner={isOwner} />
      )}
      {showRedeem && (
        <RedeemKeyModal onClose={() => setShowRedeem(false)} onSuccess={() => { setShowRedeem(false); window.location.reload(); }} />
      )}
    </div>
  );
}
