// Pure era-matching rules shared by the client (liveEraMeta.ts) and the admin
// health check (functions/api/admin/health.ts), so the health report counts an
// era as hidden only when the site would actually hide it.

export type LiveEra = {
  name: string; fileInfo?: string[]; description?: string; image?: string; aliases?: string[]; data?: Record<string, unknown[]>;
};

type SheetSong = { url?: string; track_length?: string; available_length?: string; quality?: string };

export const normKey = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

// Only auto-register eras that look like real sheet eras: a title-like name (not
// a footer sentence or a ⭐-tagged song row a.ts picked up) and either a header
// row with a file-counts block ("12 OG File(s)", "40 Full", ...) and at least one
// song, or — for eras the sheet lists with no header row (kdotgold "2 Pimp A
// Caterpillar") — at least 3 songs with real data (a link, length or quality).
// Header-name variants of a configured era (songs filed under the config's
// spelling) come through with no songs and are skipped.
export function isRealSheetEra(era: LiveEra): boolean {
  const name = era.name.trim();
  if (!name || name.length > 80 || /[.!?]$/.test(name) || /^[^\p{L}\p{N}(["'$]/u.test(name)) return false;
  const songs = Object.values(era.data ?? {}).flatMap(list => (Array.isArray(list) ? list : [])) as SheetSong[];
  const counts = (era.fileInfo ?? []).filter(l => /^\d+\s+\S/.test(l)).length;
  if (counts >= 2) return songs.length > 0;
  const real = songs.filter(s => s.url || s.track_length?.trim() || s.available_length?.trim() || s.quality?.trim());
  return real.length >= 3;
}

// Which bundled-config era a sheet era is, so the config's extras (release date,
// theme, disclaimer, fallback cover) follow the era under the sheet's own name.
// The sheet era's name and its song-row spellings (`aliases`, from a.ts) are each
// tried: an exact config name, an ERA_MAPPINGS rename, then a match up to
// case/punctuation ("HARDSTONE PSYCHO" ↔ "Hardstone Psycho"). Returns undefined
// when the era is new to the config.
export function configEraFor(
  era: LiveEra,
  mappings: Record<string, string> | undefined,
  configNames: Iterable<string>,
): string | undefined {
  const names = [...configNames];
  const has = new Set(names);
  const maps = mappings ?? {};
  for (const raw of [era.name, ...(era.aliases ?? [])]) {
    if (has.has(raw)) return raw;
    const mapKey = Object.keys(maps).find(k => k.toLowerCase() === raw.toLowerCase());
    if (mapKey && has.has(maps[mapKey])) return maps[mapKey];
    const nk = normKey(raw);
    const loose = names.find(n => normKey(n) === nk);
    if (loose) return loose;
  }
  return undefined;
}
