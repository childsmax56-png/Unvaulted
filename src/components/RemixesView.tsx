import { motion } from 'motion/react';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ExternalLink, Calendar, Clock, ListMusic, Play, Pause } from 'lucide-react';
import { Chip, EraThumb, Milestones, PageHeader, hostOf, useLiveJson, type Milestone } from './sheetCollections';
import type { Era, Song } from '../types';
import { activeConfig } from '../artists/activeConfig';
import { isDirectlyPlayableAudio } from '../player/audioStore';
import { getCachedFileKind, isNonPlayableKind, isProbeableLink, probeFileKind } from '../fileKind';

// Mirrors functions/api/[artist]/_liveRemixes.ts.
export interface RemixSong {
  name: string;
  extra: string;
  notes: string;
  artist: string;
  length: string;
  date: string;
  fileDate: string;
  type: string;
  streaming: string;
  available: string;
  quality: string;
  links: string[];
}

export interface RemixGroup { title: string; description: string; songs: RemixSong[] }

export interface RemixEra {
  name: string;
  aka: string;
  color: string | null;
  stats: string;
  description: string;
  milestones: Milestone[];
  groups: RemixGroup[];
}

export interface RemixPart { title: string; eras: RemixEra[] }

export interface RemixesData {
  fields: string[];
  notes: { text: string; links: string[] }[];
  parts: RemixPart[];
}

const EMPTY: RemixesData = { fields: [], notes: [], parts: [] };

// The first link the site's own player can stream (pillows, pixeldrain,
// imgur.gg, Drive, Kraken, direct audio files); '' when there's none.
const playableUrl = (s: RemixSong): string =>
  s.links.find(l => isDirectlyPlayableAudio(l) && !/\.(zip|rar|7z)(\?|$)/i.test(l)) ?? '';

interface PlayApi {
  play: (song: RemixSong, eraName: string) => void;
  currentUrl: string;
  isPlaying: boolean;
}

const PlayCtx = createContext<PlayApi | null>(null);

const QUALITY_STYLES: [RegExp, string][] = [
  [/lossless|flac/i, 'text-sky-300 bg-sky-500/10 border-sky-500/25'],
  [/cd|cdq|320/i, 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25'],
  [/og file/i, 'text-blue-300 bg-blue-500/10 border-blue-500/25'],
  [/high|hq/i, 'text-amber-300 bg-amber-500/10 border-amber-500/25'],
  [/low|lq/i, 'text-red-400 bg-red-500/10 border-red-500/25'],
  [/not available|deleted|unavailable/i, 'text-white/45 bg-white/5 border-white/10'],
];

const AVAILABLE_STYLES: [RegExp, string][] = [
  [/og file/i, 'text-blue-300 bg-blue-500/10 border-blue-500/25'],
  [/^full/i, 'text-white/75 bg-white/[0.06] border-white/15'],
  [/partial|cut|snippet|tagged/i, 'text-orange-300 bg-orange-500/10 border-orange-500/25'],
  [/confirmed|rumou?red|not available|unavailable/i, 'text-white/45 bg-white/5 border-white/10'],
];

function Pill({ value, styles }: { value: string; styles: [RegExp, string][] }) {
  if (!value) return null;
  const cls = styles.find(([re]) => re.test(value))?.[1] ?? 'text-white/60 bg-white/5 border-white/10';
  return (
    <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border whitespace-nowrap ${cls}`}>
      {value}
    </span>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const countSongs = (parts: RemixPart[]) =>
  parts.reduce((n, p) => n + p.eras.reduce((m, e) => m + e.groups.reduce((k, g) => k + g.songs.length, 0), 0), 0);

const distinct = (data: RemixesData, key: 'quality' | 'available') => {
  const out: string[] = [];
  for (const p of data.parts) for (const e of p.eras) for (const g of e.groups) for (const s of g.songs) {
    if (s[key] && !out.includes(s[key])) out.push(s[key]);
  }
  return out;
};

export interface RemixesViewProps {
  searchQuery: string;
  eras: Era[];
  onPlaySong: (song: Song, era: Era, contextTracks?: Song[]) => void;
  onTogglePlay: () => void;
  currentSong: Song | null;
  isPlaying: boolean;
}

export function RemixesView({ searchQuery, eras, onPlaySong, onTogglePlay, currentSong, isPlaying }: RemixesViewProps) {
  const { data, loading, failed } = useLiveJson<RemixesData>('remixes', EMPTY);
  const [quality, setQuality] = useState('');
  const [available, setAvailable] = useState('');
  const query = searchQuery.trim().toLowerCase();

  const qualities = useMemo(() => distinct(data, 'quality'), [data]);
  const availabilities = useMemo(() => distinct(data, 'available'), [data]);

  const parts = useMemo(() => {
    const songMatches = (s: RemixSong) =>
      (!quality || s.quality === quality) &&
      (!available || s.available === available);
    const textMatches = (s: RemixSong) =>
      [s.name, s.extra, s.artist, s.notes, s.type, s.date].some(f => f.toLowerCase().includes(query));
    return data.parts
      .map(p => ({
        ...p,
        eras: p.eras
          .map(e => {
            const eraHit = !!query && [e.name, e.aka].some(f => f.toLowerCase().includes(query));
            return {
              ...e,
              groups: e.groups
                .map(g => {
                  const groupHit = eraHit || (!!query && g.title.toLowerCase().includes(query));
                  return { ...g, songs: g.songs.filter(s => songMatches(s) && (!query || groupHit || textMatches(s))) };
                })
                .filter(g => g.songs.length),
            };
          })
          .filter(e => e.groups.length),
      }))
      .filter(p => p.eras.length);
  }, [data, query, quality, available]);

  const eraFor = useCallback((name: string): Era => {
    const known = eras.find(e => e.name === name);
    const image = activeConfig.CUSTOM_IMAGES?.[name] || known?.image;
    return known ? { ...known, image } : ({ name, image, data: {} } as unknown as Era);
  }, [eras]);

  const toSong = useCallback((s: RemixSong, eraName: string): Song => {
    const era = eraFor(eraName);
    return {
      name: s.name,
      extra: s.extra || undefined,
      description: s.notes || undefined,
      track_length: s.length || undefined,
      leak_date: s.date || undefined,
      file_date: s.fileDate || undefined,
      available_length: s.available || undefined,
      quality: s.quality || undefined,
      url: playableUrl(s),
      image: era.image,
      realEra: era,
    };
  }, [eraFor]);

  // Everything streamable in the current (filtered) view, in page order, so
  // next / previous walk the list the listener is looking at.
  const queue = useMemo(
    () => parts.flatMap(p => p.eras.flatMap(e => e.groups.flatMap(g =>
      g.songs.filter(s => playableUrl(s)).map(s => toSong(s, e.name))))),
    [parts, toSong],
  );

  const currentUrl = currentSong?.url || currentSong?.urls?.[0] || '';
  const play = useCallback(async (s: RemixSong, eraName: string) => {
    const url = playableUrl(s);
    if (!url) return;
    if (url === currentUrl) { onTogglePlay(); return; }
    // pillows / imgur.gg links can hide a zip or image; open those on the host.
    let kind = getCachedFileKind(url);
    if (!kind && isProbeableLink(url)) kind = await probeFileKind(url);
    if (isNonPlayableKind(kind)) { window.open(url, '_blank', 'noopener'); return; }
    const song = toSong(s, eraName);
    const inQueue = queue.find(q => q.url === url && q.name === song.name);
    onPlaySong(inQueue ?? song, song.realEra as Era, queue.length ? queue : [song]);
  }, [currentUrl, onTogglePlay, onPlaySong, queue, toSong]);

  const playApi = useMemo<PlayApi>(() => ({ play, currentUrl, isPlaying }), [play, currentUrl, isPlaying]);

  const total = useMemo(() => countSongs(data.parts), [data]);
  const shown = useMemo(() => countSongs(parts), [parts]);
  const eraCount = useMemo(() => new Set(data.parts.flatMap(p => p.eras.map(e => e.name))).size, [data]);
  const filtering = !!(query || quality || available);

  return (
    <PlayCtx.Provider value={playApi}>
    <motion.div
      key="remixes"
      initial={{ opacity: 0, filter: 'blur(10px)' }}
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, filter: 'blur(10px)' }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="pb-12"
    >
      <PageHeader
        title="Remixes"
        badge="Remixes & Reworks"
        stats={[
          { value: total.toLocaleString(), label: 'Remixes' },
          { value: eraCount.toLocaleString(), label: 'Eras' },
        ]}
        blurb="Official remixes, unofficial reworks, freestyles over the beats and covers, grouped by the era of the original song."
      />

      {data.notes.length > 0 && (
        <div className="px-4 md:px-8 pt-4 flex flex-col gap-2">
          {data.notes.map((n, i) => (
            <a key={i} href={n.links[0]} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-2 text-sm text-white/70 hover:text-white p-3 rounded-lg border border-white/10 bg-white/[0.03] hover:border-white/25 transition-colors">
              <ListMusic className="w-4 h-4 shrink-0 text-[var(--theme-color)]" />
              <span className="flex-1">{n.text}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[var(--theme-color)]" />
            </a>
          ))}
        </div>
      )}

      {total > 0 && (
        <div className="px-4 md:px-8 pt-4 flex items-center gap-2 flex-wrap">
          {qualities.length > 1 && <Select value={quality} onChange={setQuality} all="Any quality" options={qualities} />}
          {availabilities.length > 1 && <Select value={available} onChange={setAvailable} all="Any availability" options={availabilities} />}
          {filtering && <span className="text-white/35 text-xs ml-auto">{shown.toLocaleString()} of {total.toLocaleString()}</span>}
        </div>
      )}

      {parts.length > 0 && (
        <div className="px-4 md:px-8 pt-3 flex gap-1.5 overflow-x-auto hide-scrollbar">
          {parts.flatMap((p, pi) => p.eras.map((e, ei) => (
            <button
              key={`${pi}-${ei}`}
              onClick={() => document.getElementById(`remixes-${pi}-${ei}-${slug(e.name)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="shrink-0 text-[11px] px-2.5 py-1 rounded-full border border-white/10 bg-white/[0.03] text-white/60 hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5"
            >
              {e.color && <span className="w-2 h-2 rounded-full shrink-0 ring-1 ring-white/20" style={{ background: e.color }} />}
              {p.title && ei === 0 && <span className="text-white/35">{p.title} ·</span>}
              {e.name}
            </button>
          )))}
        </div>
      )}

      <div className="px-4 md:px-8 mt-6 max-w-6xl mx-auto flex flex-col gap-12">
        {parts.map((part, pi) => (
          <div key={pi} className="flex flex-col gap-10">
            {part.title && (
              <div className="flex items-center gap-4">
                <h2 className="text-xs font-bold uppercase tracking-[0.25em] text-[var(--theme-color)] shrink-0">{part.title}</h2>
                <div className="h-px bg-white/10 flex-1" />
              </div>
            )}
            {part.eras.map((era, ei) => (
              <EraSection key={ei} era={era} id={`remixes-${pi}-${ei}-${slug(era.name)}`} fields={data.fields} />
            ))}
          </div>
        ))}
        {!loading && parts.length === 0 && (
          <div className="text-white/40 text-sm py-12 text-center">
            {failed ? "Couldn't load the Remixes tab right now." : total ? 'No remixes match your search.' : 'No remixes listed yet.'}
          </div>
        )}
        {loading && <div className="text-white/40 text-sm py-12 text-center">Loading remixes…</div>}
      </div>
    </motion.div>
    </PlayCtx.Provider>
  );
}

function EraSection({ era, id, fields }: { era: RemixEra; id: string; fields: string[] }) {
  const count = era.groups.reduce((n, g) => n + g.songs.length, 0);
  const [open, setOpen] = useState(false);
  return (
    <section id={id} className="scroll-mt-4">
      <div className="sticky top-0 z-20 -mx-4 md:-mx-8 px-4 md:px-8 py-3 bg-yzy-black/90 backdrop-blur-sm flex items-center gap-3 border-b border-white/5">
        {era.color && <span className="w-1 self-stretch rounded-full shrink-0" style={{ background: era.color }} />}
        <EraThumb era={era.name} size={28} />
        <div className="min-w-0">
          <h3 className="text-xl md:text-2xl font-bold text-white tracking-tight leading-tight">{era.name}</h3>
          {era.aka && <div className="text-white/40 text-xs truncate">{era.aka}</div>}
        </div>
        <span className="text-white/30 text-xs uppercase tracking-wider ml-auto shrink-0">
          {count} remix{count === 1 ? '' : 'es'}
        </span>
      </div>
      {era.stats && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {era.stats.split('\n').filter(Boolean).map(s => <Chip key={s}>{s}</Chip>)}
        </div>
      )}
      {era.description && (
        <button
          onClick={() => setOpen(v => !v)}
          className={`text-left text-white/50 text-sm leading-relaxed mt-3 max-w-3xl whitespace-pre-wrap cursor-pointer ${open ? '' : 'line-clamp-3'}`}
          title={open ? 'Show less' : 'Show more'}
        >
          {era.description}
        </button>
      )}
      <Milestones items={era.milestones} />

      {era.groups.map((group, gi) => (
        <div key={gi} className="mt-5">
          {group.title && (
            <div className="mb-2">
              <div className="text-xs font-bold uppercase tracking-widest text-white/40 whitespace-pre-wrap">{group.title}</div>
              {group.description && <p className="text-white/40 text-xs leading-relaxed mt-1 max-w-3xl">{group.description}</p>}
            </div>
          )}
          <div className="rounded-lg border border-white/10 bg-white/[0.02] divide-y divide-white/5 overflow-hidden">
            {group.songs.map((song, si) => <RemixRow key={si} song={song} eraName={era.name} fields={fields} />)}
          </div>
        </div>
      ))}
    </section>
  );
}

function RemixRow({ song, eraName, fields }: { song: RemixSong; eraName: string; fields: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const player = useContext(PlayCtx);
  const has = (f: string) => fields.includes(f);
  const url = playableUrl(song);
  const current = !!url && player?.currentUrl === url;
  const playing = current && player!.isPlaying;
  return (
    <div className={`px-4 py-3 transition-colors flex flex-col md:flex-row md:items-start gap-2 md:gap-4 ${current ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'}`}>
      <div className="min-w-0 flex-1 flex items-start gap-3">
        {url ? (
          <button
            onClick={() => player?.play(song, eraName)}
            className={`mt-0.5 w-7 h-7 rounded-full shrink-0 flex items-center justify-center border transition-colors cursor-pointer ${current
              ? 'bg-[var(--theme-color)] border-transparent text-black'
              : 'border-white/15 text-white/70 hover:text-white hover:border-white/40'}`}
            aria-label={playing ? `Pause ${song.name}` : `Play ${song.name}`}
            title={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>
        ) : <span className="w-7 shrink-0" />}
        <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className={`font-semibold text-sm leading-snug ${current ? 'text-[var(--theme-color)]' : 'text-white'}`}>{song.name}</span>
          {song.extra && <span className="text-white/40 text-xs">{song.extra}</span>}
        </div>
        {has('artist') && song.artist && <div className="text-[var(--theme-color)] text-xs mt-0.5">{song.artist}</div>}
        {song.notes && (
          <button
            onClick={() => setExpanded(v => !v)}
            className={`text-left text-white/50 text-xs leading-relaxed whitespace-pre-wrap mt-1.5 cursor-pointer ${expanded ? '' : 'line-clamp-2'}`}
            title={expanded ? 'Show less' : 'Show more'}
          >
            {song.notes}
          </button>
        )}
        </div>
      </div>
      <div className="flex flex-col md:items-end gap-1.5 shrink-0 md:max-w-[45%]">
        <div className="flex items-center gap-1.5 flex-wrap md:justify-end">
          {song.type && <Chip>{song.type}</Chip>}
          {song.length && <Chip><Clock className="w-3 h-3" /> {song.length}</Chip>}
          {song.date && <Chip><Calendar className="w-3 h-3" /> {song.date}</Chip>}
          {song.fileDate && <Chip>File {song.fileDate}</Chip>}
          {song.streaming && <Chip>Streaming: {song.streaming}</Chip>}
          <Pill value={song.available} styles={AVAILABLE_STYLES} />
          <Pill value={song.quality} styles={QUALITY_STYLES} />
        </div>
        {song.links.length > 0 && (
          <div className="flex gap-3 flex-wrap md:justify-end">
            {song.links.map(l => (
              <a key={l} href={l} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 text-[11px] font-semibold text-[var(--theme-color)] hover:underline">
                <ExternalLink className="w-3 h-3" /> {hostOf(l)}
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Select({ value, onChange, all, options }: { value: string; onChange: (v: string) => void; all: string; options: string[] }) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="text-xs px-2.5 py-1.5 rounded-md border border-white/10 bg-yzy-black text-white/80 hover:border-white/30 focus:outline-none focus:border-white/40 cursor-pointer max-w-[60vw]"
    >
      <option value="">{all}</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}
