import { parseCSV, csvResponse } from './_csvParser';
import { fetchTrackerCsv } from './_sheets';
import { classifySuberaRows } from '../../../src/suberas';

const VALID_TYPES = new Set(['Feature', 'Production', 'Single', 'Album Track', 'Mixtape Track', 'EP Track', 'Other']);

// Some sheets (e.g. chrisbrowngold) use compound or extra type labels that aren't in
// VALID_TYPES verbatim (a strict allowlist match would silently drop these rows
// entirely). Normalize known variants to their closest VALID_TYPES value.
function normalizeType(raw: string): string {
  const t = raw.trim();
  if (VALID_TYPES.has(t)) return t;
  const stripped = t.replace(/^International\s+/i, '');
  if (VALID_TYPES.has(stripped)) return stripped;
  if (/^Single\s*\//.test(t)) return 'Single';
  if (/Bonus Track$/i.test(stripped)) return 'Other';
  if (/^(Interlude|Intro|Outro)$/i.test(stripped)) return 'Other';
  return t;
}

export const onRequestGet: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  const artist = (context.params as Record<string, string>).artist ?? "yzygold";

  const text = await fetchTrackerCsv(url.origin, artist, 'released', context.env as Env, context.request);
  if (text === null) return new Response('CSV not found', { status: 404 });

  // jayzgold's sheet uses "Album" instead of "Era", and mislabels its Type column
  // header as "Release Date" (keeping the real release date in a separate "Date"
  // column) instead of the usual "Era" / "Release Date" / "Type" naming every other
  // tracker uses — remap them back when the standard columns are missing so era
  // grouping, the type badge, and the date all show the right values.
  const rows = parseCSV(text).map(row => {
    let out = row;
    if (out['Era'] === undefined && out['Album'] !== undefined) {
      out = { ...out, Era: out['Album'] };
    }
    // vampgold's sheet split "Era" into "Rel. Era" (the release's era) and "Rec. Era"
    // (recording era); group by the release era like the old single column did.
    if (out['Era'] === undefined && out['Rel. Era'] !== undefined) {
      out = { ...out, Era: out['Rel. Era'] };
    }
    // uzigold spells them out: "Release Era" / "Recording Era".
    if (out['Era'] === undefined && out['Release Era'] !== undefined) {
      out = { ...out, Era: out['Release Era'] };
    }
    if (out['Type'] === undefined && out['Release Date'] !== undefined && out['Date'] !== undefined) {
      out = { ...out, Type: out['Release Date'], 'Release Date': out['Date'] };
    }
    return out;
  });
  // Stamp each song with its subera banner before the banner rows (no Type) are filtered out.
  const nameKey = Object.keys(rows[0] ?? {}).find(k => k.startsWith('Name')) ?? 'Name';
  const { suberas } = classifySuberaRows(rows, { nameKey });
  // Some sheets have no Type column at all (denzelgold, icecubegold, macgold), and
  // the Type filter below would drop every row. There, a song row is one with an
  // era and a name whose era cell isn't a header's file counts.
  const hasType = rows.some(r => r['Type'] !== undefined);
  const untypedSong = (row: Record<string, string>): boolean => {
    const era = (row['Era'] ?? '').trim();
    return !!era && !era.includes('\n') && !!(row[nameKey] ?? '').trim()
      && Object.entries(row).some(([k, v]) => k !== 'Era' && k !== nameKey && /^https?:\/\/|\d{4}/.test((v ?? '').trim()));
  };
  const filtered = rows
    .map((row, i) => ({
      ...row,
      Type: hasType ? normalizeType(row['Type'] || '') : untypedSong(row) ? 'Other' : '',
      ...(suberas[i] ? { subera: suberas[i]!.name, subera_note: suberas[i]!.note ?? '' } : {}),
    }))
    .filter(row => VALID_TYPES.has(row['Type']));

  return csvResponse(filtered);
};
