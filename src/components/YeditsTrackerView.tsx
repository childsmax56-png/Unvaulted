// The Ultimate Yedits Tracker on /yedits?view=tracker: the community sheet's
// comps (see functions/api/yedits-tracker.ts) as a cover grid grouped by era,
// like the uploads page. A cover opens the comp's own page
// (/yedits?view=tracker&comp=<id>) with its details, the sheet's links and a
// playable tracklist read from its download folder (see trackerAlbum.ts).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  Download, ExternalLink, Headphones, Loader2, Info, Play, Pause, ArrowLeft, Shuffle, Share2, Volume2,
} from 'lucide-react';
import * as audioStore from '../player/audioStore';
import { Img } from '../utils';
import { albumSource, albumSongs, loadAlbum, type Album, type AlbumSource } from '../trackerAlbum';

interface TrackerLink { label: string; url: string }

interface TrackerComp {
  id: string;
  era: string;
  artist: string;
  category: string;
  name: string;
  subtitle: string;
  badges: string[];
  description: string;
  creators: string;
  date: string;
  length: string;
  tracks: string;
  image?: string;
  infoUrl?: string;
  reviews: TrackerLink[];
  download: TrackerLink[];
  streaming: TrackerLink[];
  other: TrackerLink[];
  versions: TrackerComp[];
}

interface TrackerResponse { tab: string; title: string; sheetUrl: string; updatedAt: number; archived?: boolean; comps: TrackerComp[] }

export const TRACKER_TABS = [
  { key: 'kanye', label: 'Kanye' },
  { key: 'others', label: 'Other artists' },
  { key: 'additional', label: 'Additional' },
] as const;
export type TrackerTab = typeof TRACKER_TABS[number]['key'];

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1MdctAOsxpwyWg1diN1DLvKiAJuFRaa01tT_tCovu1zA';

const BADGE_STYLE: Record<string, string> = {
  Definitive: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  'Best of': 'bg-yellow-400/10 text-yellow-200 border-yellow-300/25',
  Special: 'bg-sky-400/10 text-sky-200 border-sky-300/25',
  Unique: 'bg-violet-400/10 text-violet-200 border-violet-300/25',
  Underrated: 'bg-cyan-400/10 text-cyan-200 border-cyan-300/25',
  'Pre-2020': 'bg-white/5 text-white/60 border-white/15',
  AI: 'bg-pink-400/10 text-pink-200 border-pink-300/25',
  'Link needed': 'bg-red-400/10 text-red-300 border-red-300/25',
};
const HIGHLIGHTS = new Set(['Definitive', 'Best of', 'Special', 'Unique', 'Underrated']);
const SOURCE_LABEL: Record<AlbumSource['kind'], string> = { drive: 'Drive', pixeldrain: 'Pixeldrain', mega: 'MEGA' };

const cache = new Map<string, TrackerResponse>();

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ');
// Sheet art is served at 300px for the grid; the comp page asks for more.
const largeArt = (url?: string) => url?.replace(/([?&]w=)\d+/, '$1800');

function Badge({ name }: { name: string }) {
  return (
    <span className={`px-1.5 py-px rounded border text-[10px] font-semibold uppercase tracking-wider ${BADGE_STYLE[name] ?? 'border-white/15 text-white/60'}`}>{name}</span>
  );
}

function LinkRow({ icon, label, links }: { icon: ReactNode; label: string; links: TrackerLink[] }) {
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="flex items-center gap-1.5 w-24 shrink-0 text-xs text-white/40">{icon}{label}</span>
      {links.map(l => (
        <a
          key={l.url}
          href={l.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold tracking-wide text-white/60 hover:text-white transition-colors"
        >
          {l.label}
        </a>
      ))}
    </div>
  );
}

// Loading, playing and highlighting a comp's tracks. One instance per tile and
// one for the open comp page; loadAlbum caches folder listings by URL.
function useCompPlayer(comp: TrackerComp, source: AlbumSource | null) {
  const [album, setAlbum] = useState<Album | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState('');
  const [currentSong] = audioStore.usePlayerField('currentSong');
  const [isPlaying] = audioStore.usePlayerField('isPlaying');
  const [starting, setStarting] = useState<number | null>(null);

  const load = async (): Promise<Album | null> => {
    if (album) return album;
    if (!source) return null;
    setState('loading');
    try {
      const a = await loadAlbum(source);
      if (!a.tracks.length) throw new Error('No playable audio in this folder');
      setAlbum(a);
      setState('idle');
      return a;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
      return null;
    }
  };

  const urls = new Set(album?.tracks.map(t => t.url));
  const activeUrl = currentSong?.url && urls.has(currentSong.url) ? currentSong.url : null;

  const playFrom = async (index: number, shuffle = false) => {
    const a = await load();
    if (!a) return;
    setStarting(index);
    try {
      const { songs, era } = albumSongs(comp, a);
      if (shuffle) await audioStore.playSongListShuffled(songs, era);
      else {
        audioStore.setState({ isShuffle: false });
        await audioStore.playSongList(songs, index, era);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
    } finally {
      setStarting(null);
    }
  };

  const toggle = () => {
    if (activeUrl) audioStore.togglePlay();
    else void playFrom(0);
  };

  return {
    album, state, error, load, playFrom, toggle, activeUrl, starting,
    playing: !!activeUrl && isPlaying,
    busy: state === 'loading' || starting !== null,
  };
}

// ─── Grid ────────────────────────────────────────────────────────────────────

function CompTile({ comp, onOpen, index }: { comp: TrackerComp; onOpen: (id: string) => void; index: number }) {
  const source = useMemo(() => albumSource(comp), [comp]);
  const p = useCompPlayer(comp, source);
  const highlight = comp.badges.find(b => HIGHLIGHTS.has(b));

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.02, 0.3), duration: 0.3 }}
      onClick={() => onOpen(comp.id)}
      className="group flex flex-col gap-3 cursor-pointer min-w-0"
    >
      <div className="relative aspect-square rounded-md overflow-hidden bg-white/5 border border-white/5 group-hover:border-white/20 transition-colors">
        {comp.image ? (
          <Img w={300} src={comp.image} alt={comp.name} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-white/5 text-white/20 font-bold text-lg text-center p-4">{comp.name}</div>
        )}
        {highlight && (
          <span className="absolute top-2 left-2 px-1.5 py-px rounded bg-black/70 backdrop-blur-sm text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-color)]">{highlight}</span>
        )}
        {source && (
          <button
            onClick={e => { e.stopPropagation(); p.toggle(); }}
            aria-label={p.playing ? `Pause ${comp.name}` : `Play ${comp.name}`}
            title={`Play from ${SOURCE_LABEL[source.kind]}`}
            className={`absolute bottom-2 right-2 w-10 h-10 rounded-full flex items-center justify-center bg-[var(--theme-color)] text-black shadow-lg cursor-pointer transition-all ${p.activeUrl || p.busy ? 'opacity-100' : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 focus:opacity-100'}`}
          >
            {p.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : p.playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
        )}
      </div>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-white group-hover:underline truncate">{comp.name}</h3>
        <div className="flex items-center gap-2 mt-0.5">
          <p className="text-white/50 text-xs truncate">{oneLine(comp.creators) || 'Unknown'}</p>
          {comp.tracks && <p className="text-white/30 text-xs shrink-0">{comp.tracks.replace(/\s*Tracks?$/i, '')} tracks</p>}
        </div>
        {p.state === 'error' && <p className="mt-1 text-[11px] text-red-400/90 line-clamp-2">{p.error}</p>}
      </div>
    </motion.div>
  );
}

const GRID = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 md:gap-6';

// ─── Comp page ───────────────────────────────────────────────────────────────

function CompPage({ comp, related, onBack, onOpen }: { comp: TrackerComp; related: TrackerComp[]; onBack: () => void; onOpen: (id: string) => void }) {
  const source = useMemo(() => albumSource(comp), [comp]);
  const p = useCompPlayer(comp, source);
  const [notice, setNotice] = useState('');
  const art = largeArt(p.album?.cover ?? comp.image);
  const meta = [comp.date, comp.length, comp.tracks].filter(Boolean);

  // Read the folder as soon as the page opens, so the tracklist is just there.
  useEffect(() => { void p.load(); }, [comp.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyLink = () => {
    navigator.clipboard.writeText(window.location.href)
      .then(() => setNotice('Link copied'), () => setNotice('Couldn’t copy the link'));
    setTimeout(() => setNotice(''), 2000);
  };

  return (
    <motion.div
      key={comp.id}
      initial={{ opacity: 0, filter: 'blur(10px)' }}
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="pb-40"
    >
      <div className="p-6 md:p-8 flex flex-col md:flex-row items-start gap-6 md:gap-8 border-b border-white/5 bg-white/5">
        <button
          onClick={onBack}
          title="All comps"
          aria-label="All comps"
          className="cursor-pointer mt-1 flex items-center justify-center w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="w-40 h-40 md:w-56 md:h-56 rounded-md overflow-hidden bg-white/5 shadow-xl shrink-0">
          {art ? (
            <Img w={600} eager src={art} alt={comp.name} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-2xl font-bold text-white/20 text-center p-4">{comp.name}</div>
          )}
        </div>

        <div className="flex flex-col py-1 flex-1 min-w-0">
          <p className="text-[var(--theme-color)] text-sm font-semibold mb-2">
            {[comp.artist, comp.era].filter(Boolean).join(' · ')}
            {comp.category && <span className="text-white/40 font-normal"> · {comp.category}</span>}
          </p>
          <h1 className="text-3xl md:text-5xl font-bold text-white tracking-tight break-words">
            {comp.infoUrl
              ? <a href={comp.infoUrl} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">{comp.name}</a>
              : comp.name}
          </h1>
          {comp.subtitle && <p className="text-white/50 text-lg mt-1">{comp.subtitle}</p>}
          <p className="text-white/70 text-sm mt-2">{oneLine(comp.creators)}</p>
          {(meta.length > 0 || comp.badges.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 mt-1.5">
              {meta.length > 0 && <span className="text-white/40 text-sm">{meta.map(oneLine).join(' · ')}</span>}
              {comp.badges.map(b => <Badge key={b} name={b} />)}
            </div>
          )}
          {comp.description && (
            <p className="text-white/45 text-sm mt-3 max-w-2xl leading-relaxed whitespace-pre-line">{comp.description}</p>
          )}

          <div className="flex items-center gap-3 mt-4 flex-wrap">
            {source && (
              <>
                <button
                  onClick={p.toggle}
                  disabled={p.busy && !p.activeUrl}
                  className="flex items-center gap-2 px-5 h-10 rounded-full bg-[var(--theme-color)] text-black text-sm font-bold hover:opacity-90 disabled:opacity-70 cursor-pointer"
                >
                  {p.busy && !p.activeUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : p.playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                  {p.playing ? 'Pause' : 'Play'}
                </button>
                <button
                  onClick={() => void p.playFrom(0, true)}
                  title="Shuffle" aria-label="Shuffle"
                  className="w-10 h-10 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-white/60 hover:text-white cursor-pointer"
                >
                  <Shuffle className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              onClick={copyLink}
              title="Copy link" aria-label="Copy link"
              className="w-10 h-10 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-white/60 hover:text-white cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
            </button>
            {p.album && <p className="text-white/40 text-sm">{p.album.tracks.length} track{p.album.tracks.length !== 1 ? 's' : ''} · from {SOURCE_LABEL[source!.kind]}</p>}
            {notice && <p className="text-xs text-white/50">{notice}</p>}
          </div>
        </div>
      </div>

      <div className="px-6 md:px-8 mt-6 max-w-6xl mx-auto space-y-8">
        <div className="space-y-2">
          <LinkRow icon={<Download className="w-3.5 h-3.5" />} label="Download" links={comp.download} />
          <LinkRow icon={<Headphones className="w-3.5 h-3.5" />} label="Stream" links={comp.streaming} />
          <LinkRow icon={<ExternalLink className="w-3.5 h-3.5" />} label="More" links={[...comp.other, ...comp.reviews]} />
        </div>

        <div>
          <div className="hidden sm:flex items-center px-4 py-2 text-xs font-semibold text-white/40 uppercase tracking-wider border-b border-white/5 mb-2">
            <div className="w-8">#</div>
            <div className="flex-1">Title</div>
          </div>
          {!source && (
            <p className="px-4 py-6 text-sm text-white/40">This comp has no Drive or MEGA folder to play from. Use the links above to download or stream it.</p>
          )}
          {source && p.state === 'loading' && !p.album && (
            <p className="px-4 py-6 flex items-center gap-2 text-sm text-white/40"><Loader2 className="w-4 h-4 animate-spin" /> Reading the {SOURCE_LABEL[source.kind]} folder…</p>
          )}
          {p.state === 'error' && <p className="px-4 py-4 text-sm text-red-400/90">Couldn't play this comp: {p.error}</p>}
          {p.album?.tracks.map((t, i) => {
            const active = p.activeUrl === t.url;
            return (
              <div
                key={t.url}
                onClick={() => active ? audioStore.togglePlay() : void p.playFrom(i)}
                className={`group flex items-center px-4 py-2.5 rounded-md transition-colors cursor-pointer hover:bg-white/5 ${active ? 'bg-white/5' : ''}`}
              >
                <div className={`w-8 text-sm font-mono flex items-center shrink-0 ${active ? 'text-[var(--theme-color)]' : 'text-white/40 group-hover:text-white'}`}>
                  {p.starting === i ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                    <>
                      <span className="group-hover:hidden">{active ? <Volume2 className={`w-4 h-4 ${p.playing ? 'animate-pulse' : ''}`} /> : i + 1}</span>
                      <Play className="w-4 h-4 hidden group-hover:block" />
                    </>
                  )}
                </div>
                <div className={`flex-1 min-w-0 font-medium truncate ${active ? 'text-[var(--theme-color)]' : 'text-white'}`}>{t.title}</div>
              </div>
            );
          })}
          {source?.kind === 'mega' && p.album && (
            <p className="px-4 pt-2 text-xs text-white/25">Played straight from MEGA and decrypted in your browser.</p>
          )}
        </div>

        {related.length > 0 && (
          <div>
            <h2 className="text-xs uppercase tracking-widest text-white/40 font-bold mb-4">Other versions</h2>
            <div className={GRID}>
              {related.map((v, i) => <CompTile key={v.id} comp={v} onOpen={onOpen} index={i} />)}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ─── View ────────────────────────────────────────────────────────────────────

const selectClass = 'min-w-0 max-w-full sm:max-w-[16rem] truncate px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm text-white/80 outline-none focus:border-white/30 cursor-pointer';

export function YeditsTrackerView({ tab, onTab, compId, onComp, searchQuery }: {
  tab: TrackerTab;
  onTab: (t: TrackerTab) => void;
  compId: string | null;
  onComp: (id: string | null) => void;
  searchQuery: string;
}) {
  const [data, setData] = useState<TrackerResponse | null>(cache.get(tab) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [artist, setArtist] = useState('');
  const [era, setEra] = useState('');
  const [category, setCategory] = useState('');
  const [highlightsOnly, setHighlightsOnly] = useState(false);
  const gridScroll = useRef(0);

  useEffect(() => {
    setArtist(''); setEra(''); setCategory('');
    const hit = cache.get(tab);
    setData(hit ?? null);
    setError(null);
    if (hit) return;
    let cancelled = false;
    fetch(`/api/yedits-tracker?tab=${tab}`)
      .then(async r => {
        const body = await r.json() as TrackerResponse & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        return body;
      })
      .then(d => { cache.set(tab, d); if (!cancelled) setData(d); })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [tab]);

  const comps = data?.comps ?? [];
  // Older versions open as pages too; each knows the comp it belongs to.
  const byId = useMemo(() => {
    const m = new Map<string, { comp: TrackerComp; family: TrackerComp[] }>();
    for (const c of comps) {
      const family = [c, ...c.versions];
      for (const v of family) m.set(v.id, { comp: v, family });
    }
    return m;
  }, [comps]);
  const open = compId && !searchQuery.trim() ? byId.get(compId) : undefined;

  // Keep the grid's scroll position across opening a comp and coming back.
  const openComp = (id: string) => {
    if (!compId) gridScroll.current = window.scrollY;
    onComp(id);
  };
  useEffect(() => {
    if (open) window.scrollTo(0, 0);
    else requestAnimationFrame(() => window.scrollTo(0, gridScroll.current));
  }, [open?.comp.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const artists = useMemo(() => [...new Set(comps.map(c => c.artist).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [comps]);
  const eras = useMemo(() => [...new Set(comps.filter(c => !artist || c.artist === artist).map(c => c.era))], [comps, artist]);
  const categories = useMemo(() => [...new Set(comps.map(c => c.category).filter(Boolean))], [comps]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return comps.filter(c =>
      (!artist || c.artist === artist) &&
      (!era || c.era === era) &&
      (!category || c.category === category) &&
      (!highlightsOnly || c.badges.some(b => HIGHLIGHTS.has(b))) &&
      (!q || [c.name, c.subtitle, c.creators, c.era, c.artist, c.description].some(s => s.toLowerCase().includes(q))),
    );
  }, [comps, artist, era, category, highlightsOnly, searchQuery]);

  // The sheet's own order: grouped by artist + era as they first appear.
  const groups = useMemo(() => {
    const out: { key: string; artist: string; era: string; comps: TrackerComp[] }[] = [];
    const byKey = new Map<string, typeof out[number]>();
    for (const c of filtered) {
      const key = `${c.artist}\u0000${c.era}`;
      let g = byKey.get(key);
      if (!g) { g = { key, artist: c.artist, era: c.era, comps: [] }; byKey.set(key, g); out.push(g); }
      g.comps.push(c);
    }
    return out;
  }, [filtered]);

  if (open) {
    return (
      <CompPage
        comp={open.comp}
        related={open.family.filter(v => v.id !== open.comp.id)}
        onBack={() => onComp(null)}
        onOpen={openComp}
      />
    );
  }

  return (
    <div className="px-4 md:px-8 py-5">
      <div className="mb-4 p-3 rounded-xl bg-[var(--theme-color)]/[0.06] border border-[var(--theme-color)]/20 flex gap-2.5 text-[13px] text-white/70 leading-snug">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--theme-color)]" />
        <p>
          From <a href={data?.sheetUrl ?? SHEET_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-white hover:underline">The Ultimate Yedits Tracker</a>,
          curated by KNVTRZ and contributors, building on Sophie's Curated Comps &amp; Edits Tracker, 100greenmen's Yedits Archive and The Better Yedits Tracker.
          Links point to where each comp is hosted.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-6">
        <div className="flex rounded-lg bg-white/5 border border-white/10 p-0.5">
          {TRACKER_TABS.map(t => (
            <button
              key={t.key}
              onClick={() => onTab(t.key)}
              className={`px-3 py-1 rounded-md text-sm font-semibold cursor-pointer ${tab === t.key ? 'bg-[var(--theme-color)] text-black' : 'text-white/60 hover:text-white'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {artists.length > 1 && (
          <select value={artist} onChange={e => { setArtist(e.target.value); setEra(''); }} className={selectClass} aria-label="Artist">
            <option value="">All artists</option>
            {artists.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
        <select value={era} onChange={e => setEra(e.target.value)} className={selectClass} aria-label="Era">
          <option value="">All eras</option>
          {eras.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
        {categories.length > 0 && (
          <select value={category} onChange={e => setCategory(e.target.value)} className={selectClass} aria-label="Category">
            <option value="">All categories</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <label className="flex items-center gap-1.5 text-sm text-white/60 cursor-pointer select-none">
          <input type="checkbox" checked={highlightsOnly} onChange={e => setHighlightsOnly(e.target.checked)} className="accent-[var(--theme-color)]" />
          Highlights only
        </label>
        {data && <span className="ml-auto text-xs text-white/35">{filtered.length} of {comps.length} comps</span>}
      </div>

      {data?.archived && (
        <p className="mb-4 text-xs text-amber-300/80">
          The live tracker couldn't be read, so this is a saved copy from {new Date(data.updatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}. Some links may be out of date.
        </p>
      )}
      {error && <p className="text-sm text-red-400">Couldn't load the tracker: {error}</p>}
      {!data && !error && (
        <div className="flex items-center gap-2 text-white/50 text-sm py-10 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading tracker…
        </div>
      )}
      {data && groups.length === 0 && <p className="text-sm text-white/30 py-20 text-center">No comps match.</p>}

      <div className="space-y-10">
        {groups.map(g => (
          <section key={g.key}>
            <h2 className="mb-4 flex items-baseline gap-2">
              <span className="text-xl font-black tracking-tight">{g.era}</span>
              {tab === 'others' && g.artist && <span className="text-sm text-white/40">{g.artist}</span>}
              <span className="text-xs text-white/30">{g.comps.length}</span>
            </h2>
            <div className={GRID}>
              {g.comps.map((c, i) => <CompTile key={c.id} comp={c} onOpen={openComp} index={i} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
