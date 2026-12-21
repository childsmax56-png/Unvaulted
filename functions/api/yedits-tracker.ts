import { fetchSheetRowImages } from './[artist]/_htmlview';
import { getAuthUser, isYeditsAdmin } from './_yedits-auth';

// GET /api/yedits-tracker?tab=kanye|others|additional
//
// The Ultimate Yedits Tracker (a community Google Sheet curated by KNVTRZ and
// others), reshaped into a list of comps for the Tracker view on /yedits.
//
// The sheet's public HTML view is read instead of the CSV export or the Sheets
// API: it carries every cell's text, each link with its own label ("MEGA",
// "SAMPLY", …) and the in-cell cover art, with no API key. Columns are found by
// header name (hidden columns such as Type are left out of the view), section
// divider rows give each comp its category (Kanye tab) or artist (other tabs),
// and "↳ V1:" rows are attached to the comp above them as older versions.
//
// Results are cached at the edge for CACHE_TTL; ?fresh=1 skips the cache, but
// only for a yedits admin (Authorization: Bearer <token>) or a local dev server,
// since every fresh read hits Google and can rewrite the R2 backup.
//
// Backups, in case the sheet is taken down or its layout breaks the parser:
//   1. every good read is saved to R2 (ARCHIVE_PREFIX/<tab>.json), and
//   2. a snapshot is committed at public/yedits-tracker/<tab>.json
//      (refresh it with scripts/snapshot-yedits-tracker.sh).
// When the live read fails, or returns far fewer comps than the last good copy,
// the newest of those is served instead with `archived: true`. Cover art keeps
// working from /api/sheet-image's own R2 copies.

const SHEET_ID = '1MdctAOsxpwyWg1diN1DLvKiAJuFRaa01tT_tCovu1zA';
const TRACKER_SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}`;
const CACHE_TTL = 30 * 60;
const IMAGE_WIDTH = 300;
const ARCHIVE_TTL = 5 * 60;
const ARCHIVE_PREFIX = 'yedits-tracker';
// A live read with fewer comps than this share of the last good copy is taken
// as the parser misreading a changed layout, not the editors deleting comps.
const MIN_SHARE = 0.6;

const TABS: Record<string, { gid: string; title: string; artist: string }> = {
  kanye: { gid: '434995933', title: 'Kanye Comps', artist: 'Kanye West' },
  others: { gid: '1870917335', title: 'Other Artists Comps', artist: '' },
  additional: { gid: '1234159285', title: 'Additional Comps', artist: 'Kanye West' },
};

// Highlight emoji the tracker puts in front of a comp's name (see its legend).
const BADGES: Record<string, string> = {
  '🌟': 'Definitive',
  '⭐': 'Best of',
  '✨': 'Special',
  '💫': 'Unique',
  '💎': 'Underrated',
  '⌛': 'Pre-2020',
  '🤖': 'AI',
  '⁉️': 'Link needed',
};
const BADGE_RE = new RegExp(`^(${Object.keys(BADGES).map(b => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}|\\uFE0F|\\s)+`, 'u');

export interface TrackerLink { label: string; url: string }

export interface TrackerComp {
  id: string;
  era: string;
  artist: string;
  category: string;
  name: string;
  subtitle: string;
  badges: string[];
  description: string;
  creators: string;
  date: string;
  length: string;
  tracks: string;
  image?: string;
  infoUrl?: string;
  reviews: TrackerLink[];
  download: TrackerLink[];
  streaming: TrackerLink[];
  other: TrackerLink[];
  versions: TrackerComp[];
}

export interface TrackerResponse {
  tab: string;
  title: string;
  sheetUrl: string;
  updatedAt: number;
  // Set when this is a saved copy because the live sheet couldn't be read.
  archived?: boolean;
  archiveReason?: string;
  comps: TrackerComp[];
}

interface Cell { col: number; span: number; text: string; links: TrackerLink[] }
interface Row { index: number; cells: Cell[] }

const decodeEntities = (s: string): string => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

// The view wraps every link in a google.com/url redirect.
function unwrapLink(href: string): string | null {
  let url = decodeEntities(href);
  try {
    const u = new URL(url);
    if (u.hostname === 'www.google.com' && u.pathname === '/url') url = u.searchParams.get('q') ?? '';
  } catch { return null; }
  return /^https?:\/\//i.test(url) ? url : null;
}

async function readRows(gid: string): Promise<Row[]> {
  const res = await fetch(
    `https://docs.google.com/spreadsheets/d/${SHEET_ID}/htmlview/sheet?headers=true&gid=${gid}`,
    { headers: { 'User-Agent': 'Mozilla/5.0' } },
  );
  if (!res.ok) throw new Error(`Sheet view HTTP ${res.status}`);

  const rows: Row[] = [];
  let row: Row | null = null;
  let col = 0;
  let cell: Cell | null = null;
  let link: TrackerLink | null = null;

  const rewriter = new HTMLRewriter()
    .on('tr', { element() { row = null; } })
    .on('th', {
      element(el) {
        const m = (el.getAttribute('id') ?? '').match(/R(\d+)$/);
        if (m) { row = { index: +m[1], cells: [] }; rows.push(row); col = 0; }
      },
    })
    .on('td', {
      element(el) {
        if (!row) return;
        const span = Math.max(1, parseInt(el.getAttribute('colspan') ?? '1', 10) || 1);
        cell = { col, span, text: '', links: [] };
        row.cells.push(cell);
        col += span;
      },
      text(t) { if (cell) cell.text += t.text; },
    })
    .on('td br', { element() { if (cell) cell.text += '\n'; if (link) link.label += '\n'; } })
    .on('td a', {
      element(el) {
        const url = unwrapLink(el.getAttribute('href') ?? '');
        if (!cell || !url) { link = null; return; }
        link = { label: '', url };
        cell.links.push(link);
      },
      text(t) { if (link) link.label += t.text; },
    });

  await rewriter.transform(res).arrayBuffer();
  for (const r of rows) {
    for (const c of r.cells) {
      c.text = decodeEntities(c.text).trim();
      c.links = c.links.map(l => ({ label: decodeEntities(l.label).replace(/\s+/g, ' ').trim(), url: l.url }));
    }
  }
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

function columnMap(header: Row): Record<string, number> {
  const out: Record<string, number> = {};
  const want: Record<string, RegExp> = {
    era: /^era$/, art: /^art$/, name: /^name$/, description: /^description$/,
    creators: /^creators?$/, date: /^releasedate$/, reviews: /^reviews$/,
    download: /^downloads?$/, streaming: /^streaming$/, other: /^other$/, length: /^length$/,
  };
  for (const c of header.cells) {
    const n = norm(c.text);
    for (const [k, re] of Object.entries(want)) if (out[k] === undefined && re.test(n)) out[k] = c.col;
  }
  return out;
}

const dedupeLinks = (links: TrackerLink[]): TrackerLink[] => {
  const seen = new Set<string>();
  return links.filter(l => l.label && !seen.has(l.url) && seen.add(l.url));
};

function buildComps(rows: Row[], images: Map<number, { images: string[] }>, defaultArtist: string): TrackerComp[] {
  const headerIdx = rows.findIndex(r => r.cells.some(c => norm(c.text) === 'era') && r.cells.some(c => norm(c.text) === 'name'));
  if (headerIdx < 0) throw new Error('Tracker header row not found');
  const cols = columnMap(rows[headerIdx]);
  if (cols.name === undefined) throw new Error('Tracker has no Name column');

  const comps: TrackerComp[] = [];
  let category = '';
  let artist = defaultArtist;
  let last: TrackerComp | null = null;

  for (const row of rows.slice(headerIdx + 1)) {
    const at = (k: string): Cell | undefined => cols[k] === undefined ? undefined : row.cells.find(c => c.col === cols[k]);
    const text = (k: string) => at(k)?.text ?? '';
    const filled = row.cells.filter(c => c.text);

    const era = text('era');
    if (/^legend\s*\+\s*credits$/i.test(era)) break;

    const rawName = text('name');
    // Section dividers: one short label alone in the row. Artist headers span
    // the whole row from the Era column; category headers start after it.
    if (filled.length === 1 && !filled[0].text.includes('\n') && filled[0].text.length <= 40) {
      const only = filled[0];
      if (only.col === 0 && only.span > 2) { artist = only.text; category = ''; continue; }
      if (only.col > 0) { category = only.text; continue; }
    }
    if (!era || !rawName) continue;
    // Per-era summary rows ("3 Remasters / 2 Playlists") sit above each era.
    if (era.split('\n').every(l => /^\d+\s+\S/.test(l.trim()))) continue;
    // Era stats / note rows have no creator and no links at all.
    const hasLinks = ['download', 'streaming', 'other', 'reviews'].some(k => (at(k)?.links.length ?? 0) > 0);
    if (!text('creators') && !hasLinks) continue;

    const badgeMatch = rawName.match(BADGE_RE)?.[0] ?? '';
    const badges = Object.keys(BADGES).filter(b => badgeMatch.includes(b)).map(b => BADGES[b]);
    const [name, ...rest] = rawName.slice(badgeMatch.length).split('\n').map(s => s.trim()).filter(Boolean);
    const [length = '', tracks = ''] = text('length').split('\n').map(s => s.trim());

    const comp: TrackerComp = {
      id: `${row.index}`,
      era,
      artist,
      category,
      name: name ?? rawName,
      subtitle: rest.join(' '),
      badges,
      description: text('description'),
      creators: text('creators'),
      date: text('date'),
      length,
      tracks,
      image: images.get(row.index)?.images[0],
      infoUrl: at('name')?.links[0]?.url,
      reviews: dedupeLinks(at('reviews')?.links ?? []),
      download: dedupeLinks(at('download')?.links ?? []),
      streaming: dedupeLinks(at('streaming')?.links ?? []),
      other: dedupeLinks(at('other')?.links ?? []),
      versions: [],
    };

    // "↳ V1:" sits in the Art column of an older version of the comp above.
    const isOlderVersion = row.cells.some(c => c.text.startsWith('↳'));
    if (isOlderVersion && last) {
      comp.subtitle ||= row.cells.find(c => c.text.startsWith('↳'))!.text.replace(/^↳\s*/, '').replace(/:$/, '');
      last.versions.push(comp);
      continue;
    }
    comps.push(comp);
    last = comp;
  }
  return comps;
}

const compKey = (c: TrackerComp) => `${c.era}\u0000${c.name}\u0000${c.creators}`;

async function loadArchive(env: Env, origin: string, tabKey: string): Promise<TrackerResponse | null> {
  const copies: TrackerResponse[] = [];
  try {
    const obj = await env.YEDITS_BUCKET?.get(`${ARCHIVE_PREFIX}/${tabKey}.json`);
    if (obj) copies.push(await obj.json() as TrackerResponse);
  } catch { /* fall through to the snapshot */ }
  try {
    const res = await fetch(`${origin}/yedits-tracker/${tabKey}.json`);
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) copies.push(await res.json() as TrackerResponse);
  } catch { /* no snapshot */ }
  return copies.filter(c => c.comps?.length).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
}

const json = (body: unknown, maxAge: number, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` },
});

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  if (url.searchParams.has('home')) return homeResponse(context);
  const tabKey = url.searchParams.get('tab') ?? 'kanye';
  // Own keys only: "toString", "constructor" and the like are not tabs.
  if (!Object.hasOwn(TABS, tabKey)) return Response.json({ error: 'Unknown tab' }, { status: 400 });
  const fresh = url.searchParams.get('fresh') === '1' && await mayReadFresh(context);
  return tabResponse(context, tabKey, fresh);
};

// Anyone else asking for ?fresh=1 just gets the cached copy.
async function mayReadFresh(context: Ctx): Promise<boolean> {
  const { hostname } = new URL(context.request.url);
  if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  const token = context.request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/)?.[1];
  if (!token || !context.env.DB) return false;
  try {
    const user = await getAuthUser(token);
    return !!user && await isYeditsAdmin(context.env.DB, user.id, user.email);
  } catch {
    return false;
  }
}

type Ctx = Parameters<PagesFunction<Env>>[0];

async function tabResponse(context: Ctx, tabKey: string, fresh: boolean): Promise<Response> {
  const url = new URL(context.request.url);
  const tab = TABS[tabKey];
  const cacheKey = new Request(`https://yedits-tracker.cache/${tabKey}`);
  if (!fresh) {
    const hit = await caches.default.match(cacheKey);
    if (hit) return hit;
  }

  const archivePromise = loadArchive(context.env, url.origin, tabKey);
  let reason: string;
  try {
    const [rows, images] = await Promise.all([
      readRows(tab.gid),
      fetchSheetRowImages(SHEET_ID, tab.gid, { width: IMAGE_WIDTH }).catch(() => new Map()),
    ]);
    const comps = buildComps(rows, images, tab.artist);
    const archive = await archivePromise;
    const floor = Math.ceil((archive?.comps.length ?? 0) * MIN_SHARE);
    if (!comps.length || comps.length < floor) {
      throw new Error(`Live sheet gave ${comps.length} comps, expected at least ${floor}`);
    }
    // Art comes from a second read of the view; if only that failed, keep the
    // covers from the last good copy.
    if (!images.size && archive) {
      const art = new Map(archive.comps.map(c => [compKey(c), c.image]));
      for (const c of comps) c.image ??= art.get(compKey(c));
    }
    const body: TrackerResponse = {
      tab: tabKey,
      title: tab.title,
      sheetUrl: `${TRACKER_SHEET_URL}/edit#gid=${tab.gid}`,
      updatedAt: Date.now(),
      comps,
    };
    const text = JSON.stringify(body);
    const res = json(body, CACHE_TTL);
    context.waitUntil(Promise.all([
      caches.default.put(cacheKey, res.clone()),
      context.env.YEDITS_BUCKET?.put(`${ARCHIVE_PREFIX}/${tabKey}.json`, text, {
        httpMetadata: { contentType: 'application/json' },
        customMetadata: { comps: String(comps.length) },
      }),
    ]));
    return res;
  } catch (err) {
    reason = err instanceof Error ? err.message : String(err);
  }

  const archive = await archivePromise;
  if (!archive) return Response.json({ error: reason }, { status: 502 });
  const res = json({ ...archive, archived: true, archiveReason: reason }, ARCHIVE_TTL);
  context.waitUntil(caches.default.put(cacheKey, res.clone()));
  return res;
}

// GET /api/yedits-tracker?home[&fresh=1] — a short pick for the homepage: the newest
// comps across the Kanye and other-artists tabs, then the sheet's highlighted
// ones (Definitive, Best of, …), with only what a cover tile needs.
interface HomeComp {
  id: string;
  tab: string;
  name: string;
  artist: string;
  creators: string;
  date: string;
  tracks: string;
  badges: string[];
  image?: string;
}

const HOME_TABS = ['kanye', 'others'];
const HOME_NEWEST = 16;
const HOME_HIGHLIGHTS = 16;
const HIGHLIGHT_ORDER = ['Definitive', 'Best of', 'Special', 'Unique', 'Underrated'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// "Jun 2025" → a sortable month number; undated or mistyped (future) dates → 0.
function compMonth(date: string, now = new Date()): number {
  const m = /^([a-z]{3})[a-z]*\.?\s+(\d{4})$/i.exec(date.trim());
  if (!m) return 0;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  if (month < 0) return 0;
  const value = +m[2] * 12 + month;
  return value > now.getFullYear() * 12 + now.getMonth() ? 0 : value;
}

function pickHomeComps(tabs: { tab: string; comps: TrackerComp[] }[], now = new Date()): HomeComp[] {
  const all = tabs.flatMap(({ tab, comps }) => comps
    .filter(c => c.name && c.image && !c.badges.includes('Link needed'))
    .map(c => ({ c, tab, month: compMonth(c.date, now) })));
  const slim = ({ c, tab }: typeof all[number]): HomeComp => ({
    id: c.id, tab, name: c.name, artist: c.artist, creators: c.creators.split('\n')[0].trim(),
    date: c.date, tracks: c.tracks, badges: c.badges, image: c.image,
  });
  const newest = all.filter(x => x.month).sort((a, b) => b.month - a.month).slice(0, HOME_NEWEST);
  const taken = new Set(newest.map(x => `${x.tab}:${x.c.id}`));
  const rank = (b: string[]) => {
    const i = HIGHLIGHT_ORDER.findIndex(h => b.includes(h));
    return i < 0 ? HIGHLIGHT_ORDER.length : i;
  };
  // Each tab gets its share of highlights (the other-artists tab is undated, so
  // it never makes the newest list), taking turns.
  const per = Math.ceil(HOME_HIGHLIGHTS / tabs.length);
  const byTab = tabs.map(({ tab }) => all
    .filter(x => x.tab === tab && !taken.has(`${x.tab}:${x.c.id}`) && rank(x.c.badges) < HIGHLIGHT_ORDER.length)
    .sort((a, b) => rank(a.c.badges) - rank(b.c.badges) || b.month - a.month)
    .slice(0, per));
  const highlights: typeof all = [];
  for (let i = 0; i < per; i++) for (const list of byTab) if (list[i]) highlights.push(list[i]);
  return [...newest, ...highlights].map(slim);
}

async function homeResponse(context: Ctx): Promise<Response> {
  const cacheKey = new Request('https://yedits-tracker.cache/home');
  if (new URL(context.request.url).searchParams.get('fresh') !== '1') {
    const hit = await caches.default.match(cacheKey);
    if (hit) return hit;
  }
  const tabs = await Promise.all(HOME_TABS.map(async tab => {
    try {
      const res = await tabResponse(context, tab, false);
      if (!res.ok) return null;
      const body = await res.json() as TrackerResponse;
      return { tab, comps: body.comps ?? [], archived: !!body.archived };
    } catch { return null; }
  }));
  const ok = tabs.filter((t): t is NonNullable<typeof t> => !!t);
  if (!ok.length) return Response.json({ error: 'The yedits tracker could not be read' }, { status: 502 });
  const short = ok.some(t => t.archived) || ok.length < HOME_TABS.length;
  const res = json({ comps: pickHomeComps(ok) }, short ? ARCHIVE_TTL : CACHE_TTL);
  context.waitUntil(caches.default.put(cacheKey, res.clone()));
  return res;
}
