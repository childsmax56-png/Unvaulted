import axios from 'axios';
import { activeConfig } from '../artists/activeConfig';

// Era covers read live from each tracker's Google Sheet (the in-cell images on
// its era-header rows), via /api/{slug}/era-meta. Those images are served from
// our own origin through /api/sheet-image (R2-backed, plain image responses),
// which makes them the most dependable cover to hand to Now Playing / AirPlay:
// the bundled ibb.co / imgur links need a page lookup and a hotlink proxy first,
// and AirPlay receivers often end up showing a placeholder for them.
//
// One request per tracker per page load, shared by liveEraMeta (which merges
// the covers into the era grid) and the Now Playing code in audioStore.

export interface EraMeta { image?: string; description?: string }

const metaCache = new Map<string, Promise<Record<string, EraMeta>>>();

export function fetchEraMeta(slug: string): Promise<Record<string, EraMeta>> {
  let p = metaCache.get(slug);
  if (!p) {
    p = axios.get(`/api/${slug}/era-meta`, { timeout: 30000 })
      .then(res => (res.data?.eras ?? {}) as Record<string, EraMeta>);
    // A failed load shouldn't stick for the rest of the session.
    p.catch(() => { if (metaCache.get(slug) === p) metaCache.delete(slug); });
    metaCache.set(slug, p);
  }
  return p;
}

const normKey = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

// The sheet's cover for `eraName` on tracker `slug`, or undefined if the sheet
// has none (or the tracker has no live sheet). Names are matched the same loose
// way liveEraMeta matches them: exact, via the config's ERA_MAPPINGS, then
// ignoring case and punctuation.
export async function sheetCoverFor(slug: string | undefined, eraName: string | undefined): Promise<string | undefined> {
  if (!slug || !eraName) return undefined;
  let meta: Record<string, EraMeta>;
  try {
    meta = await fetchEraMeta(slug);
  } catch {
    return undefined;
  }
  if (meta[eraName]?.image) return meta[eraName].image;

  const mappings = activeConfig.slug === slug ? (activeConfig.ERA_MAPPINGS ?? {}) : {};
  const mapped = (raw: string) => {
    const k = Object.keys(mappings).find(m => m.toLowerCase() === raw.toLowerCase());
    return k ? mappings[k] : raw;
  };
  const want = normKey(eraName);
  for (const [raw, m] of Object.entries(meta)) {
    if (m.image && (normKey(mapped(raw)) === want || normKey(raw) === want)) return m.image;
  }
  return undefined;
}
