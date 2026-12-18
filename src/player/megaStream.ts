// MEGA tracks for the shared player. MEGA files are end-to-end encrypted, so
// they are decrypted in the browser, never on the server: that keeps MEGA's
// per-IP transfer quota on each listener instead of on the site.
//
// Folders are read with megajs (loaded on first use). Playback then goes
// through the service worker (public/sw.js, /__mega-stream/), which decrypts
// each byte range as it downloads, so a track starts at once and can seek.
// Where no service worker can run (some in-app web views, private modes), the
// whole track is downloaded and decrypted first and played from a blob URL.
//
// A track is addressed by MEGA's own folder-file link:
//   https://mega.nz/folder/<folderHandle>#<folderKey>/file/<nodeHandle>

const TRACK_URL = /^https:\/\/mega\.nz\/folder\/[A-Za-z0-9_-]+#[A-Za-z0-9_-]+\/file\/[A-Za-z0-9_-]+$/;
const MAX_CACHED = 4;

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg',
};

const ALAC_ERROR = "This comp is Apple Lossless (ALAC), which this browser can't play. Try Safari, or download it.";
const ALAC_PROBE = 512 * 1024;

const hasAlacBox = (data: Uint8Array): boolean => {
  for (let i = 0; i < data.length - 3; i++) {
    if (data[i] === 0x61 && data[i + 1] === 0x6c && data[i + 2] === 0x61 && data[i + 3] === 0x63) return true;
  }
  return false;
};

const canPlayAlac = () => !!document.createElement('audio').canPlayType('audio/mp4; codecs="alac"');
const isMp4 = (name: string) => /\.(m4a|mp4)$/i.test(name);

// An MP4 whose sample description is Apple Lossless: Chrome and Firefox can't
// decode it, Safari can. The 'alac' box sits in the moov atom, which is at
// either end of the file, so only the two ends are read.
async function looksAlac(file: MegaNode): Promise<boolean> {
  const size = file.size ?? 0;
  if (!size) return false;
  if (size <= ALAC_PROBE * 2) return hasAlacBox(await file.downloadBuffer({}));
  if (hasAlacBox(await file.downloadBuffer({ start: 0, end: ALAC_PROBE - 1 }))) return true;
  return hasAlacBox(await file.downloadBuffer({ start: size - ALAC_PROBE, end: size - 1 }));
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
  key?: Uint8Array | null;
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

function splitTrackUrl(url: string) {
  const split = url.lastIndexOf('/file/');
  const folderUrl = url.slice(0, split);
  return { folderUrl, folderHandle: folderUrl.match(/\/folder\/([A-Za-z0-9_-]+)#/)![1], handle: url.slice(split + 6) };
}

async function trackNode(url: string): Promise<MegaNode> {
  const { folderUrl, handle } = splitTrackUrl(url);
  const file = findMegaNode(await loadMegaFolder(folderUrl), handle);
  if (!file) throw new Error('This track is no longer in the MEGA folder');
  return file;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Resolves true once public/sw.js controls this page. It is registered here
// for anyone who plays a MEGA track (it is otherwise only registered for push
// alerts); it has no effect on any request but /__mega-stream/.
let workerReady: Promise<boolean> | null = null;

function streamingWorker(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return Promise.resolve(false);
  workerReady ??= (async () => {
    const sw = navigator.serviceWorker;
    if (!sw.controller) {
      if (!(await sw.getRegistration('/'))) await sw.register('/sw.js');
      await sw.ready;
      // The worker claims open pages when it activates; wait briefly for that.
      if (!sw.controller) {
        await new Promise<void>(resolve => {
          const t = setTimeout(resolve, 3000);
          sw.addEventListener('controllerchange', () => { clearTimeout(t); resolve(); }, { once: true });
        });
      }
    }
    return !!sw.controller;
  })().catch(() => false);
  return workerReady;
}

// The URL the player should load for a MEGA track.
export async function megaTrackStreamUrl(url: string): Promise<string> {
  const file = await trackNode(url);
  const name = file.name ?? '';
  if (isMp4(name) && !canPlayAlac() && await looksAlac(file)) throw new Error(ALAC_ERROR);
  if (file.key?.length === 32 && await streamingWorker()) {
    const { folderHandle, handle } = splitTrackUrl(url);
    return `/__mega-stream/${folderHandle}/${handle}?k=${b64url(file.key)}&n=${encodeURIComponent(name)}`;
  }
  return megaTrackBlobUrl(url);
}

// Fallback: most recent last; the oldest blob is revoked once more than MAX_CACHED are
// held (the playing track and the prefetched next one are always the newest).
const blobs = new Map<string, Promise<string>>();

function megaTrackBlobUrl(url: string): Promise<string> {
  const hit = blobs.get(url);
  if (hit) {
    blobs.delete(url);
    blobs.set(url, hit);
    return hit;
  }
  const p = (async () => {
    const file = await trackNode(url);
    const data = await file.downloadBuffer({});
    const ext = (file.name ?? '').split('.').pop()?.toLowerCase() ?? '';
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
