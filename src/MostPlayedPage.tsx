// Most played songs — a leaderboard of the global per-song play counts.
//
//   /most-played          — every tracker
//   /most-played/:slug    — one tracker
//
// Counts come from functions/api/song-plays.ts (recorded by the shared player
// in src/player/audioStore.ts). The counter only stores a cleaned song name, so
// to play a row we find the song in its tracker's catalog by that same name.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Home, Loader2, Play, Pause, Trophy } from 'lucide-react';
import { ARTIST_LIST, getArtistConfig } from './artists/registry';
import { Img, createSlug } from './utils';
import { eraArtwork } from './eraArtwork';
import { cleanTrackName, cleanAlbumName } from './lastfm';
import { fetchTopSongs, type TopSong } from './songPlays';
import { loadCatalog, type CatalogSong } from './trackerCatalog';
import * as audioStore from './player/audioStore';
import type { Song } from './types';

const ACCENT = '#F5C518';
const LIMIT = 100;
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const RANK_COLORS = ['#F5C518', '#C9CED6', '#D08A4E'];

const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// The counter's name for a catalog song: same cleaning as audioStore uses.
function countedName(s: CatalogSong): string {
  return key(cleanTrackName(s.name.replace(/ \[Fake\]$/i, ''), s.extra, true, false, false));
}

// Find a leaderboard row in its tracker's catalog. Prefers the same era, since
// one name can appear in several eras.
function findInCatalog(catalog: CatalogSong[], row: TopSong): CatalogSong | undefined {
  const name = key(row.track);
  const era = key(row.eraName);
  const matches = catalog.filter((s) => countedName(s) === name);
  return matches.find((s) => key(cleanAlbumName(s.era || '')) === era) ?? matches[0];
}

function toSong(c: CatalogSong): Song {
  const era = { name: c.era || '', image: c.image, data: {} };
  return { name: c.name, url: c.url, extra: c.extra, image: c.image, artist: c.artist, tracker: c.tracker, realEra: era } as unknown as Song;
}

const rowKey = (r: TopSong) => `${r.artistSlug}|${r.eraName}|${r.track}`;

export function MostPlayedPage() {
  const navigate = useNavigate();
  const { slug } = useParams<{ slug?: string }>();
  const cfg = slug ? getArtistConfig(slug) : undefined;
  const [rows, setRows] = useState<TopSong[] | null>(null);
  const [error, setError] = useState(false);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [missingKey, setMissingKey] = useState<string | null>(null);
  const audio = audioStore.useAudioState();

  useEffect(() => {
    document.title = `${cfg ? `${cfg.artistLabel} ` : ''}Most played · unvaulted`;
  }, [cfg]);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError(false);
    fetchTopSongs({ artist: slug, limit: LIMIT })
      .then((songs) => { if (!cancelled) setRows(songs); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [slug]);

  const trackers = useMemo(() => ARTIST_LIST.filter((a) => !a.hidden), []);

  // Which row is the song in the player right now (if we started it).
  const activeKey = playingKey && audio.currentSong ? playingKey : null;

  const play = async (row: TopSong) => {
    const k = rowKey(row);
    if (activeKey === k) { audioStore.togglePlay(); return; }
    setLoadingKey(k);
    setMissingKey(null);
    try {
      const catalog = await loadCatalog(row.artistSlug);
      // Queue every row from the same tracker that we can find, in board order.
      const queue: { row: TopSong; song: CatalogSong }[] = [];
      for (const r of rows ?? []) {
        if (r.artistSlug !== row.artistSlug) continue;
        const song = findInCatalog(catalog, r);
        if (song) queue.push({ row: r, song });
      }
      const start = queue.findIndex((q) => rowKey(q.row) === k);
      if (start < 0) { setMissingKey(k); return; }
      const songs = queue.map((q) => toSong(q.song));
      setPlayingKey(k);
      await audioStore.playSongList(songs, start, (songs[start] as any).realEra);
    } catch {
      setMissingKey(k);
    } finally {
      setLoadingKey(null);
    }
  };

  const openEra = (row: TopSong) => navigate(`/${row.artistSlug}/album/${createSlug(row.eraName)}`);

  return (
    <div className="min-h-screen bg-black text-white flex flex-col pb-32" style={{ ['--theme-color' as any]: cfg?.accentColor || ACCENT }}>
      <div className="sticky top-[env(safe-area-inset-top)] z-20 bg-black/90 backdrop-blur border-b border-white/10">
        <div className="flex items-center gap-3 px-4 md:px-8 py-4">
          <button onClick={() => navigate('/')} className="flex items-center gap-1.5 text-white/60 hover:text-white text-sm cursor-pointer transition-colors" title="Home">
            <Home className="w-4 h-4" /> <span className="hidden sm:inline">Home</span>
          </button>
          <button onClick={() => navigate('/most-played')} className="text-lg md:text-xl font-black tracking-tight ml-1 truncate cursor-pointer">
            MOST<span style={{ color: ACCENT }}>PLAYED</span>
          </button>
        </div>
        <div className="flex gap-1.5 px-4 md:px-8 pb-3 overflow-x-auto no-scrollbar">
          <Link to="/most-played"
            className={`shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${!slug ? 'bg-white text-black' : 'bg-white/5 border border-white/10 text-white/70 hover:bg-white/10 hover:text-white'}`}>
            All trackers
          </Link>
          {trackers.map((a) => (
            <Link key={a.slug} to={`/most-played/${a.slug}`} title={a.artistLabel}
              className={`shrink-0 flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${slug === a.slug ? 'bg-white text-black' : 'bg-white/5 border border-white/10 text-white/70 hover:bg-white/10 hover:text-white'}`}>
              <Img src={a.artistPhotoUrl || a.logoUrl} w={48} alt="" className="w-5 h-5 rounded-full object-cover" />
              {a.artistLabel}
            </Link>
          ))}
        </div>
      </div>

      <div className="w-full max-w-3xl mx-auto px-4 md:px-6 pt-6">
        <div className="mb-5">
          <h1 className="text-2xl font-black truncate">{cfg ? `${cfg.artistLabel}'s most played` : 'Most played songs'}</h1>
          <p className="text-xs text-white/45 mt-1">
            Plays from everyone listening on UNVAULTED. A play counts once a song is past halfway or 4 minutes in.
          </p>
        </div>

        {error && <div className="text-center text-white/40 text-sm py-24">Couldn’t load the leaderboard.</div>}
        {!error && rows === null && (
          <div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-white/30" /></div>
        )}
        {rows && rows.length === 0 && (
          <div className="text-center text-white/40 text-sm py-24 flex flex-col items-center gap-3">
            <Trophy className="w-8 h-8 text-white/20" />
            <div>No plays counted yet{cfg ? ` for ${cfg.artistLabel}` : ''}.</div>
            <div className="text-xs text-white/30 max-w-sm">Play a few songs and they’ll show up here.</div>
          </div>
        )}

        <ol className="flex flex-col">
          {(rows ?? []).map((r, i) => {
            const k = rowKey(r);
            const tcfg = getArtistConfig(r.artistSlug);
            const art = eraArtwork(r.artistSlug, r.eraName) || tcfg?.artistPhotoUrl || tcfg?.logoUrl || '';
            const isActive = activeKey === k;
            const isLoading = loadingKey === k;
            return (
              <li key={k}
                onClick={() => openEra(r)}
                className={`group flex items-center gap-3 px-2 sm:px-3 py-2 rounded-xl cursor-pointer transition-colors hover:bg-white/5 ${isActive ? 'bg-white/[0.06]' : ''}`}>
                <span className="w-7 text-right text-sm font-black tabular-nums shrink-0" style={{ color: RANK_COLORS[i] ?? 'rgba(255,255,255,0.35)' }}>
                  {i + 1}
                </span>
                <div className="relative w-11 h-11 shrink-0">
                  <Img src={art} w={96} alt="" className="w-11 h-11 rounded-lg object-cover bg-white/5" />
                  <button
                    onClick={(e) => { e.stopPropagation(); void play(r); }}
                    title={isActive && audio.isPlaying ? 'Pause' : 'Play'}
                    className={`absolute inset-0 flex items-center justify-center rounded-lg bg-black/55 transition-opacity cursor-pointer ${isActive || isLoading ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'}`}>
                    {isLoading ? <Loader2 className="w-4 h-4 animate-spin" />
                      : isActive && audio.isPlaying ? <Pause className="w-4 h-4 fill-white" />
                      : <Play className="w-4 h-4 fill-white" />}
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm truncate" style={isActive ? { color: ACCENT } : undefined}>{r.track}</div>
                  <div className="text-xs text-white/45 truncate">
                    {!slug && <>{tcfg?.artistLabel || r.artistSlug} · </>}{r.eraName || 'Unknown era'}
                    {missingKey === k && <span className="text-white/60"> · Can’t play this here, tap the row to open its era</span>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold tabular-nums" title={`${r.plays.toLocaleString()} plays`}>{compact.format(r.plays)}</div>
                  <div className="text-[10px] uppercase tracking-wider text-white/35">{r.plays === 1 ? 'play' : 'plays'}</div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
