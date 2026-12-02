// Live Clothing and Social Media tabs: sheet-only tabs (no committed snapshot)
// read at request time through the tab's htmlview (_sheetGrid.ts), which keeps
// in-cell images, link targets and the header/section row structure.
//
// Both tabs share the yetracker "section header" row: col 0 "N Piece(s)" /
// "N Tweet(s)" / "N Post(s)", col 1 the section name, col 2 dated milestones
// as "(date) (label)" lines, col 4 a description.

import { fetchSheetGrid, type GridCell, type GridRow } from './_sheetGrid';

// slug → [spreadsheet id, gid]
const CLOTHING_SHEETS: Record<string, [string, string]> = {
  travisgold: ['18Ht_QECCPW3zPkuBmGeJDTRMjFEinRlWyAtbkBivjPo', '1584769919'],
};
const SOCIAL_MEDIA_SHEETS: Record<string, [string, string]> = {
  travisgold: ['18Ht_QECCPW3zPkuBmGeJDTRMjFEinRlWyAtbkBivjPo', '2029546055'],
};

export const hasLiveClothing = (artist: string): boolean => artist in CLOTHING_SHEETS;
export const hasLiveSocialMedia = (artist: string): boolean => artist in SOCIAL_MEDIA_SHEETS;

export interface Milestone { date: string; label: string }

interface SectionHeader {
  name: string;
  count: string;
  milestones: Milestone[];
  description: string;
}

const txt = (c: GridCell | undefined): string => (c?.text ?? '').trim();
const PLACEHOLDER = /^(n\/a|-|\?+|tba|unknown|link needed|info needed)$/i;
const val = (c: GridCell | undefined): string => {
  const t = txt(c);
  return PLACEHOLDER.test(t) ? '' : t;
};

const SECTION_COUNT = /^\d[\d,]*\s+\S+\(s\)$/i;
const isSectionHeader = (r: GridRow): boolean => SECTION_COUNT.test(txt(r.cells.get(0)));

function parseMilestones(s: string): Milestone[] {
  const out: Milestone[] = [];
  for (const line of s.split('\n')) {
    const m = line.trim().match(/^\(([^)]*)\)\s*\((.*)\)$/);
    if (m) out.push({ date: m[1].trim(), label: m[2].trim() });
    else if (line.trim()) out.push({ date: '', label: line.trim() });
  }
  return out;
}

function sectionHeader(r: GridRow): SectionHeader {
  return {
    count: txt(r.cells.get(0)),
    name: txt(r.cells.get(1)),
    milestones: parseMilestones(txt(r.cells.get(2))),
    description: txt(r.cells.get(4)),
  };
}

// First line is the name; the rest (often "(Colorway / Edition)") the subtitle.
function splitTitle(s: string): [string, string] {
  const lines = s.split('\n').map(l => l.trim()).filter(Boolean);
  const sub = lines.slice(1).join(' ').replace(/^\((.*)\)$/, '$1');
  return [lines[0] ?? '', sub];
}

const httpLinks = (c: GridCell | undefined): string[] => {
  const links = (c?.links ?? []).filter(l => /^https?:\/\//i.test(l));
  if (links.length) return links;
  // Plain-text URLs (no hyperlink run) — one per line.
  return txt(c).split(/\s+/).filter(l => /^https?:\/\//i.test(l));
};

// ── Clothing ──────────────────────────────────────────────────────────────────
// Header: Era | Name | Notes | Release Date | Price | Clothing Piece | Link(s)
// Rows under an era header: an optional "subsection" row (empty col 0, title in
// col 1), then items.

export interface ClothingItem {
  name: string;
  variant: string;
  notes: string;
  date: string;
  price: string;
  images: string[];
  links: string[];
}

export interface ClothingSection { title: string; items: ClothingItem[] }

export interface ClothingEra extends SectionHeader { sections: ClothingSection[] }

export function buildClothing(grid: GridRow[]): ClothingEra[] {
  const eras: ClothingEra[] = [];
  let era: ClothingEra | null = null;
  let section: ClothingSection | null = null;
  for (const r of grid) {
    if (txt(r.cells.get(0)) === 'Era' && txt(r.cells.get(1)) === 'Name') continue;
    if (isSectionHeader(r)) {
      era = { ...sectionHeader(r), sections: [] };
      eras.push(era);
      section = null;
      continue;
    }
    if (!era) continue;
    const c0 = txt(r.cells.get(0));
    const c1 = txt(r.cells.get(1));
    if (!c0 && c1 && !txt(r.cells.get(2)) && !txt(r.cells.get(3))) {
      section = { title: c1, items: [] };
      era.sections.push(section);
      continue;
    }
    if (!c1) continue;
    if (!section) {
      section = { title: '', items: [] };
      era.sections.push(section);
    }
    const [name, variant] = splitTitle(c1);
    section.items.push({
      name,
      variant,
      notes: val(r.cells.get(2)),
      date: val(r.cells.get(3)),
      price: val(r.cells.get(4)),
      images: r.cells.get(5)?.images ?? [],
      links: httpLinks(r.cells.get(6)),
    });
  }
  for (const e of eras) e.sections = e.sections.filter(s => s.items.length);
  return eras.filter(e => e.sections.length);
}

// ── Social Media ──────────────────────────────────────────────────────────────
// Header: Era | Post | Date | Photo | Type | Status | Link(s)
// The rows before the first section header list the accounts ("channels"):
//   Platform | Handle\nLabel | Notes | (blank) | Since | Status | Link
// Each later section header is a platform (Twitter (X), Instagram, Other
// Platforms) followed by its posts.

export interface SocialChannel {
  platform: string;
  handle: string;
  label: string;
  notes: string;
  since: string;
  status: string;
  link: string;
}

export interface SocialPost {
  era: string;
  text: string;
  date: string;
  images: string[];
  type: string;
  status: string;
  links: string[];
}

export interface SocialPlatform extends SectionHeader { posts: SocialPost[] }

export interface SocialMediaData { channels: SocialChannel[]; platforms: SocialPlatform[] }

export function buildSocialMedia(grid: GridRow[]): SocialMediaData {
  const channels: SocialChannel[] = [];
  const platforms: SocialPlatform[] = [];
  let platform: SocialPlatform | null = null;
  for (const r of grid) {
    if (txt(r.cells.get(0)) === 'Era' && txt(r.cells.get(1)) === 'Post') continue;
    if (isSectionHeader(r)) {
      platform = { ...sectionHeader(r), posts: [] };
      platforms.push(platform);
      continue;
    }
    const c1 = txt(r.cells.get(1));
    if (!c1 && !r.cells.get(3)?.hasImage) continue;
    if (!platform) {
      const [handle, label] = splitTitle(c1);
      channels.push({
        platform: txt(r.cells.get(0)),
        handle,
        label,
        notes: val(r.cells.get(2)),
        since: val(r.cells.get(4)),
        status: val(r.cells.get(5)),
        link: httpLinks(r.cells.get(6))[0] ?? '',
      });
      continue;
    }
    platform.posts.push({
      era: txt(r.cells.get(0)),
      text: c1,
      date: val(r.cells.get(2)),
      images: r.cells.get(3)?.images ?? [],
      type: val(r.cells.get(4)),
      status: val(r.cells.get(5)),
      links: httpLinks(r.cells.get(6)),
    });
  }
  return { channels, platforms: platforms.filter(p => p.posts.length) };
}

export async function fetchLiveClothing(artist: string): Promise<ClothingEra[]> {
  const [sheetId, gid] = CLOTHING_SHEETS[artist];
  return buildClothing(await fetchSheetGrid(sheetId, gid));
}

export async function fetchLiveSocialMedia(artist: string): Promise<SocialMediaData> {
  const [sheetId, gid] = SOCIAL_MEDIA_SHEETS[artist];
  return buildSocialMedia(await fetchSheetGrid(sheetId, gid));
}

// Shared GET handler: edge-cached JSON for 5 minutes; an empty payload when the
// artist has no such tab or the sheet can't be read (not cached, so the next
// request retries).
export function liveJsonHandler<T>(
  endpoint: string,
  has: (artist: string) => boolean,
  load: (artist: string) => Promise<T>,
  empty: T,
): PagesFunction {
  return async (context) => {
    const url = new URL(context.request.url);
    const artist = (context.params as Record<string, string>).artist ?? '';
    const respond = (body: unknown, maxAge: number) => new Response(JSON.stringify(body), {
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': `public, max-age=${maxAge}`,
      },
    });
    if (!has(artist)) return respond(empty, 3600);
    const cacheKey = new Request(`${url.origin}/api/${artist}/${endpoint}`);
    const cache = (caches as unknown as { default: Cache }).default;
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    try {
      const res = respond(await load(artist), 300);
      context.waitUntil(cache.put(cacheKey, res.clone()));
      return res;
    } catch {
      return respond(empty, 0);
    }
  };
}
