// Pull-up "quick access" sheet that sits on top of the mini player. A small
// chevron tab rides the player's top edge; clicking it (or dragging it up)
// opens a sheet with the song's cover, title, play bar, an expandable details
// section, and a grid of shortcuts to the features people reach for most:
// other versions, credits, comments, playlists, lyrics, queue, sharing and
// more. Users pick which shortcuts show (and their order) from "Edit", saved
// in settings.quickAccessTiles.

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronUp, ChevronDown, ChevronLeft, Play, Pause, Layers, Users, MessageCircle,
  ListMusic, LayoutGrid, Settings, Check, Plus, Search, Mic2, ListOrdered, Share2, Download,
  Star, Disc3, Moon, ArrowUp, ArrowDown, Pencil,
 Radio } from 'lucide-react';
import { useSettings } from '../SettingsContext';
import {
  useSleepTimer, setSleepTimerMinutes, setSleepTimerEndOfTrack, cancelSleepTimer, formatRemaining,
} from '../player/sleepTimer';
import { Song, Era } from '../types';
import { SeekBar } from './SeekBar';
import { formatTextWithTags, Img } from '../utils';
import { ARTIST_LIST } from '../artists/registry';
import { activeConfig } from '../artists/activeConfig';
import { getUserVisitCounts } from '../visits';

function formatTime(seconds: number) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Reduce a tracker song name to its bare title so versions of the same song
// match across eras: "Ye - ⭐ Hurricane [V3] (feat. X)" → "hurricane".
export function baseSongTitle(name: string): string {
  let s = name.split('\n')[0];
  if (s.includes(' - ')) s = s.substring(s.indexOf(' - ') + 3);
  return s
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\([^)]*\)/g, '')
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

const CREDIT_PREFIX = /^\s*(feat(?:uring)?\b|ft\b|prod\b|add\b|perf\b|ref\b|with\b|w\/)/i;

// Top-level "(…)" groups in a string, keeping nested parens inside a group:
// "(prod. X)\n(Home (Windy), Hometown)" → ["prod. X", "Home (Windy), Hometown"].
function parenGroups(text: string): string[] {
  const groups: string[] = [];
  let depth = 0, start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') { if (depth++ === 0) start = i + 1; }
    else if (text[i] === ')' && depth > 0) { if (--depth === 0) groups.push(text.slice(start, i)); }
  }
  return groups;
}

// Every normalized title a song goes by: its own name plus the alternate names
// the tracker lists in parentheses under it (credit groups are skipped).
// Maps each normalized title to how it's written, for display.
export function songTitles(song: Pick<Song, 'name' | 'extra' | 'extra2'>): Map<string, string> {
  const titles = new Map<string, string>();
  const add = (t: string) => { const b = baseSongTitle(t); if (b && !titles.has(b)) titles.set(b, t.trim()); };
  add(song.name);
  for (const field of [song.extra, song.extra2]) {
    if (!field) continue;
    for (const g of parenGroups(field)) {
      if (CREDIT_PREFIX.test(g)) continue;
      // Split on commas outside nested parens.
      let depth = 0, cur = '';
      for (const ch of g) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { add(cur); cur = ''; } else cur += ch;
      }
      add(cur);
    }
  }
  return titles;
}

const CREDIT_RE = /[\[(]\s*(feat(?:uring)?\b\.?|ft\b\.?|prod\.?(?:\s+by)?|add\.?|perf\.?|ref\.?|with\b\.?|w\/)\s*([^\])\n]*)[\])]/gi;
const CREDIT_LABELS: Record<string, string> = {
  feat: 'Featuring', ft: 'Featuring', featuring: 'Featuring',
  prod: 'Produced by', add: 'Additional production', perf: 'Performed by',
  ref: 'Reference track by', with: 'With', 'w/': 'With',
};

function parseCredits(name: string, extra?: string): { label: string; names: string[] }[] {
  const text = extra ? `${name}\n${extra}` : name;
  const groups = new Map<string, string[]>();
  for (const m of text.matchAll(CREDIT_RE)) {
    const key = m[1].toLowerCase().replace(/\s+by$/, '').replace(/\.$/, '').trim();
    const label = CREDIT_LABELS[key] || m[1];
    const names = m[2].split(/,|&|\band\b/).map(n => n.replace(/[️]/g, '').trim()).filter(Boolean);
    const list = groups.get(label) || [];
    names.forEach(n => { if (!list.includes(n)) list.push(n); });
    groups.set(label, list);
  }
  return [...groups.entries()].map(([label, names]) => ({ label, names }));
}

type Panel = 'versions' | 'credits' | 'playlists' | 'trackers' | 'sleep' | 'customize' | null;

// Every shortcut the sheet can show, in default order.
export const QUICK_ACCESS_TILES = [
  { id: 'versions', label: 'Other versions' },
  { id: 'credits', label: 'Credits' },
  { id: 'comments', label: 'Comments' },
  { id: 'playlists', label: 'Add to playlist' },
  { id: 'together', label: 'Listen together' },
  { id: 'trackers', label: 'Other trackers' },
  { id: 'settings', label: 'Settings' },
  { id: 'lyrics', label: 'Lyrics' },
  { id: 'queue', label: 'Queue' },
  { id: 'share', label: 'Share song' },
  { id: 'download', label: 'Download' },
  { id: 'favorite', label: 'Favorite' },
  { id: 'era', label: 'Era page' },
  { id: 'sleep', label: 'Sleep timer' },
] as const;
type TileId = typeof QUICK_ACCESS_TILES[number]['id'];
const ALL_TILE_IDS = QUICK_ACCESS_TILES.map(t => t.id) as TileId[];
const TILE_LABEL = Object.fromEntries(QUICK_ACCESS_TILES.map(t => [t.id, t.label])) as Record<TileId, string>;
const SLEEP_MINUTES = [15, 30, 45, 60, 90];

export interface QuickAccessPlaylist { id: string; name: string; hasSong: boolean }

export function QuickAccessSheet({
  currentSong, era, artistName, artwork, isPlaying, togglePlay, currentTime, duration, onSeek,
  eras, onPlaySong, canComment, onOpenComments, playlists, onAddToPlaylist, onCreatePlaylist, onOpenSettings,
  lyricsDisabledReason, onOpenLyrics, onOpenQueue, onShare, onDownload, isFavorite, onToggleFavorite, onOpenEra,
  onOpenPerson, onListenTogether,
}: {
  currentSong: Song;
  era: Era | null;
  artistName: string;
  artwork?: string;
  isPlaying: boolean;
  togglePlay: () => void;
  currentTime: number;
  duration: number;
  onSeek?: (t: number) => void;
  eras?: Era[];
  onPlaySong?: (song: Song, era: Era) => void;
  canComment: boolean;
  onOpenComments: () => void;
  playlists: QuickAccessPlaylist[];
  onAddToPlaylist: (id: string) => void;
  onCreatePlaylist: (name: string) => void;
  onOpenSettings?: () => void;
  // Set when lyrics can't be shown for this song; used as the tile's tooltip.
  lyricsDisabledReason?: string;
  onOpenLyrics: () => void;
  onOpenQueue?: () => void;
  onShare?: () => void;
  onListenTogether?: () => void;
  // Each is left undefined when the action isn't available for this song.
  onDownload?: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onOpenEra?: () => void;
  // Opens the tracker's page for a credited person (every song they're on).
  onOpenPerson?: (name: string) => void;
}) {
  const { settings, updateSettings } = useSettings();
  const sleep = useSleepTimer();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [showMore, setShowMore] = useState(false);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [newPlaylist, setNewPlaylist] = useState('');
  const [trackerQuery, setTrackerQuery] = useState('');
  const dragControls = useDragControls();
  const navigate = useNavigate();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Each panel starts at the top, not wherever the previous one was scrolled.
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [panel]);

  // Escape steps back out of a panel, then closes the sheet.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (panel) setPanel(null);
      else { setOpen(false); setShowMore(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, panel]);

  const close = () => { setOpen(false); setPanel(null); setShowMore(false); };

  const titleDisplay = currentSong.name.includes(' - ')
    ? currentSong.name.substring(currentSong.name.indexOf(' - ') + 3)
    : currentSong.name;
  const eraName = (currentSong as any).realEra?.name || era?.name || '';
  const rawUrl = currentSong.url || currentSong.urls?.[0] || '';

  const versions = useMemo(() => {
    if (!open || !eras) return [];
    const mine = songTitles(currentSong);
    if (mine.size === 0) return [];
    const out: { song: Song; era: Era; via?: string }[] = [];
    const seen = new Set<string>();
    for (const e of eras) {
      for (const songs of Object.values(e.data || {})) {
        if (!Array.isArray(songs)) continue;
        for (const s of songs) {
          if (!s?.name) continue;
          const theirs = songTitles(s);
          const shared = [...theirs.keys()].find(t => mine.has(t));
          if (!shared) continue;
          const url = s.url || s.urls?.[0] || '';
          if (s.name === currentSong.name && url === rawUrl) continue;
          const key = `${e.name}|${s.name}|${url}`;
          if (seen.has(key)) continue;
          seen.add(key);
          // Say how they're linked when it isn't simply the same main title:
          // through the other song's alternate name, or this song's.
          const via = shared !== baseSongTitle(s.name)
            ? `Also known as “${theirs.get(shared)}”`
            : shared !== baseSongTitle(currentSong.name)
              ? 'Listed as an alternate name of this song'
              : undefined;
          out.push({ song: s, era: e, via });
        }
      }
    }
    return out;
  }, [open, eras, currentSong.name, rawUrl]);

  const credits = useMemo(() => parseCredits(currentSong.name, currentSong.extra), [currentSong.name, currentSong.extra]);

  const trackers = useMemo(() => {
    if (panel !== 'trackers') return [];
    const visits = getUserVisitCounts();
    const q = trackerQuery.trim().toLowerCase();
    return ARTIST_LIST
      .filter(c => c.slug !== activeConfig.slug)
      .filter(c => q ? (c.artistLabel.toLowerCase().includes(q) || c.slug.includes(q)) : !c.hidden)
      .sort((a, b) => (visits[b.slug] || 0) - (visits[a.slug] || 0) || a.artistLabel.localeCompare(b.artistLabel));
  }, [panel, trackerQuery]);

  const details: [string, string | undefined][] = [
    ['Era', eraName],
    ['Quality', currentSong.quality],
    ['Track length', currentSong.track_length],
    ['Available length', currentSong.available_length],
    ['Leak date', currentSong.leak_date],
    ['File date', currentSong.file_date],
    ['BPM', currentSong.bpm],
  ];
  const shownDetails = details.filter(([, v]) => v && v.trim());

  const sleepLabel = !sleep.timer ? undefined
    : sleep.timer.mode === 'track' ? 'End of song'
    : formatRemaining(sleep.timer.endsAt - sleep.now);

  type Tile = { label: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean; title?: string; badge?: string; active?: boolean };
  const tileDefs: Record<TileId, Tile> = {
    versions: { label: 'Other versions', icon: <Layers className="w-5 h-5" />, onClick: () => setPanel('versions'), disabled: !eras, badge: eras && versions.length ? String(versions.length) : undefined },
    credits: { label: 'Credits', icon: <Users className="w-5 h-5" />, onClick: () => setPanel('credits') },
    comments: { label: 'Comments', icon: <MessageCircle className="w-5 h-5" />, onClick: onOpenComments, disabled: !canComment, title: canComment ? undefined : 'No comment thread for this song' },
    playlists: { label: 'Add to playlist', icon: <ListMusic className="w-5 h-5" />, onClick: () => setPanel('playlists') },
    together: { label: 'Listen together', icon: <Radio className="w-5 h-5" />, onClick: () => { close(); onListenTogether?.(); }, disabled: !onListenTogether, title: onListenTogether ? undefined : 'Rooms play audio files and YouTube videos' },
    trackers: { label: 'Other trackers', icon: <LayoutGrid className="w-5 h-5" />, onClick: () => setPanel('trackers') },
    settings: { label: 'Settings', icon: <Settings className="w-5 h-5" />, onClick: () => { close(); onOpenSettings?.(); }, disabled: !onOpenSettings },
    lyrics: { label: 'Lyrics', icon: <Mic2 className="w-5 h-5" />, onClick: () => { close(); onOpenLyrics(); }, disabled: !!lyricsDisabledReason, title: lyricsDisabledReason },
    queue: { label: 'Queue', icon: <ListOrdered className="w-5 h-5" />, onClick: () => { close(); onOpenQueue?.(); }, disabled: !onOpenQueue },
    share: { label: 'Share song', icon: <Share2 className="w-5 h-5" />, onClick: () => onShare?.(), disabled: !onShare },
    download: { label: 'Download', icon: <Download className="w-5 h-5" />, onClick: () => onDownload?.(), disabled: !onDownload, title: onDownload ? undefined : 'No download for this song' },
    favorite: {
      label: isFavorite ? 'Favorited' : 'Favorite',
      icon: <Star className={`w-5 h-5 ${isFavorite ? 'fill-[var(--theme-color)] text-[var(--theme-color)]' : ''}`} />,
      onClick: () => onToggleFavorite?.(), disabled: !onToggleFavorite, active: isFavorite,
    },
    era: { label: 'Era page', icon: <Disc3 className="w-5 h-5" />, onClick: () => { close(); onOpenEra?.(); }, disabled: !onOpenEra },
    sleep: { label: 'Sleep timer', icon: <Moon className={`w-5 h-5 ${sleep.timer ? 'fill-[var(--theme-color)] text-[var(--theme-color)]' : ''}`} />, onClick: () => setPanel('sleep'), badge: sleepLabel, active: !!sleep.timer },
  };

  const savedIds = (settings.quickAccessTiles || []).filter((id): id is TileId => ALL_TILE_IDS.includes(id as TileId));
  const visibleIds: TileId[] = settings.quickAccessTiles ? savedIds : ALL_TILE_IDS;
  // Customize list: visible tiles first in their order, then the hidden ones.
  const customizeIds: TileId[] = [...visibleIds, ...ALL_TILE_IDS.filter(id => !visibleIds.includes(id))];
  const saveTiles = (ids: TileId[]) => updateSettings({ quickAccessTiles: ids });
  const toggleTile = (id: TileId) => saveTiles(visibleIds.includes(id) ? visibleIds.filter(x => x !== id) : [...visibleIds, id]);
  const moveTile = (id: TileId, dir: -1 | 1) => {
    const i = visibleIds.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= visibleIds.length) return;
    const next = [...visibleIds];
    [next[i], next[j]] = [next[j], next[i]];
    saveTiles(next);
  };

  const panelTitle: Record<Exclude<Panel, null>, string> = {
    versions: 'Other versions', credits: 'Credits', playlists: 'Add to playlist', trackers: 'Other trackers',
    sleep: 'Sleep timer', customize: 'Choose shortcuts',
  };

  const rowBtn = 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-white/80 hover:bg-white/5 hover:text-white transition-colors cursor-pointer';

  const renderPanel = () => {
    switch (panel) {
      case 'versions':
        return versions.length === 0 ? (
          <p className="text-sm text-white/40 px-3 py-6 text-center">No other versions of this song on this tracker.</p>
        ) : versions.map(({ song, era: e, via }, i) => (
          <button key={i} className={rowBtn} onClick={() => { onPlaySong?.(song, e); close(); }}>
            <Play className="w-4 h-4 shrink-0 text-white/40" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{formatTextWithTags(song.name.includes(' - ') ? song.name.substring(song.name.indexOf(' - ') + 3) : song.name)}</div>
              <div className="truncate text-xs text-white/40">{e.name}{song.quality ? ` • ${song.quality}` : ''}{song.track_length ? ` • ${song.track_length}` : ''}</div>
              {via && <div className="truncate text-[11px] text-[var(--theme-color)]/70">{via}</div>}
            </div>
          </button>
        ));
      case 'credits': {
        const person = (name: string) => onOpenPerson ? (
          <button
            key={name}
            onClick={() => { close(); onOpenPerson(name); }}
            className="inline-flex items-center px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-sm text-white hover:border-[var(--theme-color)]/50 hover:text-[var(--theme-color)] transition-colors cursor-pointer"
            title={`See every song ${name} is credited on`}
          >
            {name}
          </button>
        ) : (
          <span key={name} className="text-sm text-white">{name}</span>
        );
        return (
          <div className="px-3 py-2 space-y-4">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-white/40 mb-1.5">Artist</div>
              <div className="flex flex-wrap gap-1.5">{person(artistName)}</div>
            </div>
            {credits.map(c => (
              <div key={c.label}>
                <div className="text-[10px] uppercase tracking-widest text-white/40 mb-1.5">{c.label}</div>
                <div className="flex flex-wrap gap-1.5">{c.names.filter(n => n !== '???').map(person)}</div>
              </div>
            ))}
            {credits.length === 0 && (
              <p className="text-sm text-white/40">The tracker doesn't list any features or producers for this song.</p>
            )}
            {onOpenPerson && <p className="text-xs text-white/30">Tap a name to see every song they're credited on.</p>}
          </div>
        );
      }
      case 'playlists':
        return (
          <>
            {playlists.length === 0 && <p className="text-sm text-white/40 px-3 py-2">No playlists yet.</p>}
            {playlists.map(p => (
              <button key={p.id} className={rowBtn} onClick={() => onAddToPlaylist(p.id)}>
                <Check className={`w-4 h-4 shrink-0 ${p.hasSong ? 'text-[var(--theme-color)]' : 'opacity-0'}`} />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
            <form
              className="flex gap-2 px-3 pt-3"
              onSubmit={e => { e.preventDefault(); if (newPlaylist.trim()) { onCreatePlaylist(newPlaylist.trim()); setNewPlaylist(''); } }}
            >
              <input
                value={newPlaylist}
                onChange={e => setNewPlaylist(e.target.value)}
                placeholder="New playlist name..."
                className="flex-1 min-w-0 bg-white/10 border border-white/15 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/40"
              />
              <button type="submit" disabled={!newPlaylist.trim()} className="px-3 rounded-lg bg-[var(--theme-color)]/20 text-[var(--theme-color)] disabled:opacity-40 cursor-pointer">
                <Plus className="w-4 h-4" />
              </button>
            </form>
          </>
        );
      case 'trackers':
        return (
          <>
            <div className="relative px-3 pb-2">
              <Search className="absolute left-6 top-1/2 -translate-y-[calc(50%+4px)] w-4 h-4 text-white/30" />
              <input
                value={trackerQuery}
                onChange={e => setTrackerQuery(e.target.value)}
                placeholder="Search artists..."
                className="w-full bg-white/10 border border-white/15 rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/40"
              />
            </div>
            <div className="grid grid-cols-3 gap-2 px-3">
              {trackers.map(c => (
                <button
                  key={c.slug}
                  onClick={() => { close(); navigate(`/${c.slug}`); }}
                  className="relative aspect-square rounded-xl overflow-hidden bg-white/5 border border-white/10 hover:border-white/30 transition-colors cursor-pointer"
                  title={c.artistLabel}
                >
                  {c.artistPhotoUrl && <Img w={200} src={c.artistPhotoUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                  <span className="absolute bottom-1.5 left-2 right-2 text-[11px] font-bold text-white leading-tight text-left line-clamp-2">{c.artistLabel}</span>
                </button>
              ))}
            </div>
          </>
        );
      case 'sleep':
        return (
          <>
            {sleep.timer && (
              <div className="mx-3 mb-2 px-3 py-2.5 rounded-xl bg-[var(--theme-color)]/10 border border-[var(--theme-color)]/30 flex items-center gap-3">
                <Moon className="w-4 h-4 text-[var(--theme-color)] fill-[var(--theme-color)] shrink-0" />
                <span className="flex-1 text-sm text-white">
                  {sleep.timer.mode === 'track' ? 'Pausing when this song ends' : <>Pausing in <span className="font-mono">{sleepLabel}</span></>}
                </span>
                <button onClick={cancelSleepTimer} className="text-xs font-semibold text-white/60 hover:text-white cursor-pointer">Turn off</button>
              </div>
            )}
            {SLEEP_MINUTES.map(m => (
              <button key={m} className={rowBtn} onClick={() => { setSleepTimerMinutes(m); setPanel(null); }}>
                <span className="flex-1">{m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : `${m / 60} hours`}</span>
              </button>
            ))}
            <button className={rowBtn} onClick={() => { setSleepTimerEndOfTrack(currentSong.name); setPanel(null); }}>
              <span className="flex-1">End of this song</span>
            </button>
          </>
        );
      case 'customize':
        return (
          <>
            <p className="px-3 pb-2 text-xs text-white/40">Tick the shortcuts you want in this menu. Use the arrows to reorder them.</p>
            {customizeIds.map(id => {
              const on = visibleIds.includes(id);
              const idx = visibleIds.indexOf(id);
              return (
                <div key={id} className="flex items-center gap-1 px-3 py-1 rounded-xl hover:bg-white/5">
                  <button
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggleTile(id)}
                    className="flex-1 flex items-center gap-3 py-1.5 text-left text-sm cursor-pointer"
                  >
                    <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${on ? 'bg-[var(--theme-color)] border-[var(--theme-color)]' : 'border-white/25'}`}>
                      {on && <Check className="w-3.5 h-3.5 text-black" strokeWidth={3} />}
                    </span>
                    <span className={`text-white/60 [&>svg]:w-4 [&>svg]:h-4 ${on ? 'text-white/80' : ''}`}>{tileDefs[id].icon}</span>
                    <span className={on ? 'text-white' : 'text-white/40'}>{TILE_LABEL[id]}</span>
                  </button>
                  {on && (
                    <>
                      <button aria-label={`Move ${TILE_LABEL[id]} up`} disabled={idx === 0} onClick={() => moveTile(id, -1)} className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-20 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default">
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button aria-label={`Move ${TILE_LABEL[id]} down`} disabled={idx === visibleIds.length - 1} onClick={() => moveTile(id, 1)} className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-20 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default">
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            <div className="flex justify-between px-3 pt-3">
              <button onClick={() => updateSettings({ quickAccessTiles: null })} className="text-xs font-semibold text-white/50 hover:text-white cursor-pointer">Reset to default</button>
              <button onClick={() => setPanel(null)} className="text-xs font-semibold text-[var(--theme-color)] cursor-pointer">Done</button>
            </div>
          </>
        );
      default:
        return null;
    }
  };

  return (
    <>
      {/* The pull tab: sits on the mini player's top edge. Click or drag up to open. */}
      <motion.button
        type="button"
        aria-label="Open quick access menu"
        title="Quick access"
        onClick={() => setOpen(true)}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.4, bottom: 0 }}
        onDragEnd={(_, info) => { if (info.offset.y < -20 || info.velocity.y < -300) setOpen(true); }}
        className="absolute left-1/2 -translate-x-1/2 -top-5 h-6 w-14 rounded-t-xl bg-[#1a1a1a]/90 backdrop-blur-2xl border border-b-0 border-white/15 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer touch-none z-10"
      >
        <ChevronUp className="w-4 h-4" />
      </motion.button>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                key="qa-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[90] bg-black/50 backdrop-blur-sm"
                onClick={close}
              />
              <motion.div
                key="qa-sheet"
                role="dialog"
                aria-label="Quick access"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 32, stiffness: 320 }}
                drag="y"
                dragListener={false}
                dragControls={dragControls}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.6 }}
                onDragEnd={(_, info) => { if (info.offset.y > 100 || info.velocity.y > 500) close(); }}
                className="fixed bottom-0 left-0 right-0 md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[440px] z-[91] max-h-[88dvh] flex flex-col bg-[#121212]/95 backdrop-blur-3xl border border-b-0 border-white/10 rounded-t-3xl shadow-2xl pb-safe"
              >
                {/* Grab handle + close chevron */}
                <div
                  className="relative pt-2.5 pb-1 flex flex-col items-center cursor-grab active:cursor-grabbing touch-none shrink-0"
                  onPointerDown={e => dragControls.start(e)}
                >
                  <div className="w-10 h-1 rounded-full bg-white/20" />
                  <button onClick={close} aria-label="Close quick access" className="mt-1 text-white/40 hover:text-white transition-colors cursor-pointer">
                    <ChevronDown className="w-5 h-5" />
                  </button>
                </div>

                <div ref={scrollRef} className="overflow-y-auto overscroll-contain px-5 pb-5">
                  <AnimatePresence mode="wait" initial={false}>
                    {panel === null ? (
                      <motion.div key="home" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.18 }}>
                        {/* Cover */}
                        <div className="mx-auto w-40 h-40 md:w-44 md:h-44 rounded-xl overflow-hidden bg-white/10 shadow-xl">
                          {artwork ? (
                            <Img w={400} eager src={artwork} alt="Cover" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center p-3 text-center text-xs font-bold uppercase tracking-wide text-white/80">{eraName}</div>
                          )}
                        </div>

                        {/* Title */}
                        <div className="mt-4 text-center">
                          <div className="text-xl font-extrabold text-white leading-tight break-words">{formatTextWithTags(titleDisplay)}</div>
                          <div className="text-xs text-white/50 mt-1 truncate">{artistName}{currentSong.extra ? <> • {formatTextWithTags(currentSong.extra)}</> : null}</div>
                        </div>

                        {/* Play bar */}
                        <div className="mt-4 flex items-center gap-3">
                          <button
                            onClick={togglePlay}
                            aria-label={isPlaying ? 'Pause' : 'Play'}
                            className="w-10 h-10 shrink-0 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
                          >
                            {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                          </button>
                          <span className="w-9 text-right text-[10px] font-mono text-white/50">{formatTime(scrubTime ?? currentTime)}</span>
                          <SeekBar currentTime={currentTime} duration={duration} onSeek={onSeek} onScrub={setScrubTime} />
                          <span className="w-9 text-[10px] font-mono text-white/50">{duration ? formatTime(duration) : (currentSong.track_length || '0:00')}</span>
                        </div>

                        {/* Show more */}
                        <button
                          onClick={() => setShowMore(v => !v)}
                          className="mt-3 mx-auto flex items-center gap-1 text-xs font-semibold text-white/60 hover:text-white transition-colors cursor-pointer"
                        >
                          {showMore ? 'Show less' : 'Show more'}
                          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMore ? 'rotate-180' : ''}`} />
                        </button>
                        <AnimatePresence initial={false}>
                          {showMore && (
                            <motion.div
                              key="more"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="mt-3 rounded-xl bg-white/5 border border-white/10 p-3 space-y-3">
                                {shownDetails.length > 0 && (
                                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                                    {shownDetails.map(([k, v]) => (
                                      <div key={k} className="min-w-0">
                                        <dt className="text-[10px] uppercase tracking-widest text-white/40">{k}</dt>
                                        <dd className="text-sm text-white/90 break-words">{formatTextWithTags(v!)}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                )}
                                {currentSong.description?.trim() && (
                                  <div>
                                    <div className="text-[10px] uppercase tracking-widest text-white/40 mb-1">Notes</div>
                                    <p className="text-sm text-white/80 whitespace-pre-line leading-relaxed">{currentSong.description}</p>
                                  </div>
                                )}
                                {shownDetails.length === 0 && !currentSong.description?.trim() && (
                                  <p className="text-sm text-white/40">No extra info for this song.</p>
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* Shortcut grid */}
                        <div className="mt-5 mb-2 flex items-center justify-between">
                          <span className="text-[10px] uppercase tracking-widest text-white/40">Shortcuts</span>
                          <button onClick={() => setPanel('customize')} className="flex items-center gap-1 text-xs font-semibold text-white/50 hover:text-white transition-colors cursor-pointer">
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                        </div>
                        {visibleIds.length === 0 ? (
                          <button onClick={() => setPanel('customize')} className="w-full py-6 rounded-2xl border border-dashed border-white/15 text-sm text-white/50 hover:text-white hover:border-white/30 transition-colors cursor-pointer">
                            No shortcuts shown. Tap to choose some.
                          </button>
                        ) : (
                          <div className="grid grid-cols-3 gap-2">
                            {visibleIds.map(id => {
                              const t = tileDefs[id];
                              return (
                                <button
                                  key={id}
                                  onClick={t.onClick}
                                  disabled={t.disabled}
                                  title={t.title}
                                  className={`relative h-[76px] px-1 rounded-2xl border flex flex-col items-center justify-center gap-1.5 text-white/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${t.active ? 'bg-[var(--theme-color)]/10 border-[var(--theme-color)]/30' : 'bg-white/5 border-white/10'}`}
                                >
                                  {t.icon}
                                  <span className="text-[11px] font-medium leading-tight text-center">{t.label}</span>
                                  {t.badge && (
                                    <span className="absolute top-1.5 right-1.5 min-w-5 h-5 px-1.5 rounded-full bg-[var(--theme-color)]/20 text-[var(--theme-color)] text-[10px] font-bold font-mono flex items-center justify-center">{t.badge === 'End of song' ? '♪' : t.badge}</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </motion.div>
                    ) : (
                      <motion.div key={panel} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} transition={{ duration: 0.18 }}>
                        <div className="flex items-center gap-2 mb-3">
                          <button onClick={() => setPanel(null)} aria-label="Back" className="p-1.5 -ml-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer">
                            <ChevronLeft className="w-5 h-5" />
                          </button>
                          <div className="font-bold text-white">{panelTitle[panel]}</div>
                        </div>
                        <div className="-mx-3 space-y-0.5">{renderPanel()}</div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
