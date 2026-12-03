import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useLiveJson, type Milestone } from './sheetCollections';
import { EraGrid } from './EraGrid';
import { EraDetail } from './EraDetail';
import type { Era, Song, SearchFilters } from '../types';
import { activeConfig } from '../artists/activeConfig';
import { isDirectlyPlayableAudio } from '../player/audioStore';
import { matchesFilters } from '../utils';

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

// Prefer a link the site's player can stream; otherwise the first link, which
// the era page opens on its host like any other unplayable entry.
const bestUrl = (s: RemixSong): string =>
  s.links.find(l => isDirectlyPlayableAudio(l) && !/\.(zip|rar|7z)(\?|$)/i.test(l)) ?? s.links[0] ?? '';

interface RemixesViewProps {
  searchQuery: string;
  filters: SearchFilters;
  eras: Era[];
  onPlaySong: (song: Song, era: Era, contextTracks?: Song[]) => void;
  currentSong: Song | null;
  isPlaying: boolean;
  favoriteKeys?: { songName: string; eraName: string; url: string }[];
  toggleFavorite?: (song: Song, eraName: string) => void;
}

// The Remixes tab, shown with the same album grid and era page as Unreleased:
// each remix era becomes an Era whose sections are the sheet's groups.
export function RemixesView({ searchQuery, filters, eras, onPlaySong, currentSong, isPlaying, favoriteKeys, toggleFavorite }: RemixesViewProps) {
  const { data, loading, failed } = useLiveJson<RemixesData>('remixes', EMPTY);
  const [selected, setSelected] = useState<string | null>(null);

  // Eras follow the Unreleased tab's order. The sheet's dividers (Official /
  // Unofficial, Funny Remixes, Full / Snippets, …) become suberas inside each
  // era, drawn with the same banner the Unreleased era pages use.
  const remixEras = useMemo<Era[]>(() => {
    const key = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
    const order = new Map(eras.map((e, i) => [key(e.name), i]));
    const byName = new Map<string, Era & { rank: number }>();
    let lastRank = -1;
    let seq = 0;
    for (const part of data.parts) {
      for (const re of part.eras) {
        const known = eras.find(e => key(e.name) === key(re.name));
        const image = activeConfig.CUSTOM_IMAGES?.[re.name] || known?.image;
        const k = key(re.name);
        let era = byName.get(k);
        if (!era) {
          // Eras missing from Unreleased sit right after the era before them in the sheet.
          const rank = order.has(k) ? order.get(k)! : lastRank + 0.001 * ++seq;
          era = {
            name: known?.name ?? re.name,
            extra: re.aka || undefined,
            description: [re.description, re.stats].filter(Boolean).join('\n\n') || undefined,
            image,
            backgroundColor: known?.backgroundColor,
            textColor: known?.textColor,
            data: {},
            rank,
          };
          byName.set(k, era);
        }
        if (order.has(k)) { lastRank = order.get(k)!; seq = 0; }
        const target = era;
        for (const g of re.groups) {
          const section = 'Remixes';
          const subera = [part.title, g.title].filter(Boolean).join(' · ') || undefined;
          const songs: Song[] = g.songs.map(s => {
            const credit = s.artist && !s.extra.toLowerCase().includes(s.artist.toLowerCase()) ? `(remix by ${s.artist})` : '';
            return {
              name: s.name,
              extra: [s.extra, credit].filter(Boolean).join(' ') || undefined,
              description: s.notes || undefined,
              track_length: s.length || undefined,
              leak_date: s.date || undefined,
              file_date: s.fileDate || undefined,
              available_length: s.available || undefined,
              quality: s.quality || undefined,
              url: bestUrl(s),
              urls: s.links.length > 1 ? s.links : undefined,
              image,
              subera,
              subera_note: subera ? g.description || undefined : undefined,
            };
          });
          target.data[section] = [...(target.data[section] ?? []), ...songs];
        }
      }
    }
    // Within an era, keep each divider's songs together (an era can appear
    // under both Official and Unofficial), in the order the dividers first show up.
    for (const era of byName.values()) {
      for (const [section, songs] of Object.entries(era.data)) {
        const firstSeen = new Map<string, number>();
        songs.forEach((s, i) => { if (!firstSeen.has(s.subera ?? '')) firstSeen.set(s.subera ?? '', i); });
        era.data[section] = songs
          .map((s, i) => [s, i] as const)
          .sort((a, b) => firstSeen.get(a[0].subera ?? '')! - firstSeen.get(b[0].subera ?? '')! || a[1] - b[1])
          .map(([s]) => s);
      }
    }
    return [...byName.values()].sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...era }) => era);
  }, [data, eras]);

  const filteredEras = useMemo(() => {
    const active = !!searchQuery || filters.tags.length > 0 || filters.qualities.length > 0 || filters.playableOnly;
    if (!active) return remixEras;
    const q = searchQuery.toLowerCase();
    return remixEras.filter(era =>
      (q && era.name.toLowerCase().includes(q)) ||
      Object.values(era.data).flat().some(s => matchesFilters(s, searchQuery, filters)),
    );
  }, [remixEras, searchQuery, filters]);

  const selectedEra = selected ? remixEras.find(e => e.name === selected) ?? null : null;

  if (selectedEra) {
    return (
      <EraDetail
        key={`remixes-${selectedEra.name}`}
        era={selectedEra}
        onBack={() => setSelected(null)}
        onPlaySong={onPlaySong}
        searchQuery={searchQuery}
        filters={filters}
        currentSong={currentSong}
        isPlaying={isPlaying}
        favoriteKeys={favoriteKeys}
        toggleFavorite={toggleFavorite}
      />
    );
  }

  if (loading || failed || remixEras.length === 0) {
    return (
      <motion.div
        key="remixes-status"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="p-8 text-center text-white/40 text-sm"
      >
        {loading ? 'Loading remixes…' : failed ? "Couldn't load the remixes sheet." : 'No remixes yet.'}
      </motion.div>
    );
  }

  return <EraGrid key="remixes-grid" eras={filteredEras} onSelectEra={e => setSelected(e.name)} />;
}
