// Global, route-independent audio playback engine.
//
// The per-artist <App> mounts with `key={artist}`, so navigating between
// artists (or to the landing page) unmounts and remounts it. When the audio
// element and playback state lived inside App, that remount destroyed the
// element and stopped the music. This module hoists the single <audio> element
// and all of its playback state into a module-level singleton that lives for
// the whole session, so a song keeps playing across navigation until the user
// picks a new one.
//
// App consumes this via `usePlayerField` (a drop-in useState replacement) and
// `audioRef`, so the existing playback code keeps working unchanged. A global
// mini-player (GlobalMiniPlayer) reads it directly so playback stays visible
// and controllable on routes where App is not mounted (e.g. the landing page).

import axios from 'axios';
import { isMegaTrackUrl, megaTrackStreamUrl } from './megaStream';
import { useCallback, useSyncExternalStore } from 'react';
import type { Song, Era } from '../types';
import { parseArtistFromSong, cleanTrackName, cleanAlbumName } from '../lastfm';
import { recordSongPlay } from '../songPlays';
import { pixeldrainProxyBase, isChallengeGatedAudioHost, fixMzstaticUrl, needsPageResolve, resolveImbbUrl } from '../utils';
import { activeConfig } from '../artists/activeConfig';
import { sheetCoverFor } from './sheetCovers';

export type ActivePlayer = 'audio' | 'spotify' | 'youtube' | 'soundcloud';

export interface AudioState {
  currentSong: Song | null;
  currentEra: Era | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playlist: Song[];
  currentSongIndex: number;
  isShuffle: boolean;
  shuffledQueue: number[];
  loopMode: number;
  hasLoopedOnce: boolean;
  isRandomMode: boolean;
  activePlayer: ActivePlayer;
  // Artwork/artist resolved at play time under the song's own artist config.
  // Kept so the player shows the right values even after navigating into a
  // different artist's tracker (where the active config would resolve wrongly).
  currentArtwork: string;
  currentArtistLabel: string;
  // Slug of the tracker the song came from ('' when it isn't on one), so the
  // player saves it under the right tracker while another one is open.
  currentTracker: string;
  // True while a Spotify Web Playback device is connected on a non-artist
  // route (see GlobalSpotifyHost), so Spotify links can play in the page.
  spotifyReady: boolean;
}

const initialState: AudioState = {
  currentSong: null,
  currentEra: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  playlist: [],
  currentSongIndex: -1,
  isShuffle: false,
  shuffledQueue: [],
  loopMode: 0,
  hasLoopedOnce: false,
  isRandomMode: false,
  activePlayer: 'audio',
  currentArtwork: '',
  currentArtistLabel: '',
  currentTracker: '',
  spotifyReady: false,
};

let state: AudioState = { ...initialState };
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getState(): AudioState {
  return state;
}

export function setState(patch: Partial<AudioState>) {
  state = { ...state, ...patch };
  emit();
  // Whenever the queue position changes (from App's direct playback path or the
  // store's own), invalidate + rebuild the next-track prefetch so a locked-screen
  // `ended` can advance synchronously. See advancePrefetchedSync / handleEnded.
  if ('currentSongIndex' in patch || 'playlist' in patch || 'isShuffle' in patch || 'shuffledQueue' in patch) {
    schedulePreloadNext();
  }
}

// --- Persistent <audio> element -------------------------------------------

let el: HTMLAudioElement | null = null;
let timeToRestore: number | null = null;

// True once audio has actually started playing at least once this session.
// Used so a newly mounted artist page won't auto-restore its own last track
// over something the user is actively listening to across navigation.
let everPlayed = false;
export function hasEverPlayed(): boolean {
  return everPlayed;
}

function playSafe(a: HTMLAudioElement) {
  const p = a.play();
  if (p !== undefined) {
    p.catch((e) => {
      if (e && e.name !== 'AbortError') console.error('Audio play failed', e);
    });
  }
}

export function getAudioEl(): HTMLAudioElement | null {
  if (el) return el;
  if (typeof Audio === 'undefined') return null;

  el = new Audio();
  el.preload = 'auto';
  el.crossOrigin = 'anonymous';
  el.setAttribute('playsinline', '');
  // Let Safari route this element to AirPlay receivers (see ./airplay.ts).
  el.setAttribute('x-webkit-airplay', 'allow');
  // Without this, iOS AirPlays to video-capable receivers (Apple TV, Fire TV
  // receiver apps) by handing them the stream URL, as if it were a video: the
  // receiver plays the file itself and never gets the Now Playing title or
  // cover, so it shows a placeholder. With it, the phone plays the audio and
  // streams it as audio, Now Playing info included.
  el.setAttribute('x-webkit-wirelessvideoplaybackdisabled', '');

  el.addEventListener('timeupdate', () => {
    if (!el) return;
    trackSongPlay(el);
    setState({ currentTime: el.currentTime });
    maybeAdvanceBeforeEnd(el);
  });
  el.addEventListener('loadedmetadata', () => {
    if (!el) return;
    setState({ duration: el.duration });
    el.volume = state.volume;
    if (timeToRestore !== null) {
      el.currentTime = timeToRestore;
      setState({ currentTime: timeToRestore });
      timeToRestore = null;
    }
  });
  el.addEventListener('play', () => {
    everPlayed = true;
    setState({ isPlaying: true });
  });
  el.addEventListener('pause', () => setState({ isPlaying: false }));
  el.addEventListener('ended', handleEnded);

  // Keep the element in the DOM for the most reliable background playback and
  // media-session behaviour across browsers.
  if (typeof document !== 'undefined' && document.body) {
    el.style.display = 'none';
    document.body.appendChild(el);
  }

  return el;
}

// A stable, ref-like handle so existing `audioRef.current.*` code keeps working.
export const audioRef: { readonly current: HTMLAudioElement | null } = {
  get current() {
    return getAudioEl();
  },
};

// --- One-time defaults ------------------------------------------------------

let volumeInitialized = false;
export function initVolume(value: number) {
  if (volumeInitialized) return;
  volumeInitialized = true;
  const a = getAudioEl();
  if (a) a.volume = value;
  setState({ volume: value });
}

let defaultsInitialized = false;
export function initPlaybackDefaults(isShuffle: boolean, loopMode: number) {
  if (defaultsInitialized) return;
  defaultsInitialized = true;
  setState({ isShuffle, loopMode });
}

export function setTimeToRestore(time: number) {
  timeToRestore = time;
}

// --- Host hooks -------------------------------------------------------------
// When App is mounted it registers its full-featured play handlers so that
// queue advancement reuses the exact same logic (URL resolution, scrobbling,
// preloading, non-audio sources, etc.). When App is not mounted (e.g. on the
// landing page) the store falls back to a lightweight audio-only advance.

type PlaySongFn = (
  song: Song,
  era: Era,
  contextTracks?: Song[],
  resetShuffleHistory?: boolean,
  autoPlay?: boolean,
  isRandomSelection?: boolean,
) => void;

let hostNext: (() => void) | null = null;
let hostPrev: (() => void) | null = null;
let hostPlaySong: PlaySongFn | null = null;

export function registerHost(handlers: {
  next: () => void;
  prev: () => void;
  playSong: PlaySongFn;
}) {
  hostNext = handlers.next;
  hostPrev = handlers.prev;
  hostPlaySong = handlers.playSong;
  return () => {
    if (hostNext === handlers.next) hostNext = null;
    if (hostPrev === handlers.prev) hostPrev = null;
    if (hostPlaySong === handlers.playSong) hostPlaySong = null;
  };
}

// --- Transport override (listening rooms) -----------------------------------
// While the user is in a listening room (src/rooms/*), the room owns the queue:
// next/prev/ended and play/pause (incl. media-session + mini-player buttons) are
// routed to it instead of the local playlist.
export interface TransportOverride {
  onEnded: () => void;
  onNext: () => void;
  onPrev: () => void;
  onPlayPause: (play: boolean) => void;
}
let transportOverride: TransportOverride | null = null;

export function setTransportOverride(o: TransportOverride): () => void {
  transportOverride = o;
  return () => { if (transportOverride === o) transportOverride = null; };
}

// --- Spotify host (non-artist routes) ---------------------------------------
// GlobalSpotifyHost connects a Spotify Web Playback device on routes where
// <App> isn't mounted and registers itself here, so the store can play
// open.spotify.com tracks in a mixed queue alongside regular audio. While a
// Spotify song is current, activePlayer is 'spotify' and the transport calls
// (play/pause/seek/volume) are routed to the host.
export interface SpotifyHost {
  play: (uri: string) => Promise<boolean>;
  pause: () => void;
  resume: () => void;
  seek: (seconds: number) => void;
  setVolume: (v: number) => void;
}
let spotifyHost: SpotifyHost | null = null;

export function setSpotifyHost(h: SpotifyHost): () => void {
  spotifyHost = h;
  setState({ spotifyReady: true });
  return () => {
    if (spotifyHost !== h) return;
    spotifyHost = null;
    const patch: Partial<AudioState> = { spotifyReady: false };
    if (state.activePlayer === 'spotify') {
      Object.assign(patch, { activePlayer: 'audio', currentSong: null, isPlaying: false, currentTime: 0, duration: 0 });
    }
    setState(patch);
  };
}

export function spotifyUriFromUrl(url: string): string | null {
  const m = url.match(/open\.spotify\.com(?:\/intl-[a-z]+)?\/(track|album)\/([A-Za-z0-9]+)/);
  return m ? `spotify:${m[1]}:${m[2]}` : null;
}

// Whether the store can play this link right here: direct audio, or a Spotify
// track/album while a Spotify device is connected.
export function canPlayInPage(url: string): boolean {
  if (!url) return false;
  return isDirectlyPlayableAudio(url) || (!!spotifyHost && !!spotifyUriFromUrl(url));
}

function parseTrackLength(len: unknown): number {
  if (typeof len !== 'string') return 0;
  const parts = len.split(':').map(Number);
  if (parts.some(n => Number.isNaN(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function playSpotifySong(opts: { song: Song; era: Era; playlist: Song[]; index: number }): boolean {
  const host = spotifyHost;
  const rawUrl = opts.song.url || (opts.song.urls && opts.song.urls[0]) || '';
  const uri = spotifyUriFromUrl(rawUrl);
  if (!host || !uri) return false;
  getAudioEl()?.pause();
  const patch: Partial<AudioState> = {
    activePlayer: 'spotify',
    currentSong: opts.song,
    currentEra: opts.era,
    playlist: opts.playlist,
    currentSongIndex: opts.index,
    hasLoopedOnce: false,
    isPlaying: true,
    currentTime: 0,
    duration: parseTrackLength((opts.song as any).track_length),
    currentArtwork: (opts.song as any).image || opts.song.image || opts.era?.image || '',
    currentArtistLabel: (opts.song as any).artist || parseArtistFromSong(opts.song.name, opts.song.extra, opts.era?.name),
    currentTracker: (opts.song as any).tracker || (opts.playlist === state.playlist ? state.currentTracker : ''),
  };
  if (state.isShuffle && opts.playlist !== state.playlist) {
    patch.shuffledQueue = generateShuffledQueue(opts.playlist.length, opts.index);
  }
  setState(patch);
  updateMediaSession();
  void host.play(uri).then(ok => { if (!ok && state.currentSong === opts.song) setState({ isPlaying: false }); });
  return true;
}

// Called by the Spotify host when the current Spotify track finishes.
export function spotifyTrackEnded() {
  if (state.activePlayer !== 'spotify' || !state.currentSong) return;
  const { loopMode, hasLoopedOnce } = state;
  if (loopMode === 2 || (loopMode === 1 && !hasLoopedOnce)) {
    const uri = spotifyUriFromUrl(state.currentSong.url || '');
    if (loopMode === 1) setState({ hasLoopedOnce: true });
    if (uri && spotifyHost) void spotifyHost.play(uri);
    return;
  }
  setState({ hasLoopedOnce: false });
  playNext();
}

const spotifyActive = () => state.activePlayer === 'spotify' && !!spotifyHost;

// Raw element control for the room sync loop (bypasses the override).
export function rawPlay() {
  const a = getAudioEl();
  if (!a) return;
  a.volume = state.volume;
  playSafe(a);
}

// --- Stream resolution (mirrors App's resolveStreamUrl) --------------------

// pillows.su's /api/get streams are Ogg Opus re-encodes but keep the original
// upload's Content-Type. Safari/iOS sniffs past most wrong labels (mpeg, wav,
// flac) but not `audio/mp4` — it hands those to the MP4 demuxer and fails
// (MEDIA_ERR_SRC_NOT_SUPPORTED), while desktop Chrome plays them fine. For
// those, stream the untouched original from /api/download instead: it's
// correctly labelled, CORS-enabled and supports Range.
const pillowsUseOriginal = new Map<string, boolean>();

async function isMislabelledMp4(direct: string): Promise<boolean> {
  try {
    const res = await fetch(direct, { headers: { Range: 'bytes=0-3' }, signal: AbortSignal.timeout(4000) });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !res.body || !/mp4|m4a|aac/.test(ct)) {
      res.body?.cancel().catch(() => {});
      return false;
    }
    const reader = res.body.getReader();
    const { value } = await reader.read();
    reader.cancel().catch(() => {});
    return !!value && String.fromCharCode(...value.subarray(0, 4)) === 'OggS';
  } catch {
    return false; // probe failed — fall back to the stream URL
  }
}

export async function pillowsStreamUrl(id: string): Promise<string> {
  const direct = `https://api.pillows.su/api/get/${id}`;
  let useOriginal = pillowsUseOriginal.get(id);
  if (useOriginal === undefined) {
    useOriginal = await isMislabelledMp4(direct);
    pillowsUseOriginal.set(id, useOriginal);
  }
  return useOriginal ? `https://api.pillows.su/api/download/${id}` : direct;
}

export async function resolveStreamUrl(rawUrl: string): Promise<string> {
  if (isMegaTrackUrl(rawUrl)) {
    return megaTrackStreamUrl(rawUrl);
  } else if (rawUrl.includes('imgur.gg/f/')) {
    const id = rawUrl.split('/f/')[1];
    const host = new URL(rawUrl).host;
    const res = await axios.get(`https://${host}/api/file/${id}`);
    return res.data?.cdnUrl ?? rawUrl;
  } else if (rawUrl.includes('pillows.su/f/') || rawUrl.includes('pillowcase.su/f/')) {
    const id = rawUrl.split('/f/')[1];
    return pillowsStreamUrl(id);
  } else if (rawUrl.includes('pixeldrain.com/u/')) {
    const id = rawUrl.split('/u/')[1]?.split('?')[0];
    // Pixeldrain blocks Cloudflare egress + hotlinks, so route through the same
    // non-Cloudflare proxy the main App player uses. pixeldrainProxyBase() ships
    // a hard-coded default, so this works even when VITE_PIXELDRAIN_PROXY_URL is
    // unset (previously we fell back to the raw, blocked pixeldrain URL here).
    return `${pixeldrainProxyBase()}/api/${id}`;
  } else if (rawUrl.includes('drive.google.com')) {
    const m = rawUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m) return `/api/audio-proxy?url=${encodeURIComponent(`https://drive.google.com/uc?export=download&id=${m[1]}`)}`;
  } else if (rawUrl.includes('krakenfiles.com/view/')) {
    return `/api/kraken-proxy?url=${encodeURIComponent(rawUrl)}`;
  }
  return rawUrl;
}

export function isDirectlyPlayableAudio(rawUrl: string): boolean {
  if (isChallengeGatedAudioHost(rawUrl)) return false;
  return (
    isMegaTrackUrl(rawUrl) ||
    rawUrl.includes('pillows.su/f/') ||
    rawUrl.includes('pillowcase.su/f/') ||
    rawUrl.includes('imgur.gg/f/') ||
    rawUrl.includes('drive.google.com') ||
    rawUrl.includes('i.imgur.com') ||
    rawUrl.includes('krakenfiles.com/view/') ||
    rawUrl.includes('pixeldrain.com/u/') ||
    rawUrl.startsWith('/') ||
    /\.(mp3|m4a|wav|ogg|flac|aac)(\?|$)/i.test(rawUrl)
  );
}

// --- Transport controls -----------------------------------------------------

export function togglePlay() {
  if (spotifyActive()) {
    if (state.isPlaying) spotifyHost!.pause(); else spotifyHost!.resume();
    setState({ isPlaying: !state.isPlaying });
    return;
  }
  const a = getAudioEl();
  if (!a) return;
  if (transportOverride) { transportOverride.onPlayPause(a.paused); return; }
  if (a.paused) {
    a.volume = state.volume;
    playSafe(a);
  } else {
    a.pause();
  }
}

export function play() {
  if (spotifyActive()) { spotifyHost!.resume(); setState({ isPlaying: true }); return; }
  const a = getAudioEl();
  if (!a) return;
  if (transportOverride) { transportOverride.onPlayPause(true); return; }
  a.volume = state.volume;
  playSafe(a);
}

export function pause() {
  if (spotifyActive()) { spotifyHost!.pause(); setState({ isPlaying: false }); return; }
  if (transportOverride) { transportOverride.onPlayPause(false); return; }
  getAudioEl()?.pause();
}

export function seek(time: number) {
  if (spotifyActive()) { spotifyHost!.seek(time); setState({ currentTime: time }); return; }
  const a = getAudioEl();
  if (!a) return;
  a.currentTime = time;
  setState({ currentTime: time });
}

function generateShuffledQueue(length: number, firstIndex: number): number[] {
  if (length <= 0) return [];
  const queue = Array.from({ length }, (_, i) => i);
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [queue[i], queue[j]] = [queue[j], queue[i]];
  }
  if (firstIndex >= 0 && firstIndex < length) {
    const startIdxPos = queue.indexOf(firstIndex);
    if (startIdxPos > -1) {
      queue.splice(startIdxPos, 1);
      queue.unshift(firstIndex);
    }
  }
  return queue;
}

export function toggleShuffle() {
  const enabling = !state.isShuffle;
  if (enabling && state.playlist.length > 0) {
    setState({ isShuffle: true, shuffledQueue: generateShuffledQueue(state.playlist.length, state.currentSongIndex) });
  } else {
    setState({ isShuffle: enabling });
  }
}

export function cycleLoop() {
  setState({ loopMode: (state.loopMode + 1) % 3, hasLoopedOnce: false });
}

export function setVolume(v: number) {
  spotifyHost?.setVolume(v);
  const a = getAudioEl();
  if (a) a.volume = v;
  setState({ volume: v });
}

// --- Global play count (most played leaderboard, functions/api/song-plays) --
// Lives here rather than in <App> so a play counts wherever it was started:
// a tracker, For you, playlists or the leaderboard itself. A play counts once
// it's past halfway or 4 minutes in (the scrobble rule) AND at least 30
// seconds were actually heard, so restoring a half-played song on reload or
// seeking to the end doesn't count.
const PLAY_MIN_HEARD_SEC = 30;
let playCountSong: Song | null = null;
let playCountHeard = 0;
let playCountLastTime = 0;
let playCountDone = false;

function trackSongPlay(el: HTMLAudioElement): void {
  const song = state.currentSong;
  if (!song || state.activePlayer !== 'audio') return;
  if (song !== playCountSong) {
    playCountSong = song;
    playCountHeard = 0;
    playCountDone = false;
    playCountLastTime = el.currentTime;
    return;
  }
  const t = el.currentTime;
  const delta = t - playCountLastTime;
  playCountLastTime = t;
  // Only normal forward playback counts as heard; seeks jump by more.
  if (!el.paused && delta > 0 && delta < 2) playCountHeard += delta;
  if (playCountDone) return;
  const dur = el.duration;
  if (!(dur > 30) || playCountHeard < PLAY_MIN_HEARD_SEC) return;
  if (!(t > dur / 2 || t > 240)) return;
  const tracker = state.currentTracker || activeConfig.slug;
  const eraName = (song as any).realEra?.name || state.currentEra?.name || '';
  const baseName = song.name.replace(/ \[Fake\]$/i, '');
  if (!tracker || !baseName) return;
  playCountDone = true;
  recordSongPlay({
    artistSlug: tracker,
    eraName: cleanAlbumName(eraName).replace(/ \[Fake\]$/i, ''),
    track: cleanTrackName(baseName, song.extra, true, false, false),
  });
}

// Load and play an already-resolved audio stream. App's handlePlaySong calls
// this; the store's own advance path also uses it on routes without App.
export function playAudioStream(opts: {
  song: Song;
  era: Era;
  streamUrl: string;
  playlist: Song[];
  index: number;
  autoPlay?: boolean;
  artwork?: string;
  artistLabel?: string;
}) {
  const autoPlay = opts.autoPlay ?? true;
  if (state.activePlayer === 'spotify') spotifyHost?.pause();
  const patch: Partial<AudioState> = {
    activePlayer: 'audio',
    currentSong: opts.song,
    currentEra: opts.era,
    playlist: opts.playlist,
    currentSongIndex: opts.index,
    hasLoopedOnce: false,
    isPlaying: autoPlay,
  };
  // A new list invalidates the old shuffle order (it indexed the previous
  // playlist), so reshuffle it with the chosen song first.
  if (state.isShuffle && opts.playlist !== state.playlist) {
    patch.shuffledQueue = generateShuffledQueue(opts.playlist.length, opts.index);
  }
  // Always refresh artwork/artist for the new song; leaving them unset kept the
  // previous track's cover when advancing via next/prev.
  patch.currentArtwork = opts.artwork !== undefined
    ? opts.artwork
    : (opts.song as any).image || opts.song.image || opts.era?.image || '';
  patch.currentArtistLabel = opts.artistLabel !== undefined
    ? opts.artistLabel
    : (opts.song as any).artist || parseArtistFromSong(opts.song.name, opts.song.extra, opts.era?.name);
  patch.currentTracker = (opts.song as any).tracker || (opts.playlist === state.playlist ? state.currentTracker : '');
  setState(patch);
  const a = getAudioEl();
  if (a) {
    a.src = opts.streamUrl;
    a.load();
    a.volume = state.volume;
    if (autoPlay) playSafe(a);
  }
  updateMediaSession();
  // The setState above already scheduled a next-track prefetch (queue position
  // changed); no explicit call needed here.
}

// Play an arbitrary list of songs through the global engine, resolving the
// first stream URL. Used by the homepage Playlists page (where the per-artist
// <App> is not mounted) so a globally-mixed playlist plays cross-tracker.
// Each song should carry `.image`/`.artist`/`.realEra` so artwork, the artist
// label, and next/prev advancement resolve without that tracker being loaded.
export async function playSongList(songs: Song[], startIndex: number, era: Era): Promise<void> {
  const song = songs[startIndex];
  if (!song) return;
  const rawUrl = song.url || (song.urls && song.urls[0]) || '';
  if (!rawUrl) return;
  const realEra = (song as any).realEra || era;
  if (!isDirectlyPlayableAudio(rawUrl) && playSpotifySong({ song, era: realEra, playlist: songs, index: startIndex })) return;
  const streamUrl = await resolveStreamUrl(rawUrl);
  if (!streamUrl) return;
  playAudioStream({
    song,
    era: realEra,
    streamUrl,
    playlist: songs,
    index: startIndex,
    autoPlay: true,
    artwork: (song as any).image || song.image || realEra?.image || '',
    artistLabel: (song as any).artist || parseArtistFromSong(song.name, song.extra, realEra?.name),
  });
}

// Start a list in shuffle mode: a random first song and a fresh random order
// every call, with the player's shuffle toggle switched on so next/prev, the
// up-next list and the mini player's shuffle icon all follow it.
export async function playSongListShuffled(songs: Song[], era: Era): Promise<void> {
  if (!songs.length) return;
  const start = Math.floor(Math.random() * songs.length);
  setState({ isShuffle: true });
  // Copy so playAudioStream sees a new list and builds a new shuffle order.
  await playSongList(songs.slice(), start, ((songs[start] as any).realEra || era) as Era);
}

// --- Next-track prefetch (mobile background continuity) ---------------------
// iOS suspends JS when the screen locks; only the <audio> element + media
// session keep running. If advancing on `ended` had to `await` a URL resolve
// before calling play(), iOS blocks it and playback dies on lock. So we resolve
// the upcoming track ahead of time and swap it in synchronously in handleEnded.
let nextResolved: { index: number; url: string } | null = null;
let preloadTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePreloadNext(): void {
  nextResolved = null;
  if (preloadTimer) clearTimeout(preloadTimer);
  preloadTimer = setTimeout(() => { preloadTimer = null; void preloadNext(); }, 400);
}

async function preloadNext(): Promise<void> {
  const idx = computeAdjacentIndex(1);
  if (idx === null) return;
  const song = state.playlist[idx];
  if (!song) return;
  const rawUrl = song.url || (song.urls && song.urls[0]) || '';
  if (!rawUrl || !isDirectlyPlayableAudio(rawUrl)) return;
  try {
    const url = await resolveStreamUrl(rawUrl);
    if (url) nextResolved = { index: idx, url };
  } catch { /* best-effort */ }
}

function metaArtwork(song: Song, era: Era | null): string {
  return state.currentArtwork || (song as any).image || song.image || era?.image || '';
}

// --- Now Playing metadata ---------------------------------------------------
//
// iOS feeds this to the lock screen, Control Center and AirPlay receivers (the
// TV shows the cover from here). Covers need some care first:
//  - many are ibb.co / imgur *page* links, which the <Img> component resolves
//    to a direct image; handing iOS the raw page URL gives it HTML, not art;
//  - cover hosts often refuse hotlinked requests, so the artwork is fetched
//    through our same-origin /api/img-proxy instead;
//  - no `type` is declared, since covers are a mix of JPEG and PNG;
//  - when the tracker's sheet has its own cover image for the era (see
//    ./sheetCovers.ts), that one is preferred over ibb.co / imgur links: it is
//    served from our origin as a plain image, which AirPlay receivers reliably
//    pick up, where the page-link covers often left a placeholder on the TV.

function artworkSrc(directUrl: string): string {
  const url = fixMzstaticUrl(directUrl);
  if (typeof window === 'undefined') return url;
  // Sheet covers come back as relative /api/sheet-image?... paths. Hand iOS an
  // absolute URL so it doesn't depend on how it resolves relative artwork.
  if (url.startsWith('/') && !url.startsWith('//')) return `${window.location.origin}${url}`;
  if (!/^https?:\/\//i.test(url)) return url;
  const host = window.location.hostname;
  // The Pages Function proxy doesn't exist under the local Vite dev server.
  if (host === 'localhost' || host === '127.0.0.1') return url;
  try {
    if (new URL(url).origin === window.location.origin) return url;
  } catch { return url; }
  return `${window.location.origin}/api/img-proxy?url=${encodeURIComponent(url)}`;
}

// Covers on these hosts are the ones a sheet cover should replace. Others
// (Spotify, Apple Music, our own origin) load fine and may be song-specific.
function isPageLinkCover(url: string): boolean {
  if (needsPageResolve(url)) return true;
  try {
    return /(^|\.)(ibb\.co|imgbb\.com|imgur\.com)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

// AirPlay TVs (Samsung, LG, Vizio, ...) show the title from Now Playing but
// often drop the cover unless it is a modest-size JPEG: the phone shows the
// art, the TV a placeholder. Covers here are mostly big PNGs, so each one is
// redrawn as a center-cropped 512x512 JPEG and handed over as a blob: URL.
// Needs a CORS-readable source: our origin, /api/img-proxy and /api/sheet-image
// all send Access-Control-Allow-Origin. On failure the original stays.
const AIRPLAY_ART_SIZE = 512;
// Only the latest cover's JPEG is kept; the previous blob is revoked when a
// different cover is converted.
let lastJpeg: { src: string; url: Promise<string | null> } | null = null;

function toAirPlayJpeg(src: string): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve(null);
  if (lastJpeg?.src === src) return lastJpeg.url;
  const previous = lastJpeg;
  const url = new Promise<string | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) return resolve(null);
        const side = Math.min(w, h);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = AIRPLAY_ART_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.fillStyle = '#000'; // JPEG has no alpha; transparent PNGs go on black
        ctx.fillRect(0, 0, AIRPLAY_ART_SIZE, AIRPLAY_ART_SIZE);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, AIRPLAY_ART_SIZE, AIRPLAY_ART_SIZE);
        canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/jpeg', 0.9);
      } catch {
        resolve(null); // tainted canvas (no CORS) or out of memory
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  lastJpeg = { src, url };
  // Free the previous cover's blob once this one is ready to take its place.
  void url.then(() => previous?.url.then(old => { if (old) URL.revokeObjectURL(old); }));
  return url;
}

let nowPlayingToken = 0;

export function setNowPlaying(meta: {
  title: string; artist: string; album: string; cover?: string;
  // Era name + tracker slug, used to look up the sheet's own cover image.
  era?: string; tracker?: string;
}): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const token = ++nowPlayingToken;
  // Set once the sheet cover is applied, so a late page-link resolve can't
  // replace it with the less reliable image.
  let haveSheetCover = false;
  let applied = 0;
  const setMeta = (src: string | null) => {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        artwork: !src ? []
          : src.startsWith('blob:') ? [{ src, sizes: '512x512', type: 'image/jpeg' }]
          : [{ src, sizes: '512x512' }],
      });
    } catch { /* MediaMetadata unsupported */ }
  };
  const apply = (direct: string | null) => {
    const seq = ++applied;
    const src = direct ? artworkSrc(direct) : null;
    setMeta(src);
    if (!src) return;
    // Swap in a 512x512 JPEG copy once it's ready (see toAirPlayJpeg).
    void toAirPlayJpeg(src).then((jpeg) => {
      if (jpeg && token === nowPlayingToken && seq === applied) setMeta(jpeg);
    });
  };
  const cover = meta.cover || '';
  if (cover && needsPageResolve(cover)) {
    // Show the text right away, then add the cover once the page link resolves
    // (unless another track has been set in the meantime).
    apply(null);
    void resolveImbbUrl(cover).then((direct) => {
      if (direct && token === nowPlayingToken && !haveSheetCover) apply(direct);
    });
  } else {
    apply(cover || null);
  }
  if (!cover || isPageLinkCover(cover)) {
    void sheetCoverFor(meta.tracker, meta.era).then((sheet) => {
      if (!sheet || token !== nowPlayingToken) return;
      haveSheetCover = true;
      apply(sheet);
    });
  }
}

function updateMediaSession(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const song = state.currentSong;
  if (!song) return;
  const era = state.currentEra;
  const eraName = (song as any).realEra?.name || era?.name || '';
  const cover = metaArtwork(song, era);
  setNowPlaying({
    title: song.name.includes(' - ') ? song.name.substring(song.name.indexOf(' - ') + 3) : song.name,
    artist: state.currentArtistLabel || parseArtistFromSong(song.name, song.extra, eraName),
    album: eraName,
    cover,
    era: eraName,
    tracker: (song as any).tracker || activeConfig.slug,
  });
  try {
    navigator.mediaSession.setActionHandler('play', () => play());
    navigator.mediaSession.setActionHandler('pause', () => pause());
    navigator.mediaSession.setActionHandler('nexttrack', () => playNext());
    navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
  } catch { /* unsupported action */ }
}

function computeAdjacentIndex(direction: 1 | -1, fromIndex = state.currentSongIndex): number | null {
  const { playlist, isShuffle, shuffledQueue } = state;
  const currentSongIndex = fromIndex;
  if (playlist.length === 0) return null;

  if (isShuffle && shuffledQueue.length > 0) {
    const idx = shuffledQueue.indexOf(currentSongIndex);
    if (direction === 1) {
      return idx !== -1 && idx < shuffledQueue.length - 1 ? shuffledQueue[idx + 1] : shuffledQueue[0];
    }
    return idx > 0 ? shuffledQueue[idx - 1] : shuffledQueue[shuffledQueue.length - 1];
  }

  let next = currentSongIndex + direction;
  if (next >= playlist.length) next = 0;
  if (next < 0) next = playlist.length - 1;
  return next;
}

// Lightweight audio-only advance used when App is not mounted (landing page,
// etc.). App's own next/prev handle everything else when it is mounted.
function advanceAudioOnly(direction: 1 | -1) {
  const { playlist, currentEra } = state;
  if (!currentEra) return;
  // Step past entries this page can't play (e.g. Spotify with no device).
  let idx: number | null = null;
  let from = state.currentSongIndex;
  for (let tries = 0; tries < playlist.length; tries++) {
    const cand = computeAdjacentIndex(direction, from);
    if (cand === null) return;
    const s = playlist[cand];
    const u = s ? (s.url || (s.urls && s.urls[0]) || '') : '';
    if (s && canPlayInPage(u)) { idx = cand; break; }
    from = cand;
  }
  if (idx === null) return;
  const song = playlist[idx];
  const era = (song as any).realEra || currentEra;
  const rawUrl = song.url || (song.urls && song.urls[0]) || '';
  if (!isDirectlyPlayableAudio(rawUrl)) {
    playSpotifySong({ song, era, playlist, index: idx });
    return;
  }
  resolveStreamUrl(rawUrl)
    .then((streamUrl) => {
      if (!streamUrl) return;
      playAudioStream({ song, era, streamUrl, playlist, index: idx!, autoPlay: true });
    })
    .catch(() => {});
}

export function playNext() {
  if (transportOverride) { transportOverride.onNext(); return; }
  if (hostNext) {
    hostNext();
    return;
  }
  advanceAudioOnly(1);
}

export function playPrev() {
  if (transportOverride) { transportOverride.onPrev(); return; }
  if (hostPrev) {
    hostPrev();
    return;
  }
  advanceAudioOnly(-1);
}

// Advance to the prefetched next track synchronously (no await), so playback
// continues even when the screen is locked / the tab is backgrounded on mobile.
// Returns false if there's no usable prefetch (caller falls back to playNext).
function advancePrefetchedSync(): boolean {
  const idx = computeAdjacentIndex(1);
  if (idx === null || !nextResolved || nextResolved.index !== idx) return false;
  const song = state.playlist[idx];
  if (!song) return false;
  const era = (song as any).realEra || state.currentEra;
  const a = getAudioEl();
  if (!a) return false;
  a.src = nextResolved.url;
  a.load();
  a.volume = state.volume;
  playSafe(a);
  setState({
    currentSong: song,
    currentEra: era,
    currentSongIndex: idx,
    hasLoopedOnce: false,
    isPlaying: true,
    currentArtwork: (song as any).image || song.image || era?.image || '',
    currentArtistLabel: (song as any).artist || parseArtistFromSong(song.name, song.extra, era?.name),
    currentTracker: (song as any).tracker || state.currentTracker,
  });
  updateMediaSession();
  nextResolved = null;
  void preloadNext();
  return true;
}

// --- Locked-screen / AirPlay hand-off --------------------------------------
// On a locked iPhone/iPad, once a track reaches `ended` the element is
// stopped, and iOS can let the page's audio session lapse before the next
// track starts. The next track then "plays" (the clock and progress bar move)
// but makes no sound until the user presses play by hand. To avoid that gap,
// while the page is hidden on iOS we swap in the prefetched next track just
// before the current one ends, so the element never stops playing.

const EARLY_ADVANCE_SECONDS = 0.75;

const IS_IOS = typeof navigator !== 'undefined' && (
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  // iPadOS reports itself as a Mac.
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
);

let earlyAdvancedFrom: string | null = null;

// Also applies whenever audio is going to an AirPlay receiver (Safari on iOS
// or macOS, locked or not): the AirPlay stream can drop in the same gap
// between tracks.
function maybeAdvanceBeforeEnd(a: HTMLAudioElement): void {
  const airPlaying = !!(a as HTMLAudioElement & { webkitCurrentPlaybackTargetIsWireless?: boolean })
    .webkitCurrentPlaybackTargetIsWireless;
  const lockedIOS = IS_IOS && typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if (!airPlaying && !lockedIOS) return;
  if (transportOverride || a.paused) return;
  const { loopMode, hasLoopedOnce } = state;
  // Repeat-one (and the first pass of play-twice) restart the same track.
  if (loopMode === 2 || (loopMode === 1 && !hasLoopedOnce)) return;
  const d = a.duration;
  if (!Number.isFinite(d) || d <= EARLY_ADVANCE_SECONDS * 4) return;
  if (d - a.currentTime > EARLY_ADVANCE_SECONDS) {
    earlyAdvancedFrom = null; // not near the end: re-arm (the same song may come round again)
    return;
  }
  if (earlyAdvancedFrom === a.src) return; // already handed off this track
  earlyAdvancedFrom = a.src;
  // Without a ready prefetch, leave it to the normal `ended` path.
  advancePrefetchedSync();
}

function handleEnded() {
  if (transportOverride) { transportOverride.onEnded(); return; }
  const { loopMode, hasLoopedOnce } = state;
  const a = getAudioEl();

  if (loopMode === 2) {
    if (a) {
      a.currentTime = 0;
      playSafe(a);
    }
    return;
  }

  if (loopMode === 1) {
    if (!hasLoopedOnce) {
      setState({ hasLoopedOnce: true });
      if (a) {
        a.currentTime = 0;
        playSafe(a);
      }
      return;
    }
    setState({ hasLoopedOnce: false });
  }

  // Prefer the synchronous prefetched advance (survives a locked screen); only
  // fall back to the host/async path when no prefetch is ready.
  if (!advancePrefetchedSync()) playNext();
}

// --- React bindings ---------------------------------------------------------

type Setter<T> = (value: T | ((prev: T) => T)) => void;

// Drop-in replacement for useState, backed by the shared store. Lets App's
// existing `const [x, setX] = useState(...)` sites keep working while making
// the value persist across route/remount boundaries.
export function usePlayerField<K extends keyof AudioState>(key: K): [AudioState[K], Setter<AudioState[K]>] {
  const value = useSyncExternalStore(
    subscribe,
    () => state[key],
    () => state[key],
  );
  const setter = useCallback<Setter<AudioState[K]>>((v) => {
    const next = typeof v === 'function' ? (v as (prev: AudioState[K]) => AudioState[K])(state[key]) : v;
    setState({ [key]: next } as unknown as Partial<AudioState>);
  }, [key]);
  return [value, setter];
}

// Read the whole state reactively (used by the global mini-player).
export function useAudioState(): AudioState {
  return useSyncExternalStore(subscribe, getState, getState);
}

// Lightweight selector: true when the persistent HTML5-audio mini player is
// showing a track. Unlike useAudioState this only re-renders when that fact
// flips, not on every currentTime tick — so pages can reserve bottom space for
// the mini player without re-rendering their whole tree during playback.
export function useHasActiveAudio(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (state.activePlayer === 'audio' || state.activePlayer === 'spotify') && !!state.currentSong,
    () => false,
  );
}
