// Turns a song in any view into a playlist entry that remembers where it came
// from, so it plays and shows the right cover outside its own tracker.
import { activeConfig } from './artists/activeConfig';
import { getArtistConfig } from './artists/registry';
import { eraArtwork } from './eraArtwork';
import type { Song, PlaylistSong } from './types';

export function buildPlaylistEntry(song: Song, opts: { eraName: string; url: string; tracker?: string }): PlaylistSong {
  const own = song as Song & { artist?: string; tracker?: string };
  const tracker = opts.tracker || own.tracker || activeConfig.slug;
  // Community trackers and yedits aren't in the registry.
  const cfg = getArtistConfig(tracker) ?? (tracker === activeConfig.slug ? activeConfig : undefined);
  const { realEra: _realEra, ...cleanSong } = song;
  return {
    songName: song.name,
    eraName: opts.eraName,
    url: opts.url,
    song: cleanSong,
    tracker,
    image: (cfg && eraArtwork(cfg.slug, opts.eraName)) || song.image || song.realEra?.image || cfg?.logoUrl,
    artist: own.artist || cfg?.getArtistName(opts.eraName),
  };
}
