// What the homepage (and For You, before there's any history) recommends:
// songs off the trackers you like, fresh leaks, and new yedits.
//
// Every source is small and optional: one that's slow or down is just missing.
import { ARTIST_LIST, getArtistConfig } from './artists/registry';
import { fetchListeningStats, isListeningLoggedIn } from './listening';
import { isDirectlyPlayableAudio } from './player/audioStore';
import type { RecSong } from './recommendations';
import { getUserVisitCounts } from './visits';

export interface RecentYedit {
  folderPath: string;
  name: string;
  creator: string;
  image?: string;
  tracks: number;
  updatedAt: number;
  // Comps from the Ultimate Yedits Tracker open their tracker page instead.
  href?: string;
  // Short line under the creator, e.g. "Definitive" or "Jun 2025".
  note?: string;
}

export type FeedItem =
  | { kind: 'leak' | 'pick'; key: string; song: RecSong }
  | { kind: 'yedit'; key: string; yedit: RecentYedit };

// Trackers mark favourites with emoji in the song name; those aren't part of
// the title.
export const displayTitle = (name: string) =>
  name.split('\n')[0].replace(/[⭐✨\u{1F3C6}\u{1F947}\u{1F48E}\u{1F5D1}\u{1F916}⚠️]/gu, '').trim();

// Trackers starred on the homepage.
export function readFavoriteTrackers(): string[] {
  try { return JSON.parse(localStorage.getItem('vg_favorite_artists') || '[]'); } catch { return []; }
}

async function getJson<T>(url: string, timeoutMs = 20_000): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res.ok ? await res.json() as T : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function makeSong(slug: string, s: { name: string; url: string; era: string; eraImage?: string; extra?: string; length?: string }, reason: string): RecSong | null {
  const cfg = getArtistConfig(slug);
  if (!cfg || cfg.hidden || !s.name || !s.url || !isDirectlyPlayableAudio(s.url)) return null;
  const mapped = Object.keys(cfg.ERA_MAPPINGS ?? {}).find((k) => k.toLowerCase() === s.era.toLowerCase());
  const era = mapped ? cfg.ERA_MAPPINGS[mapped] : s.era;
  const image = cfg.CUSTOM_IMAGES?.[era] || s.eraImage || cfg.artistPhotoUrl || cfg.logoUrl || '';
  return {
    name: s.name, url: s.url, extra: s.extra, track_length: s.length, image,
    artist: cfg.getArtistName?.(era) || cfg.artistLabel,
    tracker: slug, eraName: era, reason,
    realEra: { name: era, image, data: {} },
  } as RecSong;
}

// --- Taste --------------------------------------------------------------------

interface Taste { trackers: Map<string, number>; eras: Set<string> }

async function readTaste(favorites: string[]): Promise<Taste> {
  const trackers = new Map<string, number>();
  const bump = (slug: string, by: number) => trackers.set(slug, (trackers.get(slug) ?? 0) + by);
  for (const [slug, n] of Object.entries(getUserVisitCounts())) bump(slug, Math.min(n, 20));
  for (const slug of favorites) bump(slug, 15);
  const eras = new Set<string>();
  if (isListeningLoggedIn()) {
    try {
      const stats = await fetchListeningStats('all') as any;
      for (const t of stats?.topTrackers ?? []) if (t.artistSlug) bump(t.artistSlug, Math.min(Number(t.plays) || 1, 40));
      for (const e of (stats?.topEras ?? []).slice(0, 12)) if (e.artistSlug && e.eraName) eras.add(`${e.artistSlug}|${e.eraName}`);
    } catch { /* no history to go on */ }
  }
  for (const slug of [...trackers.keys()]) {
    const cfg = getArtistConfig(slug);
    if (!cfg || cfg.hidden) trackers.delete(slug);
  }
  return { trackers, eras };
}

const shuffle = <T,>(list: T[]): T[] => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// --- Sources ------------------------------------------------------------------

const PICK_TRACKERS = 5;

async function loadPicks(taste: Taste, popular: string[]): Promise<FeedItem[]> {
  const liked = [...taste.trackers.entries()].sort((a, b) => b[1] - a[1]).map(([slug]) => slug);
  const known = shuffle(liked.slice(0, 8)).slice(0, 3);
  // Always leave room for something they haven't opened.
  const fresh = shuffle((popular.length ? popular : ARTIST_LIST.filter((c) => !c.hidden).slice(0, 12).map((c) => c.slug)).filter((s) => !known.includes(s)));
  const slugs = [...known, ...fresh].slice(0, PICK_TRACKERS);

  const perTracker = await Promise.all(slugs.map(async (slug) => {
    const data = await getJson<{ picks: { era: string; eraImage?: string; name: string; extra?: string; url: string; length?: string; best: boolean }[] }>(`/api/picks?slug=${slug}`, 6000);
    const label = getArtistConfig(slug)?.artistLabel ?? slug;
    const items: { item: FeedItem; score: number }[] = [];
    for (const p of data?.picks ?? []) {
      const played = taste.eras.has(`${slug}|${p.era}`);
      const song = makeSong(slug, p, played ? `Because you play ${p.era}` : p.best ? `A standout from ${label}` : `From ${label}’s tracker`);
      if (song) items.push({ item: { kind: 'pick', key: song.url!, song }, score: (played ? 4 : 0) + (p.best ? 2 : 0) + Math.random() * 3 });
    }
    return items.sort((a, b) => b.score - a.score).slice(0, 8).map((x) => x.item);
  }));
  // Deal them out one tracker at a time so no artist hogs the row.
  const out: FeedItem[] = [];
  for (let i = 0; i < 8; i++) for (const list of perTracker) if (list[i]) out.push(list[i]);
  return out;
}

function daysAgo(ts: number): string {
  const d = Math.floor((Date.now() - ts) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

async function loadLeaks(taste: Taste): Promise<FeedItem[]> {
  const [feed, changes] = await Promise.all([
    getJson<{ items: { slug: string; era: string; name: string; extra?: string; leak_ts: number; url: string }[] }>('/api/feed'),
    getJson<{ items: { slug: string; tab: string; era: string; name: string; kind: string; url: string | null; detected_at: number }[] }>('/api/changes?kinds=added,link_added&limit=60'),
  ]);
  const found: { item: FeedItem; ts: number; slug: string }[] = [];
  for (const it of feed?.items ?? []) {
    const song = makeSong(it.slug, { ...it, extra: it.extra?.split('\n')[0] }, `Leaked ${daysAgo(it.leak_ts)}`);
    if (song) found.push({ item: { kind: 'leak', key: song.url!, song }, ts: it.leak_ts, slug: it.slug });
  }
  for (const it of changes?.items ?? []) {
    if (it.tab || !it.url) continue;
    const song = makeSong(it.slug, { name: it.name, url: it.url, era: it.era || '' }, `Added ${daysAgo(it.detected_at)}`);
    if (song) found.push({ item: { kind: 'leak', key: song.url!, song }, ts: it.detected_at, slug: it.slug });
  }
  // Newest first, with trackers they open nudged up by a few days' worth.
  const rank = (x: { ts: number; slug: string }) => x.ts + Math.min(taste.trackers.get(x.slug) ?? 0, 30) * 6 * 3_600_000;
  found.sort((a, b) => rank(b) - rank(a));
  const seen = new Set<string>();
  const titles = new Set<string>();
  const perEra = new Map<string, number>();
  const out: FeedItem[] = [];
  for (const { item, slug } of found) {
    if (item.kind === 'yedit' || seen.has(item.key)) continue;
    seen.add(item.key);
    // A single drop can add dozens of versions of one session: one per song,
    // and only a few per era.
    const title = displayTitle(item.song.name).split(' - ').pop()!.replace(/[[(].*$/, '').trim().toLowerCase();
    if (!title || /^\?+$/.test(title) || titles.has(`${slug}|${title}`)) continue;
    titles.add(`${slug}|${title}`);
    const era = `${slug}|${item.song.eraName}`;
    const n = perEra.get(era) ?? 0;
    if (n >= 3) continue;
    perEra.set(era, n + 1);
    out.push(item);
    if (out.length >= 30) break;
  }
  return out;
}

export async function loadRecentYedits(): Promise<RecentYedit[]> {
  const data = await getJson<{ albums?: RecentYedit[] }>('/api/yedits?recent=24');
  return data?.albums ?? [];
}

interface TrackerHomeComp {
  id: string; tab: string; name: string; artist: string; creators: string;
  date: string; tracks: string; badges: string[]; image?: string;
}

export const trackerCompPath = (tab: string, id: string) =>
  `/yedits?view=tracker${tab === 'kanye' ? '' : `&tab=${encodeURIComponent(tab)}`}&comp=${encodeURIComponent(id)}`;

// The Ultimate Yedits Tracker's newest and highlighted comps, newest first.
export async function loadTrackerYedits(): Promise<RecentYedit[]> {
  const data = await getJson<{ comps?: TrackerHomeComp[] }>('/api/yedits-tracker?home=1');
  return (data?.comps ?? []).map((c) => {
    const badge = ['Definitive', 'Best of', 'Special', 'Unique', 'Underrated'].find((b) => c.badges.includes(b));
    return {
      folderPath: `tracker:${c.tab}:${c.id}`,
      href: trackerCompPath(c.tab, c.id),
      name: c.name,
      creator: [c.tab === 'others' ? c.artist : '', c.creators].filter(Boolean).join(' · '),
      image: c.image,
      tracks: parseInt(c.tracks, 10) || 0,
      updatedAt: 0,
      note: badge ?? (c.date || undefined),
    };
  });
}

// Uploads from people here and comps off the tracker, taking turns.
export function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

export interface FeedSources { leaks: FeedItem[]; picks: FeedItem[]; yedits: FeedItem[] }

// Starts every source at once and reports each as it lands.
export function loadHomeFeed(
  favorites: string[], popular: Promise<string[]>, yedits: Promise<RecentYedit[]>,
  onSource: (part: Partial<FeedSources>) => void,
): Promise<void> {
  const taste = readTaste(favorites);
  return Promise.all([
    taste.then(loadLeaks).then((leaks) => onSource({ leaks })),
    Promise.all([taste, popular]).then(([t, p]) => loadPicks(t, p)).then((picks) => onSource({ picks })),
    yedits.then((list) => onSource({ yedits: list.map((y) => ({ kind: 'yedit' as const, key: y.folderPath, yedit: y })) })),
  ]).then(() => undefined);
}

// Weaves the sources together: mostly songs, with a yedit every few cards.
const PATTERN: (keyof FeedSources)[] = ['leaks', 'picks', 'picks', 'yedits', 'leaks', 'picks'];

export function mixFeed(src: FeedSources, limit = 36): FeedItem[] {
  const queues = { leaks: [...src.leaks], picks: [...src.picks], yedits: src.yedits.slice(0, 8) };
  const seen = new Set<string>();
  const out: FeedItem[] = [];
  for (let i = 0; out.length < limit && (queues.leaks.length || queues.picks.length || queues.yedits.length); i++) {
    const next = queues[PATTERN[i % PATTERN.length]].shift();
    if (!next || seen.has(next.key)) continue;
    seen.add(next.key);
    out.push(next);
  }
  return out;
}

// A playable list for For You when there's no listening history to build from.
export async function loadStarterFeed(favorites: string[]): Promise<RecSong[]> {
  const src: FeedSources = { leaks: [], picks: [], yedits: [] };
  // Start with whatever's in after a few seconds rather than wait for everything.
  await new Promise<void>((resolve) => {
    let late = false;
    const check = () => { if (late && (src.leaks.length || src.picks.length)) resolve(); };
    setTimeout(() => { late = true; check(); }, 2500);
    void loadHomeFeed(favorites, Promise.resolve([]), Promise.resolve([]), (part) => { Object.assign(src, part); check(); }).finally(resolve);
  });
  return mixFeed(src, 60).flatMap((x) => (x.kind === 'yedit' ? [] : [x.song]));
}
