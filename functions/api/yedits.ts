import { isSiteFolder } from './_yedits-meta';

// Lists the yedits in the uploads bucket.
//   GET /api/yedits             → every key (string[])
//   GET /api/yedits?details=1   → { keys, comps } where comps covers albums that
//                                 have songs added off a tracker
//   GET /api/yedits?recent=24   → { albums } newest first, small enough for the homepage
const AUDIO = /\.(mp3|m4a|wav|ogg|flac|aac)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const BACK_COVER = /back\s*cover/i;

interface RecentAlbum { folderPath: string; name: string; creator: string; image?: string; tracks: number; updatedAt: number }

async function listAll(bucket: R2Bucket): Promise<R2Object[]> {
  let cursor: string | undefined;
  const out: R2Object[] = [];
  do {
    const listing = await bucket.list({ cursor, include: ['customMetadata'] } as R2ListOptions);
    out.push(...listing.objects);
    cursor = listing.truncated ? listing.cursor : undefined;
  } while (cursor);
  return out;
}

function recentAlbums(objects: R2Object[], limit: number): RecentAlbum[] {
  const albums = new Map<string, RecentAlbum>();
  for (const obj of objects) {
    const slash = obj.key.lastIndexOf('/');
    if (slash === -1) continue;
    const folderPath = obj.key.slice(0, slash);
    const file = obj.key.slice(slash + 1);
    const parts = folderPath.split('/');
    let a = albums.get(folderPath);
    if (!a) {
      a = { folderPath, name: parts[parts.length - 1].trim(), creator: parts.length > 1 ? parts[0].trim() : '', tracks: 0, updatedAt: 0 };
      albums.set(folderPath, a);
    }
    const at = obj.uploaded.getTime();
    if (AUDIO.test(file)) {
      a.tracks++;
      a.updatedAt = Math.max(a.updatedAt, at);
    } else if (IMAGE.test(file) && !BACK_COVER.test(file)) {
      a.image = `/api/yedits-file?key=${encodeURIComponent(obj.key)}`;
    } else if (file === '_metadata.json') {
      const n = Number(obj.customMetadata?.trackerSongs) || 0;
      if (!n) continue;
      a.tracks += n;
      a.image ??= obj.customMetadata?.cover;
      a.updatedAt = Math.max(a.updatedAt, at);
    }
  }
  return [...albums.values()].filter(a => a.tracks > 0).sort((x, y) => y.updatedAt - x.updatedAt).slice(0, limit);
}

const respond = (data: unknown, cacheControl = 'no-store') => new Response(JSON.stringify(data), {
  headers: { 'Content-Type': 'application/json', 'Cache-Control': cacheControl },
});

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const bucket = context.env.YEDITS_BUCKET;
  const url = new URL(context.request.url);
  const details = url.searchParams.has('details');
  const recent = url.searchParams.has('recent');

  if (!bucket) return respond(recent ? { albums: [] } : details ? { keys: [], comps: {} } : []);

  if (recent) {
    const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('recent')) || 24));
    // Walking the whole bucket takes seconds, so the homepage list is cached.
    const cache = (caches as unknown as { default: Cache }).default;
    const cacheKey = new Request(`${url.origin}/api/yedits?recent=${limit}`);
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    const res = respond({ albums: recentAlbums(await listAll(bucket), limit) }, 'public, max-age=300');
    context.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  }

  const objects = (await listAll(bucket)).filter(o => !isSiteFolder(o.key.split('/')[0]));
  const keys = objects.map(o => o.key);
  if (!details) return respond(keys);

  const comps: Record<string, { count: number; cover?: string }> = {};
  for (const o of objects) {
    const count = o.key.endsWith('/_metadata.json') ? Number(o.customMetadata?.trackerSongs) || 0 : 0;
    if (count) comps[o.key.slice(0, -'/_metadata.json'.length)] = { count, cover: o.customMetadata?.cover };
  }
  return respond({ keys, comps });
};
