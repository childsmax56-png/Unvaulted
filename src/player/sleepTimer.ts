// Sleep timer: pauses playback after a set number of minutes, or when the
// current song finishes. Lives at module level so it keeps running while the
// quick access sheet that set it is closed.

import { useSyncExternalStore } from 'react';
import * as audioStore from './audioStore';

export type SleepTimer =
  | { mode: 'minutes'; endsAt: number }
  | { mode: 'track'; songName: string }
  | null;

let timer: SleepTimer = null;
let interval: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function emit() { listeners.forEach(l => l()); }

function stopTicking() {
  if (interval) clearInterval(interval);
  interval = null;
}

function fire() {
  audioStore.pause();
  cancelSleepTimer();
}

function tick() {
  if (!timer) return stopTicking();
  if (timer.mode === 'minutes') {
    if (Date.now() >= timer.endsAt) fire();
    else emit(); // refresh the countdown
    return;
  }
  // End of track: pause in the song's last second, or as soon as playback has
  // moved on to another song (whichever we see first).
  const a = audioStore.getAudioEl();
  const current = audioStore.getState().currentSong?.name;
  if ((a && a.duration && a.currentTime >= a.duration - 1) || (current && current !== timer.songName)) fire();
}

function start(next: SleepTimer) {
  timer = next;
  stopTicking();
  interval = setInterval(tick, 500);
  emit();
}

export function setSleepTimerMinutes(minutes: number) {
  start({ mode: 'minutes', endsAt: Date.now() + minutes * 60_000 });
}

export function setSleepTimerEndOfTrack(songName: string) {
  start({ mode: 'track', songName });
}

export function cancelSleepTimer() {
  timer = null;
  stopTicking();
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

// Re-renders every half second while a minutes timer runs, for the countdown.
let snapshot = { timer, now: Date.now() };
function getSnapshot() {
  const now = Math.floor(Date.now() / 1000);
  if (snapshot.timer !== timer || Math.floor(snapshot.now / 1000) !== now) snapshot = { timer, now: Date.now() };
  return snapshot;
}

export function useSleepTimer() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function formatRemaining(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
