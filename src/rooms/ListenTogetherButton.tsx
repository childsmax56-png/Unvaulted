// "Listen together" affordance for rows, headers and players. Renders nothing
// when there's nothing a room could play.
import { Users } from 'lucide-react';
import { openListenTogether } from './listenTogether';
import type { NewRoomSong } from './useRoom';

export function ListenTogetherButton({ title, songs, position, variant = 'icon', className = '' }: {
  title: string;
  // Pass a function for big lists so they're only built on click.
  songs: NewRoomSong[] | (() => NewRoomSong[]);
  position?: () => number;
  variant?: 'icon' | 'pill' | 'player';
  className?: string;
}) {
  if (Array.isArray(songs) && songs.length === 0) return null;
  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openListenTogether({ title, songs: typeof songs === 'function' ? songs() : songs, position: position?.() });
  };
  if (variant === 'pill') {
    return (
      <button onClick={onClick} title="Listen to this with other people"
        className={`w-auto px-4 h-10 flex items-center justify-center gap-2 rounded-full bg-white/5 hover:bg-white/10 text-white/50 hover:text-white transition-colors cursor-pointer ${className}`}>
        <Users className="w-4 h-4" />
        <span className="text-[10px] font-bold tracking-wider uppercase whitespace-nowrap">Listen together</span>
      </button>
    );
  }
  return (
    <button onClick={onClick} title="Listen together" aria-label="Listen together"
      className={`${variant === 'player'
        ? 'w-8 h-8 flex items-center justify-center text-white/40 hover:text-white'
        : 'p-1 rounded text-white/20 hover:text-white hover:bg-white/10'} transition-colors cursor-pointer ${className}`}>
      <Users className={variant === 'player' ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
    </button>
  );
}
