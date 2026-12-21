// The one place to start or join a room. Opened from any media through
// openListenTogether(); replaces the old /rooms lobby page.
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Globe, Loader2, Lock, Users, X } from 'lucide-react';
import { Img } from '../utils';
import { getToken, isLoggedIn } from '../comments';
import * as audioStore from '../player/audioStore';
import { roomsUrl, unlockAudio } from './useRoom';
import { ROOM_ACCENT, closeListenTogether, setHandoff, useListenRequest, type ListenRequest } from './listenTogether';

export interface LiveRoom { code: string; name: string; hostName: string; members: number; nowPlaying: string | null; nowImage: string | null }

export function useLiveRooms(active = true): LiveRoom[] | null {
  const [rooms, setRooms] = useState<LiveRoom[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    const load = () => fetch(roomsUrl(''))
      .then((r) => (r.ok ? r.json() : { rooms: [] }))
      .then((d) => { if (live) setRooms(d.rooms ?? []); })
      .catch(() => { if (live) setRooms([]); });
    load();
    const t = window.setInterval(() => { if (!document.hidden) load(); }, 20_000);
    return () => { live = false; window.clearInterval(t); };
  }, [active]);
  return rooms;
}

export const cleanRoomCode = (raw: string) => raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

export function ListenTogetherDialog() {
  const request = useListenRequest();
  return request ? createPortal(<Dialog request={request} />, document.body) : null;
}

function Dialog({ request }: { request: ListenRequest }) {
  const navigate = useNavigate();
  const rooms = useLiveRooms();
  const [name, setName] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const close = useCallback(() => closeListenTogether(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  const { title, songs } = request;
  const nothingPlayable = !!title && songs.length === 0;
  const code = cleanRoomCode(joinCode);

  const go = (to: string) => { close(); navigate(to); };

  const start = async () => {
    // Still inside the click: phones only allow audio that a tap unlocked.
    if (!audioStore.hasEverPlayed()) unlockAudio();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(roomsUrl(''), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ name: (name.trim() || title).slice(0, 60), isPublic }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.code) throw new Error(d.error || 'Could not start a room. Try again.');
      setHandoff(d.code, request);
      go(`/rooms/${d.code}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[10300] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 text-white" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label="Listen together" onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[88dvh] overflow-y-auto bg-[#111] border border-white/10 rounded-t-2xl sm:rounded-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col gap-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold">Listen together</h2>
            <p className="text-sm text-white/50 mt-0.5">Everyone hears the same moment, with a shared queue and chat.</p>
          </div>
          <button onClick={close} aria-label="Close" className="p-1 text-white/40 hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        {title && !nothingPlayable && (
          <div className="flex items-center gap-3 rounded-xl bg-white/5 p-2.5">
            {songs[0]?.image
              ? <Img src={songs[0].image} w={120} alt="" className="w-11 h-11 rounded-lg object-cover bg-white/5 shrink-0" />
              : <div className="w-11 h-11 rounded-lg bg-white/5 grid place-items-center shrink-0"><Users className="w-4 h-4 text-white/30" /></div>}
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{title}</div>
              <div className="text-xs text-white/45 truncate">{songs.length === 1 ? (songs[0].artist || songs[0].era || '1 song') : `${songs.length} songs`}</div>
            </div>
          </div>
        )}
        {nothingPlayable && (
          <p className="text-sm text-amber-200/80 rounded-xl bg-amber-200/5 p-3">Nothing in “{title}” can play in a room. Rooms play audio files and YouTube videos.</p>
        )}

        {isLoggedIn() ? (
          <div className="flex flex-col gap-3">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={title || 'Room name (optional)'} aria-label="Room name"
              onKeyDown={(e) => { if (e.key === 'Enter' && !busy) start(); }}
              className="bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-white/30" />
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Who can find this room">
              {([[false, Lock, 'Invite only'], [true, Globe, 'Anyone can join']] as const).map(([v, Icon, label]) => (
                <button key={label} onClick={() => setIsPublic(v)} aria-pressed={isPublic === v}
                  className={`flex items-center justify-center gap-2 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${isPublic === v ? 'border-white/40 bg-white/10 text-white' : 'border-white/10 text-white/50 hover:text-white'}`}>
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
            <button onClick={start} disabled={busy}
              className="flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold text-black cursor-pointer disabled:opacity-60" style={{ background: ROOM_ACCENT }}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />} {busy ? 'Starting…' : 'Start a room'}
            </button>
            {err && <p className="text-xs text-red-400 text-center">{err}</p>}
          </div>
        ) : (
          <div className="rounded-xl bg-white/5 p-3 flex items-center gap-3">
            <p className="text-sm text-white/60 flex-1">Sign in to start a room. You can join one without an account.</p>
            <button onClick={() => go('/?signin=1')} className="px-3 py-2 rounded-lg text-xs font-bold text-black cursor-pointer shrink-0" style={{ background: ROOM_ACCENT }}>Sign in</button>
          </div>
        )}

        <div className="border-t border-white/10 pt-4 flex flex-col gap-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) go(`/rooms/${code}`); }}>
            <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Have a code? Enter it here" aria-label="Room code" autoCapitalize="characters" autoComplete="off"
              className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-white/30" />
            <button type="submit" disabled={code.length !== 6} className="px-4 rounded-lg bg-white/10 hover:bg-white/15 text-sm font-semibold cursor-pointer disabled:opacity-40">Join</button>
          </form>
          {rooms && rooms.length > 0 && (
            <div className="flex flex-col">
              <div className="text-xs text-white/40 mb-1">Live now</div>
              {rooms.slice(0, 8).map((r) => (
                <button key={r.code} onClick={() => go(`/rooms/${r.code}`)} className="flex items-center gap-3 px-2 py-2 -mx-2 rounded-lg hover:bg-white/5 text-left cursor-pointer">
                  <Img src={r.nowImage ?? undefined} w={64} alt="" className="w-9 h-9 rounded object-cover bg-white/5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{r.name}</div>
                    <div className="text-[11px] text-white/40 truncate">{r.nowPlaying || `Hosted by ${r.hostName}`}</div>
                  </div>
                  <span className="text-[11px] text-white/40 flex items-center gap-1"><Users className="w-3 h-3" />{r.members}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-white/30" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
