// Search any tracker and pick songs off it.
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { ARTIST_LIST } from '../artists/registry';
import { loadCatalog, type CatalogSong } from '../trackerCatalog';
import { Img } from '../utils';

const TRACKERS = ARTIST_LIST.filter((a) => !a.hidden);

export function TrackerSongPicker({ onPick, accent = 'var(--theme-color)', initialSlug, isAdded }: {
  onPick: (song: CatalogSong) => void;
  accent?: string;
  initialSlug?: string;
  // Extra "already added" check on top of what was picked in this session.
  isAdded?: (song: CatalogSong) => boolean;
}) {
  const [slug, setSlug] = useState(initialSlug || TRACKERS[0]?.slug || '');
  const [q, setQ] = useState('');
  const [songs, setSongs] = useState<CatalogSong[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!slug) return;
    setSongs(null);
    setFailed(false);
    let live = true;
    loadCatalog(slug)
      .then((s) => { if (live) setSongs(s); })
      .catch(() => { if (live) { setSongs([]); setFailed(true); } });
    return () => { live = false; };
  }, [slug]);

  const results = useMemo(() => {
    if (!songs) return [];
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = words.length
      ? songs.filter((s) => {
        const hay = `${s.name} ${s.era ?? ''} ${s.extra ?? ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      : songs;
    return list.slice(0, 80);
  }, [songs, q]);

  return (
    <div className="flex flex-col min-h-0">
      <div className="flex gap-2 p-2">
        <select value={slug} onChange={(e) => setSlug(e.target.value)} aria-label="Tracker"
          className="bg-black/50 border border-white/10 rounded-lg px-2 py-2 text-xs max-w-[45%] text-white">
          {TRACKERS.map((a) => <option key={a.slug} value={a.slug}>{a.artistLabel}</option>)}
        </select>
        <div className="flex-1 flex items-center gap-2 bg-black/50 border border-white/10 rounded-lg px-2">
          <Search className="w-3.5 h-3.5 text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Song or era…" autoFocus
            className="flex-1 bg-transparent py-2 text-xs text-white outline-none min-w-0" />
        </div>
      </div>
      <div className="overflow-y-auto px-1 pb-2 min-h-0">
        {songs === null ? (
          <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-white/30" /></div>
        ) : results.length === 0 ? (
          <p className="text-xs text-white/40 text-center py-8">
            {failed ? 'This tracker didn’t load. Pick it again to retry.' : 'No playable songs found.'}
          </p>
        ) : results.map((s) => {
          const added = picked.has(s.key) || !!isAdded?.(s);
          return (
            <button key={s.key} disabled={added}
              onClick={() => { onPick(s); setPicked((p) => new Set(p).add(s.key)); }}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/5 text-left text-white cursor-pointer disabled:opacity-50">
              <Img src={s.image} w={64} alt="" className="w-8 h-8 rounded object-cover bg-white/5 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate">{s.name}</div>
                <div className="text-[11px] text-white/40 truncate">{s.era}</div>
              </div>
              <span className="text-[11px] font-bold shrink-0" style={{ color: added ? undefined : accent }}>
                {added ? 'Added' : '+ Add'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
