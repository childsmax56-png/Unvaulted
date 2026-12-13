// Live Samples tab: a sheet-only tab (no committed snapshot) read at request
// time through the tab's htmlview (_sheetGrid.ts), so download-disabled sheets
// work too.
//
// Each tracker lays the tab out a little differently, so columns are found by
// their header text:
//   Era | Name / Song Name | Sample(s) / Presets / Samples | (Sample) Type |
//   Notes | BPM | Key | Appears At (Song) | Appears At (Sample) | Link(s)
// and rows are classified as:
//   - a song: era + name filled;
//   - a continuation: no era/name but a sample — another sample of the song
//     above (aapgold lists one sample per row);
//   - an era header: a "(2010 - 2011)" date range in the era column, or a
//     "N Total …" stats cell — its other cells describe the next era;
//   - anything else with text: a section label ("Unreleased", "EP Tracks").

import { fetchSheetGrid, type GridCell, type GridRow } from './_sheetGrid';

// slug → [spreadsheet id, Samples tab gid]
const SAMPLES_SHEETS: Record<string, [string, string]> = {
  aapgold: ['1rbt_VyQyHEfVRv_XmVBNrwMyF0uMx7FF-1T8-N0wf0E', '263922695'],
  coldplaygold: ['1i4xfiqtONMps_FL9n_2O5UmpKKio6HUCh5y6zQniyPk', '1223476677'],
  deathgripsgold: ['1Eh-9UyWUtyEpi_ELEhq5pD41ivFJHuQcvz2wFR2ml9g', '1417379449'],
  jpegmafiagold: ['1IhfNqEOtwczA6JH52gv2feerMqlJEbaDV4bxaIr7gkI', '1549737153'],
  mjgold: ['1i59TKrIZ1OvFFPJFuOMw1VXlvyzaVOH0Wb0vVJp9BTw', '1119432310'],
  promogold: ['1zKk5p9lDA40p0EXrvtfNTyUzUTVUW1kCpqy7BF0WyWo', '1376607569'],
  shadygold: ['1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA', '1100223101'],
  travisgold: ['18Ht_QECCPW3zPkuBmGeJDTRMjFEinRlWyAtbkBivjPo', '1710893830'],
  twizzygold: ['1FUzAZyTCgFTVxQ--qbCAS2bUk4dsAw6ASxwjURPHbyI', '1886173549'],
  weekndgold: ['1luU-KL_vKt72goUpSO2F0qMvXyqaT_q8VwYNjPeLgTg', '1011412601'],
  xgold: ['1vMEIba05N8zD2iSh_knAkAMzyrm9rtreu1NJeyNZj0I', '1078286607'],
  yecomgold: ['1JcJOHsNdCo7rBS6dbOUbBGjeq_CS8x0FqdW9_cnTozs', '1376607569'],
  yegold: ['1shKl9S-r5d1vgzYGSEyWflyyn0LS_AKJ7Ydjsczbb0Y', '1376607569'],
  yzygold: ['12nGHPPh5dVTfLuBLVQYzC3QgPxKfvp-jgCoNccvEasM', '1376607569'],
};

export const hasLiveSamples = (artist: string): boolean => artist in SAMPLES_SHEETS;

type Field = 'era' | 'name' | 'sample' | 'type' | 'notes' | 'bpm' | 'key' | 'songAt' | 'sampleAt' | 'links';

// Order matters: "Sample Type" must hit `type` before `sample` sees it.
const HEADER_PATTERNS: [Field, RegExp][] = [
  ['era', /^era$/i],
  ['name', /^(song )?(name|title)$/i],
  ['type', /^(sample )?type$/i],
  ['sample', /^(presets\s*\/\s*)?samples?$/i],
  ['notes', /^notes\b/i],
  ['bpm', /^bpm$/i],
  ['key', /^key$/i],
  ['songAt', /^appears at\b.*\bsong\b/is],
  ['sampleAt', /^appears at\b.*\bsample\b/is],
  ['links', /^link/i],
];

export interface SampleSource {
  // "Artist - Track" as the sheet writes it.
  source: string;
  // "Main Sample", "Vocal Sample", "Interpolation", …
  type: string;
  songAt: string;
  sampleAt: string;
  link: string;
}

export interface SampledSong {
  name: string;
  // Title lines after the first: features, producers, alternate titles.
  extra: string;
  section: string;
  bpm: string;
  key: string;
  notes: string;
  samples: SampleSource[];
  links: string[];
}

export interface SampleEra {
  name: string;
  description: string;
  songs: SampledSong[];
}

export interface SamplesData {
  notes: string[];
  eras: SampleEra[];
}

const txt = (c: GridCell | undefined): string => (c?.text ?? '').trim();
const PLACEHOLDER = /^(n\/a|-|\?+|tba|unknown|link needed|source needed|info needed|none)$/i;
const val = (c: GridCell | undefined): string => {
  const t = txt(c);
  return PLACEHOLDER.test(t) ? '' : t;
};
const lines = (s: string): string[] => s.split('\n').map(l => l.trim()).filter(Boolean);
const firstLine = (s: string) => s.split('\n')[0].trim();

const httpLinks = (c: GridCell | undefined): string[] => {
  const links = (c?.links ?? []).map(l => l.trim()).filter(l => /^https?:\/\//i.test(l));
  if (links.length) return [...new Set(links)];
  return [...new Set(txt(c).split(/\s+/).filter(l => /^https?:\/\//i.test(l)))];
};

const ERA_HEADER = /^\(.*\)$|^\d+\s+(total|og)\b/is;
// Short notes that only name how each sample is used ("Main Sample",
// "Interpolation\nMain Sample") — paired line by line with the samples.
const TYPE_WORD = /\b(samples?|interpolat\w*|elements?|cover|loops?|chops?|reference|fx|replay|re-?recorded|bass|drums?|vocals?|melody|intro|outro|hook|chorus|lyrical|remix of|unknown)\b/i;
const isTypeLine = (l: string) => l.length <= 32 && TYPE_WORD.test(l) && !/ - | by /i.test(l);

function findColumns(grid: GridRow[]): { cols: Partial<Record<Field, number>>; start: number } | null {
  for (const [i, r] of grid.slice(0, 6).entries()) {
    const cols: Partial<Record<Field, number>> = {};
    for (const [c, cell] of r.cells) {
      const t = txt(cell);
      const h = firstLine(t);
      const hit = HEADER_PATTERNS.find(([f, re]) => (f === 'songAt' || f === 'sampleAt' ? re.test(t) : re.test(h)) && cols[f] === undefined);
      if (hit) cols[hit[0]] = c;
    }
    if (cols.era !== undefined && cols.name !== undefined) {
      // xgold heads its sample column "Notes" next to a "Sample Type" column.
      if (cols.sample === undefined && cols.notes !== undefined) {
        cols.sample = cols.notes;
        delete cols.notes;
      }
      return { cols, start: i + 1 };
    }
  }
  return null;
}

// "Nancy Sinatra - Lightning's Girl - (Main Sample)" / "… (Vocal Sample)" →
// source + type, when the type is written inline.
function splitInlineType(line: string): [string, string] {
  const m = line.match(/^(.*?)\s*(?:-\s*)?\(([^()]*(?:sample|interpolation|sound ?fx|elements?|cover|loop)[^()]*)\)\s*$/i);
  return m ? [m[1].trim(), m[2].trim()] : [line, ''];
}

function buildSources(sample: string, type: string, notes: string, songAt: string, sampleAt: string, links: string[]): { sources: SampleSource[]; notes: string } {
  const srcLines = lines(sample);
  let typeLines = lines(type);
  let restNotes = notes;
  // No type column: notes that are nothing but usage labels are the types.
  if (!typeLines.length && notes) {
    const nl = lines(notes);
    // Only when they pair up; otherwise they stay as notes.
    if (nl.length && nl.every(isTypeLine) && (nl.length === srcLines.length || srcLines.length === 1)) {
      typeLines = nl;
      restNotes = '';
    }
  }
  const sources = srcLines.map((line, i) => {
    const [source, inline] = splitInlineType(line);
    return {
      source,
      type: inline || (typeLines.length === srcLines.length ? typeLines[i] : srcLines.length === 1 ? typeLines.join(' / ') : ''),
      songAt: srcLines.length === 1 ? songAt : '',
      sampleAt: srcLines.length === 1 ? sampleAt : '',
      link: links.length === srcLines.length ? links[i] : srcLines.length === 1 ? (links[0] ?? '') : '',
    };
  });
  return { sources, notes: restNotes };
}

export function buildSamples(grid: GridRow[]): SamplesData {
  const found = findColumns(grid);
  if (!found) return { notes: [], eras: [] };
  const { cols, start } = found;
  const cell = (r: GridRow, f: Field) => (cols[f] === undefined ? undefined : r.cells.get(cols[f]!));

  // The htmlview leaves out cells covered by a merged (rowspan) Era / Name cell
  // above, so those rows start at column 0 (aapgold's extra-sample rows). Line
  // a short row back up with the header's right edge. Width counts every <td>,
  // blank ones too — a row that merely ends in empty cells isn't short.
  const widthOf = (r: GridRow) => r.width ?? Math.max(-1, ...r.cells.keys()) + 1;
  const width = widthOf(grid[start - 1]);
  const rows = grid.slice(start).map(r => {
    const rowWidth = widthOf(r);
    const shift = r.cells.size && rowWidth > 0 ? width - rowWidth : 0;
    if (shift <= 0) return r;
    return { n: r.n, cells: new Map([...r.cells].map(([c, v]) => [c + shift, v])) };
  });

  const notes: string[] = [];
  const eras: SampleEra[] = [];
  let era: SampleEra | null = null;
  let section = '';
  let pendingDescription = '';
  let last: SampledSong | null = null;

  for (const r of rows) {
    const eraText = txt(cell(r, 'era'));
    const nameText = txt(cell(r, 'name'));
    const sampleText = val(cell(r, 'sample'));

    if (eraText && ERA_HEADER.test(eraText)) {
      // Era header: its other cells ("Main DAW: Ableton Live", project notes)
      // describe the era that follows.
      const others = [...r.cells.entries()]
        .filter(([c]) => c !== cols.era && c !== cols.name)
        .map(([, v]) => txt(v)).filter(Boolean);
      pendingDescription = [eraText.replace(/^\((.*)\)$/s, '$1'), ...others].join('\n\n');
      section = '';
      last = null;
      continue;
    }

    if (eraText && nameText && !/^presets\s*\|/i.test(eraText)) {
      const eraName = firstLine(eraText).replace(/\s+/g, ' ');
      if (!era || era.name !== eraName) {
        era = { name: eraName, description: pendingDescription, songs: [] };
        eras.push(era);
        pendingDescription = '';
      }
      const [name, ...extra] = lines(nameText);
      const links = httpLinks(cell(r, 'links'));
      const built = buildSources(sampleText, val(cell(r, 'type')), val(cell(r, 'notes')), val(cell(r, 'songAt')), val(cell(r, 'sampleAt')), links);
      last = {
        name: name ?? '',
        extra: extra.join(' '),
        section,
        bpm: val(cell(r, 'bpm')),
        key: val(cell(r, 'key')),
        notes: built.notes,
        samples: built.sources,
        links,
      };
      era.songs.push(last);
      continue;
    }

    if (!eraText && !nameText && sampleText && last) {
      // Another sample for the song above.
      const links = httpLinks(cell(r, 'links'));
      const built = buildSources(sampleText, val(cell(r, 'type')), val(cell(r, 'notes')), val(cell(r, 'songAt')), val(cell(r, 'sampleAt')), links);
      last.samples.push(...built.sources);
      for (const l of links) if (!last.links.includes(l)) last.links.push(l);
      if (built.notes) last.notes = [last.notes, built.notes].filter(Boolean).join('\n');
      continue;
    }

    const texts = [...r.cells.values()].map(txt).filter(Boolean);
    if (!texts.length) continue;
    if (!eras.length && texts.join(' ').length > 60) { notes.push(texts.join('\n')); continue; }
    // Section label ("Unreleased", "EP Tracks", "Before Mouth Fulla Gold").
    section = texts[0].replace(/\s+/g, ' ');
    last = null;
  }

  return { notes, eras: eras.filter(e => e.songs.length) };
}

export async function fetchLiveSamples(artist: string): Promise<SamplesData> {
  const [sheetId, gid] = SAMPLES_SHEETS[artist];
  return buildSamples(await fetchSheetGrid(sheetId, gid));
}
