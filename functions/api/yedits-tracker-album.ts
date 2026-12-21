// GET /api/yedits-tracker-album?url=<Drive folder or Pixeldrain list link>
//
// Lists the audio in a comp's download folder so the Tracker view on /yedits
// can play it in the site's own player. Returns the tracks in folder order
// (natural sort, so "2" comes before "10") with tidied titles, plus a cover
// image when the folder has one. MEGA folders are listed in the browser instead
// (src/trackerAlbum.ts), since their files are decrypted there.
//
//   Drive:      the public embeddedfolderview page (no API key). One level of
//               subfolders is read too, for comps split into discs.
//   Pixeldrain: the public /api/list/<id> endpoint.
//
// Track URLs are the hosts' own file links; the player already streams those
// (Drive through /api/audio-proxy, Pixeldrain through its own proxy).

const CACHE_TTL = 24 * 60 * 60;
const AUDIO = /\.(mp3|m4a|flac|wav|ogg|opus|aac)$/i;
const IMAGE = /\.(jpe?g|png|webp)$/i;
const MAX_SUBFOLDERS = 6;

export interface AlbumTrack { title: string; file: string; url: string }
export interface AlbumListing { source: 'drive' | 'pixeldrain'; tracks: AlbumTrack[]; cover?: string }

const decodeEntities = (s: string): string => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

const naturalSort = <T extends { file: string }>(items: T[]) =>
  items.sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true, sensitivity: 'base' }));

// "01 - Fighting (Intro).mp3" / "1-01 Say You Will.mp3" / "3. POWER.flac" → title
function trackTitle(file: string): string {
  const base = file.replace(/\.[a-z0-9]+$/i, '').trim();
  const stripped = base.replace(/^(\d{1,2}[-.])?\d{1,3}\s*(?:[-._)]\s*|\s+)/, '').trim();
  return stripped || base;
}

const isCover = (name: string) => /^(cover|folder|front|album\s*art|artwork|\.?albumart)/i.test(name);

interface DriveEntry { id: string; name: string; folder: boolean }

async function listDriveFolder(id: string): Promise<DriveEntry[]> {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!res.ok) throw new Error(`Drive folder HTTP ${res.status}`);
  const html = await res.text();
  const out: DriveEntry[] = [];
  const re = /<a href="([^"]+)"[^>]*>[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>/g;
  for (const m of html.matchAll(re)) {
    const href = decodeEntities(m[1]);
    const name = decodeEntities(m[2]).trim();
    const file = href.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
    const folder = href.match(/\/folders\/([A-Za-z0-9_-]+)/);
    if (file) out.push({ id: file[1], name, folder: false });
    else if (folder) out.push({ id: folder[1], name, folder: true });
  }
  return out;
}

async function driveAlbum(folderId: string): Promise<AlbumListing> {
  const root = await listDriveFolder(folderId);
  let files = naturalSort(root.filter(e => !e.folder).map(e => ({ ...e, file: e.name })));
  const images = files.filter(f => IMAGE.test(f.name));
  // Discs split into subfolders: read them (in name order) when the root has no audio.
  if (!files.some(f => AUDIO.test(f.name))) {
    const subs = naturalSort(root.filter(e => e.folder).map(e => ({ ...e, file: e.name })))
      .filter(e => !/\b(art|artwork|covers?|images?|scans?)\b/i.test(e.name))
      .slice(0, MAX_SUBFOLDERS);
    const lists = await Promise.all(subs.map(s => listDriveFolder(s.id).catch(() => [] as DriveEntry[])));
    files = lists.flatMap(l => naturalSort(l.filter(e => !e.folder).map(e => ({ ...e, file: e.name }))));
    images.push(...files.filter(f => IMAGE.test(f.name)));
  }
  const cover = images.find(i => isCover(i.name)) ?? images[0];
  return {
    source: 'drive',
    tracks: files.filter(f => AUDIO.test(f.name))
      .map(f => ({ title: trackTitle(f.name), file: f.name, url: `https://drive.google.com/file/d/${f.id}/view` })),
    // Through our image proxy: Drive sends no CORS headers, and the player reads
    // the artwork's colours.
    cover: cover && `/api/img-proxy?url=${encodeURIComponent(`https://drive.google.com/thumbnail?id=${cover.id}&sz=w800`)}`,
  };
}

async function pixeldrainAlbum(listId: string): Promise<AlbumListing> {
  const res = await fetch(`https://pixeldrain.com/api/list/${encodeURIComponent(listId)}`);
  if (!res.ok) throw new Error(`Pixeldrain list HTTP ${res.status}`);
  const data = await res.json() as { files?: { id: string; name: string }[] };
  const files = (data.files ?? []).map(f => ({ ...f, file: f.name }));
  // Pixeldrain lists keep the uploader's order; numbered files are put in
  // number order in case they were uploaded out of order.
  const audio = files.filter(f => AUDIO.test(f.name));
  if (audio.every(f => /^\d/.test(f.name))) naturalSort(audio);
  return {
    source: 'pixeldrain',
    tracks: audio.map(f => ({ title: trackTitle(f.name), file: f.name, url: `https://pixeldrain.com/u/${f.id}` })),
  };
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const link = url.searchParams.get('url') ?? '';
  const drive = link.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,})/);
  const pixel = link.match(/^https:\/\/pixeldrain\.com\/l\/([A-Za-z0-9]{4,})/);
  if (!drive && !pixel) return Response.json({ error: 'Not a Drive folder or Pixeldrain list link' }, { status: 400 });

  const cacheKey = new Request(`https://yedits-tracker-album.cache/v2/${drive ? `d/${drive[1]}` : `p/${pixel![1]}`}`);
  const hit = await caches.default.match(cacheKey);
  if (hit) return hit;

  try {
    const album = drive ? await driveAlbum(drive[1]) : await pixeldrainAlbum(pixel![1]);
    const res = new Response(JSON.stringify(album), {
      headers: {
        'Content-Type': 'application/json',
        // Empty results (zips only, private folder) are retried sooner.
        'Cache-Control': `public, max-age=${album.tracks.length ? CACHE_TTL : 600}`,
      },
    });
    context.waitUntil(caches.default.put(cacheKey, res.clone()));
    return res;
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
};
