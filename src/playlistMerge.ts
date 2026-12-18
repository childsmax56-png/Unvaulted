// Three-way merge for playlist sync. Pure, so it can be tested on its own.
import type { PlaylistSong, UserPlaylist } from './types';

export interface SyncBase {
  user: string;
  playlists: UserPlaylist[];
}

const songKey = (s: PlaylistSong) => `${s.url}\u0000${s.songName}`;
const contentKey = (p: UserPlaylist) => JSON.stringify([p.name, p.cover ?? null, p.songs.map(songKey)]);

// `base` is what this device and the account last agreed on (null if they never
// have). A playlist changed on one side takes that side; changed on both, the
// account's order is kept and songs added or removed here are applied to it.
export function mergePlaylists(base: SyncBase | null, local: UserPlaylist[], cloud: UserPlaylist[]): UserPlaylist[] {
  const baseById = new Map((base?.playlists ?? []).map(p => [p.id, p]));
  const used = new Set<UserPlaylist>();
  const findLocal = (c: UserPlaylist) =>
    local.find(l => l.id === c.id && !used.has(l))
    // Ids from before they were kept stable don't match, so fall back to names.
    ?? local.find(l => !used.has(l) && !cloud.some(x => x.id === l.id) && l.name.toLowerCase() === c.name.toLowerCase());

  const out: UserPlaylist[] = [];
  for (const c of cloud) {
    const l = findLocal(c);
    const b = baseById.get(c.id);
    if (!l) {
      // Deleted here, and nobody touched it since: let it go.
      if (b && contentKey(b) === contentKey(c)) continue;
      out.push(c);
      continue;
    }
    used.add(l);
    const localSongs = new Map(l.songs.map(s => [songKey(s), s]));
    // Keep the fuller copy of a song this device has (it carries the row data).
    const enrich = (songs: PlaylistSong[]) => songs.map(s => {
      const mine = localSongs.get(songKey(s));
      return mine?.song ? { ...s, song: mine.song } : s;
    });
    if (b && contentKey(b) === contentKey(l)) { out.push({ ...c, songs: enrich(c.songs) }); continue; }
    if (b && contentKey(b) === contentKey(c)) { out.push({ ...l, id: c.id }); continue; }

    const baseKeys = new Set((b?.songs ?? []).map(songKey));
    const cloudKeys = new Set(c.songs.map(songKey));
    out.push({
      ...c,
      name: b && b.name !== l.name ? l.name : c.name,
      cover: b && b.cover !== l.cover ? l.cover : c.cover ?? l.cover,
      songs: [
        ...enrich(c.songs.filter(s => localSongs.has(songKey(s)) || !baseKeys.has(songKey(s)))),
        ...l.songs.filter(s => !cloudKeys.has(songKey(s)) && !baseKeys.has(songKey(s))),
      ],
    });
  }
  for (const l of local) {
    if (used.has(l)) continue;
    const b = baseById.get(l.id);
    // Was in the account and isn't now: deleted on another device, unless it
    // was changed here since.
    if (b && contentKey(b) === contentKey(l)) continue;
    out.push(l);
  }
  return out;
}
