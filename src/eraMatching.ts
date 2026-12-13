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

// The configured name for a live era key: an ERA_MAPPINGS rename, else the config
// era it matches up to case/punctuation (the sheet retitled "Hardstone Psycho" to
// "HARDSTONE PSYCHO"), else the key itself.
export function configuredEraNameFor(
  key: string,
  mappings: Record<string, string> | undefined,
  dates: Record<string, string> | undefined,
): string {
  const maps = mappings ?? {};
  const mapKey = Object.keys(maps).find(k => k.toLowerCase() === key.toLowerCase());
  if (mapKey) return maps[mapKey];
  const d = dates ?? {};
  if (key in d) return key;
  const nk = normKey(key);
  return Object.keys(d).find(n => normKey(n) === nk) ?? key;
}
