import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, Play, Trash2, Pencil, Check, X, ChevronUp, ChevronDown, ChevronLeft, ListMusic, Shuffle, ImagePlus, Download, Home, Heart, Share2, ExternalLink, Star } from 'lucide-react';
import { SiSpotify } from 'react-icons/si';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { useGlobalPlaylists, FAVORITES_ID } from './GlobalPlaylistContext';
import { UserPlaylist, PlaylistSong, Song, Era } from './types';
import { ArtImage } from './components/ArtGallery';
import { eraArtwork } from './eraArtwork';
import * as audioStore from './player/audioStore';
import { isSpotifyLoggedIn } from './spotify';
import { handleDownloadFile, prepareAudioDownload, type SongMeta, buildArtistTag, buildTitleTag, buildDownloadName, ALBUM_RELEASE_DATES, createSlug, pixeldrainProxyUrl, formatTextWithTags } from './utils';
import { useSettings } from './SettingsContext';
import { ListenTogetherButton } from './rooms/ListenTogetherButton';
import { playlistToRoomSongs } from './rooms/listenTogether';
import { yeditFolder, yeditPath } from './yedits';

// Prefer the song's real era cover (bundled per tracker) over whatever was
// stored (older entries stored the tracker logo). Falls back to the stored image.
function songArtwork(entry: PlaylistSong): string | undefined {
  return eraArtwork(entry.tracker, entry.eraName) || entry.image;
}

export const PAGE_ACCENT = '#C9A224';

// Downscale an uploaded image to ~512px JPEG dataURL — small enough to store in
// localStorage and sync in the D1 `cover` TEXT column.
function fileToCover(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 512;
        const scale = Math.min(max / img.width, max / img.height, 1);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('no canvas'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Build a playable Song (with a synthetic Era) from a stored playlist entry so a
// globally-mixed playlist plays cross-tracker without loading that tracker.
export function entryToSong(entry: PlaylistSong): Song {
  const art = songArtwork(entry);
  const era: Era = { name: entry.eraName || '', image: art, data: {} };
  const s: any = { ...(entry.song || {}) };
  s.name = entry.songName;
  s.url = entry.url || entry.song?.url || '';
  s.image = art || entry.song?.image;
  s.extra = s.extra || entry.eraName;
  s.realEra = era;
  s.artist = entry.artist;
  s.tracker = entry.tracker;
  return s as Song;
}

// Spotify links can't go through the <audio> engine; they get an inline
// Spotify embed instead. Returns the embed URL, or null for non-Spotify links.
function spotifyEmbedUrl(url: string): string | null {
  const m = url.match(/open\.spotify\.com(?:\/intl-[a-z]+)?\/(track|album|playlist)\/([A-Za-z0-9]+)/);
  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}?utm_source=generator&theme=0` : null;
}

interface SharedPlaylist { name: string; cover?: string; songs: PlaylistSong[] }

// Encode a playlist into a shareable link. Custom-uploaded (data:) covers are
// dropped so the URL stays a sane length; http(s) covers are kept.
function encodeShareLink(playlist: UserPlaylist): string {
  const data: SharedPlaylist = {
    name: playlist.name,
    cover: playlist.cover && !playlist.cover.startsWith('data:') ? playlist.cover : undefined,
    songs: playlist.songs.map(s => ({
      songName: s.songName, eraName: s.eraName, url: s.url,
      tracker: s.tracker, image: s.image, artist: s.artist,
    })),
  };
  const encoded = btoa(encodeURIComponent(JSON.stringify(data)));
  return `${window.location.origin}/playlists?shared=${encodeURIComponent(encoded)}`;
}

function decodeShared(encoded: string): SharedPlaylist | null {
  try {
    const data = JSON.parse(decodeURIComponent(atob(decodeURIComponent(encoded))));
    if (data && typeof data.name === 'string' && Array.isArray(data.songs)) return data as SharedPlaylist;
  } catch { /* malformed link */ }
  return null;
}

// Build an in-app route back to this song on its source tracker. The tracker
// parses /{slug}/album/{eraSlug} to open the era, then ?song={songSlug} (same
// createSlug scheme as getSongSlug) auto-plays the matching row.
function trackerSongPath(entry: PlaylistSong): string | null {
  if (!entry.tracker) return null;
  if (entry.tracker === 'yedits') return yeditFolder(entry) ? yeditPath(yeditFolder(entry)!) : '/yedits';
  const eraSlug = entry.eraName ? createSlug(entry.eraName) : '';
  if (!eraSlug) return `/${entry.tracker}/`;
  const songSlug = createSlug(entry.songName);
  return `/${entry.tracker}/album/${eraSlug}${songSlug ? `?song=${songSlug}` : ''}`;
}

function isDirectlyDownloadable(url: string): boolean {
  return url.includes('pillows.su/f/') || url.includes('pillowcase.su/f/') || url.includes('imgur.gg/f/') || url.includes('i.imgur.com') || url.includes('krakenfiles.com/view/') || url.includes('pixeldrain.com/u/');
}

async function resolveDownloadUrl(url: string): Promise<string | null> {
  if (url.includes('pillows.su/f/') || url.includes('pillowcase.su/f/')) {
    const host = url.includes('pillows.su') ? 'api.pillows.su' : 'api.pillowcase.su';
    const hash = url.split('/f/')[1]?.split('/')[0]?.split('?')[0];
    if (hash) return `https://${host}/api/get/${hash}`;
  }
  if (url.includes('imgur.gg/f/')) {
    const id = url.split('/f/')[1];
    const host = new URL(url).host;
    if (id) {
      const res = await fetch(`https://${host}/api/file/${id}`).catch(() => null);
      if (res?.ok) {
        const data = await res.json().catch(() => null);
        if (data?.cdnUrl) return data.cdnUrl;
      }
    }
  }
  if (url.includes('i.imgur.com')) return url;
  if (url.includes('krakenfiles.com/view/')) return `/api/kraken-proxy?url=${encodeURIComponent(url)}`;
  if (url.includes('pixeldrain.com/u/')) return pixeldrainProxyUrl(url);
  return null;
}

// Fetch a single entry's audio as a named blob, or null if it isn't directly
// downloadable / the fetch fails. `baseName` becomes the filename (sans ext).
// Tagged/converted exactly like a single-song download (pass `meta` to tag).
async function fetchSongFile(entry: PlaylistSong, baseName: string, meta?: SongMeta, convertToMp3 = false): Promise<{ blob: Blob; fileName: string } | null> {
  const rawUrl = entry.url ?? '';
  if (!rawUrl || !isDirectlyDownloadable(rawUrl)) return null;
  const fetchUrl = await resolveDownloadUrl(rawUrl);
  if (!fetchUrl) return null;
  const res = await fetch(fetchUrl).catch(() => null);
  if (!res?.ok) return null;
  const ct = res.headers.get('content-type') ?? '';
  if (ct.startsWith('text/html') || ct.startsWith('application/json')) return null;
  const { blob, ext } = await prepareAudioDownload(await res.blob(), {
    contentType: ct,
    contentDisposition: res.headers.get('content-disposition') ?? '',
    meta,
    cleanTitle: entry.songName,
    convertToMp3,
  });
  return { blob, fileName: `${baseName}${ext}` };
}

// The standalone /playlists page. Trackers show the same panel as a tab.
export function PlaylistsPage() {
  useEffect(() => { document.title = 'Playlists · unvaulted'; }, []);
  return <PlaylistsPanel />;
}

export function PlaylistsPanel({ embedded = false, onPlaySongs, className }: {
  // Inside a tracker (or on the homepage): no page header, themed with
  // --theme-color, and in a tracker songs play through the tracker's own player
  // (which also handles YouTube/SoundCloud).
  embedded?: boolean;
  onPlaySongs?: (songs: Song[], index: number, shuffle: boolean) => void;
  // Replaces the outer classes, e.g. to fill a fixed-height box.
  className?: string;
}) {
  const navigate = useNavigate();
  const {
    playlists, createPlaylist, importPlaylist, renamePlaylist, deletePlaylist,
    removeFromPlaylist, moveSong, setCover, refreshFavorites,
  } = useGlobalPlaylists();
  const ACCENT = embedded ? 'var(--theme-color)' : PAGE_ACCENT;
  const accentStyle = { background: `color-mix(in srgb, ${ACCENT} 15%, transparent)`, color: ACCENT };

  const { settings } = useSettings();

  // The homepage links straight to a playlist (?p=<id>) or the create form (?new=1).
  const [selectedId, setSelectedId] = useState<string | null>(() => (embedded ? null : new URLSearchParams(window.location.search).get('p')));
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [creatingNew, setCreatingNew] = useState(() => !embedded && new URLSearchParams(window.location.search).has('new'));
  const [newName, setNewName] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadingSong, setDownloadingSong] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingShare, setPendingShare] = useState<SharedPlaylist | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [confirmDelete, setConfirmDelete] = useState<UserPlaylist | null>(null);

  const [embedKey, setEmbedKey] = useState<string | null>(null);

  // Hearts may have changed in a tracker since the provider last read them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refreshFavorites(); }, []);

  const canPlayHere = (url: string) =>
    audioStore.canPlayInPage(url) || (!!onPlaySongs && /youtube\.com\/watch|youtu\.be\/|soundcloud\.com/.test(url));

  const playEntries = (entries: PlaylistSong[], startIndex: number, shuffle: boolean) => {
    // Links nothing here can play would stall the queue silently.
    const playable = entries.filter(e => e.url && canPlayHere(e.url));
    const songs = playable.map(entryToSong);
    if (!songs.length) return;
    // Map the clicked row to its position among the playable entries.
    const start = shuffle ? Math.floor(Math.random() * songs.length) : Math.max(0, playable.indexOf(entries[startIndex]));
    if (onPlaySongs) { onPlaySongs(songs, start, shuffle); return; }
    if (shuffle) { void audioStore.playSongListShuffled(songs, songs[0].realEra as Era); return; }
    void audioStore.playSongList(songs, start, songs[start].realEra as Era);
  };

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 2600); };

  // Row click: play in the page when possible (audio, or Spotify with Premium
  // connected); otherwise open Spotify links in an inline embed under the row,
  // and anything else (YouTube, SoundCloud, …) in a new tab.
  const playRow = (entries: PlaylistSong[], i: number) => {
    const entry = entries[i];
    const url = entry.url || '';
    if (!url) return;
    if (canPlayHere(url)) { setEmbedKey(null); playEntries(entries, i, false); return; }
    if (spotifyEmbedUrl(url) && isSpotifyLoggedIn() && !audioStore.getState().spotifyReady && embedKey === null) {
      showToast('Spotify is still connecting. Showing the Spotify player for now.');
    }
    if (spotifyEmbedUrl(url)) {
      const key = `${i}-${url}`;
      if (embedKey !== key) audioStore.pause();
      setEmbedKey(k => (k === key ? null : key));
      return;
    }
    window.open(url, '_blank', 'noopener');
  };

  const playAll = (entries: PlaylistSong[], shuffle: boolean) => {
    if (!entries.some(e => e.url && canPlayHere(e.url))) {
      showToast(entries.some(e => e.url && spotifyEmbedUrl(e.url))
        ? 'Link Spotify Premium in Settings to play Spotify songs here, or tap one to open its player.'
        : 'No songs here can play in the player.');
      return;
    }
    setEmbedKey(null);
    playEntries(entries, 0, shuffle);
  };

  // Detect a shared-playlist link (?shared=… , or legacy ?playlist=…) and offer
  // to import it. Strips the param from the URL either way.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('shared') || params.get('playlist');
    if (!raw) return;
    const decoded = decodeShared(raw);
    if (decoded) setPendingShare(decoded);
    params.delete('shared');
    params.delete('playlist');
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, []);

  const sharePlaylist = (playlist: UserPlaylist) => {
    const link = encodeShareLink(playlist);
    navigator.clipboard.writeText(link)
      .then(() => showToast('Share link copied!'))
      .catch(() => showToast('Couldn’t copy link'));
  };

  const importShared = () => {
    if (!pendingShare) return;
    const id = importPlaylist(pendingShare);
    setPendingShare(null);
    setSelectedId(id);
    showToast('Playlist added');
  };

  const selected = playlists.find(p => p.id === selectedId) ?? null;

  const handleCreate = () => {
    if (!newName.trim()) return;
    const id = createPlaylist(newName.trim());
    setSelectedId(id);
    setNewName('');
    setCreatingNew(false);
  };

  const handleRenameConfirm = () => {
    if (renamingId && renameValue.trim()) renamePlaylist(renamingId, renameValue.trim());
    setRenamingId(null);
    setRenameValue('');
  };

  const handleDelete = (id: string) => {
    deletePlaylist(id);
    setConfirmDelete(null);
    if (selectedId === id) setSelectedId(null);
  };

  const onUploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selected) return;
    try {
      const cover = await fileToCover(file);
      setCover(selected.id, cover);
      showToast('Cover updated');
    } catch {
      showToast('Couldn’t load that image');
    }
  };

  const songTagMeta = (entry: PlaylistSong): SongMeta | undefined => {
    if (!settings.embedMetadata) return undefined;
    const eraName = entry.eraName || '';
    return {
      title: buildTitleTag(entry.songName, settings.tagFeaturedArtists),
      artist: buildArtistTag(entry.songName, eraName, settings.tagFeaturedArtists, entry.artist),
      album: eraName,
      year: ALBUM_RELEASE_DATES[eraName]?.split('/').pop(),
      artworkUrl: songArtwork(entry),
    };
  };

  const downloadZip = async (playlist: UserPlaylist) => {
    if (downloading) return;
    setDownloading(true);
    showToast('Building zip…');
    const zip = new JSZip();
    const usedNames = new Set<string>();
    let tracklist = `${playlist.name}\n${'─'.repeat(playlist.name.length)}\n\n`;
    let downloaded = 0, skipped = 0;
    for (let i = 0; i < playlist.songs.length; i++) {
      const entry = playlist.songs[i];
      const rawUrl = entry.url ?? '';
      const displayNum = String(i + 1).padStart(2, '0');
      const baseName = `${displayNum}. ${entry.songName}`;
      tracklist += `${baseName}`;
      if (rawUrl) tracklist += `\n  ${rawUrl}`;
      tracklist += '\n\n';
      if (!rawUrl || !isDirectlyDownloadable(rawUrl)) { skipped++; continue; }
      try {
        const file = await fetchSongFile(entry, baseName, songTagMeta(entry), settings.convertToMp3);
        if (!file) { skipped++; continue; }
        let fileName = file.fileName;
        if (usedNames.has(fileName)) fileName = fileName.replace(/(\.[^.]+)$/, ` (${i + 1})$1`);
        usedNames.add(fileName);
        zip.file(fileName, file.blob);
        downloaded++;
      } catch { skipped++; }
    }
    zip.file('tracklist.txt', tracklist);
    try {
      const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      saveAs(zipBlob, `${playlist.name.replace(/[^a-z0-9 ]/gi, '_')}.zip`);
      showToast(downloaded > 0
        ? `Downloaded ${downloaded} file${downloaded !== 1 ? 's' : ''}${skipped > 0 ? ` (${skipped} skipped)` : ''}`
        : 'No direct downloads found — tracklist saved');
    } catch {
      showToast('Failed to create zip');
    }
    setDownloading(false);
  };

  // Download a single song directly to the user's device. Routes through the
  // same handleDownloadFile the tracker uses, so tagged metadata + artwork (when
  // embedMetadata is on), MP3 conversion, and proxy fallbacks all apply here too.
  // Keyed by index so the spinner only shows on the row being fetched.
  const downloadSong = async (entry: PlaylistSong, index: number) => {
    const key = `${index}-${entry.url}`;
    if (downloadingSong) return;
    if (!entry.url || !isDirectlyDownloadable(entry.url)) {
      showToast('This song isn’t directly downloadable');
      return;
    }
    setDownloadingSong(key);
    try {
      await handleDownloadFile(entry.url, buildDownloadName(entry.songName, settings.tagFeaturedArtists, settings.tagsAsEmojis), settings.tagsAsEmojis, songTagMeta(entry), undefined, settings.convertToMp3);
    } catch {
      showToast('Couldn’t download this song');
    } finally {
      setDownloadingSong(null);
    }
  };

  const isFav = (p: UserPlaylist) => p.id === FAVORITES_ID;
  // Leave room for the fixed global player so the last rows can scroll into view.
  const audio = audioStore.useAudioState();
  // (A spacer, not padding: bottom padding on these flex-row scroll containers
  // doesn't count toward their height, so it never cleared the player.)
  const playerSpacer = !embedded && (audio.activePlayer === 'audio' || audio.activePlayer === 'spotify') && audio.currentSong
    ? <div aria-hidden className="h-48 md:h-28 shrink-0" />
    : null;

  return (
    <div className={className ?? (embedded ? 'min-h-full text-white flex flex-col' : 'min-h-screen bg-black text-white flex flex-col')}>
      {/* Top bar */}
      {!embedded && (
      <div className="flex items-center gap-3 px-4 md:px-8 py-4 border-b border-white/10 shrink-0">
        <button onClick={() => navigate('/')} className="flex items-center gap-1.5 text-white/60 hover:text-white text-sm cursor-pointer transition-colors" title="Home">
          <Home className="w-4 h-4" /> <span className="hidden sm:inline">Home</span>
        </button>
        <h1 className="text-lg md:text-xl font-black tracking-tight ml-1">Playlists</h1>
      </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Sidebar list */}
        <div className={`shrink-0 border-r border-white/5 flex flex-col ${selectedId || creatingNew ? 'hidden md:flex md:w-72' : 'w-full md:w-72'}`}>
          <div className="p-4 border-b border-white/5 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-widest text-white/50">Your Playlists</span>
            <button onClick={() => { setCreatingNew(true); setSelectedId(null); }} className="p-1 rounded text-white/40 hover:text-white hover:bg-white/10 transition-colors cursor-pointer" title="New playlist">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {playlists.map(p => (
              <button
                key={p.id}
                onClick={() => { setSelectedId(p.id); setCreatingNew(false); if (isFav(p)) refreshFavorites(); }}
                className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${selectedId === p.id ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'}`}
              >
                <div className="w-10 h-10 rounded overflow-hidden shrink-0 bg-white/5 flex items-center justify-center">
                  {isFav(p)
                    ? <Heart className="w-4 h-4 text-rose-400 fill-rose-400" />
                    : p.cover
                      ? <ArtImage url={p.cover} alt={p.name} />
                      : <ListMusic className="w-4 h-4 text-white/30" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{p.name}</div>
                  <div className="text-[10px] text-white/30">{p.songs.length} song{p.songs.length !== 1 ? 's' : ''}</div>
                </div>
              </button>
            ))}
            {playerSpacer}
          </div>
        </div>

        {/* Main panel */}
        <div className={`overflow-y-auto ${selectedId || creatingNew ? 'flex-1' : 'hidden md:block md:flex-1'}`}>
          <AnimatePresence mode="wait">
            {creatingNew ? (
              <motion.div key="create" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="max-w-md">
                <button onClick={() => { setCreatingNew(false); setNewName(''); }} className="md:hidden flex items-center gap-1.5 px-4 py-3 text-white/50 hover:text-white text-sm border-b border-white/5 w-full">
                  <ChevronLeft className="w-4 h-4" /> Back
                </button>
                <div className="p-8">
                  <h2 className="text-lg font-bold mb-6">New Playlist</h2>
                  <input
                    autoFocus value={newName} onChange={e => setNewName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') { setCreatingNew(false); setNewName(''); } }}
                    placeholder="Playlist name..."
                    className="w-full bg-white/10 border border-white/20 rounded-lg px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/40"
                  />
                  <div className="flex gap-3 mt-4">
                    <button onClick={handleCreate} className="px-6 py-2 rounded-lg text-sm font-semibold cursor-pointer" style={accentStyle}>Create</button>
                    <button onClick={() => { setCreatingNew(false); setNewName(''); }} className="px-6 py-2 rounded-lg bg-white/5 text-white/50 text-sm font-semibold hover:bg-white/10 transition-colors cursor-pointer">Cancel</button>
                  </div>
                </div>
              </motion.div>
            ) : selected ? (
              <motion.div key={selected.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col">
                <button onClick={() => setSelectedId(null)} className="md:hidden flex items-center gap-1.5 px-4 py-3 text-white/50 hover:text-white text-sm border-b border-white/5">
                  <ChevronLeft className="w-4 h-4" /> Back
                </button>

                {/* Header */}
                <div className="px-4 md:px-6 py-4 md:py-5 border-b border-white/5 flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-5">
                  {isFav(selected) ? (
                    <div className="w-24 h-24 shrink-0 rounded-xl overflow-hidden bg-gradient-to-br from-rose-500/30 to-fuchsia-500/20 border border-white/10 flex items-center justify-center">
                      <Heart className="w-10 h-10 text-rose-400 fill-rose-400" />
                    </div>
                  ) : (
                    <button onClick={() => fileInputRef.current?.click()} className="group relative w-24 h-24 shrink-0 rounded-xl overflow-hidden bg-white/5 border border-white/10 hover:border-white/40 transition-all cursor-pointer" title="Upload cover">
                      {selected.cover ? <ArtImage url={selected.cover} alt={selected.name} /> : <div className="w-full h-full flex items-center justify-center"><ListMusic className="w-8 h-8 text-white/20" /></div>}
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1">
                        <ImagePlus className="w-5 h-5 text-white" />
                        <span className="text-[9px] text-white/80 uppercase tracking-wider">Upload</span>
                      </div>
                    </button>
                  )}
                  <input ref={fileInputRef} type="file" accept="image/*" onChange={onUploadCover} className="hidden" />

                  <div className="flex-1 min-w-0">
                    {renamingId === selected.id ? (
                      <div className="flex items-center gap-2">
                        <input autoFocus value={renameValue} onChange={e => setRenameValue(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') handleRenameConfirm(); if (e.key === 'Escape') setRenamingId(null); }}
                          className="bg-white/10 border border-white/20 rounded px-3 py-1 text-sm text-white focus:outline-none focus:border-white/40" />
                        <button onClick={handleRenameConfirm} className="p-1 cursor-pointer" style={{ color: ACCENT }}><Check className="w-4 h-4" /></button>
                        <button onClick={() => setRenamingId(null)} className="p-1 text-white/40 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <h1 className="text-xl font-bold truncate">{selected.name}</h1>
                        {!isFav(selected) && (
                          <button onClick={() => { setRenamingId(selected.id); setRenameValue(selected.name); }} className="p-1 text-white/30 hover:text-white transition-colors cursor-pointer" title="Rename">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-white/40 mt-0.5">{selected.songs.length} song{selected.songs.length !== 1 ? 's' : ''}{isFav(selected) ? ' • from all trackers' : ''}</p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {selected.songs.length > 0 && (
                      <>
                        <button onClick={() => { audioStore.setState({ isShuffle: false }); playAll(selected.songs, false); }} className="flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider cursor-pointer" style={accentStyle}>
                          <Play className="w-3.5 h-3.5" /> Play
                        </button>
                        <button onClick={() => playAll(selected.songs, true)} className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/5 text-white/60 text-xs font-semibold uppercase tracking-wider hover:bg-white/10 hover:text-white transition-colors cursor-pointer">
                          <Shuffle className="w-3.5 h-3.5" /> Shuffle
                        </button>
                        <ListenTogetherButton title={selected.name} songs={() => playlistToRoomSongs(selected.songs)} className="!p-2 !text-white/30 hover:!text-white [&>svg]:w-4 [&>svg]:h-4" />
                        <button onClick={() => downloadZip(selected)} disabled={downloading} className="p-2 rounded text-white/30 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40" title="Download as zip">
                          <Download className={`w-4 h-4 ${downloading ? 'animate-pulse' : ''}`} />
                        </button>
                        <button onClick={() => sharePlaylist(selected)} className="p-2 rounded text-white/30 hover:text-white hover:bg-white/10 transition-colors cursor-pointer" title="Copy share link">
                          <Share2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    {!isFav(selected) && (
                      <button onClick={() => setConfirmDelete(selected)} className="p-2 rounded text-white/30 hover:text-red-400 hover:bg-red-400/10 transition-colors cursor-pointer" title="Delete playlist">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Songs */}
                {selected.songs.length === 0 ? (
                  <div className="py-16 text-center text-white/30 text-sm px-6">
                    {isFav(selected)
                      ? <>No favorites yet. Tap the <Star className="w-4 h-4 inline mx-1" /> on any song in a tracker.</>
                      : <>No songs yet. Add songs from any tracker using the <ListMusic className="w-4 h-4 inline mx-1" /> button.</>}
                  </div>
                ) : (
                  <div className="py-2">
                    {selected.songs.map((entry, i) => (
                      <div key={`${entry.tracker}-${entry.url}-${i}`}>
                      <div className="group flex items-center px-4 md:px-6 py-2.5 hover:bg-white/5 transition-colors cursor-pointer" onClick={() => playRow(selected.songs, i)}>
                        <span className="w-8 text-xs font-mono text-white/30 group-hover:text-white/60 shrink-0">{i + 1}</span>
                        <div className="w-9 h-9 rounded overflow-hidden shrink-0 bg-white/5 mr-3">
                          {songArtwork(entry) && <ArtImage url={songArtwork(entry)!} alt={entry.songName} />}
                        </div>
                        <div className="flex-1 min-w-0 pr-4">
                          <div className="text-sm font-medium truncate flex items-center gap-1.5">
                            {entry.url && spotifyEmbedUrl(entry.url) && <SiSpotify className="w-3 h-3 shrink-0 text-[#1DB954]" title="Plays via Spotify" />}
                            <div className="truncate min-w-0">{formatTextWithTags(entry.songName.split('\n')[0])}</div>
                          </div>
                          <div className="text-[10px] text-white/40 mt-0.5 truncate">{entry.artist ? `${entry.artist} • ` : ''}{entry.eraName}</div>
                        </div>
                        <div className="flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                          {trackerSongPath(entry) && (
                            <button onClick={(e) => { e.stopPropagation(); navigate(trackerSongPath(entry)!); }} className="p-1 text-white/40 hover:text-white transition-colors cursor-pointer" title="Visit on original tracker"><ExternalLink className="w-3.5 h-3.5" /></button>
                          )}
                          <ListenTogetherButton title={entry.songName} songs={playlistToRoomSongs([entry])} className="!text-white/40 hover:!text-white" />
                          {entry.url && isDirectlyDownloadable(entry.url) && (
                            <button onClick={(e) => { e.stopPropagation(); downloadSong(entry, i); }} disabled={!!downloadingSong} className="p-1 text-white/40 hover:text-white disabled:opacity-30 transition-colors cursor-pointer" title="Download song"><Download className={`w-3.5 h-3.5 ${downloadingSong === `${i}-${entry.url}` ? 'animate-pulse' : ''}`} /></button>
                          )}
                          {!isFav(selected) && (
                            <>
                              <button onClick={(e) => { e.stopPropagation(); if (i > 0) moveSong(selected.id, i, i - 1); }} disabled={i === 0} className="p-1 text-white/40 hover:text-white disabled:opacity-20 transition-colors cursor-pointer" title="Move up"><ChevronUp className="w-3.5 h-3.5" /></button>
                              <button onClick={(e) => { e.stopPropagation(); if (i < selected.songs.length - 1) moveSong(selected.id, i, i + 1); }} disabled={i === selected.songs.length - 1} className="p-1 text-white/40 hover:text-white disabled:opacity-20 transition-colors cursor-pointer" title="Move down"><ChevronDown className="w-3.5 h-3.5" /></button>
                              <button onClick={(e) => { e.stopPropagation(); removeFromPlaylist(selected.id, entry.url, entry.songName); }} className="p-1 text-white/30 hover:text-red-400 transition-colors cursor-pointer" title="Remove"><X className="w-3.5 h-3.5" /></button>
                            </>
                          )}
                        </div>
                      </div>
                      {embedKey === `${i}-${entry.url}` && entry.url && spotifyEmbedUrl(entry.url) && (
                        <div className="px-4 md:px-6 pb-3">
                          <iframe
                            src={spotifyEmbedUrl(entry.url)!}
                            title={`${entry.songName} on Spotify`}
                            className="w-full rounded-xl border-0"
                            height={entry.url.includes('/track/') ? 80 : 152}
                            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                            loading="lazy"
                          />
                        </div>
                      )}
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            ) : (
              <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col items-center justify-center h-full py-32 text-white/30">
                <ListMusic className="w-12 h-12 mb-4 opacity-30" />
                <p className="text-sm">Select a playlist or create a new one</p>
              </motion.div>
            )}
          </AnimatePresence>
          {playerSpacer}
        </div>
      </div>

      {/* Import shared playlist */}
      <AnimatePresence>
        {pendingShare && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10200] bg-black/70 flex items-center justify-center p-4" onClick={() => setPendingShare(null)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#111] border border-white/10 rounded-xl max-w-sm w-full p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
              <h2 className="text-lg font-bold text-white mb-1">Import Playlist</h2>
              <p className="text-white/50 text-sm mb-4">Someone shared a playlist with you.</p>
              <div className="bg-white/5 rounded-lg px-4 py-3 mb-6">
                <div className="text-white font-semibold truncate">{pendingShare.name}</div>
                <div className="text-white/40 text-xs mt-0.5">{pendingShare.songs.length} song{pendingShare.songs.length !== 1 ? 's' : ''}</div>
              </div>
              <div className="flex gap-3">
                <button onClick={importShared} className="flex-1 py-2.5 rounded-lg text-sm font-semibold cursor-pointer" style={accentStyle}>Add to My Playlists</button>
                <button onClick={() => setPendingShare(null)} className="flex-1 py-2.5 rounded-lg bg-white/5 text-white/50 text-sm font-semibold hover:bg-white/10 transition-colors cursor-pointer">Dismiss</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {confirmDelete && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10200] bg-black/70 flex items-center justify-center p-4" onClick={() => setConfirmDelete(null)}>
            <div role="dialog" aria-modal="true" aria-label="Delete playlist" className="bg-[#111] border border-white/10 rounded-xl max-w-sm w-full p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
              <h2 className="text-lg font-bold text-white mb-1">Delete “{confirmDelete.name}”?</h2>
              <p className="text-white/50 text-sm mb-5">The songs stay on their trackers. This can’t be undone.</p>
              <div className="flex gap-3">
                <button onClick={() => handleDelete(confirmDelete.id)} className="flex-1 py-2.5 rounded-lg bg-red-500/20 text-red-300 text-sm font-semibold hover:bg-red-500/30 cursor-pointer">Delete</button>
                <button onClick={() => setConfirmDelete(null)} className="flex-1 py-2.5 rounded-lg bg-white/5 text-white/60 text-sm font-semibold hover:bg-white/10 cursor-pointer">Keep it</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="fixed bottom-28 left-1/2 -translate-x-1/2 z-[70] bg-white/10 backdrop-blur-xl border border-white/15 rounded-full px-5 py-2 text-sm text-white shadow-2xl">
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
