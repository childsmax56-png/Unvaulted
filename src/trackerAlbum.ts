// Turns a Tracker comp's download folder into a list of songs for the shared
// player. Drive folders and Pixeldrain lists are read by
// /api/yedits-tracker-album; MEGA folders are read here, in the browser, since
// their files are decrypted here too (see player/megaStream.ts).
import type { Era, Song } from './types';
import { loadMegaFolder, findMegaNode, megaHandle, type MegaNode } from './player/megaStream';

export interface TrackerLinkLike { label: string; url: string }
export interface TrackerCompLike {
  id: string;
  name: string;
  era: string;
  artist: string;
  creators: string;
  image?: string;
  download: TrackerLinkLike[];
}

export type AlbumSource = { kind: 'drive' | 'pixeldrain' | 'mega'; url: string };

const AUDIO = /\.(mp3|m4a|flac|wav|ogg|opus|aac)$/i;
const MAX_SUBFOLDERS = 6;

// Drive starts fastest (streams with seeking). MEGA tracks download whole
// before they play but need nothing else; Pixeldrain only plays through the
// site's Pixeldrain proxy (it blocks hotlinks), so it is the last resort.
export function albumSource(comp: { download: TrackerLinkLike[] }): AlbumSource | null {
  const urls = comp.download.map(l => l.url);
  const drive = urls.find(u => /^https:\/\/drive\.google\.com\/drive\/(u\/\d+\/)?folders\//.test(u));
  if (drive) return { kind: 'drive', url: drive };
  for (const u of urls) {
    const mega = megaFolderUrl(u);
    if (mega) return { kind: 'mega', url: mega };
  }
  const pixel = urls.find(u => /^https:\/\/pixeldrain\.com\/l\//.test(u));
  if (pixel) return { kind: 'pixeldrain', url: pixel };
  return null;
}

// https://mega.nz/folder/<handle>#<key>[/folder/<subfolder>], from either link format.
function megaFolderUrl(u: string): string | null {
  const m = u.match(/^https:\/\/mega\.(?:nz|co\.nz|io)\/folder\/([A-Za-z0-9_-]+)#([A-Za-z0-9_-]+)(?:\/folder\/([A-Za-z0-9_-]+))?/)
    ?? u.match(/^https:\/\/mega\.(?:nz|co\.nz)\/#F!([A-Za-z0-9_-]+)!([A-Za-z0-9_-]+)(?:!([A-Za-z0-9_-]+))?/);
  return m ? `https://mega.nz/folder/${m[1]}#${m[2]}${m[3] ? `/folder/${m[3]}` : ''}` : null;
}

export interface AlbumTrack { title: string; file: string; url: string }
export interface Album { tracks: AlbumTrack[]; cover?: string }

const trackTitle = (file: string): string => {
  const base = file.replace(/\.[a-z0-9]+$/i, '').trim();
  return base.replace(/^(\d{1,2}[-.])?\d{1,3}\s*(?:[-._)]\s*|\s+)/, '').trim() || base;
};

const byName = <T extends { name?: string }>(a: T, b: T) =>
  (a.name ?? '').localeCompare(b.name ?? '', undefined, { numeric: true, sensitivity: 'base' });

async function megaAlbum(link: string): Promise<Album> {
  // megajs reads the shared folder itself; a link into one of its subfolders
  // is resolved by walking the tree. Tracks are addressed from the shared root.
  const [folderUrl, sub] = link.split('/folder/').length > 2
    ? [link.slice(0, link.lastIndexOf('/folder/')), link.slice(link.lastIndexOf('/folder/') + 8)]
    : [link, ''];
  const shared = await loadMegaFolder(folderUrl);
  const root: MegaNode | null = sub ? findMegaNode(shared, sub) : shared;
  if (!root) throw new Error('That MEGA subfolder was not found');
  let files = (root.children ?? []).filter(c => !c.directory);
  if (!files.some(f => AUDIO.test(f.name ?? ''))) {
    files = (root.children ?? []).filter(c => c.directory && !/\b(art|artwork|covers?|images?|scans?)\b/i.test(c.name ?? ''))
      .sort(byName).slice(0, MAX_SUBFOLDERS)
      .flatMap(d => (d.children ?? []).filter(c => !c.directory).sort(byName));
  } else {
    files.sort(byName);
  }
  const tracks = files.filter(f => AUDIO.test(f.name ?? '')).flatMap(f => {
    const handle = megaHandle(f);
    return handle ? [{ title: trackTitle(f.name!), file: f.name!, url: `${folderUrl}/file/${handle}` }] : [];
  });
  return { tracks };
}

const albums = new Map<string, Promise<Album>>();

export function loadAlbum(source: AlbumSource): Promise<Album> {
  const hit = albums.get(source.url);
  if (hit) return hit;
  const p = source.kind === 'mega'
    ? megaAlbum(source.url)
    : fetch(`/api/yedits-tracker-album?url=${encodeURIComponent(source.url)}`).then(async r => {
      const body = await r.json() as Album & { error?: string };
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      return body;
    });
  albums.set(source.url, p);
  p.catch(() => albums.delete(source.url));
  return p;
}

// Songs for audioStore.playSongList. The comp stands in as the "era" so the
// player shows its name and art.
export function albumSongs(comp: TrackerCompLike, album: Album): { songs: Song[]; era: Era } {
  const image = album.cover ?? comp.image ?? '';
  const era: Era = { name: comp.name, extra: comp.era, image, data: {} };
  const songs = album.tracks.map(t => ({
    name: t.title,
    extra: comp.creators.replace(/\n/g, ' '),
    url: t.url,
    image,
    realEra: era,
    artist: comp.artist,
  }) as Song);
  return { songs, era };
}
