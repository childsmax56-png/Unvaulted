// Live Remixes tab: a sheet-only tab (no committed snapshot) read at request
// time through the tab's htmlview (_sheetGrid.ts).
//
// Every tracker lays the tab out a little differently, so columns are found by
// their header text (Era | Name/Title | Notes | Artist(s)/Remixer(s) | Track
// Length | Leak/Release/File Date | Type | Streaming | Available Length /
// Availability / Portion | Quality | Link(s)), and the rows between songs are
// classified by what follows them:
//   - an era header (a "N Total Full …" stats cell, dated milestones, or a
//     title naming the next song's era) — its description/milestones go on that
//     era;
//   - a link-bearing row before the first song — a note for the whole tab
//     (e.g. a Spotify playlist of every remix);
//   - anything else is a section label. A label whose songs span more than one
//     era ("Official" / "Unofficial", "Funny Remixes") becomes a top-level part;
//     one inside a single era ("Full", "Snippets", the original song's name)
//     becomes a group within that era.

import { fetchSheetGrid, type GridCell, type GridRow } from './_sheetGrid';

// slug → [spreadsheet id or tracker-site origin, gid]
const REMIXES_SHEETS: Record<string, [string, string]> = {
  yegold: ['1shKl9S-r5d1vgzYGSEyWflyyn0LS_AKJ7Ydjsczbb0Y', '668545483'],
  yzygold: ['12nGHPPh5dVTfLuBLVQYzC3QgPxKfvp-jgCoNccvEasM', '666408894'],
  yelolgold: ['1wQ0WC0U9q10fLWpy9CO8YR128eE8msGXqtZI8_cNyTA', '666408894'],
  yecomgold: ['1JcJOHsNdCo7rBS6dbOUbBGjeq_CS8x0FqdW9_cnTozs', '666408894'],
  vampgold: ['1Irtfvymu26CShYowLMMfD-rM0o9CJqE6-BBSlYsAaF4', '575290721'],
  wolfgold: ['https://tylertracker.net', '1304908640'],
  aapgold: ['1rbt_VyQyHEfVRv_XmVBNrwMyF0uMx7FF-1T8-N0wf0E', '1209110168'],
  xgold: ['1vMEIba05N8zD2iSh_knAkAMzyrm9rtreu1NJeyNZj0I', '929866878'],
  shadygold: ['1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA', '1616279545'],
  fiftygold: ['1UBHQ067bIEDH3TapHIt3MCdwDNRe30Qv0VdBP9JLgFM', '910441802'],
  jayzgold: ['18GwItf2M92QimNMAbUCfFsxCkiHlkf8DPJPLWHAcoxQ', '1149341418'],
  coldplaygold: ['1i4xfiqtONMps_FL9n_2O5UmpKKio6HUCh5y6zQniyPk', '283080320'],
  daftpunkgold: ['1ua9PA27-_LdSddNcU5i4PsvrzI7NMLalsOsXlDTsjuw', '1660738601'],
};

export const hasLiveRemixes = (artist: string): boolean => artist in REMIXES_SHEETS;

type Field =
  | 'era' | 'name' | 'notes' | 'artist' | 'length' | 'date' | 'fileDate'
  | 'type' | 'streaming' | 'available' | 'quality' | 'links';

const HEADER_PATTERNS: [Field, RegExp][] = [
  ['era', /^era$/i],
  ['name', /^(name|title)$/i],
  ['notes', /^notes\b/i],
  ['artist', /^(artist|remixer)/i],
  ['length', /^(track )?length$/i],
  ['fileDate', /^file date$/i],
  ['date', /date/i],
  ['type', /^type$/i],
  ['streaming', /^streaming$/i],
  ['available', /^(available length|currently available|availability|portion)$/i],
  ['quality', /^quality$/i],
  ['links', /^link/i],
];

// jayzgold's htmlview has no header row; its columns match yzygold's.
const DEFAULT_COLUMNS: Partial<Record<Field, number>> = {
  era: 0, name: 1, notes: 2, artist: 3, available: 4, quality: 5, links: 6,
};

export interface Milestone { date: string; label: string }

export interface RemixSong {
  name: string;
  // Title lines after the first: features, producers, the original song.
  extra: string;
  notes: string;
  artist: string;
  length: string;
  date: string;
  fileDate: string;
  type: string;
  streaming: string;
  available: string;
  quality: string;
  links: string[];
}

export interface RemixGroup { title: string; description: string; songs: RemixSong[] }

export interface RemixEra {
  name: string;
  // The header's alternate titles ("(Chucky Era, Cash Carti Season [V1])").
  aka: string;
  // The era cell's fill colour in the sheet.
  color: string | null;
  stats: string;
  description: string;
  milestones: Milestone[];
  groups: RemixGroup[];
}

export interface RemixPart { title: string; eras: RemixEra[] }

export interface RemixNote { text: string; links: string[] }

export interface RemixesData {
  // Fields that at least one song fills, so the UI only shows real columns.
  fields: Field[];
  notes: RemixNote[];
  parts: RemixPart[];
}

const txt = (c: GridCell | undefined): string => (c?.text ?? '').trim();
const PLACEHOLDER = /^(n\/a|-|\?+|tba|unknown|link needed|info needed|none)$/i;
const val = (c: GridCell | undefined): string => {
  const t = txt(c);
  return PLACEHOLDER.test(t) ? '' : t;
};

const httpLinks = (c: GridCell | undefined): string[] => {
  const links = (c?.links ?? []).map(l => l.trim()).filter(l => /^https?:\/\//i.test(l));
  if (links.length) return [...new Set(links)];
  return [...new Set(txt(c).split(/\s+/).filter(l => /^https?:\/\//i.test(l)))];
};

const STATS = /^\d+\s+(total|og)\b/i;
const firstLine = (s: string) => s.split('\n')[0].trim();
const norm = (s: string) => firstLine(s).toLowerCase().replace(/[^a-z0-9$]+/g, '');

function parseMilestones(s: string): Milestone[] {
  const out: Milestone[] = [];
  for (const line of s.split('\n')) {
    const m = line.trim().match(/^\(([^)]*)\)\s*\((.*)\)$/);
    if (m) out.push({ date: m[1].trim(), label: m[2].trim() });
  }
  return out;
}

function findColumns(grid: GridRow[]): { cols: Partial<Record<Field, number>>; start: number } {
  for (const [i, r] of grid.slice(0, 6).entries()) {
    const cols: Partial<Record<Field, number>> = {};
    for (const [c, cell] of r.cells) {
      const h = firstLine(txt(cell));
      const hit = HEADER_PATTERNS.find(([f, re]) => re.test(h) && cols[f] === undefined);
      if (hit) cols[hit[0]] = c;
    }
    if (cols.era !== undefined && cols.name !== undefined) return { cols, start: i + 1 };
  }
  return { cols: DEFAULT_COLUMNS, start: 0 };
}

interface Divider {
  kind: 'header' | 'label';
  title: string;
  aka: string;
  stats: string;
  description: string;
  milestones: Milestone[];
}

type Item = { song: RemixSong; era: string; color: string | null; header: number; label: number };

export function buildRemixes(grid: GridRow[]): RemixesData {
  const { cols, start } = findColumns(grid);
  const cell = (r: GridRow, f: Field) => (cols[f] === undefined ? undefined : r.cells.get(cols[f]!));
  const eraCol = cols.era ?? 0;

  const notes: RemixNote[] = [];
  const dividers: Divider[] = [];
  const pending: GridRow[] = [];
  const items: Item[] = [];
  let header = -1;
  let label = -1;

  const isSong = (r: GridRow) => {
    const era = txt(cell(r, 'era'));
    return !!era && !STATS.test(era) && !!txt(cell(r, 'name'));
  };
  const body = grid.slice(start);

  // Does the sheet head its eras with a bare era-name row (daftpunkgold's
  // "Homework")? Then a lone name-only row where the era changes is a header
  // too, even when its title differs from the era cell ("Human After All" over
  // "HAA"). Sheets without them (yegold) use such rows as section labels.
  const songEras = new Set(body.filter(isSong).map(r => norm(txt(cell(r, 'era')))));
  const nameHeaders = body.some(r => !isSong(r) && songEras.has(norm(txt(cell(r, 'name')))));

  // Classify the rows seen since the last song, now that the next song's era
  // is known.
  const flush = (nextEra: string | null) => {
    const prevEra = items.length ? items[items.length - 1].era : null;
    const filled = pending.filter(r => [...r.cells.values()].some(c => txt(c)));
    for (const row of pending) {
      const texts = [...row.cells.entries()].map(([c, v]) => [c, txt(v)] as const).filter(([, t]) => t);
      if (!texts.length) continue;
      const links = [...row.cells.values()].flatMap(c => httpLinks(c));
      if (!items.length && links.length) {
        notes.push({ text: texts.map(([, t]) => t).join('\n'), links });
        continue;
      }
      const stats = txt(row.cells.get(eraCol));
      const nameText = txt(cell(row, 'name'));
      const others = texts.filter(([c]) => c !== eraCol && c !== cols.name).map(([, t]) => t);
      const milestones = others.flatMap(parseMilestones);
      const title = nameText || others.shift() || '';
      const description = others.filter(t => !parseMilestones(t).length).join('\n\n');
      const isHeader = STATS.test(stats) || milestones.length > 0
        || (!!nameText && nextEra !== null && norm(nameText) === norm(nextEra))
        || (nameHeaders && !!nameText && texts.length === 1 && filled.length === 1
          && nextEra !== null && prevEra !== null && norm(nextEra) !== norm(prevEra));
      const [first, ...rest] = title.split('\n').map(l => l.trim()).filter(Boolean);
      const d: Divider = {
        kind: isHeader ? 'header' : 'label',
        title: isHeader ? (first ?? '') : title,
        aka: isHeader ? rest.map(l => l.replace(/^\((.*)\)$/, '$1')).join(' · ') : '',
        stats: STATS.test(stats) ? stats : '',
        description,
        milestones,
      };
      dividers.push(d);
      if (isHeader) { header = dividers.length - 1; label = -1; } else label = dividers.length - 1;
    }
    pending.length = 0;
  };

  for (const r of body) {
    if (!isSong(r)) { pending.push(r); continue; }
    const era = firstLine(txt(cell(r, 'era'))).replace(/\s+/g, ' ');
    flush(era);
    const [name, ...extra] = txt(cell(r, 'name')).split('\n').map(l => l.trim()).filter(Boolean);
    items.push({
      era,
      color: cell(r, 'era')?.fill ?? null,
      header,
      label,
      song: {
        name: name ?? '',
        extra: extra.join(' '),
        notes: val(cell(r, 'notes')),
        artist: val(cell(r, 'artist')).split('\n').map(s => s.trim()).filter(Boolean).join(', '),
        length: val(cell(r, 'length')),
        date: val(cell(r, 'date')),
        fileDate: val(cell(r, 'fileDate')),
        type: val(cell(r, 'type')),
        streaming: val(cell(r, 'streaming')),
        available: val(cell(r, 'available')),
        quality: val(cell(r, 'quality')),
        links: httpLinks(cell(r, 'links')),
      },
    });
  }

  // A label is a top-level part when its songs span more than one era — only
  // in sheets without era headers (yegold's "Official" / "Unofficial");
  // elsewhere a label is always a group inside the current era.
  const hasHeaders = dividers.some(d => d.kind === 'header');
  const labelEras = new Map<number, Set<string>>();
  for (const it of items) {
    if (it.label < 0) continue;
    if (!labelEras.has(it.label)) labelEras.set(it.label, new Set());
    labelEras.get(it.label)!.add(it.era);
  }
  const isPart = (l: number) => !hasHeaders && l >= 0 && (labelEras.get(l)?.size ?? 0) > 1;

  const parts: RemixPart[] = [];
  let part: RemixPart | null = null;
  let partLabel = -2;
  let era: RemixEra | null = null;
  let eraKey = '';
  let group: RemixGroup | null = null;
  let groupLabel = -2;
  const usedHeaders = new Set<number>();
  for (const it of items) {
    const pl = isPart(it.label) ? it.label : -1;
    if (!part || pl !== partLabel) {
      part = { title: pl >= 0 ? dividers[pl].title : '', eras: [] };
      parts.push(part);
      partLabel = pl;
      era = null;
    }
    const key = `${it.era}\u0000${it.header}`;
    if (!era || key !== eraKey) {
      const h = it.header >= 0 ? dividers[it.header] : null;
      // Only the first block after a header carries its details.
      const own = !!h && !usedHeaders.has(it.header);
      usedHeaders.add(it.header);
      era = {
        // The header's own title when it has one ("Human After All" over
        // "HAA", "AT.LONG.LAST.A$AP" over a hand-wrapped era cell); stats
        // headers name the project, not the era ("Ye - DONDA").
        name: own && h!.title && !h!.stats ? h!.title : it.era,
        aka: own ? h!.aka : '',
        color: it.color,
        stats: own ? h!.stats : '',
        description: own ? h!.description : '',
        milestones: own ? h!.milestones : [],
        groups: [],
      };
      part.eras.push(era);
      eraKey = key;
      group = null;
    }
    const gl = isPart(it.label) ? -1 : it.label;
    if (!group || gl !== groupLabel) {
      group = { title: gl >= 0 ? dividers[gl].title : '', description: gl >= 0 ? dividers[gl].description : '', songs: [] };
      era.groups.push(group);
      groupLabel = gl;
    }
    group.songs.push(it.song);
  }

  const fields = (Object.keys(cols) as Field[]).filter(f =>
    f !== 'era' && f !== 'name' && items.some(it => {
      const v = it.song[f as keyof RemixSong];
      return Array.isArray(v) ? v.length > 0 : !!v;
    }),
  );
  return { fields, notes, parts };
}

export async function fetchLiveRemixes(artist: string): Promise<RemixesData> {
  const [sheetId, gid] = REMIXES_SHEETS[artist];
  return buildRemixes(await fetchSheetGrid(sheetId, gid));
}
