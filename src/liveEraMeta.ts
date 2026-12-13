import { activeConfig } from './artists/activeConfig';
import { fetchEraMeta, type EraMeta } from './player/sheetCovers';
import { normKey, isRealSheetEra, configEraFor, type LiveEra } from './eraMatching';

// The tracker's live Google Sheet is the source of truth for its eras; the
// bundled artist config (src/artists/<slug>.ts) only fills in what a sheet
// doesn't carry (release dates, themes, disclaimers) and stands in when the
// sheet has nothing for a field:
//
//  - names: each era is named as the sheet's header row titles it. Config
//    entries for the same era under another spelling are re-keyed onto the
//    sheet's name (see configEraFor), and ERA_MAPPINGS is pointed at it, so the
//    Recent tab, local songs and saved links still land on the era.
//  - which eras / order: every real sheet era shows, in the sheet's order.
//  - file counts, subtitle, description: from the header row (a.ts).
//  - covers: the header row's in-cell image — from a.ts where the CSV carries it,
//    otherwise from /api/{slug}/era-meta (the sheet's htmlview), fetched after
//    the eras render since that page is big. The config's cover is the fallback.
//
// The config is copied-on-write (never mutated in place) because activeConfig
// shares its objects with ARTIST_REGISTRY, which other pages read.

type ErasMap = Record<string, LiveEra>;

const rekeyObj = <T,>(o: Record<string, T> | undefined, rk: (n: string) => string): Record<string, T> | undefined => {
  if (!o) return o;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(o)) {
    const nk = rk(k);
    // An entry already under the sheet's name wins over one re-keyed onto it.
    if (nk === k || !(nk in o)) out[nk] = v;
  }
  return out;
};

export function applyLiveEras(eras: ErasMap | undefined): void {
  if (!eras) return;
  const cfg = activeConfig;
  const sheetNames = Object.keys(eras).filter(n => n !== 'Recent Leaks');
  const onSheet = new Set(sheetNames);

  // 1. Match each sheet era to its config era, if any, and re-key the config.
  const configNames = new Set([
    ...Object.keys(cfg.ALBUM_RELEASE_DATES ?? {}),
    ...(cfg.HIDDEN_ALBUMS ?? []), ...(cfg.EXCLUDED_ALBUMS ?? []), ...(cfg.ART_ONLY_ALBUMS ?? []),
  ]);
  const rename = new Map<string, string>(); // config name → sheet name
  const claimed = new Set(sheetNames.filter(n => configNames.has(n)));
  for (const name of sheetNames) {
    if (configNames.has(name)) continue;
    const c = configEraFor(eras[name], cfg.ERA_MAPPINGS, configNames);
    if (c && !onSheet.has(c) && !claimed.has(c)) { rename.set(c, name); claimed.add(c); }
  }
  const rk = (n: string) => rename.get(n) ?? n;
  if (rename.size) {
    cfg.ALBUM_RELEASE_DATES = rekeyObj(cfg.ALBUM_RELEASE_DATES, rk)!;
    cfg.CUSTOM_IMAGES = rekeyObj(cfg.CUSTOM_IMAGES, rk)!;
    cfg.ALBUM_DESCRIPTIONS = rekeyObj(cfg.ALBUM_DESCRIPTIONS, rk)!;
    cfg.ALBUM_SONG_COUNTS = rekeyObj(cfg.ALBUM_SONG_COUNTS, rk)!;
    cfg.CUSTOM_ALBUM_INFO = rekeyObj(cfg.CUSTOM_ALBUM_INFO, rk)!;
    cfg.ERA_THEMES = rekeyObj(cfg.ERA_THEMES, rk)!;
    cfg.ERA_DISCLAIMERS = rekeyObj(cfg.ERA_DISCLAIMERS, rk);
    if (cfg.ALBUM_ORDER) cfg.ALBUM_ORDER = cfg.ALBUM_ORDER.map(rk);
    cfg.HIDDEN_ALBUMS = (cfg.HIDDEN_ALBUMS ?? []).map(rk);
    if (cfg.EXCLUDED_ALBUMS) cfg.EXCLUDED_ALBUMS = cfg.EXCLUDED_ALBUMS.map(rk);
    if (cfg.ART_ONLY_ALBUMS) cfg.ART_ONLY_ALBUMS = cfg.ART_ONLY_ALBUMS.map(rk);
    // getArtistName keys on era names too (Related eras); answer for the sheet
    // name as the config name did.
    const back = new Map([...rename].map(([c, s]) => [s, c]));
    const orig = ((cfg.getArtistName as any).__orig ?? cfg.getArtistName) as (n: string | undefined) => string;
    // Call with the config as `this`: some configs' getArtistName reads
    // this.ALBUM_RELEASE_DATES, and a bare call would leave `this` undefined.
    const wrapped = (n: string | undefined) => orig.call(cfg, n !== undefined ? back.get(n) ?? n : n);
    (wrapped as any).__orig = orig;
    cfg.getArtistName = wrapped;
  }
  // Every spelling that meant a config era, and every song-row spelling of a
  // sheet era, now leads to the sheet's name. An era the sheet titles with a
  // header row is never renamed away; a headerless one the config maps onto
  // another sheet era folds into it (App.tsx).
  const maps: Record<string, string> = {};
  for (const [k, v] of Object.entries(cfg.ERA_MAPPINGS ?? {})) maps[k] = rk(v);
  for (const [c, n] of rename) maps[c] = n;
  for (const name of sheetNames) {
    for (const a of eras[name].aliases ?? []) maps[a] = name;
    if (!eras[name].fileInfo) continue;
    for (const k of Object.keys(maps)) if (k.toLowerCase() === name.toLowerCase()) maps[k] = name;
  }
  cfg.ERA_MAPPINGS = maps;
  const foldsInto = (name: string): string | undefined => {
    const k = Object.keys(maps).find(m => m.toLowerCase() === name.toLowerCase());
    const t = k ? maps[k] : undefined;
    return t && t !== name && onSheet.has(t) ? t : undefined;
  };

  // 2. Register sheet eras the config doesn't know.
  const skip = new Set([...(cfg.HIDDEN_ALBUMS ?? []), ...(cfg.EXCLUDED_ALBUMS ?? []), 'Recent Leaks']);
  const dates = { ...cfg.ALBUM_RELEASE_DATES };
  const known = new Set(Object.keys(dates).map(normKey));
  for (const name of sheetNames) {
    const era = eras[name];
    if (name in dates || skip.has(name) || known.has(normKey(name)) || foldsInto(name) || !isRealSheetEra(era)) continue;
    dates[name] = '';
    known.add(normKey(name));
  }
  cfg.ALBUM_RELEASE_DATES = dates;

  // 3. Order: the sheet's. Config-only eras keep their place after the era they
  // followed in the config.
  const oldOrder = cfg.ALBUM_ORDER ?? Object.keys(dates);
  const order = sheetNames.filter(n => n in dates && !foldsInto(n));
  const inOrder = new Set(order);
  oldOrder.forEach((n, i) => {
    if (inOrder.has(n) || !(n in dates)) return;
    const prev = oldOrder.slice(0, i).reverse().find(p => inOrder.has(p));
    order.splice(prev ? order.indexOf(prev) + 1 : order.length, 0, n);
    inOrder.add(n);
  });
  for (const n of Object.keys(dates)) if (!inOrder.has(n)) order.push(n);
  cfg.ALBUM_ORDER = order;

  // 4. What the sheet says wins over the config.
  const live = sheetNames.map(n => eras[n]);
  const described = live.filter(e => e.description?.trim());
  if (described.length) {
    cfg.ALBUM_DESCRIPTIONS = { ...cfg.ALBUM_DESCRIPTIONS, ...Object.fromEntries(described.map(e => [e.name, e.description!.trim()])) };
  }
  const covered = live.filter(e => e.image);
  if (covered.length) {
    cfg.CUSTOM_IMAGES = { ...cfg.CUSTOM_IMAGES, ...Object.fromEntries(covered.map(e => [e.name, e.image!])) };
  }
  const counted = new Set(live.filter(e => (e.fileInfo ?? []).some(l => /^\d+\s+\S/.test(l))).map(e => e.name));
  if ([...counted].some(n => n in (cfg.CUSTOM_ALBUM_INFO ?? {}))) {
    cfg.CUSTOM_ALBUM_INFO = Object.fromEntries(Object.entries(cfg.CUSTOM_ALBUM_INFO).filter(([n]) => !counted.has(n)));
  }
}

// Fetch live era covers (+ descriptions for trackers whose a.ts CSV doesn't carry
// them) and merge into the config. Resolves true when anything changed, so the
// caller can re-render. Era names are matched loosely against the loaded eras.
export async function loadLiveEraArtwork(slug: string, eras: ErasMap | undefined): Promise<boolean> {
  let meta: Record<string, EraMeta>;
  try {
    meta = await fetchEraMeta(slug);
  } catch {
    return false;
  }
  if (activeConfig.slug !== slug || !eras) return false; // navigated away

  const mappings = activeConfig.ERA_MAPPINGS ?? {};
  const byNorm = new Map(Object.keys(eras).map(n => [normKey(n), n]));
  // a.ts keeps the sheet's header title as an alias when it merged a header into
  // a differently-named song era; era-meta keys covers by that header title.
  for (const [n, e] of Object.entries(eras)) {
    for (const a of e.aliases ?? []) if (!byNorm.has(normKey(a))) byNorm.set(normKey(a), n);
  }
  const resolve = (raw: string): string | undefined => {
    if (eras[raw]) return raw;
    const mapKey = Object.keys(mappings).find(k => k.toLowerCase() === raw.toLowerCase());
    if (mapKey && eras[mappings[mapKey]]) return mappings[mapKey];
    return byNorm.get(normKey(raw));
  };

  const images: Record<string, string> = {};
  const descriptions: Record<string, string> = {};
  for (const [raw, m] of Object.entries(meta)) {
    const name = resolve(raw);
    if (!name) continue;
    if (m.image) images[name] = m.image;
    if (m.description && !eras[name].description) descriptions[name] = m.description;
  }
  if (!Object.keys(images).length && !Object.keys(descriptions).length) return false;

  activeConfig.CUSTOM_IMAGES = { ...activeConfig.CUSTOM_IMAGES, ...images };
  if (Object.keys(descriptions).length) {
    activeConfig.ALBUM_DESCRIPTIONS = { ...activeConfig.ALBUM_DESCRIPTIONS, ...descriptions };
  }
  return true;
}
