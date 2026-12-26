// The top of the homepage: For you, yedits, playlists and listening together,
// then the wheel of most viewed trackers. Styles are in LandingPage.css.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Heart, ListMusic, Pause, Play, Plus, Star, Users } from 'lucide-react';
import type { ArtistConfig } from '../artists/types';
import { displayTitle, interleave, loadHomeFeed, loadRecentYedits, loadTrackerYedits, mixFeed, type FeedItem, type FeedSources, type RecentYedit } from '../homeFeed';
import * as audioStore from '../player/audioStore';
import type { RecSong } from '../recommendations';
import { ListenTogetherButton } from '../rooms/ListenTogetherButton';
import { cleanRoomCode, useLiveRooms } from '../rooms/ListenTogetherDialog';
import { openListenTogether, toRoomSong, toRoomSongs } from '../rooms/listenTogether';
import { entryToSong } from '../PlaylistsPage';
import { FAVORITES_ID, useGlobalPlaylists } from '../GlobalPlaylistContext';
import type { Era, UserPlaylist } from '../types';
import { formatTextForNotification, formatTextWithTags, Img } from '../utils';
import { yeditPath } from '../yedits';
import { AddToPlaylistButton } from './AddToPlaylistButton';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- Shared rail ----------------------------------------------------------------

function Rail({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setEdges({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [measure, children]);
  const move = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' });
  return (
    <div className="lp-rail-wrap">
      <div className="lp-rail" ref={ref} onScroll={measure} role="list" aria-label={label}>{children}</div>
      {!edges.start && <button className="lp-rail-arrow prev" onClick={() => move(-1)} aria-label="Scroll back"><ChevronLeft size={18} /></button>}
      {!edges.end && <button className="lp-rail-arrow next" onClick={() => move(1)} aria-label="Scroll forward"><ChevronRight size={18} /></button>}
    </div>
  );
}

const Skeletons = ({ n = 8 }: { n?: number }) => (
  <>{Array.from({ length: n }, (_, i) => <div key={i} className="lp-tile lp-skel" aria-hidden><div className="lp-tile-img" /><div className="lp-skel-line" /><div className="lp-skel-line short" /></div>)}</>
);

// --- Cards ----------------------------------------------------------------------

function SongTile({ song, onPlay }: { song: RecSong; onPlay: () => void }) {
  const audio = audioStore.useAudioState();
  const current = audio.currentSong?.url === song.url;
  const playing = current && audio.isPlaying;
  // The trackers show tag emoji (⭐, ✨, …) as text tags like BEST OF.
  const firstLine = song.name.split('\n')[0];
  const title = formatTextForNotification(firstLine, false);
  const room = toRoomSong(song);
  return (
    <div className="lp-tile" role="listitem">
      <div className="lp-tile-img">
        <Img src={song.image} w={400} alt="" />
        <button className={`lp-tile-play${playing ? ' on' : ''}`} onClick={() => (current ? audioStore.togglePlay() : onPlay())} aria-label={`${playing ? 'Pause' : 'Play'} ${title}`}>
          <span>{playing ? <Pause size={18} /> : <Play size={18} />}</span>
        </button>
      </div>
      <div className={`lp-tile-title${current ? ' current' : ''}`} title={title}>{formatTextWithTags(firstLine)}</div>
      <Link className="lp-tile-sub" to={`/${song.tracker}`}>{song.artist}</Link>
      <div className="lp-tile-row">
        <div className="lp-tile-why" title={song.reason}>{song.reason}</div>
        <div className="lp-tile-actions">
          <AddToPlaylistButton song={song} eraName={song.eraName} url={song.url!} tracker={song.tracker} />
          {room && <ListenTogetherButton title={title} songs={[room]} />}
        </div>
      </div>
    </div>
  );
}

function YeditTile({ yedit, why }: { yedit: RecentYedit; why?: string }) {
  const to = yedit.href ?? yeditPath(yedit.folderPath);
  const tracks = yedit.tracks ? `${yedit.tracks} track${yedit.tracks === 1 ? '' : 's'}` : '';
  return (
    <div className="lp-tile" role="listitem">
      <Link className="lp-tile-img" to={to} aria-label={yedit.name}>
        {yedit.image ? <Img src={yedit.image} w={400} alt="" /> : <span className="lp-tile-fallback">{yedit.name}</span>}
      </Link>
      <Link className="lp-tile-title" to={to} title={yedit.name}>{yedit.name}</Link>
      <div className="lp-tile-sub">{yedit.creator}</div>
      <div className="lp-tile-why">{why ?? ([yedit.note, tracks].filter(Boolean).join(' · ') || 'Yedit')}</div>
    </div>
  );
}

// --- For you + yedits -----------------------------------------------------------

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'leaks', label: 'New leaks' },
  { id: 'picks', label: 'Off the trackers' },
  { id: 'yedits', label: 'Yedits' },
] as const;

export function DiscoverSections({ favorites, popular, onSignIn, signedIn }: {
  favorites: string[];
  // Slugs of the most viewed trackers, once known.
  popular: Promise<string[]>;
  signedIn: boolean;
  onSignIn: () => void;
}) {
  const [filter, setFilter] = useState<typeof FILTERS[number]['id']>('all');
  const [src, setSrc] = useState<FeedSources>({ leaks: [], picks: [], yedits: [] });
  const [yedits, setYedits] = useState<RecentYedit[] | null>(null);
  const [done, setDone] = useState(false);
  const [waited, setWaited] = useState(false);
  const favoritesRef = useRef(favorites);

  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => setWaited(true), 3000);
    // Both sources settle (empty on failure), so the rail shows whichever loads.
    const recent = Promise.all([loadRecentYedits(), loadTrackerYedits()]).then(([own, tracker]) => interleave(own, tracker));
    void recent.then((list) => { if (live) setYedits(list); });
    void loadHomeFeed(favoritesRef.current, popular, recent, (part) => { if (live) setSrc((s) => ({ ...s, ...part })); })
      .finally(() => { if (live) setDone(true); });
    return () => { live = false; window.clearTimeout(timer); };
  }, [popular]);

  // Sources land at different times, so wait a moment for a proper mix. Anything
  // that comes in later is mixed in after the cards already on screen.
  const shown = useRef<FeedItem[]>([]);
  const mixed = useMemo(() => {
    if (!done && !waited && !(src.leaks.length && src.picks.length)) return shown.current;
    const keep = shown.current.slice(0, 8);
    const have = new Set(keep.map((x) => x.key));
    shown.current = [...keep, ...mixFeed(src, 48).filter((x) => !have.has(x.key))].slice(0, 48);
    return shown.current;
  }, [src, done, waited]);

  const items = filter === 'all' ? mixed : src[filter];
  const songs = items.flatMap((x) => (x.kind === 'yedit' ? [] : [x.song]));
  const play = (song: RecSong) => void audioStore.playSongList(songs, songs.indexOf(song), song.realEra);

  return (
    <>
      <section className="lp-section" aria-label="For you">
        <div className="lp-section-head">
          <h1>For you</h1>
          <div className="lp-chips" role="group" aria-label="Filter">
            {FILTERS.map((f) => <button key={f.id} aria-pressed={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>{f.label}</button>)}
          </div>
          <div className="lp-section-right lp-head-links">
            {songs.length > 0 && <ListenTogetherButton title="For you" songs={() => toRoomSongs(songs)} />}
            <Link to="/foryou">Open feed <ArrowRight size={14} /></Link>
          </div>
        </div>
        {items.length === 0 && done ? (
          <div className="lp-empty">Nothing to show right now. Check back in a bit, or open a tracker below.</div>
        ) : (
          <Rail label="Recommendations" key={filter}>
            {items.length === 0 ? <Skeletons /> : items.map((x) => (x.kind === 'yedit'
              ? <YeditTile key={x.key} yedit={x.yedit} why={x.yedit.href ? `Yedits tracker${x.yedit.note ? ` · ${x.yedit.note}` : ''}` : 'New yedit'} />
              : <SongTile key={x.key} song={x.song} onPlay={() => play(x.song)} />))}
          </Rail>
        )}
      </section>

      <section className="lp-section" aria-label="Yedits">
        <div className="lp-section-head">
          <h2>Yedits</h2>
          <span className="lp-section-sub lp-hide-sm">Comps from people here and the Ultimate Yedits Tracker</span>
          <div className="lp-section-right lp-head-links">
            {signedIn
              ? <Link to="/yedits?new=1"><Plus size={14} /> Make one</Link>
              : <button onClick={onSignIn}><Plus size={14} /> Make one</button>}
            <Link to="/yedits?view=tracker">Yedits tracker</Link>
            <Link to="/yedits">See all <ArrowRight size={14} /></Link>
          </div>
        </div>
        {yedits?.length === 0
          ? <div className="lp-empty">The newest yedits didn’t load. <Link to="/yedits">Browse all of them</Link></div>
          : <Rail label="New yedits">{yedits ? yedits.map((y) => <YeditTile key={y.folderPath} yedit={y} />) : <Skeletons />}</Rail>}
      </section>
    </>
  );
}

// --- Playlists + listen together --------------------------------------------------

// A few of your playlists and a way into the full Playlists page.
const HOME_PLAYLISTS = 4;

function PlaylistTile({ playlist }: { playlist: UserPlaylist }) {
  const audio = audioStore.useAudioState();
  const fav = playlist.id === FAVORITES_ID;
  const art = playlist.cover || playlist.songs.find((s) => s.image)?.image;
  const songs = playlist.songs.filter((e) => e.url && audioStore.canPlayInPage(e.url)).map(entryToSong);
  const current = !!audio.currentSong && songs.some((s) => s.url === audio.currentSong!.url && s.name === audio.currentSong!.name);
  const playing = current && audio.isPlaying;
  const to = `/playlists?p=${encodeURIComponent(playlist.id)}`;
  const play = () => {
    if (current) { audioStore.togglePlay(); return; }
    void audioStore.playSongList(songs, 0, songs[0].realEra as Era);
  };
  return (
    <div className="lp-tile" role="listitem">
      <div className="lp-tile-img">
        <Link to={to} aria-label={playlist.name} className="lp-tile-cover">
          {art ? <Img src={art} w={400} alt="" /> : <span className="lp-tile-new">{fav ? <Heart size={26} /> : <ListMusic size={26} />}</span>}
        </Link>
        {songs.length > 0 && (
          <button className={`lp-tile-play${playing ? ' on' : ''}`} onClick={play} aria-label={`${playing ? 'Pause' : 'Play'} ${playlist.name}`}>
            <span>{playing ? <Pause size={18} /> : <Play size={18} />}</span>
          </button>
        )}
      </div>
      <Link className="lp-tile-title" to={to} title={playlist.name}>{playlist.name}</Link>
      <div className="lp-tile-why">{playlist.songs.length} song{playlist.songs.length === 1 ? '' : 's'}</div>
    </div>
  );
}

export function PlaylistsSection() {
  const { playlists } = useGlobalPlaylists();
  const own = playlists.filter((p) => p.id !== FAVORITES_ID);
  const favorites = playlists.find((p) => p.id === FAVORITES_ID);
  const shown = own.slice(0, HOME_PLAYLISTS);
  if (shown.length < HOME_PLAYLISTS && favorites) shown.push(favorites);
  const hidden = playlists.length - shown.length;
  return (
    <section aria-label="Playlists" className="lp-section">
      <div className="lp-section-head">
        <h2>Playlists</h2>
        <div className="lp-section-right lp-head-links">
          <Link to="/playlists?new=1"><Plus size={14} /> New</Link>
          <Link to="/playlists">See all <ArrowRight size={14} /></Link>
        </div>
      </div>
      <Rail label="Your playlists">
        {own.length === 0 && (
          <Link className="lp-tile" to="/playlists?new=1" role="listitem">
            <div className="lp-tile-img"><span className="lp-tile-new"><Plus size={26} /></span></div>
            <div className="lp-tile-title">New playlist</div>
            <div className="lp-tile-why">Add songs from any tracker</div>
          </Link>
        )}
        {shown.map((p) => <PlaylistTile key={p.id} playlist={p} />)}
        <Link className="lp-tile" to="/playlists" role="listitem">
          <div className="lp-tile-img"><span className="lp-tile-new lp-tile-more"><ArrowRight size={26} /></span></div>
          <div className="lp-tile-title">More</div>
          <div className="lp-tile-why">{hidden > 0 ? `${hidden} more playlist${hidden === 1 ? '' : 's'}` : 'All your playlists'}</div>
        </Link>
      </Rail>
    </section>
  );
}

export function ListenTogetherSection() {
  const navigate = useNavigate();
  const rooms = useLiveRooms();
  const { currentSong, currentTime } = audioStore.useAudioState();
  const [raw, setRaw] = useState('');
  const code = cleanRoomCode(raw);
  const now = currentSong && toRoomSong(currentSong);
  return (
    <section aria-label="Listen together" className="lp-panel">
      <h2>Listen together</h2>
      <p>Play any song, album, yedit or video with other people. Look for <Users size={13} aria-label="the people icon" /> next to it.</p>
      <button className="lp-btn lp-btn-primary" onClick={() => openListenTogether(now ? { title: displayTitle(now.name), songs: [now], position: currentTime } : undefined)}>
        Start a room
      </button>
      <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) navigate(`/rooms/${code}`); }}>
        <input value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="Room code" aria-label="Room code" autoCapitalize="characters" autoComplete="off" />
        <button type="submit" className="lp-btn lp-btn-ghost" disabled={code.length !== 6}>Join</button>
      </form>
      {rooms?.slice(0, 2).map((r) => (
        <Link key={r.code} className="lp-room" to={`/rooms/${r.code}`}>
          <span>{r.name}</span><small>{r.nowPlaying || `Hosted by ${r.hostName}`}</small>
          <em><Users size={12} /> {r.members}</em>
        </Link>
      ))}
    </section>
  );
}

// --- Most viewed wheel --------------------------------------------------------------

// The wheel shows set view counts, not the real ones: these four lead it in
// this order, and the next five most viewed trackers fill the rest with the
// counts in OTHER_VIEWS (all under 100K). Real counts still pick those five.
const PINNED_VIEWS: [slug: string, views: number][] = [
  ['yegold', 200_000],
  ['frankgold', 175_000],
  ['cartigold', 150_000],
  ['wolfgold', 150_000],
];
const OTHER_VIEWS = [97_400, 91_200, 84_800, 79_100, 73_600];
const compactViews = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export function wheelTrackers(byRealViews: ArtistConfig[]): { config: ArtistConfig; views: number }[] {
  const pinned = PINNED_VIEWS.flatMap(([slug, views]) => {
    const config = byRealViews.find((c) => c.slug === slug);
    return config ? [{ config, views }] : [];
  });
  const taken = new Set(pinned.map((p) => p.config.slug));
  const rest = byRealViews.filter((c) => !taken.has(c.slug)).slice(0, OTHER_VIEWS.length)
    .map((config, i) => ({ config, views: OTHER_VIEWS[i] }));
  return [...pinned, ...rest];
}

// Loops: the list is drawn three times and the scroll position hops back to the
// middle copy whenever it settles in an outer one.
export function TrackerWheel({ items, isFavorite, onToggleFavorite }: {
  items: { config: ArtistConfig; views: number }[];
  isFavorite: (slug: string) => boolean;
  onToggleFavorite: (slug: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const trackers = items.map((x) => x.config);
  const n = trackers.length;
  const order = trackers.map((t) => t.slug).join();

  useEffect(() => {
    const el = ref.current;
    if (!el || !n) return;
    const cells = [...el.children] as HTMLElement[];
    let frame = 0;
    let settle: number | undefined;
    const setWidth = () => cells[n].offsetLeft - cells[0].offsetLeft;
    const paint = () => {
      frame = 0;
      const mid = el.scrollLeft + el.clientWidth / 2;
      for (const c of cells) {
        const d = (c.offsetLeft + c.offsetWidth / 2 - mid) / c.offsetWidth;
        const t = Math.max(-3, Math.min(3, d));
        c.style.setProperty('--d', t.toFixed(3));
        c.style.setProperty('--a', Math.abs(t).toFixed(3));
        c.style.zIndex = String(10 - Math.round(Math.abs(t)));
      }
    };
    const recenter = () => {
      const w = setWidth();
      if (el.scrollLeft < w * 0.5) el.scrollLeft += w;
      else if (el.scrollLeft > w * 1.5) el.scrollLeft -= w;
    };
    const toFirst = () => {
      const c = cells[n];
      el.scrollLeft = c.offsetLeft + c.offsetWidth / 2 - el.clientWidth / 2;
      paint();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(paint);
      window.clearTimeout(settle);
      settle = window.setTimeout(recenter, 140);
    };
    toFirst();
    el.addEventListener('scroll', onScroll, { passive: true });
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; toFirst(); } });
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
      window.clearTimeout(settle);
      cancelAnimationFrame(frame);
    };
  }, [n, order]);

  const step = (dir: 1 | -1) => {
    const el = ref.current;
    const cell = el?.children[0] as HTMLElement | undefined;
    if (el && cell) el.scrollBy({ left: dir * cell.offsetWidth, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };

  return (
    <section className="lp-section" aria-label="Most viewed trackers">
      <div className="lp-section-head">
        <h2>Most viewed trackers</h2>
        <div className="lp-section-right lp-wheel-nav">
          <button onClick={() => step(-1)} aria-label="Previous tracker"><ChevronLeft size={18} /></button>
          <button onClick={() => step(1)} aria-label="Next tracker"><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="lp-wheel" ref={ref}>
        {[0, 1, 2].flatMap((copy) => trackers.map((c, i) => {
          const real = copy === 1;
          return (
            <div key={`${copy}-${c.slug}`} className="lp-wheel-cell" aria-hidden={!real}>
              <div className="lp-wheel-card">
                <Link to={`/${c.slug}`} tabIndex={real ? 0 : -1} draggable={false}>
                  {c.artistPhotoUrl && <Img src={c.artistPhotoUrl} w={600} eager={i < 5} alt="" draggable={false} style={{ objectPosition: c.photoObjectPosition ?? 'center 20%' }} />}
                  <span className="lp-wheel-text">
                    <strong>{c.artistLabel}</strong>
                    <small>{compactViews.format(items[i].views)} views</small>
                  </span>
                </Link>
                <button tabIndex={real ? 0 : -1} className={`lp-wheel-star${isFavorite(c.slug) ? ' on' : ''}`} onClick={() => onToggleFavorite(c.slug)} aria-pressed={isFavorite(c.slug)}
                  aria-label={isFavorite(c.slug) ? `Remove ${c.artistLabel} from favorites` : `Add ${c.artistLabel} to favorites`}><Star size={16} /></button>
              </div>
            </div>
          );
        }))}
      </div>
    </section>
  );
}
