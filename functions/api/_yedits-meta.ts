// The `_metadata.json` sidecar every yedit album can have, in the uploads
// bucket next to its files. Besides titles/notes/order it holds the songs
// added straight off a tracker, which have no file of their own.

export interface TrackerSong {
  id: string;
  title: string;         // what the creator calls it
  originalName: string;  // what the tracker calls it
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
  songs?: Record<string, { displayName?: string; notes?: string }>;
  trackOrder?: string[];
  trackerSongs?: TrackerSong[];
}

// Folders the rest of the site keeps in the same bucket. Never a creator.
const SITE_FOLDERS = new Set(['sheet-images', 'community-images', 'covers', 'avatars', 'tracker-changes']);
export const isSiteFolder = (name: string) => SITE_FOLDERS.has(name.trim().toLowerCase());

export const MAX_TRACKER_SONGS = 300;
export const metaKeyFor = (folderPath: string) => `${folderPath}/_metadata.json`;

export const sanitizeSegment = (s: string) =>
  s.replace(/[/\\<>:"|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim();

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// These links are played and shown to everyone, so only real web links (or our
// own paths) are kept.
function cleanTrackerSongs(list: unknown): TrackerSong[] {
  if (!Array.isArray(list)) return [];
  const out: TrackerSong[] = [];
  const seen = new Set<string>();
  for (const raw of list.slice(0, MAX_TRACKER_SONGS)) {
    const s = raw as Record<string, unknown>;
    const id = str(s?.id, 40).replace(/[^\w-]/g, '');
    const url = str(s?.url, 1000);
    const originalName = str(s?.originalName, 300);
    const title = str(s?.title, 300) || originalName;
    if (!id || seen.has(id) || !title || !/^(https?:\/\/|\/api\/)/i.test(url)) continue;
    seen.add(id);
    const image = str(s.image, 1000);
    out.push({
      id, title, originalName: originalName || title, url,
      tracker: str(s.tracker, 60) || undefined,
      era: str(s.era, 200) || undefined,
      artist: str(s.artist, 200) || undefined,
      image: /^(https?:\/\/|\/)/i.test(image) ? image : undefined,
    });
  }
  return out;
}

export async function readMeta(bucket: R2Bucket, folderPath: string): Promise<AlbumMeta> {
  const obj = await bucket.get(metaKeyFor(folderPath));
  if (!obj) return {};
  try { return JSON.parse(await obj.text()) as AlbumMeta; } catch { return {}; }
}

// The song count and a cover go on the object itself so listing the bucket is
// enough to show a comp that has no uploaded files.
export async function writeMeta(bucket: R2Bucket, folderPath: string, meta: AlbumMeta): Promise<AlbumMeta> {
  const trackerSongs = cleanTrackerSongs(meta.trackerSongs);
  const clean: AlbumMeta = { ...meta, trackerSongs: trackerSongs.length ? trackerSongs : undefined };
  const customMetadata: Record<string, string> = {};
  if (trackerSongs.length) {
    customMetadata.trackerSongs = String(trackerSongs.length);
    const cover = trackerSongs.find(s => s.image)?.image;
    // Header-safe only: R2 metadata travels as ASCII.
    if (cover && /^[\x21-\x7e]+$/.test(cover)) customMetadata.cover = cover;
  }
  await bucket.put(metaKeyFor(folderPath), JSON.stringify(clean), {
    httpMetadata: { contentType: 'application/json' },
    customMetadata,
  });
  return clean;
}
