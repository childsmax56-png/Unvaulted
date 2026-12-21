// "Listen together" from anywhere: any view hands over what it's showing, the
// dialog (ListenTogetherDialog, mounted once in main.tsx) starts a room with it
// queued up, and RoomPage picks the songs up on arrival.
import { useSyncExternalStore } from 'react';
import * as audioStore from '../player/audioStore';
import type { Song, PlaylistSong } from '../types';
import type { NewRoomSong } from './useRoom';

export const ROOM_ACCENT = '#22C55E';
// Same cap as the room server's queue (workers/rooms MAX_QUEUE).
export const MAX_ROOM_SONGS = 300;

export interface ListenRequest {
  // What's being shared, shown in the dialog and used as the default room name.
  title: string;
  songs: NewRoomSong[];
  // Seconds into the first song, when it's already playing here.
  position?: number;
}

export function youtubeId(url: string): string | null {
  const m = url.match(/youtu\.be\/([\w-]{11})/)
    ?? url.match(/youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)([\w-]{11})/);
  return m ? m[1] : null;
}

// Rooms can sync direct audio files and YouTube videos.
export function canPlayInRoom(url: string | undefined | null): url is string {
  return !!url && (audioStore.isDirectlyPlayableAudio(url) || !!youtubeId(url));
}

// Uploaded covers are data: URLs, far too big for a room message.
const roomImage = (image?: string) => (image && !image.startsWith('data:') ? image : undefined);

export function toRoomSong(
  song: Song,
  ctx: { era?: string; tracker?: string; artist?: string; image?: string } = {},
): NewRoomSong | null {
  const urls = [song.url, ...(song.urls ?? [])].filter((u): u is string => !!u);
  const url = urls.find(canPlayInRoom);
  if (!url) return null;
  const s = song as Song & { artist?: string; tracker?: string };
  return {
    name: song.name.split('\n')[0],
    url,
    extra: song.extra?.split('\n')[0] || undefined,
    era: s.realEra?.name || ctx.era,
    tracker: s.tracker || ctx.tracker,
    artist: s.artist || ctx.artist,
    image: roomImage(song.image || s.realEra?.image || ctx.image),
  };
}

export function toRoomSongs(songs: Song[], ctx?: Parameters<typeof toRoomSong>[1]): NewRoomSong[] {
  return songs.map((s) => toRoomSong(s, ctx)).filter((s): s is NewRoomSong => !!s).slice(0, MAX_ROOM_SONGS);
}

export function playlistToRoomSongs(songs: PlaylistSong[]): NewRoomSong[] {
  return songs.filter((s) => canPlayInRoom(s.url)).slice(0, MAX_ROOM_SONGS).map((s) => ({
    name: s.songName, url: s.url, era: s.eraName, tracker: s.tracker, artist: s.artist, image: roomImage(s.image),
  }));
}

// --- Dialog state -------------------------------------------------------------

let request: ListenRequest | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openListenTogether(req: ListenRequest = { title: '', songs: [] }) {
  request = req;
  emit();
}
export function closeListenTogether() {
  request = null;
  emit();
}
export function useListenRequest(): ListenRequest | null {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => request, () => null);
}

// --- Hand-off to the room page -------------------------------------------------

const handoffs = new Map<string, ListenRequest>();
export const setHandoff = (code: string, req: ListenRequest) => { handoffs.set(code, req); };
export const peekHandoff = (code: string) => handoffs.get(code);
export function takeHandoff(code: string): ListenRequest | undefined {
  const req = handoffs.get(code);
  handoffs.delete(code);
  return req;
}
