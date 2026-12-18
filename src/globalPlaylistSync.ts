// Cloud sync for the global (cross-tracker) playlists.
//
// Mirrors src/dataSync.ts but targets the single global endpoint
// `GET/PUT /api/playlists` (functions/api/playlists.ts) instead of the
// per-tracker `/api/sync/{slug}`. Local state stays the source of truth for the
// UI; this pushes it up (debounced) on change and pulls it down on load so a
// signed-in user sees the same playlists on any device.
import type { UserPlaylist } from './types';
import { mergePlaylists, type SyncBase } from './playlistMerge';

const VG_API = '';
const TOKEN_KEY = 'vg_token';
export const GLOBAL_PLAYLISTS_KEY = 'vg_global_playlists';
const PUSH_DEBOUNCE_MS = 1200;

function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function isSyncLoggedIn(): boolean {
  return !!getToken();
}

function readLocal(): UserPlaylist[] {
  try {
    const raw = localStorage.getItem(GLOBAL_PLAYLISTS_KEY);
    return raw ? (JSON.parse(raw) as UserPlaylist[]) : [];
  } catch {
    return [];
  }
}

// What this device and the account last agreed on. Comparing against it tells an
// edit made here from one made on another device, so neither gets lost.
const BASE_KEY = 'vg_global_playlists_base';

function currentUserId(): string {
  try {
    const u = JSON.parse(localStorage.getItem('vg_user') || 'null') as { id?: string } | null;
    return u?.id ?? getToken() ?? '';
  } catch {
    return getToken() ?? '';
  }
}

function readBase(): SyncBase | null {
  try { return JSON.parse(localStorage.getItem(BASE_KEY) || 'null') as SyncBase | null; } catch { return null; }
}

// Embedded song objects and covers are only needed for telling edits apart, so
// the base keeps the light fields.
function writeBase(playlists: UserPlaylist[]): void {
  const base: SyncBase = {
    user: currentUserId(),
    playlists: playlists.map(p => ({
      id: p.id, name: p.name, cover: p.cover,
      songs: p.songs.map(s => ({ songName: s.songName, eraName: s.eraName, url: s.url })),
    })),
  };
  try { localStorage.setItem(BASE_KEY, JSON.stringify(base)); } catch { /* storage full: next sync merges without it */ }
}

// `pulled` gates pushing so a fresh device's empty localStorage can't wipe cloud
// data before the first pull. Keyed by token so switching accounts (sign out →
// sign in) is treated as un-pulled until the new account's data is fetched.
const pulled = new Set<string>();
let lastSnapshot = '';
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pulling: Promise<void> | null = null;

// The embedded song object stays on the device; the server has no column for it.
const forCloud = (playlists: UserPlaylist[]) => JSON.stringify({
  playlists: playlists.filter(p => !p.readonly).map(p => ({
    id: p.id, name: p.name, cover: p.cover,
    songs: p.songs.map(({ songName, eraName, url, tracker, image, artist }) => ({ songName, eraName, url, tracker, image, artist })),
  })),
});

async function pushNow(): Promise<void> {
  const token = getToken();
  if (!token) return;
  // Signed in after the page loaded: fetch the account's playlists first. The
  // pull pushes anything that only exists here.
  if (!pulled.has(token)) { await pullGlobalPlaylists(); return; }
  const local = readLocal();
  const snapshot = forCloud(local);
  if (snapshot === lastSnapshot) return;
  try {
    const res = await fetch(`${VG_API}/api/playlists`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: snapshot,
    });
    if (res.ok && getToken() === token) { lastSnapshot = snapshot; writeBase(local); }
  } catch {
    // Best-effort: a failed push retries on the next local change.
  }
}

export function scheduleGlobalPlaylistPush(): void {
  if (!isSyncLoggedIn()) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; void pushNow(); }, PUSH_DEBOUNCE_MS);
}

async function doPull(): Promise<void> {
  const token = getToken();
  if (!token) return;
  try {
    const res = await fetch(`${VG_API}/api/playlists`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok || getToken() !== token) return;
    const data = await res.json() as { playlists?: UserPlaylist[] };
    const cloud = data.playlists ?? [];
    const base = readBase();
    // Playlists left over from a different account are already saved to it, so
    // they don't belong in this one. Ones made since signing out do.
    const otherAccounts = new Set(base && base.user !== currentUserId() ? base.playlists.map(p => p.id) : []);
    const local = readLocal().filter(p => !p.readonly && !otherAccounts.has(p.id));
    const merged = mergePlaylists(base?.user === currentUserId() ? base : null, local, cloud);
    localStorage.setItem(GLOBAL_PLAYLISTS_KEY, JSON.stringify(merged));
    pulled.add(token);
    lastSnapshot = forCloud(cloud);
    writeBase(cloud);
    window.dispatchEvent(new CustomEvent('vg-global-playlists-synced'));
    // Send up whatever this device had that the account didn't.
    if (forCloud(merged) !== lastSnapshot) scheduleGlobalPlaylistPush();
  } catch {
    // Best-effort: leave local state untouched on failure.
  }
}

// Pull cloud playlists into localStorage and notify the app.
export function pullGlobalPlaylists(): Promise<void> {
  pulling ??= doPull().finally(() => { pulling = null; });
  return pulling;
}

// Safe to call any time the sign-in state may have changed: does nothing when
// signed out or when this account was already pulled this session.
export async function ensureGlobalPlaylistSync(): Promise<void> {
  const token = getToken();
  if (!token || pulled.has(token)) return;
  await pullGlobalPlaylists();
}
