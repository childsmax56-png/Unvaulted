// MEGA tracks for the shared player. MEGA files are end-to-end encrypted, so a
// track is downloaded and decrypted in the browser (megajs, loaded on first use)
// and played from a blob URL. Doing it here rather than on the server keeps
// MEGA's per-IP transfer quota on each listener instead of on the site.
//
// A track is addressed by MEGA's own folder-file link:
//   https://mega.nz/folder/<folderHandle>#<folderKey>/file/<nodeHandle>

const TRACK_URL = /^https:\/\/mega\.nz\/folder\/[A-Za-z0-9_-]+#[A-Za-z0-9_-]+\/file\/[A-Za-z0-9_-]+$/;
const MAX_CACHED = 4;

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg',
};

// An MP4 whose sample description is Apple Lossless: Chrome and Firefox can't
// decode it, Safari can. The 'alac' box sits in the moov atom, at either end.
function isAlac(data: Uint8Array): boolean {
  const has = (from: number, to: number) => {
    for (let i = Math.max(0, from); i < Math.min(data.length - 3, to); i++) {
      if (data[i] === 0x61 && data[i + 1] === 0x6c && data[i + 2] === 0x61 && data[i + 3] === 0x63) return true;
    }
    return false;
  };
  return has(0, 512 * 1024) || has(data.length - 512 * 1024, data.length);
}

export const isMegaTrackUrl = (url: string): boolean => TRACK_URL.test(url);

export const loadMega = () => import('megajs');

// Shared folders are read once per page load and reused for every track: MEGA
// rate-limits rapid folder requests from one IP (it answers ESID / -15), which
// re-reading the folder per track would run into mid-album.
export interface MegaNode {
  name?: string;
  size?: number;
  directory?: boolean;
  children?: MegaNode[];
  downloadId?: string | string[];
  downloadBuffer(opts: object): Promise<Uint8Array>;
}

export const megaHandle = (n: MegaNode) => Array.isArray(n.downloadId) ? n.downloadId[n.downloadId.length - 1] : n.downloadId;

const folders = new Map<string, Promise<MegaNode>>();
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function loadMegaFolder(folderUrl: string): Promise<MegaNode> {
  const hit = folders.get(folderUrl);
  if (hit) return hit;
  const p = (async () => {
    const { File } = await loadMega();
    for (let attempt = 0; ; attempt++) {
      try {
        return await File.fromURL(folderUrl).loadAttributes() as unknown as MegaNode;
      } catch (e) {
        if (attempt >= 2 || !/ESID|-15|EAGAIN|-3/.test(String(e))) throw e;
        await sleep(1500 * (attempt + 1));
      }
    }
  })();
  folders.set(folderUrl, p);
  p.catch(() => folders.delete(folderUrl));
  return p;
}

export function findMegaNode(n: MegaNode, handle: string): MegaNode | null {
  if (megaHandle(n) === handle) return n;
  for (const c of n.children ?? []) {
    const hit = megaHandle(c) === handle ? c : c.directory ? findMegaNode(c, handle) : null;
    if (hit) return hit;
  }
  return null;
}

// Most recent last; the oldest blob is revoked once more than MAX_CACHED are
// held (the playing track and the prefetched next one are always the newest).
const blobs = new Map<string, Promise<string>>();

export function megaTrackBlobUrl(url: string): Promise<string> {
  const hit = blobs.get(url);
  if (hit) {
    blobs.delete(url);
    blobs.set(url, hit);
    return hit;
  }
  const p = (async () => {
    const split = url.lastIndexOf('/file/');
    const folder = await loadMegaFolder(url.slice(0, split));
    const file = findMegaNode(folder, url.slice(split + 6));
    if (!file) throw new Error('This track is no longer in the MEGA folder');
    const data = await file.downloadBuffer({});
    const ext = (file.name ?? '').split('.').pop()?.toLowerCase() ?? '';
    if ((ext === 'm4a' || ext === 'mp4') && isAlac(data) && !document.createElement('audio').canPlayType('audio/mp4; codecs="alac"')) {
      throw new Error("This comp is Apple Lossless (ALAC), which this browser can't play. Try Safari, or download it.");
    }
    return URL.createObjectURL(new Blob([data], { type: MIME[ext] ?? 'audio/mpeg' }));
  })();
  blobs.set(url, p);
  p.catch(() => blobs.delete(url));
  while (blobs.size > MAX_CACHED) {
    const [oldest, op] = blobs.entries().next().value as [string, Promise<string>];
    blobs.delete(oldest);
    op.then(u => URL.revokeObjectURL(u), () => {});
  }
  return p;
}
