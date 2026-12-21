import { parseCSV, csvResponse, splitCSVRows, joinCSVRows } from './_csvParser';
import { fetchTrackerCsv } from './_sheets';
import { resolveCommunityTracker, buildCommunityTrackerData } from './_community';
import { mapEraName, parseEraHeaderName } from './_eraNames';
import { classifySuberaRows } from '../../../src/suberas';

// Extract the URL from a Google Sheets HYPERLINK formula: =HYPERLINK("url","text") → url
// Pillowcase file ids are 32 hex chars. uzigold's sheet had a find/replace
// turn "1ce" into "Ice" inside some ids, which 404s — put the digit back.
function repairPillowsId(url: string): string {
  return url.replace(/((?:pillows|pillowcase)\.su\/f\/)([0-9a-fA-FI]{32})(?![0-9a-zA-Z])/, (_m, pre: string, id: string) =>
    pre + id.replace(/I/g, '1'));
}

function extractHyperlinkUrl(cell: string): string {
  return repairPillowsId(extractRawUrl(cell));
}

function extractRawUrl(cell: string): string {
  const m = cell.match(/^=HYPERLINK\("([^"]+)"/i);
  if (m) return m[1];
  // Some sheets (e.g. daftpunkgold) prefix a real source link with stray text like
  // "N/A https://..." — the leading text makes looksLikeRealLink() pass (it just checks
  // for "://") but breaks the URL when used as-is. Strip anything before the link itself.
  const httpIdx = cell.search(/https?:\/\//i);
  if (httpIdx > 0) return cell.slice(httpIdx).trim();
  return cell;
}

function parseSongName(raw: string): { name: string; extra: string | undefined } {
  const newline = raw.indexOf('\n');
  if (newline === -1) return { name: raw.trim(), extra: undefined };
  const name = raw.substring(0, newline).trim();
  const extra = raw.substring(newline).trim().replace(/^\n+/, '') || undefined;
  return { name, extra };
}

// Per-artist song-row era renames (see foldSongEra below).
const ARTIST_SONG_ERA_FIXES: Record<string, Record<string, string>> = {
  // two rows use the short name; the era's header is "SUPER SLIMEY 2 [V1]"
  futuregold: { 'Super Slimey 2': 'SUPER SLIMEY 2 [V1]' },
  // the live sheet files the debut album's early songs under its "Pre-Gorilla" /
  // "Gorilla" sub-sections; they belong to the "Gorillaz" era
  gorillazgold: { 'Pre - Gorilla': 'Gorillaz', 'Gorilla': 'Gorillaz' },
};

// A file-counts label ("12 OG File(s)", "40 Full", "3 Snippet(s)") rather than a name.
const isCountsLabel = (s: string) => /^\d+\s+(OG|Full|Tagged|Partial|Snippets?|Stem|Unavailable)\b/i.test(s);

// Words that say little about which era a name refers to.
const ERA_STOPWORDS = new Set(['the', 'and', 'with', 'collaboration', 'collaborations', 'feat', 'prod', 'exec', 'album', 'tape', 'vol']);
const eraWords = (s: string): Set<string> => {
  const lower = s.toLowerCase().normalize('NFKD');
  return new Set([
    ...lower.split(/[^a-z0-9]+/),
    // Dotted acronyms count as one word: yegold's "K.T.S.E." song rows sit under
    // a "Teyana Taylor - K.T.S.E." header, and split on the dots they leave
    // only one-letter pieces to match on.
    ...lower.split(/\s+/).map(w => w.replace(/[^a-z0-9]/g, '')),
  ].filter(w => w.length >= 3 && !ERA_STOPWORDS.has(w)));
};

// Whether `short` uses an abbreviation of `full`'s title: an all-caps token of 3+
// letters that spells the initials of consecutive words ("SITB" in "SITB / M&MST"
// for "Still In The Bassmint / The M&M Solo Tape").
const abbreviates = (short: string, full: string): boolean => {
  const initials = full.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => w[0].toUpperCase()).join('');
  return (short.match(/\b[A-Z]{3,}\b/g) ?? []).some(t => initials.includes(t));
};

// Some sheets title an era's header row differently from the Era column of its
// song rows (dregold header "Thanks To My Patients For Your Patience [V5]" over
// rows tagged "Thanks To My Patients For Your Patience"; wolfgold "Ill TV Cab
// Thief" over "III TV Cab Thief"). Without this the header becomes an empty era
// and the songs an era with no header (no file counts, description or cover).
// When a header has no songs of its own, the headerless song eras that sit only
// in its block and share a word with it (or its alt titles) are its songs: move
// them in. The header's title is the era's name; the song rows' spellings are
// kept in `aliases` so the client can still match them (bundled config entries,
// Recent-tab rows, saved links).
function mergeHeaderBlocks(eras: Record<string, any>, songBlocks: Map<string, Map<string, number>>): void {
  const songCount = (e: any): number => (Object.values(e.data ?? {}) as unknown[]).reduce<number>((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
  for (const [header, h] of Object.entries(eras)) {
    if (!h.fileInfo || songCount(h) > 0) continue;
    const headerWords = eraWords(`${header} ${h.extra ?? ''}`);
    const fillers = [...songBlocks.entries()]
      .filter(([era, blocks]) => era !== header && eras[era] && !eras[era].fileInfo && blocks.size === 1 && blocks.has(header))
      .map(([era]) => era)
      .filter(era => [...eraWords(era)].some(w => headerWords.has(w)) || abbreviates(era, header));
    if (!fillers.length) continue;
    for (const era of fillers) {
      for (const [cat, songs] of Object.entries<any[]>(eras[era].data ?? {})) {
        h.data[cat] = [...(h.data[cat] ?? []), ...songs];
      }
      delete eras[era];
    }
    h.aliases = fillers;
  }
}

export const onRequestGet: PagesFunction = async (context) => {
  try {
    const url = new URL(context.request.url);
    const artist = (context.params as Record<string, string>).artist ?? "yzygold";
    const env = context.env as Env;
    const db = env.DB;

    // Community trackers are DB-backed: build their eras JSON directly and skip
    // the CSV path entirely. Pass the request so the creator/admin can preview
    // an unapproved tracker.
    const communityTracker = await resolveCommunityTracker(env, artist, context.request);
    if (communityTracker) {
      return csvResponse(await buildCommunityTrackerData(db, communityTracker));
    }

    // Note: the SPA catch-all (_redirects /* /index.html 200) means missing static
    // files return index.html with status 200 — detect HTML by its leading char.
    const isCsvText = (t: string) => !t.trimStart().startsWith('<');

    // Committed unreleased.csv (or live sheet) first, then the unreleased-main.csv
    // variant (e.g. dregold).
    let text = await fetchTrackerCsv(url.origin, artist, 'unreleased', env, context.request);
    if (text === null) {
      const fallbackRes = await fetch(`${url.origin}/${artist}/data/unreleased-main.csv`);
      if (!fallbackRes.ok) return new Response('CSV not found', { status: 404 });
      const fallbackText = await fallbackRes.text();
      if (!isCsvText(fallbackText)) return new Response('CSV not found', { status: 404 });
      text = fallbackText;
    }

    // Some CSVs (e.g. wolfgold) have a disclaimer block before the real header row,
    // and several live sheets no longer label the era column "Era" (jayzgold/teccagold
    // use "Album"; dongold/dannybrowngold/chrisbrowngold/gunnagold/wolfgold leave it
    // blank or put "\", " " or "." there). Find the header row by its Name/Title column,
    // drop everything above it, and name its first column "Era" — otherwise no row has
    // an Era field and the tracker builds 0 songs.
    const allRows = splitCSVRows(text);
    const headerIdx = allRows.findIndex(r =>
      r.slice(0, 3).some(c => /^\s*(name|title)\b|^\s*track\s*$/i.test(c)) && r.some(c => /link|source/i.test(c)));
    let csvText = text;
    if (headerIdx >= 0) {
      const header = [...allRows[headerIdx]];
      header[0] = 'Era';
      // jojigold's live sheet calls the song column "Track".
      if (!header.some(c => /^\s*(name|title)\b/i.test(c))) {
        const trackIdx = header.findIndex(c => /^\s*track\s*$/i.test(c));
        if (trackIdx > 0) header[trackIdx] = 'Name';
      }
      csvText = joinCSVRows([header, ...allRows.slice(headerIdx + 1)]);
    }

    const rows = parseCSV(csvText);

    // Some sheets pad era names with runs of spaces ("Pre-LONG.      LIVE.A$AP" in
    // aapgold) — collapse them so the names match the tracker config.
    const collapseSpaces = (v: string) => v.replace(/[ \t]{2,}/g, ' ');

    // Detect which column holds the song/era name — different CSVs use different headers.
    // Some use 'Name\n(Join The Discord!)', others use 'Name\n(Check out the Tracker website!)', etc.
    const NAME_KEY = rows.length > 0
      ? (Object.keys(rows[0]).find(k => k === 'Name\n(Join The Discord!)')
        ?? Object.keys(rows[0]).find(k => k.startsWith('Name'))
        ?? Object.keys(rows[0]).find(k => k.startsWith('Title'))
        ?? 'Name')
      : 'Name';

    // Similarly detect the Notes column (wolfgold uses 'Info').
    const NOTES_KEY = rows.length > 0
      ? (Object.keys(rows[0]).find(k => k === 'Notes') ?? Object.keys(rows[0]).find(k => k.startsWith('Notes')) ?? Object.keys(rows[0]).find(k => k === 'Info') ?? 'Notes')
      : 'Notes';

    // Detect track length and available length columns (wolfgold uses 'Length' / 'Availability';
    // sosagold/jayzgold/cudigold/macgold use 'Currently Available'; sosagold uses 'Link').
    const firstRowKeys = rows.length > 0 ? Object.keys(rows[0]) : [];
    const TRACK_LENGTH_KEY = firstRowKeys.find(k => k === 'Track Length') ?? firstRowKeys.find(k => k === 'Length') ?? 'Track Length';
    const AVAIL_LENGTH_KEY = firstRowKeys.find(k => k === 'Available Length') ?? firstRowKeys.find(k => k === 'Availability') ?? firstRowKeys.find(k => k === 'Currently Available') ?? firstRowKeys.find(k => k === 'Portion') ?? 'Available Length';
    const LINKS_KEY = firstRowKeys.find(k => k === 'Link(s)') ?? firstRowKeys.find(k => k === 'Source') ?? firstRowKeys.find(k => k === 'Link') ?? firstRowKeys.find(k => /link/i.test(k)) ?? 'Link(s)';

    const eras: Record<string, any> = {};

    // First pass: collect real era names from header rows (mapped to final names).
    // Header rows have newlines in the Era field (file counts). Stats rows also have newlines
    // but their Name field is another counts label ("12 OG File(s)") — skip those. Match the
    // label, not just a leading number: plenty of real eras start with one ("2014 Forest
    // Hills Drive", "2 Pimp A Caterpillar [V1]", "38 Baby"), and dropping their header row
    // lost the era's file counts, description and cover.
    // The header row's title is the era's name, exactly as the sheet has it.
    const validEraNames = new Set<string>();
    const headerNames = new Set<string>();
    for (const row of rows) {
      const eraField = row['Era'] ?? '';
      if (!eraField.includes('\n')) continue;
      const { name: eraName } = parseEraHeaderName(collapseSpaces(row[NAME_KEY] ?? ''));
      if (eraName && !isCountsLabel(eraName)) {
        validEraNames.add(eraName);
        headerNames.add(eraName);
      }
    }
    // A song row's Era text names its era. ERA_NAME_MAP only folds a variant
    // spelling onto a header that exists on this sheet ("Space Age Pimping" →
    // "Space Age Pimping Trilogy"); it never renames an era away from the sheet.
    const songEraName = (raw: string): string => {
      if (headerNames.has(raw)) return raw;
      const mapped = mapEraName(raw);
      return headerNames.has(mapped) ? mapped : raw;
    };

    // Always supplement validEraNames with song-row era names so eras that have songs
    // but no header row (e.g. TrapMoneyBenny Collab, 004PF in vampgold) are not dropped.
    // Some sheets (e.g. nasgold) trail a changelog/credits block ("Update Notes",
    // "6/22/26: [iaon] made editor", a long "Special Thanks to..." sentence) below the
    // real tracklist, in the same Era column — exclude that free text so it doesn't turn
    // into its own bogus era.
    const isJunkEraText = (s: string): boolean =>
      s.length > 120 || /^\d{1,2}\/\d{1,2}\/\d{2,4}:/.test(s) || /^(Update Notes|Tracker Guidelines|Tracker News|Links|Changelogs?)$/i.test(s)
      // a bare date or member list in parentheses, e.g. frankgold "(June 4th, 2026)"
      || /^\(.*\)$/.test(s);
    // futuregold marks songs whose era is uncertain with a trailing "*" on the
    // song row ("Pluto*"); file them under the real era when "Pluto" exists as a
    // header or on other song rows (a real "JOJI* [V1]" header keeps its own era).
    // ARTIST_SONG_ERA_FIXES renames per-tracker song-row eras that ERA_NAME_MAP
    // can't (it's shared, and these names are real eras on other trackers).
    const songEraFixes = ARTIST_SONG_ERA_FIXES[artist] ?? {};
    const knownEraNames = new Set(validEraNames);
    for (const row of rows) {
      const era = collapseSpaces(row['Era'] ?? '').trim();
      if (era && !era.includes('\n') && !era.endsWith('*')) knownEraNames.add(era);
    }
    const foldSongEra = (era: string): string => {
      if (songEraFixes[era]) return songEraFixes[era];
      const base = era.replace(/\s*\*$/, '');
      return base !== era && !validEraNames.has(era) && knownEraNames.has(base) ? base : era;
    };
    for (const row of rows) {
      if (row['Era'] && !row['Era'].includes('\n')) row['Era'] = foldSongEra(collapseSpaces(row['Era']).trim());
      const eraField = collapseSpaces(row['Era'] ?? '').trim();
      if (eraField && !eraField.includes('\n') && !isCountsLabel(eraField) && !isJunkEraText(eraField)) {
        validEraNames.add(eraField);
      }
    }

    // Subera banners (blank Era, section title in Name) that split an era into parts.
    const { suberas } = classifySuberaRows(rows, { nameKey: NAME_KEY, notesKey: NOTES_KEY, mapEra: songEraName });

    // Which era header each song era's rows sit under (see mergeHeaderBlocks).
    const songBlocks = new Map<string, Map<string, number>>();
    let currentHeader = '';

    // Second pass: build eras and songs, ignoring anything outside known eras.
    for (const [rowIdx, row] of rows.entries()) {
      const eraField = collapseSpaces(row['Era'] ?? '');
      const nameField = row[NAME_KEY] ?? '';

      if (eraField.includes('\n')) {
        // Era header row
        const { name: rawName, extra } = parseEraHeaderName(collapseSpaces(nameField));
        if (!rawName || !validEraNames.has(rawName)) continue;
        const eraName = rawName;
        currentHeader = eraName;

        // Era description: sheets put a paragraph about the era in a wide merged
        // cell on the header row (yzygold: under Leak Date..Link(s)). Take the
        // longest prose cell outside the Era/Name/Notes columns.
        let description: string | undefined;
        for (const [key, value] of Object.entries(row)) {
          if (key === 'Era' || key === NAME_KEY || key === NOTES_KEY) continue;
          const v = (value ?? '').trim();
          if (v.length < 60 || /^(=|https?:\/\/)/i.test(v) || /^\d+\s/.test(v)) continue;
          if (!description || v.length > description.length) description = v;
        }

        // Tracker-site mirrors (tylertracker.net) put the era's cover as an
        // in-cell image in a merged cell of the header row; use it as the era
        // image (the client's CUSTOM_IMAGES still take precedence).
        const image = Object.entries(row)
          .filter(([key]) => key !== 'Era' && key !== NAME_KEY && key !== NOTES_KEY)
          .flatMap(([, value]) => (value ?? '').split('\n').map((l: string) => l.trim()))
          .find((l: string) => /^https?:\/\/\S+\.(png|jpe?g|gif|webp)$/i.test(l));

        eras[eraName] = {
          name: eraName,
          extra: extra ?? undefined,
          ...(image ? { image } : {}),
          timeline: row[NOTES_KEY]?.trim() || undefined,
          description,
          fileInfo: eraField.split('\n').map((l: string) => l.trim()).filter(Boolean),
          data: { 'Unreleased Tracks': [] },
        };
      } else if (eraField && validEraNames.has(eraField.trim())) {
        // Regular song row — only if it belongs to a known era (folded onto its
        // sheet header when ERA_NAME_MAP knows the variant spelling).
        const eraName = songEraName(eraField.trim());
        if (!eras[eraName]) {
          eras[eraName] = { name: eraName, data: { 'Unreleased Tracks': [] } };
        }

        const { name, extra } = parseSongName(nameField);
        if (!name) continue;
        if (currentHeader) {
          const blocks = songBlocks.get(eraName) ?? new Map<string, number>();
          blocks.set(currentHeader, (blocks.get(currentHeader) ?? 0) + 1);
          songBlocks.set(eraName, blocks);
        }
        const links = (row[LINKS_KEY] ?? '').split('\n').map((l: string) => extractHyperlinkUrl(l.trim())).filter(Boolean);

        eras[eraName].data['Unreleased Tracks'].push({
          name,
          extra: extra ?? undefined,
          description: row[NOTES_KEY] ?? '',
          track_length: row[TRACK_LENGTH_KEY] ?? '',
          file_date: row['File Date'] ?? row['Origin'] ?? '',
          leak_date: row['Leak Date'] ?? '',
          available_length: row[AVAIL_LENGTH_KEY] ?? '',
          quality: row['Quality'] ?? '',
          url: links[0] ?? '',
          urls: links,
          subera: suberas[rowIdx]?.name,
          subera_note: suberas[rowIdx]?.note,
        });
      }
    }

    // Footer blocks (credits, editor lists, community rules — e.g. wolfgold,
    // dannybrowngold, chrisbrowngold) put free text in the Era column, which the
    // passes above turn into eras. Real eras have a header row (fileInfo) or at least
    // one song with a link, length, availability or quality; drop those that don't.
    for (const [eraName, era] of Object.entries(eras)) {
      if (era.fileInfo) continue;
      const songs: any[] = era.data['Unreleased Tracks'];
      if (!songs.some(s => s.url || s.track_length.trim() || s.available_length.trim() || s.quality.trim())) {
        delete eras[eraName];
      }
    }

    mergeHeaderBlocks(eras, songBlocks);

    // Eras come out in the sheet's own order.
    let orderedEras: Record<string, any> = eras;

    if (artist === 'yzygold' && !eras['Wolves']) {
      // Wolves has no sheet entry: add it right after Turbo Grafx 16 (its place in
      // the timeline). App.tsx only overwrites it if it's missing.
      const wolves = {
        name: 'Wolves',
        extra: '(Collaboration with Drake) (New Abu Dhabi, Calabasas Is The New Abu Dhabi)',
        data: { 'Main Tracks': [], 'Snippets & Leaks': [] },
      };
      const names = Object.keys(eras);
      const turbo = names.findIndex(n => /^turbo\s*grafi?x/i.test(n));
      names.splice(turbo === -1 ? names.length : turbo + 1, 0, 'Wolves');
      orderedEras = Object.fromEntries(names.map(n => [n, n === 'Wolves' ? wolves : eras[n]]));
    }

    const trackerData = {
      name: 'YZY Gold',
      tabs: ['eras'],
      current_tab: 'eras',
      eras: orderedEras,
    };

    return csvResponse(trackerData);
  } catch (err) {
    return new Response('Failed to build tracker data', { status: 500 });
  }
};
