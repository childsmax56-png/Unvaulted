// Every playable song on a tracker, flattened for search. Shared by the room
// queue ("Add songs") and the yedits comp editor ("Add from a tracker").
import { getArtistConfig } from './artists/registry';
import { isDirectlyPlayableAudio } from './player/audioStore';

export interface CatalogSong {
  key: string;
  name: string;
  url: string;
  era?: string;
  tracker?: string;
  artist?: string;
  image?: string;
  extra?: string;
}

const cache = new Map<string, Promise<CatalogSong[]>>();

async function fetchCatalog(slug: string): Promise<CatalogSong[]> {
  const cfg = getArtistConfig(slug);
  const res = await fetch(`/api/${slug}/a`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json() as { eras?: Record<string, any> };
  const maps = cfg?.ERA_MAPPINGS ?? {};
  const out: CatalogSong[] = [];
  for (const era of Object.values(d.eras ?? {})) {
    const mk = Object.keys(maps).find((k) => k.toLowerCase() === String(era.name).toLowerCase());
    const eraName = mk ? maps[mk] : era.name;
    const image = cfg?.CUSTOM_IMAGES?.[eraName] || era.image || cfg?.logoUrl;
    for (const bucket of Object.values(era.data ?? {})) {
      if (!Array.isArray(bucket)) continue;
      for (const s of bucket) {
        const url = s.url || s.urls?.[0] || '';
        if (!s.name || !url || !isDirectlyPlayableAudio(url)) continue;
        out.push({
          key: `${eraName}|${s.name}|${url}`, name: s.name, url, extra: s.extra, era: eraName, tracker: slug,
          artist: cfg?.getArtistName?.(eraName) || cfg?.artistLabel, image,
        });
      }
    }
  }
  return out;
}

export function loadCatalog(slug: string): Promise<CatalogSong[]> {
  let p = cache.get(slug);
  if (!p) {
    p = fetchCatalog(slug);
    cache.set(slug, p);
    // Don't remember a failed load, so picking the tracker again retries it.
    p.catch(() => cache.delete(slug));
  }
  return p;
}
