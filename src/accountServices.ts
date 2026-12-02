// Shared UNVAULTED-account ↔ streaming-service helpers, used by the Settings
// account section and the Spotify link banner on the Unreleased tab.

import { clearSpotifySession, getSpotifyToken } from './spotify';

export const ACCOUNT_API = 'https://unvaulted.cc';

export interface LinkedServices {
  spotify?: { access_token: string; refresh_token: string; expires_at: number; username: string | null };
  lastfm?: { session_key: string; username: string | null };
}

export function getAccountToken(): string | null {
  try { return localStorage.getItem('vg_token'); } catch { return null; }
}

// Returns null when signed out or the request fails.
export async function fetchLinkedServices(): Promise<LinkedServices | null> {
  const token = getAccountToken();
  if (!token) return null;
  const res = await fetch(`${ACCOUNT_API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const data = await res.json();
  return data.linked ?? {};
}

// Sends the user through Spotify OAuth; the callback stores the tokens on
// their account and redirects back here with ?vg_spotify_linked=1.
export function startSpotifyAccountLink(): void {
  const token = getAccountToken();
  if (!token) return;
  const returnTo = window.location.href.split('?')[0];
  window.location.href = `${ACCOUNT_API}/api/auth/spotify/connect?token=${encodeURIComponent(token)}&return_to=${encodeURIComponent(returnTo)}`;
}

// Copies account-linked service credentials into this browser's localStorage.
// Returns the services synced, or spotifyExpired when the stored Spotify
// session can't be used (access token expired and no refresh token to renew
// it; the user needs to re-link). An expired access token alone is fine: the
// browser refreshes it on first use.
export function applyLinkedServices(l: LinkedServices): { synced: string[]; spotifyExpired: boolean } {
  const synced: string[] = [];
  const spotifyExpired = !!(l.spotify?.expires_at && !l.spotify.refresh_token
    && Date.now() > l.spotify.expires_at - 30 * 1000);
  if (l.spotify?.access_token && !spotifyExpired) {
    localStorage.setItem('spotify_access_token', l.spotify.access_token);
    localStorage.setItem('spotify_refresh_token', l.spotify.refresh_token);
    localStorage.setItem('spotify_expires_at', String(l.spotify.expires_at));
    synced.push('Spotify');
  }
  if (spotifyExpired) return { synced, spotifyExpired };
  if (l.lastfm?.session_key) {
    localStorage.setItem('lastfm_session_key', l.lastfm.session_key);
    if (l.lastfm.username) localStorage.setItem('lastfm_username', l.lastfm.username);
    synced.push('Last.fm');
  }
  return { synced, spotifyExpired };
}

// Checks that the Spotify session now in localStorage actually works
// (refreshing the access token if needed). The copy stored on the account can
// be stale — Spotify rotates refresh tokens, so one used on another device is
// dead. A dead session is cleared so the app falls back to Spotify embeds
// instead of a player that never connects. Network errors count as OK.
export async function verifySpotifySession(): Promise<boolean> {
  const token = await getSpotifyToken();
  if (!token) { clearSpotifySession(); return false; }
  try {
    const res = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401 || res.status === 403) { clearSpotifySession(); return false; }
  } catch { /* offline/blocked: let the player try */ }
  return true;
}
