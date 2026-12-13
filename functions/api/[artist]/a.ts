import { parseCSV, csvResponse, splitCSVRows, joinCSVRows } from './_csvParser';
import { fetchTrackerCsv } from './_sheets';
import { resolveCommunityTracker, buildCommunityTrackerData } from './_community';
import { mapEraName } from './_eraNames';
import { classifySuberaRows } from '../../../src/suberas';

// Extract the URL from a Google Sheets HYPERLINK formula: =HYPERLINK("url","text") → url
function extractHyperlinkUrl(cell: string): string {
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

// Per-artist ERA_ORDER for artists whose CSVs have eras in the wrong order.
const ARTIST_ERA_ORDERS: Record<string, string[]> = {
  sosagold: [
    'Wiiic City', 'Drill', 'Finally Rich', 'Lean', 'Rehab', 'Xanax', 'Cappin', 'Turbo',
    'Glory University', 'Underwater', 'Almighty So 2 [V1]', '4EB',
  ],
  slimegold: [
    'I Came From Nothing', '1017 Thug', 'Black Portland', 'HiTunes [V1]', 'Metro Thuggin',
    'Rich Gang: Tha Tour Pt. 1', 'Rich Gang: Tha Tour Pt. 2', 'Barter 6', 'Hy!£UN35 [V2]',
    'Slime Season', 'Slime Season 2', 'MigoThuggin', 'ThuggaWapp', "I'm Up", 'Slime Season 3',
    'HiTunes [V3]', 'JEFFERY', 'BEAUTIFUL THUGGER GIRLS', 'Young Martha', 'SUPER SLIMEY',
    'Collaboration with 808 Mafia', 'Hy!£UN35 [V4]', 'Slime Language', 'Barter 7', 'Static',
    'Slime WRLD', 'So Much Fun', 'So Much Fun (Deluxe)', 'SUPER SLIMEY: SURFER EDITION',
    'Punk [V1]', 'Slime Language 2', 'Punk [V2]', 'Unknown (2022)', 'BUSINESS IS BUSINESS',
    'LOVE YOU LATER', 'Slime Sea4on', 'Edd, Ed n Eddy', 'UY SCUTI', 'Day Before Coachella', 'GØŁDMØÜFDÖG',
  ],
  mjgold: [
    'Got To Be There', 'Ben', 'Music & Me', 'Forever, Michael',
    'Off The Wall', 'Thriller', 'Bad', 'Dangerous',
    'HIStory: Past, Present, And Future: Book I', 'Blood On The Dance Floor: HIStory In The Mix',
    'Invincible', 'The Ultimate Collection', 'Post-Invincible', 'Thriller 25', 'This Is It',
    'Final sessions', 'Michael', 'Bad 25', 'XSCAPE', 'Thriller 40', 'Ongoing', 'Unclassified',
  ],
  mfgold: [
    'By All Means Necessary', 'Mr. Hood', 'BL_CK B_ST_RDS', 'Mental Illness',
    'Operation: Doomsday', '1999 - 2003', 'Vaudeville Villain', 'Take Me To Your Leader', 'Venomous Villain', 'Madvillainy', 'MM..FOOD',
    'The Mouse And The Mask', '2006 - 2008', 'Dilla-DOOM', 'Madvillainy 2', 'Special Herbs, Vols. 9 & 0',
    'BORN LIKE THIS', 'Swift & Changeable', 'Key to the Kuffs', 'DOOMYORKES', 'NehruvianDOOM',
    '2015 - 2017', 'Special Herbs 10', 'The Missing Notebook Rhymes', 'WestSide Doom', 'Czarface Meets Metal Face',
    'Flylo-DOOM', 'Super What?', 'Post Super What?', 'Unknown', 'Ongoing',
  ],
  aapgold: [
    'Pre-MDB', 'MDB', 'A$AP (2007-2009)', 'A$AP (Mob Collab)', 'A$AP (2010)', 'Untitled',
    'Untitled Mixtape with Seth Narley',
    'Rug Of War 1994', 'Purple Swag', 'Me, Myself & A$AP', 'Mouth Fulla Gold',
    'LIVE.LOVE.A$AP [V1]', 'LIVE.LOVE.A$AP [Promo CD]', 'LIVE.LOVE.A$AP [V2]', 'B.M.W', 'LIVE.LOVE.A$AP [Deluxe]',
    'Pre-LONG.LIVE.A$AP', 'LONG.LIVE.A$AP (with A$AP Mob) [V1]', 'Last Cab 2 Harlem [V2]', "Lord$ Never Worry", 'LONG.LIVE.A$AP',
    'Pre-AT.LONG.LAST.A$AP', 'BEAUTY AND THE BEAST: SLOWED DOWN SESSIONS, CHAPTER 1', 'L.O.R.D.',
    'AT.LONG.LAST.A$AP', 'Cozy Tapes Vol. 1: Friends -', 'Pre-TESTING', 'Wavy Wednesdays',
    'TESTING [V1]', 'Rocky Montana', 'DUMMY [V1]', 'Cozy Tapes Vol. 2: Too Cozy', 'DUMMIE [V2]', 'DUMMIE',
    'TESTING [V2]', 'TESTING [Deluxe]', 'TESTING [Chopped & Screwed]', 'Cozy Tapes Vol. 3 [V1]', 'WANG$AP', 'TESTING',
    'ALL $MILE$ [V1]', 'ALL $MILE$ [V2]', 'ALL $MILE$', 'Cozy Tapes Vol. 3 [V2]', 'THE GR1M [V1]',
    'Cozy Tapes Vol. 3 [V3]', 'GR1M [V2]', 'LIVE.LOVE.A$AP [Re-Release]', 'GR1M [V3]', "DON'T BE DUMB [V1]", 'A$AP JEAN',
    "DON'T BE DUMB [V2]", "DON'T BE DUMB [V3]", "DON'T BE DUMB [V4]", "DON'T BE DUMB",
    "DON'T BE DUMB [DISC 2]",
  ],
  colegold: [
    'Before The Come Up',
    'The Come Up',
    'The Warm Up',
    'Friday Night Lights',
    'Cole World: The Sideline Story',
    'Truly Yours',
    'Truly Yours 2',
    'Born Sinner',
    'Truly Yours 4',
    'Collaboration with Kendrick Lamar',
    'J. Cole x Chance Project',
    'Revenge of the Dreamers 2 [V1]',
    '2014 Forest Hills Drive',
    '4 Your Eyez Only',
    'The Fall-Off [V1]',
    'KOD',
    'The Off-Season',
    'Collaboration with JID',
    'Might Delete Later',
    'The Fall-Off [V2]',
    "It's A Boy",
    'Ongoing',
  ],
  dongold: [
    'Before Space Age Pimping',
    'Space Age Pimping Trilogy',
    'Pimp Olympics',
    'Life Before Death',
    'Playa Familia',
    'Playa Familia 2',
    'Donny Womack',
    'JACKBOYS',
    'Heaven Or Hell',
    'Escapism',
    'Life of a DON',
    'Love Sick',
    'Hardstone Psycho',
    'JACKBOYS 2',
    'OCTANE',
    'DT6',
  ],
  kdotgold: [
    'Y.H.N.I.C.',
    'Training Day',
    "No Sleep 'Til NYC",
    'C4',
    'The Kendrick Lamar EP',
    'Overly Dedicated',
    'Section.80',
    'Collaboration with J. Cole',
    'good kid, m.A.A.d city',
    'Tu Pimp A Caterpillar [V1]',
    'To Pimp A Butterfly',
    'untitled unmastered.',
    'DAMN.',
    'Black Panther: The Album',
    'Look Woman',
    'Everybody Sensitive [V1]',
    'Mr. Morale [V2]',
    'Mr. Morale [V3]',
    'Mr. Morale & The Big Steppers',
    'Drake vs. Kendrick Lamar',
    'GNX',
    'Rap Album',
    'Compton Cowboys',
    'Ongoing',
  ],
  uzigold: [
    'Purple Thoughtz',
    'Home Economic$',
    'The Real Uzi',
    '1017 vs. The World',
    'Luv Is Rage',
    'Lil Uzi Vert vs. The World',
    'Luv Is Rage 1.5',
    '2 Luv Is 2 Rage',
    'Barter 16',
    'The Perfect LUV Tape',
    'Luv Is Rage 2 [V1]',
    '16*29',
    'Lil Uzi Vert vs. The World 2 [V1]',
    'Luv Is Rage 2 [V2]',
    'Too Fast',
    'Tsunami Island',
    'Eternal Atake [V1]',
    'Eternal Atake [V2]',
    'Eternal Atake [V3]',
    'Baby Pluto Era',
    'Pluto x Baby Pluto',
    'Luv Is Rage 3 [V2]',
    'Eternal Atake 2',
    'Pink Tape [V1]',
    'Pink Tape [V2]',
    'Pink Tape [V3]',
    'RED & WHITE',
    'METROOOO PINK',
    'ALL WHITE',
    'Forever Young',
    'Super gëëky',
    'DPONTHEBEAT Vol 5',
    'W.H.2.U',
    'LP 5',
    'Ongoing',
  ],
  twizzygold: [
    'Lyfëstyle [V1]',
    'Different Creature',
    "I'm So Me",
    'Wake Up Call',
    'Up 2 Më [V1]',
    'Up 2 Më [V3]',
    'Alivë',
    'Hold Ön',
    '2093',
    'A DANGEROUS LYFE [V1]',
    'ADL [V2]',
    'ADL [V3]',
    'ADL',
    'ADL (Deluxe)',
    'AftërLyfe',
    'AftërLyfe (Deluxe)',
    '2 Alivë',
    '2 Alivë (Geëk Pack)',
    'DANGEROUS SUMMER',
    'Deep Blue $trips',
    'LYFESTYLE [V2]',
    'LYFESTYLE',
    'LYFESTYLE DIGITAL DELUXE',
    'Lyfë',
    'Trëndi',
    '4L',
    'Up 2 Më',
    'We Us',
    'DC2',
    'Elegance',
    'Super Sonic',
    'Super geëky',
    'Collaboration with 2kthagoon',
    'Collaboration with SwagHollywood',
    'Ongoing',
  ],
  dregold: [
    'N.W.A. And The Posse',
    'Straight Outta Compton',
    "100 Miles & Runnin'",
    'efiL4zaggiN',
    'The Chronic',
    'Helter Skelter',
    'The Chronic II',
    '2001',
    'Break Up To Make Up',
    'The Wash',
    'N.W.A. Reunion',
    'Detox [V1]',
    'Detox [V2]',
    'Detox [V3]',
    'Planets [V1]',
    'Detox [V4]',
    'Detox [V5]',
    'Compton',
    'Detox [V6]',
    'JESUS IS KING: The Dr. Dre Version',
    'Detox [V7]',
    'Missionary',
    'LP4',
    'Planets [V2]',
    'Ongoing',
  ],
  xgold: [
    'CD MIxtape',
    'XXX (UNMASTERED)',
    'Ice Hotel',
    'e.motion',
    'THE NOBODYS',
    'The Fall',
    '♡ ʳ ᵃ ʳ ᵉ ♡',
    'Heartbreak Hotel',
    'Red Light District',
    'Members Only Vol. 1',
    'Members Only Vol. 2',
    'KIDS',
    'IWABOS',
    'Bad Vibes Forever',
    'Death Note',
    'Members Only Vol. 3',
    'Revenge',
    'UGLY',
    '17',
    'A GHETTO CHRISTMAS CAROL',
    'I Need Jesus',
    '?',
    'SKINS',
    'Members Only Vol. 4',
    '? (Deluxe)',
    'Bad Vibes Forever (2019)',
    'LOOK AT ME: THE ALBUM',
    'LOOK AT ME: XXXTENTACION',
    'Ongoing',
    'Unknown',
  ],
  gorillazgold: [
    'Gorillaz',
    'G-Sides',
    'Laika Come Home',
    'Demon Days',
    'D-Sides',
    'Carousel',
    'Monkey - Journey To The West',
    'Plastic Beach',
    'The Fall',
    'HUMANZ',
    'The Now Now',
    'Song Machine, Season One: Strange Timez',
    'Meanwhile',
    'Cracker Island',
    'The Mountain',
  ],
  rihannagold: [
    'Music Of The Sun',
    'A Girl Like Me',
    'Good Girl Gone Bad',
    'Rated R',
    'Loud',
    'Talk That Talk',
    'Unapologetic',
    'ANTI',
    'R9 [V1]',
    'R9 [V2]',
  ],
};

// A file-counts label ("12 OG File(s)", "40 Full", "3 Snippet(s)") rather than a name.
const isCountsLabel = (s: string) => /^\d+\s+(OG|Full|Tagged|Partial|Snippets?|Stem|Unavailable)\b/i.test(s);

// Order eras by a fixed list, then slot each era the list doesn't name in right
// after the era it follows in the sheet (so a newly added era lands in place
// instead of at the end or being dropped).
function applyEraOrder(eras: Record<string, any>, order: string[]): Record<string, any> {
  const names = order.filter(n => eras[n]);
  const sheetOrder = Object.keys(eras);
  sheetOrder.forEach((name, i) => {
    if (names.includes(name)) return;
    const prev = sheetOrder.slice(0, i).reverse().find(n => names.includes(n));
    names.splice(prev ? names.indexOf(prev) + 1 : names.length, 0, name);
  });
  return Object.fromEntries(names.map(n => [n, eras[n]]));
}

// Words that say little about which era a name refers to.
const ERA_STOPWORDS = new Set(['the', 'and', 'with', 'collaboration', 'collaborations', 'feat', 'prod', 'exec', 'album', 'tape', 'vol']);
const eraWords = (s: string): Set<string> => new Set(
  s.toLowerCase().normalize('NFKD').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !ERA_STOPWORDS.has(w)),
);

// Some sheets title an era's header row differently from the Era column of its
// song rows (dregold header "Thanks To My Patients For Your Patience [V5]" over
// rows tagged "Thanks To My Patients For Your Patience"; wolfgold "Ill TV Cab
// Thief" over "III TV Cab Thief"). Without this the header becomes an empty era
// and the songs an era with no header (no file counts, description or cover),
// which the client hides. When a header has no songs of its own and exactly one
// song era fills its block, and the two names share a word (with the header's
// alt titles), merge them: the song-row name stays the era's name — the bundled
// configs, links and favorites key on it — and the header's name is kept in
// `aliases` so its live cover still matches (era-meta keys covers by header name).
function mergeHeaderBlocks(eras: Record<string, any>, songBlocks: Map<string, Map<string, number>>): void {
  const songCount = (e: any): number => (Object.values(e.data ?? {}) as unknown[]).reduce<number>((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
  const renames = new Map<string, string>(); // header name → song era name
  for (const [header, h] of Object.entries(eras)) {
    if (!h.fileInfo || songCount(h) > 0) continue;
    const fillers = [...songBlocks.entries()]
      .filter(([era, blocks]) => era !== header && eras[era] && !eras[era].fileInfo && blocks.size === 1 && blocks.has(header))
      .map(([era]) => era);
    if (fillers.length !== 1) continue;
    const songEra = fillers[0];
    const headerWords = eraWords(`${header} ${h.extra ?? ''}`);
    if (![...eraWords(songEra)].some(w => headerWords.has(w))) continue;
    const s = eras[songEra];
    eras[songEra] = { ...h, ...s, name: songEra, extra: h.extra, image: h.image, timeline: h.timeline, description: h.description, fileInfo: h.fileInfo, aliases: [header] };
    renames.set(header, songEra);
  }
  if (!renames.size) return;
  // Rebuild in sheet order: the merged era takes the header's position.
  const rebuilt: Record<string, any> = {};
  const moved = new Set(renames.values());
  for (const name of Object.keys(eras)) {
    const target = renames.get(name);
    if (target) rebuilt[target] = eras[target];
    else if (!moved.has(name)) rebuilt[name] = eras[name];
  }
  for (const k of Object.keys(eras)) delete eras[k];
  Object.assign(eras, rebuilt);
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
    const validEraNames = new Set<string>(); // raw CSV names AND mapped names
    for (const row of rows) {
      const eraField = row['Era'] ?? '';
      if (!eraField.includes('\n')) continue;
      const { name: eraName } = parseSongName(collapseSpaces(row[NAME_KEY] ?? ''));
      if (eraName && !isCountsLabel(eraName)) {
        validEraNames.add(eraName);
        // Also add the mapped name so song rows whose Era column uses the short name are found
        validEraNames.add(mapEraName(eraName));
      }
    }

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
        validEraNames.add(mapEraName(eraField));
      }
    }

    // Subera banners (blank Era, section title in Name) that split an era into parts.
    const { suberas } = classifySuberaRows(rows, { nameKey: NAME_KEY, notesKey: NOTES_KEY, mapEra: mapEraName });

    // Which era header each song era's rows sit under (see mergeHeaderBlocks).
    const songBlocks = new Map<string, Map<string, number>>();
    let currentHeader = '';

    // Second pass: build eras and songs, ignoring anything outside known eras.
    for (const [rowIdx, row] of rows.entries()) {
      const eraField = collapseSpaces(row['Era'] ?? '');
      const nameField = row[NAME_KEY] ?? '';

      if (eraField.includes('\n')) {
        // Era header row
        const { name: rawName, extra } = parseSongName(collapseSpaces(nameField));
        if (!rawName || !validEraNames.has(rawName)) continue;
        const eraName = mapEraName(rawName);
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
      } else if (eraField && (validEraNames.has(eraField.trim()) || validEraNames.has(mapEraName(eraField.trim())))) {
        // Regular song row — only if it belongs to a known era.
        // Also accept rows whose era maps to a known name (e.g. "THC: The High Chronical$" → "The High Chronical$").
        const eraName = mapEraName(eraField.trim());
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

    let orderedEras: Record<string, any>;

    if (artist === 'yzygold') {
      // Wolves has no CSV entry — seed it so the order list can place it correctly.
      // App.tsx will only overwrite this if it's missing, so pre-seeding keeps the position.
      if (!eras['Wolves']) {
        eras['Wolves'] = {
          name: 'Wolves',
          extra: '(Collaboration with Drake) (New Abu Dhabi, Calabasas Is The New Abu Dhabi)',
          data: { 'Main Tracks': [], 'Snippets & Leaks': [] },
        };
      }

      const ERA_ORDER = [
        'Before The College Dropout',
        'The College Dropout',
        'Late Registration',
        'Graduation',
        '808s & Heartbreak',
        'Good Ass Job',
        'My Beautiful Dark Twisted Fantasy',
        'Watch The Throne',
        'Cruel Summer',
        'Thank God For Drugs',
        'Yeezus',
        'Cruel Winter [V1]',
        'Yeezus 2',
        'So Help Me God',
        'SWISH',
        'The Life Of Pablo',
        'Cruel Winter [V2]',
        'Turbo Grafix 16',
        'Wolves',
        'LOVE EVERYONE',
        'DAYTONA',
        'ye',
        'KIDS SEE GHOSTS',
        'NASIR',
        'K.T.S.E.',
        'Good Ass Job (2018)',
        'Yandhi [V1]',
        'Yandhi [V2]',
        'JESUS IS KING',
        "God's Country",
        'JESUS IS KING: The Dr. Dre Version',
        'DONDA [V1]',
        'Donda [V2]',
        'Donda [V3]',
        'Donda 2',
        'WAR',
        'YEBU',
        'Bad Bitch Playbook',
        'VULTURES 1',
        'VULTURES 2',
        'The Elementary School Dropout',
        'VULTURES 3',
        'BULLY [V1]',
        'CUCK',
        'DONDA 2 (2025)',
        'NEVER STOP',
        'IN A PERFECT WORLD',
        'BULLY [V2]',
        'Ongoing',
      ];

      // Eras the sheet adds later ("Dreams Still Inspire") are kept, placed after the
      // era they follow in the sheet. Footer junk is already removed above, and the
      // client only shows eras with real songs.
      orderedEras = applyEraOrder(eras, ERA_ORDER);
    } else if (ARTIST_ERA_ORDERS[artist]) {
      // Artist-specific era ordering. Eras missing from the order list (the sheet added
      // or renamed them: aapgold "TESTING [V3]", sosagold "4NEM") are kept, not dropped.
      orderedEras = applyEraOrder(eras, ARTIST_ERA_ORDERS[artist]);
    } else {
      // For other artists, preserve CSV row order as-is.
      orderedEras = eras;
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
