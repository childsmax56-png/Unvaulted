// Client side of the global per-song play counter (functions/api/song-plays.ts).
// recordSongPlay is called by the player once a play counts as a listen;
// fetchTopSongs feeds a "most played songs" leaderboard.

export interface SongPlayPayload {
  artistSlug: string;
  eraName: string;
  track: string;
}

export interface TopSong {
  artistSlug: string;
  eraName: string;
  track: string;
  plays: number;
  lastPlayedAt: number;
}

// Best-effort: a failed count must never interfere with playback.
export function recordSongPlay(payload: SongPlayPayload): void {
  if (!payload.artistSlug || !payload.track) return;
  try {
    fetch('/api/song-plays', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* offline */
  }
}

// Most played songs, most first. Leave `artist` out for the all-trackers board.
// Returns [] on any failure.
export async function fetchTopSongs(opts: { artist?: string; era?: string; limit?: number } = {}): Promise<TopSong[]> {
  const qs = new URLSearchParams();
  if (opts.artist) qs.set('artist', opts.artist);
  if (opts.era) qs.set('era', opts.era);
  if (opts.limit) qs.set('limit', String(opts.limit));
  try {
    const res = await fetch(`/api/song-plays${qs.size ? `?${qs}` : ''}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { songs?: TopSong[] };
    return data.songs ?? [];
  } catch {
    return [];
  }
}
