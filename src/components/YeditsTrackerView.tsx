// The Ultimate Yedits Tracker on /yedits?view=tracker: the community sheet's
// comps (see functions/api/yedits-tracker.ts), grouped by era, with filters and
// the sheet's own download / streaming links.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, ExternalLink, Headphones, ChevronDown, Loader2, Info, Play, Pause, ListMusic } from 'lucide-react';
import * as audioStore from '../player/audioStore';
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

const cache = new Map<string, TrackerResponse>();

function LinkRow({ icon, links }: { icon: ReactNode; links: TrackerLink[] }) {
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-white/35">{icon}</span>
      {links.map(l => (
        <a
          key={l.url}
          href={l.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold tracking-wide text-white/75 hover:text-white"
        >
          {l.label}
        </a>
      ))}
    </div>
  );
}

const SOURCE_LABEL: Record<AlbumSource['kind'], string> = { drive: 'Drive', pixeldrain: 'Pixeldrain', mega: 'MEGA' };

// Play button + tracklist for a comp whose download folder the site can read.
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

  const playFrom = async (index: number) => {
    const a = await load();
    if (!a) return;
    setStarting(index);
    try {
      const { songs, era } = albumSongs(comp, a);
      audioStore.setState({ isShuffle: false });
      await audioStore.playSongList(songs, index, era);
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

  return { album, state, error, load, playFrom, toggle, activeUrl, playing: !!activeUrl && isPlaying, busy: state === 'loading' || starting !== null, starting };
}

function CompCard({ comp, nested = false }: { comp: TrackerComp; nested?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [showTracks, setShowTracks] = useState(false);
  const source = useMemo(() => albumSource(comp), [comp]);
  const p = useCompPlayer(comp, source);
  const meta = [comp.creators.replace(/\n/g, ' '), comp.date, comp.length, comp.tracks].filter(Boolean);

  return (
    <div className={`min-w-0 ${nested ? 'pt-3 mt-3 border-t border-white/5' : 'p-3 rounded-xl bg-white/[0.03] border border-white/[0.07]'}`}>
      <div className="flex gap-3">
        <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0 group">
          {comp.image
            ? <img src={comp.image} alt="" loading="lazy" className="w-full h-full rounded-lg object-cover bg-white/5" />
            : <div className="w-full h-full rounded-lg bg-white/5" />}
          {source && (
            <button
              onClick={p.toggle}
              aria-label={p.playing ? `Pause ${comp.name}` : `Play ${comp.name}`}
              title={`Play from ${SOURCE_LABEL[source.kind]}`}
              className={`absolute inset-0 m-auto w-10 h-10 rounded-full flex items-center justify-center bg-[var(--theme-color)] text-black shadow-lg cursor-pointer transition-opacity ${p.activeUrl || p.busy ? 'opacity-100' : 'opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'}`}
            >
              {p.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : p.playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="font-bold text-[15px] leading-tight break-words min-w-0">
              {comp.infoUrl ? (
                <a href={comp.infoUrl} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">{comp.name}</a>
              ) : comp.name}
            </h3>
            {comp.subtitle && <span className="text-sm text-white/50">{comp.subtitle}</span>}
            {comp.badges.map(b => (
              <span key={b} className={`px-1.5 py-px rounded border text-[10px] font-semibold uppercase tracking-wider ${BADGE_STYLE[b] ?? 'border-white/15 text-white/60'}`}>{b}</span>
            ))}
          </div>
          {meta.length > 0 && <p className="mt-0.5 text-xs text-white/45 truncate">{meta.join(' · ')}</p>}
          {comp.category && !nested && <p className="mt-0.5 text-[11px] text-[var(--theme-color)]/80">{comp.category}</p>}
          {comp.description && (
            <button
              onClick={() => setExpanded(e => !e)}
              className={`mt-1.5 text-left text-[13px] leading-snug text-white/65 cursor-pointer ${expanded ? '' : 'line-clamp-2'}`}
            >
              {comp.description}
            </button>
          )}
          <div className="mt-2 space-y-1.5">
            <LinkRow icon={<Download className="w-3.5 h-3.5" />} links={comp.download} />
            <LinkRow icon={<Headphones className="w-3.5 h-3.5" />} links={comp.streaming} />
            <LinkRow icon={<ExternalLink className="w-3.5 h-3.5" />} links={[...comp.other, ...comp.reviews]} />
          </div>
          {source && (
            <button
              onClick={() => { setShowTracks(v => !v); if (!showTracks) void p.load(); }}
              className="mt-2 flex items-center gap-1 text-xs text-white/45 hover:text-white cursor-pointer"
            >
              <ListMusic className="w-3.5 h-3.5" />
              {showTracks ? 'Hide tracklist' : 'Tracklist'}
              <span className="text-white/25">· {SOURCE_LABEL[source.kind]}</span>
            </button>
          )}
          {p.state === 'error' && <p className="mt-1.5 text-xs text-red-400/90">Couldn't play this comp: {p.error}</p>}
          {showTracks && p.state === 'loading' && !p.album && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-white/40"><Loader2 className="w-3 h-3 animate-spin" /> Reading the folder…</p>
          )}
          {showTracks && p.album && (
            <ol className="mt-1.5 -mx-1">
              {p.album.tracks.map((t, i) => {
                const active = p.activeUrl === t.url;
                return (
                  <li key={t.url}>
                    <button
                      onClick={() => active ? audioStore.togglePlay() : void p.playFrom(i)}
                      className={`w-full flex items-center gap-2 px-1 py-1 rounded text-left text-[13px] hover:bg-white/5 cursor-pointer ${active ? 'text-[var(--theme-color)]' : 'text-white/75'}`}
                    >
                      <span className="w-5 text-right text-[11px] text-white/30 shrink-0">
                        {p.starting === i ? <Loader2 className="w-3 h-3 animate-spin inline" /> : i + 1}
                      </span>
                      <span className="truncate">{t.title}</span>
                    </button>
                  </li>
                );
              })}
              {source?.kind === 'mega' && (
                <li className="px-1 pt-1 text-[11px] text-white/30">MEGA tracks download fully before they start.</li>
              )}
            </ol>
          )}
          {comp.versions.length > 0 && (
            <button
              onClick={() => setShowVersions(v => !v)}
              className="mt-2 flex items-center gap-1 text-xs text-white/45 hover:text-white cursor-pointer"
            >
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showVersions ? 'rotate-180' : ''}`} />
              {comp.versions.length} other version{comp.versions.length > 1 ? 's' : ''}
            </button>
          )}
          {showVersions && comp.versions.map(v => <CompCard key={v.id} comp={v} nested />)}
        </div>
      </div>
    </div>
  );
}

const selectClass = 'min-w-0 max-w-full sm:max-w-[16rem] truncate px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm text-white/80 outline-none focus:border-white/30 cursor-pointer';

export function YeditsTrackerView({ tab, onTab, searchQuery }: { tab: TrackerTab; onTab: (t: TrackerTab) => void; searchQuery: string }) {
  const [data, setData] = useState<TrackerResponse | null>(cache.get(tab) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [artist, setArtist] = useState('');
  const [era, setEra] = useState('');
  const [category, setCategory] = useState('');
  const [highlightsOnly, setHighlightsOnly] = useState(false);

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

  // Keep the sheet's own order: grouped by artist + era as they first appear.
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

  return (
    <div className="px-4 md:px-8 py-5 max-w-5xl mx-auto">
      <div className="mb-4 p-3 rounded-xl bg-[var(--theme-color)]/[0.06] border border-[var(--theme-color)]/20 flex gap-2.5 text-[13px] text-white/70 leading-snug">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--theme-color)]" />
        <p>
          From <a href={data?.sheetUrl ?? 'https://docs.google.com/spreadsheets/d/1MdctAOsxpwyWg1diN1DLvKiAJuFRaa01tT_tCovu1zA'} target="_blank" rel="noopener noreferrer" className="font-semibold text-white hover:underline">The Ultimate Yedits Tracker</a>,
          curated by KNVTRZ and contributors, building on Sophie's Curated Comps &amp; Edits Tracker, 100greenmen's Yedits Archive and The Better Yedits Tracker.
          Links point to where each comp is hosted.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-5">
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
      {data && groups.length === 0 && <p className="text-sm text-white/45 py-10 text-center">No comps match.</p>}

      <div className="space-y-8">
        {groups.map(g => (
          <section key={g.key}>
            <h2 className="mb-2.5 flex items-baseline gap-2">
              <span className="text-lg font-black tracking-tight">{g.era}</span>
              {tab === 'others' && g.artist && <span className="text-sm text-white/40">{g.artist}</span>}
              <span className="text-xs text-white/30">{g.comps.length}</span>
            </h2>
            <div className="grid gap-2.5 grid-cols-1 md:grid-cols-2">
              {g.comps.map(c => <CompCard key={c.id} comp={c} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
