import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useLiveJson } from './sheetCollections';
import { EraGrid } from './EraGrid';
import { EraDetail } from './EraDetail';
import type { Era, Song, SearchFilters } from '../types';
import { activeConfig } from '../artists/activeConfig';
import { matchesFilters } from '../utils';

// Mirrors functions/api/[artist]/_liveSamples.ts.
export interface SampleSource {
  source: string;
  type: string;
  songAt: string;
  sampleAt: string;
  link: string;
}

export interface SampledSong {
  name: string;
  extra: string;
  section: string;
  bpm: string;
  key: string;
  notes: string;
  samples: SampleSource[];
  links: string[];
}

export interface SampleEra { name: string; description: string; songs: SampledSong[] }

export interface SamplesData { notes: string[]; eras: SampleEra[] }

const EMPTY: SamplesData = { notes: [], eras: [] };

// "Rufus & Chaka Khan - Ain't Nobody (Main Sample · song 0:00 / sample 0:07)"
function sampleLine(s: SampleSource): string {
  const at = [s.songAt && `song ${s.songAt}`, s.sampleAt && `sample ${s.sampleAt}`].filter(Boolean).join(' / ');
  const detail = [s.type, at].filter(Boolean).join(' · ');
  return detail ? `${s.source} (${detail})` : s.source;
}

function describe(s: SampledSong): string | undefined {
  const parts: string[] = [];
  if (s.samples.length) parts.push(`Samples: ${s.samples.map(sampleLine).join(' • ')}`);
  const bpmKey = [s.bpm && `BPM ${s.bpm}`, s.key && `Key ${s.key}`].filter(Boolean).join(' · ');
  if (bpmKey) parts.push(bpmKey);
  if (s.notes) parts.push(s.notes);
  return parts.join('\n') || undefined;
}

interface SamplesViewProps {
  searchQuery: string;
  filters: SearchFilters;
  eras: Era[];
  onPlaySong: (song: Song, era: Era, contextTracks?: Song[]) => void;
  currentSong: Song | null;
  isPlaying: boolean;
  favoriteKeys?: { songName: string; eraName: string; url: string }[];
  toggleFavorite?: (song: Song, eraName: string) => void;
}

// The Samples tab, shown with the same album grid and era page as Unreleased /
// Stems: each sheet era becomes an Era, each sampled song a track whose note
// lists what it samples, and the sheet's section labels (Unreleased / Released,
// EP Tracks, …) become suberas. A track's link opens the source sample.
export function SamplesView({ searchQuery, filters, eras, onPlaySong, currentSong, isPlaying, favoriteKeys, toggleFavorite }: SamplesViewProps) {
  const { data, loading, failed } = useLiveJson<SamplesData>('samples', EMPTY);
  const [selected, setSelected] = useState<string | null>(null);

  const sampleEras = useMemo<Era[]>(() => {
    const key = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
    const order = new Map(eras.map((e, i) => [key(e.name), i]));
    const byName = new Map<string, Era & { rank: number }>();
    let lastRank = -1;
    let seq = 0;
    for (const se of data.eras) {
      const k = key(se.name);
      const known = eras.find(e => key(e.name) === k);
      const image = activeConfig.CUSTOM_IMAGES?.[se.name] || known?.image;
      let era = byName.get(k);
      if (!era) {
        // Eras missing from Unreleased sit right after the era before them in the sheet.
        const rank = order.has(k) ? order.get(k)! : lastRank + 0.001 * ++seq;
        era = {
          name: known?.name ?? se.name,
          description: se.description || undefined,
          image,
          backgroundColor: known?.backgroundColor,
          textColor: known?.textColor,
          data: {},
          rank,
        };
        byName.set(k, era);
      }
      if (order.has(k)) { lastRank = order.get(k)!; seq = 0; }
      const songs: Song[] = se.songs.map(s => ({
        name: s.name,
        extra: s.extra || undefined,
        description: describe(s),
        bpm: s.bpm || undefined,
        url: s.links[0] ?? s.samples.find(x => x.link)?.link ?? '',
        urls: s.links.length > 1 ? s.links : undefined,
        image,
        subera: s.section || undefined,
      }));
      era.data.Samples = [...(era.data.Samples ?? []), ...songs];
    }
    return [...byName.values()].sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...era }) => era);
  }, [data, eras]);

  const filteredEras = useMemo(() => {
    const active = !!searchQuery || filters.tags.length > 0 || filters.qualities.length > 0 || filters.playableOnly;
    if (!active) return sampleEras;
    const q = searchQuery.toLowerCase();
    return sampleEras.filter(era =>
      (q && era.name.toLowerCase().includes(q)) ||
      Object.values(era.data).flat().some(s =>
        matchesFilters(s, searchQuery, filters) || (!!q && !!s.description?.toLowerCase().includes(q))),
    );
  }, [sampleEras, searchQuery, filters]);

  const selectedEra = selected ? sampleEras.find(e => e.name === selected) ?? null : null;

  if (selectedEra) {
    return (
      <EraDetail
        key={`samples-${selectedEra.name}`}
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

  if (loading || failed || sampleEras.length === 0) {
    return (
      <motion.div
        key="samples-status"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="p-8 text-center text-white/40 text-sm"
      >
        {loading ? 'Loading samples…' : failed ? "Couldn't load the samples sheet." : 'No samples yet.'}
      </motion.div>
    );
  }

  return <EraGrid key="samples-grid" eras={filteredEras} onSelectEra={e => setSelected(e.name)} />;
}
