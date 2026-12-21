// Shared yedits model: albums in the uploads bucket, plus the songs creators
// pulled straight off a tracker (kept in the album's metadata, see
// functions/api/_yedits-meta.ts).
import type { Era, PlaylistSong, Song } from './types';

const AUDIO_EXTS = /\.(mp3|m4a|wav|ogg|flac|aac)$/i;
const IMAGE_EXTS = /\.(png|jpe?g|gif|webp)$/i;
const BACK_COVER_FILE = /back\s*cover/i;
const FILE_URL = '/api/yedits-file?key=';

// Not a tracker slug: marks uploaded yedits in playlists and the player.
export const YEDITS_TRACKER = 'yedits';

// A song added off a tracker. `title` is whatever the creator wants to call it.
export interface TrackerSong {
  id: string;
  title: string;
  originalName: string;
  url: string;
  tracker?: string;
  era?: string;
  artist?: string;
  image?: string;
}

export interface AlbumMeta {
  sourceArtist?: string;
  sourceEra?: string;
  description?: string;
  samplyUrl?: string;
  untitledUrl?: string;
  allowDownload?: boolean;
  // Keyed by track id (see YeditSong.yeditId).
  songs?: Record<string, { displayName?: string; notes?: string }>;
  // Explicit order as track ids. Tracks not listed here (e.g. newly added ones)
  // fall to the end in their natural order.
  trackOrder?: string[];
  trackerSongs?: TrackerSong[];
}

// `yeditId` is the file name for uploads and `tracker:<id>` for tracker songs.
export type YeditSong = Song & { yeditId: string; artist?: string; tracker?: string };

export interface YEditsGroup {
  folderPath: string;
  displayName: string;
  parentName: string;
  imageUrl?: string;
  backCoverUrl?: string;
  // Uploaded files only; tracker songs come from the album's metadata.
  songs: Song[];
  trackerSongCount?: number;
  // Set for curated label content injected client-side (not backed by R2).
  // These render like any group but expose no owner/upload/delete controls.
  readOnly?: boolean;
  untitledUrl?: string;
}

export interface YeditsList {
  keys: string[];
  // Albums holding songs added off a tracker.
  comps: Record<string, { count: number; cover?: string }>;
}

export const fileUrl = (key: string) => `${FILE_URL}${encodeURIComponent(key)}`;

export async function fetchYeditsList(fresh = false): Promise<YeditsList> {
  const res = await fetch('/api/yedits?details=1', fresh ? { cache: 'no-store' } : undefined);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json() as YeditsList | string[];
  return Array.isArray(data) ? { keys: data, comps: {} } : data;
}

export const yeditPath = (folderPath: string) =>
  `/yedits/${folderPath.split('/').map(encodeURIComponent).join('/')}`;

// The album an uploaded yedit saved in a playlist belongs to.
export function yeditFolder(entry: PlaylistSong): string | null {
  if (!entry.url.startsWith(FILE_URL)) return null;
  const key = decodeURIComponent(entry.url.slice(FILE_URL.length));
  return key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : null;
}

export const trackerSongId = (s: TrackerSong) => `tracker:${s.id}`;

export function parseGroups({ keys, comps }: YeditsList): YEditsGroup[] {
  const folders = new Map<string, { imageKey?: string; backCoverKey?: string; audioKeys: string[] }>();
  const folder = (path: string) => {
    let f = folders.get(path);
    if (!f) { f = { audioKeys: [] }; folders.set(path, f); }
    return f;
  };
  for (const key of keys) {
    const slash = key.lastIndexOf('/');
    const filename = key.slice(slash + 1);
    if (slash === -1 || !filename || filename === '_metadata.json') continue;
    const f = folder(key.slice(0, slash));
    if (AUDIO_EXTS.test(filename)) f.audioKeys.push(key);
    else if (IMAGE_EXTS.test(filename)) {
      if (BACK_COVER_FILE.test(filename)) f.backCoverKey = key;
      else f.imageKey = key;
    }
  }
  for (const path of Object.keys(comps)) folder(path);

  return [...folders.entries()]
    .filter(([path, f]) => f.audioKeys.length > 0 || comps[path])
    .map(([folderPath, { imageKey, backCoverKey, audioKeys }]) => {
      const parts = folderPath.split('/');
      return {
        folderPath,
        displayName: parts[parts.length - 1].trim() || folderPath,
        parentName: parts.length > 1 ? parts[0].trim() : '',
        imageUrl: imageKey ? fileUrl(imageKey) : comps[folderPath]?.cover,
        backCoverUrl: backCoverKey ? fileUrl(backCoverKey) : undefined,
        songs: audioKeys.map(key => ({ name: key.split('/').pop()!.replace(/\.[^.]+$/, ''), url: fileUrl(key) })),
        trackerSongCount: comps[folderPath]?.count ?? 0,
      };
    });
}

// The album's full tracklist, ready to play: custom titles applied, tracker
// songs mixed in, in the creator's order. Each song carries its own artwork,
// artist and source so any player can show it.
export function albumTracks(group: YEditsGroup, meta: AlbumMeta, tracklistText?: string): YeditSong[] {
  const album: Era = { name: group.displayName, image: group.imageUrl, data: {} };
  let uploads: YeditSong[] = group.songs.map(song => {
    const file = song.url?.startsWith(FILE_URL)
      ? decodeURIComponent(song.url.slice(FILE_URL.length)).split('/').pop()!
      : song.url ?? song.name;
    return {
      ...song,
      name: meta.songs?.[file]?.displayName || song.name,
      image: group.imageUrl,
      artist: song.extra || group.parentName,
      extra: group.displayName,
      realEra: album,
      tracker: YEDITS_TRACKER,
      yeditId: file,
    };
  });
  // Older albums have a plain-text tracklist instead of a saved order.
  if (tracklistText && !meta.trackOrder?.length) uploads = applyTracklistOrder(uploads, tracklistText);

  const fromTrackers: YeditSong[] = (meta.trackerSongs ?? []).map(s => ({
    name: s.title,
    url: s.url,
    image: group.imageUrl || s.image,
    artist: s.artist || group.parentName,
    extra: group.displayName,
    // The song's real era, so saving it to a playlist links back to its tracker.
    realEra: { name: s.era || group.displayName, image: s.image || group.imageUrl, data: {} },
    tracker: s.tracker,
    yeditId: trackerSongId(s),
  }));

  const all = [...uploads, ...fromTrackers];
  if (!meta.trackOrder?.length) return all;
  const rank = new Map(meta.trackOrder.map((id, i) => [id, i]));
  return all
    .map((song, i) => ({ song, i }))
    .sort((a, b) => (rank.get(a.song.yeditId) ?? Infinity) - (rank.get(b.song.yeditId) ?? Infinity) || a.i - b.i)
    .map(x => x.song);
}

function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(interlude\)/gi, 'int')
    .replace(/\(intro\)/gi, 'intro')
    .replace(/\(outro\)/gi, 'outro')
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseTitle(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function applyTracklistOrder<T extends Song>(songs: T[], tracklistText: string): T[] {
  const lines = tracklistText
    .split('\n')
    .map(l => l.replace(/^\s*\d+[\.\)]\s*/, '').trim())
    .filter(Boolean);

  const remaining = [...songs];
  const ordered: T[] = [];
  for (const line of lines) {
    const normLine = normalizeTitle(line);
    const colLine = collapseTitle(line);

    let idx = remaining.findIndex(s => normalizeTitle(s.name) === normLine);
    if (idx === -1) idx = remaining.findIndex(s => {
      const n = normalizeTitle(s.name);
      return n.includes(normLine) || normLine.includes(n);
    });
    if (idx === -1) idx = remaining.findIndex(s => {
      const c = collapseTitle(s.name);
      return c === colLine || c.includes(colLine) || colLine.includes(c);
    });

    if (idx !== -1) {
      const song = remaining.splice(idx, 1)[0];
      ordered.push({ ...song, name: line });
    }
  }
  return [...ordered, ...remaining];
}
