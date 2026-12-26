// Images we've taken down after a copyright notice (DMCA etc.).
//
// The trackers' Google Sheets are edited by other people, so a removed cover can
// come straight back from the live sheet. Everything here is enforced on the
// server, wherever the site serves sheet images:
//   - /api/sheet-image refuses the listed image keys (and drops their R2 copies)
//   - /api/{slug}/era-meta drops the cover for the listed eras
//   - /api/{slug}/art drops the listed art rows
// Image keys change when a sheet row's text is edited, so eras and art rows are
// also matched by name. The client falls back to the config's CUSTOM_IMAGES.
//
// 2026-12: UMG notice for Eminem - Encore (shadygold).

// `${sheetId}/${gid}/${key}`, the s/g/k params of an /api/sheet-image URL.
const BLOCKED_SHEET_IMAGES = new Set([
  // Unreleased tab, Encore era header
  '1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA/1792554832/fe62f5f553f5d76b-3',
  // Art tab: Encore, Collector's Edition front/back, second Encore row
  '1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA/909053212/a333a46eb89a7314-5',
  '1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA/909053212/d297537f98de4e6f-5',
  '1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA/909053212/693f7ed148c88555-5',
  '1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA/909053212/778a7fc1d1ae85ca-5',
]);

// Eras whose sheet cover is not shown, by tracker slug.
const BLOCKED_ERA_COVERS: Record<string, string[]> = {
  shadygold: ['Encore'],
};

// Art tab rows not shown, by tracker slug: [era, name].
const BLOCKED_ART: Record<string, [string, string][]> = {
  shadygold: [
    ['Encore', 'Encore'],
    ['Encore', "Encore Collector's Edition - (Front Cover)"],
    ['Encore', "Encore Collector's Edition - (Back Cover)"],
  ],
};

const norm = (s: string | undefined) => (s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

export const isBlockedSheetImage = (sheetId: string, gid: string, key: string): boolean =>
  BLOCKED_SHEET_IMAGES.has(`${sheetId}/${gid}/${key}`);

// True when `text` holds an /api/sheet-image URL for a blocked image.
export function mentionsBlockedSheetImage(text: string | undefined): boolean {
  if (!text) return false;
  for (const m of text.matchAll(/\/api\/sheet-image\?([^\s"']+)/g)) {
    const p = new URLSearchParams(m[1]);
    if (isBlockedSheetImage(p.get('s') ?? '', p.get('g') ?? '', p.get('k') ?? '')) return true;
  }
  return false;
}

export const isBlockedEraCover = (slug: string, eraName: string): boolean =>
  (BLOCKED_ERA_COVERS[slug] ?? []).some(n => norm(n) === norm(eraName));

export const isBlockedArt = (slug: string, era: string | undefined, name: string | undefined): boolean =>
  (BLOCKED_ART[slug] ?? []).some(([e, n]) => norm(e) === norm(era) && norm(n) === norm(name));
