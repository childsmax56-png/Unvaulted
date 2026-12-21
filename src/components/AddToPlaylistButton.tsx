import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Check, ListMusic } from 'lucide-react';
import { useGlobalPlaylists } from '../GlobalPlaylistContext';
import { buildPlaylistEntry } from '../playlistEntry';
import { Song, PlaylistSong } from '../types';

interface Props {
  song: Song;
  eraName: string;
  url: string;
  isCurrentlyPlaying?: boolean;
  // Source tracker slug when rendered outside that tracker (e.g. /producers).
  // Defaults to the song's own, then the active tracker.
  tracker?: string;
  // Ready-made entry, for things that aren't on a tracker (yedits, the feed).
  entry?: PlaylistSong;
  variant?: 'icon' | 'player';
  className?: string;
}

const MENU_WIDTH = 230;
const MENU_MAX_HEIGHT = 300;

export function AddToPlaylistButton({ song, eraName, url, isCurrentlyPlaying, tracker, entry, variant = 'icon', className = '' }: Props) {
  const { playlists, addToPlaylist, createPlaylist, toggleInPlaylist } = useGlobalPlaylists();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const makeEntry = () => entry ?? buildPlaylistEntry(song, { eraName, url, tracker });

  const close = () => { setOpen(false); setCreating(false); setNewName(''); };

  // The menu is drawn over the page rather than inside the row, so scrolling
  // lists and the player bar can't cut it off. It opens upwards near the bottom.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    const below = window.innerHeight - r.bottom;
    setPos(below < MENU_MAX_HEIGHT + 100 && r.top > below
      ? { left, bottom: window.innerHeight - r.top + 4 }
      : { left, top: r.bottom + 4 });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !buttonRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // Its position is fixed, so it would drift away from the row. Phones scroll
    // the page to make room for the keyboard though, so not while typing.
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node) && !menuRef.current?.contains(document.activeElement)) close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const handleCreate = () => {
    if (!newName.trim()) return;
    const id = createPlaylist(newName.trim());
    addToPlaylist(id, makeEntry());
    close();
  };

  // The Favorites list is read-only (managed by the star button), so it isn't
  // offered here.
  const targets = playlists.filter(p => !p.readonly);
  const songName = entry?.songName ?? song.name;
  const songUrl = entry?.url ?? url;
  const has = (p: typeof targets[number]) => p.songs.some(s => s.songName === songName && s.url === songUrl);
  const isInAny = targets.some(has);

  return (
    <>
      <button
        ref={buttonRef}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (open) close(); else setOpen(true); }}
        className={`${variant === 'player' ? 'w-8 h-8 flex items-center justify-center' : 'p-1 rounded'} transition-all cursor-pointer ${
          isInAny
            ? 'text-[var(--theme-color)]/70 hover:text-[var(--theme-color)] hover:bg-[var(--theme-color)]/20'
            : isCurrentlyPlaying
              ? 'text-[var(--theme-color)]/30 hover:text-[var(--theme-color)] hover:bg-[var(--theme-color)]/20'
              : variant === 'player' ? 'text-white/40 hover:text-white' : 'text-white/20 hover:text-white hover:bg-white/10'
        } ${className}`}
        title="Add to playlist"
        aria-label="Add to playlist"
        aria-expanded={open}
      >
        <ListMusic className={variant === 'player' ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
      </button>

      {open && pos && createPortal(
        <div
          ref={menuRef}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[10250] bg-[#1a1a1a] border border-white/10 rounded-lg shadow-2xl overflow-hidden font-sans"
          style={{ width: MENU_WIDTH, ...pos }}
        >
          <div className="overflow-y-auto" style={{ maxHeight: MENU_MAX_HEIGHT }}>
            {targets.length === 0 && !creating && (
              <div className="px-4 py-2.5 text-xs text-white/40">No playlists yet</div>
            )}
            {targets.map(p => {
              const inPlaylist = has(p);
              return (
                <button
                  key={p.id}
                  onClick={() => toggleInPlaylist(p.id, makeEntry())}
                  title={inPlaylist ? `Remove from ${p.name}` : `Add to ${p.name}`}
                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-white/80 hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <Check className={`w-3.5 h-3.5 shrink-0 ${inPlaylist ? 'text-[var(--theme-color,#fff)]' : 'opacity-0'}`} />
                  <span className="truncate flex-1">{p.name}</span>
                  <span className="text-[11px] text-white/30">{p.songs.length}</span>
                </button>
              );
            })}
          </div>
          {creating ? (
            <form className="p-2 border-t border-white/10 flex gap-2" onSubmit={(e) => { e.preventDefault(); handleCreate(); }}>
              <input
                autoFocus
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="Playlist name"
                aria-label="Playlist name"
                className="flex-1 min-w-0 bg-white/10 border border-white/20 rounded px-3 py-1.5 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-white/40"
              />
              <button type="submit" disabled={!newName.trim()} className="text-xs px-3 rounded bg-white/15 text-white hover:bg-white/25 disabled:opacity-40 transition-colors cursor-pointer">Add</button>
            </form>
          ) : (
            <button
              onClick={() => setCreating(true)}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-white/50 hover:text-white hover:bg-white/5 transition-colors border-t border-white/10 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New playlist
            </button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
