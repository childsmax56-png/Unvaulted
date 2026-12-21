// Room songs for whatever a tracker view is showing, labelled with the tracker
// that's open.
import { activeConfig } from '../artists/activeConfig';
import type { Song } from '../types';
import { CUSTOM_IMAGES } from '../utils';
import { toRoomSongs } from './listenTogether';

export function roomSongsFrom(songs: Song[], eraName = '', image?: string) {
  return toRoomSongs(songs, {
    era: eraName,
    tracker: activeConfig.slug,
    artist: activeConfig.getArtistName?.(eraName) || activeConfig.artistLabel,
    image: CUSTOM_IMAGES[eraName] || image,
  });
}

// For entries that are just a name and some links (videos, released tracks).
export const roomSongsFromLinks = (name: string, urls: string[], eraName = '') =>
  roomSongsFrom([{ name, url: urls[0] ?? '', urls } as Song], eraName);
