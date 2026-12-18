import { motion, AnimatePresence } from 'motion/react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Play, ExternalLink, X, Share2, Volume2, Check, Download, Loader2, Star } from 'lucide-react';
import { Era, Song, SearchFilters } from '../types';
import { useState, useMemo, useEffect, Fragment } from 'react';
import { formatTextWithTags, getCleanSongNameWithTags, createSlug, getSongSlug, ALBUM_RELEASE_DATES, matchesFilters, isSongNotAvailable, looksLikeRealLink, CUSTOM_IMAGES, getArtistName, buildArtistTag, buildTitleTag, buildDownloadName, songCredits, handleDownloadFile, resolveUrl, detectAudioExt, prepareAudioDownload, formatTextForNotification, parseNoteDescription , Img, relPath, absPath, sanitizeFilename, runWithConcurrencyLimit} from '../utils';
import { useDownloadManager } from '../DownloadManagerContext';
import { SongTitle, SongExtra } from './SongTitle';
import { saveAs } from 'file-saver';
import { useSettings } from '../SettingsContext';
import { MvEntry, RemixEntry, SampleEntry } from '../App';
import { findMvsForSong, findRemixesForSong, findSamplesForSong } from './EraDetail';
import { AddToPlaylistButton } from './AddToPlaylistButton';
import { CommentButton } from './CommentButton';
import { ListenTogetherButton } from '../rooms/ListenTogetherButton';
import { roomSongsFrom } from '../rooms/fromView';
import { NoteButton } from './NoteButton';
import { makeEntryKey, makeEraKey, baseEraName, stampSongComment } from '../comments';
import { activeConfig } from '../artists/activeConfig';
import { classifySuberaRows } from '../suberas';
import { SuberaBanner, SuberaJumpBar, uniqueSuberas } from './SuberaBanner';
import { FileKind, getCachedFileKind, isProbeableLink, probeFileKind } from '../fileKind';

export interface MiscEntry {
  Era: string;
  Name: string;
  Notes: string;
  "Copy Length"?: string;
  "File Date"?: string | { valueType: string };
  "Image / Length"?: string | { valueType: string };
  "Date Made"?: string | { valueType: string };
  "Available Length"?: string;
  Quality?: string;
  "Link(s)"?: string;
  Type?: string;
}

interface MiscViewProps {
  eras: Era[];
  miscData: MiscEntry[];
  searchQuery: string;
  filters: SearchFilters;
  onPlaySong: (song: Song, era: Era, contextTracks?: Song[]) => void;
  currentSong?: Song | null;
  isPlaying?: boolean;
  mvData?: MvEntry[];
  remixData?: RemixEntry[];
  samplesData?: SampleEntry[];
  toggleFavorite?: (song: Song, eraName: string) => void;
  favoriteKeys?: { songName: string; eraName: string; url: string }[];
}

const ERA_MAPPINGS: Record<string, string> = {
  "Donda [V1]": "DONDA [V1]",
  "Kids See Ghosts": "KIDS SEE GHOSTS",
  "KIDS SEE GHOSTS": "KIDS SEE GHOSTS",
  "Bully": "BULLY [V1]",
  "BULLY": "BULLY [V1]"
};

// Internal era keys keep the " [Misc Album]" suffix (URL slugs, comment threads
// and favorites are keyed on it); it's only dropped for display.
const displayEraName = (eraName: string) => eraName.replace(/\s*\[Misc Album\]$/, '');

// Hosts the in-app player handles. Anything else (YouTube, Dailymotion, Twitter,
// Streamable…) is video or a web page, so it opens on the site instead.
const PLAYER_HOSTS = /(pillows|pillowcase)\.su\/f\/|pixeldrain\.com\/u\/|imgur\.gg\/f\/|drive\.google\.com|krakenfiles\.com\/view\/|soundcloud\.com/i;

/** Misc rows mix audio with music videos, photos and zips — only audio plays. */
function opensOnSite(url: string, kind: FileKind | undefined): boolean {
  if (!PLAYER_HOSTS.test(url)) return true;
  return !!kind && kind !== 'audio' && kind !== 'unknown';
}

// Comment threads were keyed on the full multi-line sheet name before credits
// moved to `extra`; rebuild that key so existing threads still match.
const commentName = (song: Song) =>
  song.extra ? `${song.name.replace(/ \[Misc\]$/, '')} ${song.extra} [Misc]` : song.name;

function parseMiscToEras(miscData: MiscEntry[], allEras: Era[]): { eraName: string; image?: string; songs: Song[] }[] {
  const eraOrder: string[] = [];
  const eraImages: Record<string, string | undefined> = {};
  const songsByEra: Record<string, Song[]> = {};

  const formatDate = (d: string | { valueType: string } | undefined) => {
    if (!d || typeof d === 'object') return '';
    try {
      if (d.includes('T') || d.includes('Z')) {
        const date = new Date(d);
        if (!isNaN(date.getTime())) {
          return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        }
      }
      return d;
    } catch { return d; }
  };

  const { suberas } = classifySuberaRows(miscData as unknown as Record<string, unknown>[], { nameKey: 'Name' });

  for (const [rowIdx, item] of miscData.entries()) {
    const isBrokenEra = typeof item.Era === 'string' && (item.Era.includes('OG File') || item.Era.includes('Unavailable') || /^\d+ tracks$/.test(item.Era.trim()));
    const isEraHeader = (!item.Era || isBrokenEra) && item.Name && (typeof item["File Date"] === 'object' || typeof item["Date Made"] === 'object');

    if (isEraHeader) {
      const eraName = item.Name.split('\n')[0];
      if (!eraOrder.includes(eraName)) {
        eraOrder.push(eraName);
        const matchingEra = allEras.find(e => e.name === eraName);
        eraImages[eraName] = CUSTOM_IMAGES[eraName] || matchingEra?.image;
      }
      continue;
    }

    if (!item.Era && item.Name && !item.Quality && !item["Link(s)"]) {
      continue;
    }

    if (item.Era && item.Name) {
      if (item.Era.includes('OG File(s)') || isBrokenEra) continue;

      const matchedKey = Object.keys(ERA_MAPPINGS).find(k => k.toLowerCase() === item.Era.toLowerCase());
      const eraName = matchedKey ? ERA_MAPPINGS[matchedKey] : item.Era;
      if (!songsByEra[eraName]) songsByEra[eraName] = [];

      const links = item["Link(s)"] ? item["Link(s)"].split('\n').filter(l => l.trim()) : [];

      // Credits ("(dir. Hype Williams)", "(feat. …)") and alt titles sit on the
      // lines after the title — show them as the secondary line, not the title.
      const [title = '', ...creditLines] = (typeof item.Name === 'string' ? item.Name : '').split('\n').map(l => l.trim()).filter(Boolean);

      const song: Song = {
        name: title + ' [Misc]',
        extra: creditLines.length ? creditLines.join(' ') : undefined,
        description: typeof item.Notes === 'string' ? item.Notes : '',
        track_length: (typeof item["Copy Length"] === 'string' ? item["Copy Length"] : undefined) || (typeof item["Image / Length"] === 'string' ? item["Image / Length"] : undefined) || '',
        leak_date: '',
        file_date: formatDate(item["File Date"] || item["Date Made"]),
        available_length: typeof item["Available Length"] === 'string' ? item["Available Length"] : '',
        quality: typeof item.Quality === 'string' ? item.Quality : '',
        url: links.length > 0 ? links[0] : '',
        urls: links,
        subera: suberas[rowIdx]?.name,
        subera_note: suberas[rowIdx]?.note,
      };

      songsByEra[eraName].push(song);

      if (!eraOrder.includes(eraName)) {
        eraOrder.push(eraName);
        const matchingEra = allEras.find(e => e.name === eraName);
        eraImages[eraName] = CUSTOM_IMAGES[eraName] || matchingEra?.image;
      }
    }
  }

  return eraOrder
    .filter(name => songsByEra[name] && songsByEra[name].length > 0)
    .map(name => ({
      eraName: name + ' [Misc Album]',
      image: eraImages[name],
      songs: songsByEra[name]
    }));
}

export function MiscView({ eras, miscData, searchQuery, filters, onPlaySong, currentSong, isPlaying, mvData = [], remixData = [], samplesData = [], toggleFavorite, favoriteKeys = [] }: MiscViewProps) {
  const { settings } = useSettings();
  const { startJob, updateJob, startItem, finishItem, finishJob } = useDownloadManager();
  const [selectedEra, setSelectedEra] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastHref, setToastHref] = useState<string | null>(null);
  // Bumped as file-type probes land so rows re-render with the right icon.
  const [kindsVersion, setKindsVersion] = useState(0);

  const parsedEras = useMemo(() => {
    return parseMiscToEras(miscData, eras).filter(era => !era.eraName.startsWith('NASIR') && !era.eraName.startsWith('K.T.S.E.') && !era.eraName.startsWith('NEVER STOP') && !era.eraName.startsWith('DAYTONA'));
  }, [miscData, eras]);

  useEffect(() => {
    const path = relPath(window.location.pathname);
    if (path.startsWith('/misc/')) {
      const slug = path.split('/misc/')[1];
      if (slug) {
        const match = parsedEras.find(e => createSlug(e.eraName) === slug);
        if (match) setSelectedEra(match.eraName);
      }
    }
  }, [parsedEras]);

  useEffect(() => {
    const currentPath = relPath(window.location.pathname);
    if (selectedEra) {
      const newPath = `/misc/${createSlug(selectedEra)}`;
      if (currentPath !== newPath) {
        window.history.pushState({ miscEra: selectedEra }, '', absPath(newPath));
      }
    } else {
      if (currentPath.startsWith('/misc/')) {
        window.history.pushState({ miscEra: null }, '', absPath('/misc'));
      }
    }
  }, [selectedEra]);

  useEffect(() => {
    const handlePopState = () => {
      const path = relPath(window.location.pathname);
      if (path.startsWith('/misc/')) {
        const slug = path.split('/misc/')[1];
        const match = parsedEras.find(e => createSlug(e.eraName) === slug);
        setSelectedEra(match ? match.eraName : null);
      } else if (path === '/misc') {
        setSelectedEra(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [parsedEras]);

  const filteredEras = useMemo(() => {
    const hasActiveFilters = filters.tags.length > 0 || filters.qualities.length > 0 || (filters.availableLengths && filters.availableLengths.length > 0) || filters.durationValue !== '' || filters.playableOnly;
    if (!searchQuery && !hasActiveFilters) return parsedEras;

    return parsedEras.map(era => {
      if (!hasActiveFilters && searchQuery && era.eraName.toLowerCase().includes(searchQuery.toLowerCase())) {
        return era;
      }

      const matchingSongs = era.songs.filter(s => {
        if (!matchesFilters(s, searchQuery, filters)) return false;

        if (filters.hasClips) {
          const has = findMvsForSong(s.name, era.eraName, mvData).length > 0;
          if (filters.hasClips === 'include' && !has) return false;
          if (filters.hasClips === 'exclude' && has) return false;
        }

        if (filters.hasRemixes) {
          const has = findRemixesForSong(s.name, era.eraName, remixData).length > 0;
          if (filters.hasRemixes === 'include' && !has) return false;
          if (filters.hasRemixes === 'exclude' && has) return false;
        }

        if (filters.hasSamples) {
          const has = findSamplesForSong(s.name, era.eraName, samplesData).length > 0;
          if (filters.hasSamples === 'include' && !has) return false;
          if (filters.hasSamples === 'exclude' && has) return false;
        }

        return true;
      });
      return { ...era, songs: matchingSongs };
    }).filter(era => era.songs.length > 0);
  }, [parsedEras, searchQuery, filters]);

  const selectedEraData = useMemo(() => {
    if (!selectedEra) return null;
    return parsedEras.find(e => e.eraName === selectedEra) || null;
  }, [selectedEra, parsedEras]);

  const filteredSongs = useMemo(() => {
    if (!selectedEraData) return [];

    const hasActiveFilters = filters.tags.length > 0 || filters.qualities.length > 0 || (filters.availableLengths && filters.availableLengths.length > 0) || filters.durationValue !== '' || filters.playableOnly;
    if (!searchQuery && !hasActiveFilters) return selectedEraData.songs;

    return selectedEraData.songs.filter(s => {
      if (!matchesFilters(s, searchQuery, filters)) return false;

      if (filters.hasClips) {
        const has = findMvsForSong(s.name, selectedEraData.eraName, mvData).length > 0;
        if (filters.hasClips === 'include' && !has) return false;
        if (filters.hasClips === 'exclude' && has) return false;
      }

      if (filters.hasRemixes) {
        const has = findRemixesForSong(s.name, selectedEraData.eraName, remixData).length > 0;
        if (filters.hasRemixes === 'include' && !has) return false;
        if (filters.hasRemixes === 'exclude' && has) return false;
      }

      if (filters.hasSamples) {
        const has = findSamplesForSong(s.name, selectedEraData.eraName, samplesData).length > 0;
        if (filters.hasSamples === 'include' && !has) return false;
        if (filters.hasSamples === 'exclude' && has) return false;
      }

      return true;
    });
  }, [selectedEraData, searchQuery, filters]);

  useEffect(() => {
    let cancelled = false;
    for (const s of filteredSongs) {
      const rawUrl = s.url || (s.urls && s.urls.length > 0 ? s.urls[0] : '');
      if (!rawUrl || getCachedFileKind(rawUrl) || !PLAYER_HOSTS.test(rawUrl) || !isProbeableLink(rawUrl)) continue;
      probeFileKind(rawUrl).then(() => { if (!cancelled) setKindsVersion(v => v + 1); });
    }
    return () => { cancelled = true; };
  }, [filteredSongs]);

  const allPlayableSongs = useMemo(() => {
    return filteredSongs.filter(s => {
      const rawUrl = s.url || (s.urls && s.urls.length > 0 ? s.urls[0] : '');
      const isNotAvailable = isSongNotAvailable(s, rawUrl);
      return rawUrl && rawUrl.includes('pillows.su/f/') && !isNotAvailable && !opensOnSite(rawUrl, getCachedFileKind(rawUrl));
    }).map(s => stampSongComment(s, { tracker: activeConfig.slug, type: 'Misc', era: selectedEra || '' }));
  }, [filteredSongs, selectedEra, kindsVersion]);

  const showToast = (text: string, href?: string, ms = 2500) => {
    setToastMessage(text);
    setToastHref(href ?? null);
    setTimeout(() => { setToastMessage(null); setToastHref(null); }, ms);
  };

  const openOnSite = (rawUrl: string) => {
    // No 'noopener' feature string: with it window.open always returns null,
    // which would hide whether a popup blocker ate the call.
    const win = window.open(rawUrl, '_blank');
    // Popup blockers (Safari/iOS) drop window.open after an await — fall back
    // to a tappable link in the toast.
    if (!win) { showToast('Not an audio file — tap to open', rawUrl, 6000); return; }
    try { win.opener = null; } catch { /* cross-origin */ }
  };

  const handleActivate = async (song: Song, dummyEra: Era) => {
    const rawUrl = song.url || (song.urls && song.urls.length > 0 ? song.urls[0] : '');
    let kind = getCachedFileKind(rawUrl);
    if (!kind && PLAYER_HOSTS.test(rawUrl) && isProbeableLink(rawUrl)) kind = await probeFileKind(rawUrl);
    if (opensOnSite(rawUrl, kind)) { openOnSite(rawUrl); return; }
    onPlaySong(stampSongComment(song, { tracker: activeConfig.slug, type: 'Misc', era: selectedEra || '' }), dummyEra, allPlayableSongs);
  };

  const handleShare = (song: Song, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedEra || !selectedEraData) return;

    if (settings.shareLinkType === 'pillowcase') {
      const rawUrl = song.url || (song.urls && song.urls.length > 0 ? song.urls[0] : '');
      if (rawUrl && rawUrl.includes('pillows.su/f/')) {
        navigator.clipboard.writeText(rawUrl).then(() => {
          setToastMessage('Pillowcase link copied!');
          setTimeout(() => setToastMessage(null), 2000);
        });
        return;
      }
    }

    const shareUrl = `${window.location.origin}/misc/${createSlug(selectedEra)}?song=${getSongSlug(song, selectedEraData.songs)}`;
    navigator.clipboard.writeText(shareUrl).then(() => {
      setToastMessage('Link copied!');
      setTimeout(() => setToastMessage(null), 2000);
    });
  };

  const [isDownloading, setIsDownloading] = useState(false);

  const handleDownloadAlbum = async () => {
    if (!allPlayableSongs.length) return;
    setIsDownloading(true);
    setToastMessage(`Preparing download for ${allPlayableSongs.length} items...`);

    const miscEraName = selectedEraData!.eraName.replace(' [Misc Album]', '');
    const jobId = startJob(miscEraName, allPlayableSongs.length);
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();

    await runWithConcurrencyLimit(allPlayableSongs, async (song) => {
      const rawUrl = song.url || (song.urls && song.urls.length > 0 ? song.urls[0] : '');
      if (!rawUrl || !(rawUrl.includes('pillows.su/f/') || rawUrl.includes('imgur.gg/f/') || rawUrl.includes('ibb.co') || rawUrl.match(/\.(png|jpg|jpeg)$/i) || rawUrl.startsWith('https://i.scdn.co/'))) return;
      try {
        const { fetchUrl, isImage, imageExt, headers } = await resolveUrl(rawUrl);
        const res = await fetch(fetchUrl, headers ? { headers } : undefined);
        if (!res.ok && res.status !== 206) throw new Error('fetch failed');
        const ct = res.headers.get('content-type') ?? '';
        if (ct.startsWith('text/html') || ct.startsWith('application/json')) throw new Error('non-audio response');
        let blob = await res.blob();
        const songTitle = song.name.includes(' - ') ? song.name.substring(song.name.indexOf(' - ') + 3) : song.name;
        const fileName = buildDownloadName(songCredits(song.name, song.extra), settings.tagFeaturedArtists, settings.tagsAsEmojis);
        let ext: string;
        if (isImage) {
          ext = imageExt || await detectAudioExt(blob);
        } else {
          ({ blob, ext } = await prepareAudioDownload(blob, {
            contentType: ct,
            contentDisposition: res.headers.get('content-disposition') ?? '',
            meta: settings.embedMetadata ? {
              title: buildTitleTag(songCredits(song.name, song.extra), settings.tagFeaturedArtists),
              artist: buildArtistTag(songCredits(song.name, song.extra), miscEraName, settings.tagFeaturedArtists),
              album: miscEraName,
              year: ALBUM_RELEASE_DATES[miscEraName]?.split('/').pop(),
              artworkUrl: selectedEraData!.image || CUSTOM_IMAGES[miscEraName],
            } : undefined,
            cleanTitle: songTitle,
            convertToMp3: settings.convertToMp3,
          }));
        }
        zip.file(`${sanitizeFilename(fileName)}${ext}`, blob);
      } catch (err) {
        console.error(`Failed to download ${song.name}:`, err);
        throw err;
      }
    }, 4, 2, (completed, total) => updateJob(jobId, completed, total), (song) => startItem(jobId, song.name), (song) => finishItem(jobId, song.name));

    setToastMessage('Zipping...');
    try {
      const content = await zip.generateAsync(
        { type: 'blob', compression: 'STORE' },
        (meta) => {
          if (meta.percent < 100) setToastMessage(`Zipping... ${Math.round(meta.percent)}%`);
        }
      );
      saveAs(content, `${miscEraName}.zip`);
      finishJob(jobId, 'done');
    } catch (err) {
      console.error('Zip generation failed:', err);
      setToastMessage('Download failed. Try downloading songs individually.');
      setTimeout(() => setToastMessage(null), 4000);
      finishJob(jobId, 'error');
    } finally {
      setIsDownloading(false);
      setToastMessage(null);
    }
  };

  const [zoomedImage, setZoomedImage] = useState(false);

  if (selectedEraData) {
    const dummyEra: Era = {
      name: selectedEraData.eraName,
      image: selectedEraData.image,
      data: {}
    };

    return (
      <>
        {typeof document !== 'undefined' && createPortal(
          <AnimatePresence>
            {zoomedImage && selectedEraData.image && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setZoomedImage(false)}
                className="fixed inset-0 z-[9999] bg-black/90 flex items-center justify-center p-4 cursor-zoom-out backdrop-blur-sm"
              >
                <Img w={1200} eager src={selectedEraData.image} alt={selectedEraData.eraName} className="max-w-full max-h-full object-contain shadow-2xl rounded-md" />
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
        <motion.div
          initial={{ opacity: 0, filter: 'blur(10px)' }}
          animate={{ opacity: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, filter: 'blur(10px)' }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className="absolute inset-0 z-10 bg-yzy-black overflow-y-auto pb-64"
        >
          <div className="p-6 md:p-8 flex flex-col md:flex-row items-start gap-6 md:gap-8 border-b border-white/5 bg-white/5">
            <button onClick={() => setSelectedEra(null)} className="cursor-pointer mt-1 flex items-center justify-center w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0">
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div
              className={`w-32 h-32 md:w-48 md:h-48 rounded-md overflow-hidden bg-white/5 shrink-0 shadow-xl ${selectedEraData.image ? 'cursor-pointer' : ''}`}
              onClick={() => { if (selectedEraData.image) setZoomedImage(true); }}
              title={selectedEraData.image ? "Click to zoom" : undefined}
            >
              {selectedEraData.image ? (
                <Img w={400} src={selectedEraData.image} alt={selectedEraData.eraName} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-4xl font-bold text-white/20 text-center p-4">{displayEraName(selectedEraData.eraName)}</div>
              )}
            </div>

            <div className="flex flex-col justify-end h-full py-2">
              <div className="flex items-center gap-4 mb-3 flex-wrap">
                <h1 className="text-3xl md:text-5xl font-bold text-white tracking-tight flex items-center gap-4 flex-wrap">
                  <div className="truncate">{formatTextWithTags(displayEraName(selectedEraData.eraName))}</div>
                </h1>
                <span className="text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Misc
                </span>

                <div className="flex items-center gap-2 ml-2">
                  <button
                    onClick={handleDownloadAlbum}
                    disabled={isDownloading}
                    className="w-10 h-10 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-white/50 hover:text-white transition-colors cursor-pointer"
                    title="Download all items"
                  >
                    {isDownloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  </button>
                  <button
                    onClick={() => {
                      const baseUrl = window.location.origin + window.location.pathname;
                      navigator.clipboard.writeText(baseUrl);
                      setToastMessage("Album link copied!");
                      setTimeout(() => setToastMessage(null), 3000);
                    }}
                    className="w-10 h-10 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-white/50 hover:text-white transition-colors cursor-pointer"
                    title="Copy album link"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                  <ListenTogetherButton variant="pill" title={baseEraName(selectedEraData.eraName)} songs={roomSongsFrom(filteredSongs, selectedEraData.eraName)} />
                  <CommentButton
                    tracker={activeConfig.slug}
                    entryKey={makeEraKey(selectedEraData.eraName)}
                    entryLabel={baseEraName(selectedEraData.eraName)}
                    entryType="Era"
                    variant="pill"
                  />
                </div>
              </div>
              <p className="text-white/50 text-sm">Album Copies, Alternate Versions & More</p>
            </div>
          </div>

          <div className="px-6 md:px-8 mt-8 max-w-6xl mx-auto">
            <SuberaJumpBar names={uniqueSuberas(filteredSongs)} />
            <div className="mb-10">
              <div className="flex flex-col">
                <div className="flex items-center px-4 py-2 text-xs font-semibold text-white/40 uppercase tracking-wider border-b border-white/5 mb-2 hidden sm:flex">
                  <div className="w-8">#</div>
                  <div className="flex-1">Title</div>
                  <div className="w-36">Quality</div>
                  <div className="w-20 text-right">Length</div>
                  <div className="w-28"></div>
                </div>

                {filteredSongs.map((song, i) => {
                  const rawUrl = song.url || (song.urls && song.urls.length > 0 ? song.urls[0] : '');
                  const isNotAvailable = isSongNotAvailable(song, rawUrl);
                  const lowerUrl = (rawUrl || '').toLowerCase();
                  const isTrulyEmptyLink = !rawUrl || lowerUrl === 'n/a' || lowerUrl.includes('link needed') || lowerUrl.includes('source needed') || !looksLikeRealLink(rawUrl);
                  const isEmpty = isTrulyEmptyLink || isNotAvailable || lowerUrl.includes('n/a');
                  const opensExternally = !isEmpty && opensOnSite(rawUrl, getCachedFileKind(rawUrl));
                  const isPlayable = rawUrl.includes('pillows.su/f/') && !isNotAvailable && !opensExternally;
                  const isCurrentlyPlaying = (currentSong?.url && song.url && currentSong.url === song.url) ||
                    (currentSong?.urls && song.urls && currentSong.urls.length > 0 && song.urls.length > 0 && currentSong.urls[0] === song.urls[0]);

                  const showSubera = !!song.subera && song.subera !== filteredSongs[i - 1]?.subera;

                  return (
                    <Fragment key={i}>
                    {showSubera && <SuberaBanner name={song.subera!} note={song.subera_note} className={i > 0 ? 'mt-4' : ''} />}
                    <div
                      onClick={() => { if (!isEmpty) handleActivate(song, dummyEra); }}
                      className={`group flex items-center px-4 py-2.5 rounded-md transition-colors ${isEmpty ? 'opacity-50 cursor-not-allowed' : 'hover:bg-white/5 cursor-pointer'} ${isCurrentlyPlaying ? 'bg-white/5' : ''}`}
                    >
                      <div className={`w-8 text-sm font-mono flex items-center ${isCurrentlyPlaying ? 'text-[var(--theme-color)]' : 'text-white/40 group-hover:text-white'}`}>
                        <span className="group-hover:hidden">
                          {isCurrentlyPlaying ? <Volume2 className={`w-4 h-4 ${isPlaying ? 'animate-pulse' : ''}`} /> : (i + 1)}
                        </span>
                        {isEmpty ? (
                          <X className="w-4 h-4 hidden group-hover:block" />
                        ) : !opensExternally ? (
                          <Play className="w-4 h-4 hidden group-hover:block" />
                        ) : (
                          <ExternalLink className="w-4 h-4 hidden group-hover:block" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0 pr-4">
                        <div className={`flex items-baseline gap-2 truncate font-medium ${isCurrentlyPlaying ? 'text-[var(--theme-color)]' : 'text-white'}`}>
                          <SongTitle name={song.name} />
                        </div>
                        {song.extra && <SongExtra extra={song.extra} className={`block text-xs break-words whitespace-normal leading-snug mt-0.5 ${isCurrentlyPlaying ? 'text-[var(--theme-color)]/60' : 'text-white/50'}`} />}
                        {song.description && (() => {
                          const { note, ogFilename } = parseNoteDescription(song.description);
                          if (!note && !ogFilename) return null;
                          return (
                            <div className="mt-1">
                              {note && (
                                <div className="flex items-start gap-1">
                                  <div className={`min-w-0 flex-1 text-xs break-words whitespace-pre-line leading-snug ${isCurrentlyPlaying ? 'text-[var(--theme-color)]/40' : 'text-white/40'}`}>{formatTextWithTags(note)}</div>
                                  <NoteButton note={song.description} title={song.name} isCurrentlyPlaying={isCurrentlyPlaying} className="-mt-0.5" />
                                </div>
                              )}
                              {ogFilename && <div className={`text-[10px] font-mono mt-0.5 ${isCurrentlyPlaying ? 'text-[var(--theme-color)]/25' : 'text-white/25'}`}>OG: {ogFilename}</div>}
                            </div>
                          );
                        })()}
                        {song.file_date && <div className={`text-[10px] mt-0.5 ${isCurrentlyPlaying ? 'text-[var(--theme-color)]/30' : 'text-white/30'}`}>Date: {song.file_date}</div>}
                      </div>

                      <div className="w-36 shrink-0 hidden sm:flex items-center gap-1.5 flex-wrap">
                        {song.quality && (
                          <span className={`text-[10px] px-2 py-0.5 rounded border ${isCurrentlyPlaying ? 'border-[var(--theme-color)]/20 text-[var(--theme-color)]/80 bg-[var(--theme-color)]/5' : 'border-white/10 text-white/60 bg-white/5'}`}>
                            {song.quality}
                          </span>
                        )}
                        {song.available_length && (
                          <span className={`text-[10px] px-2 py-0.5 rounded border ${isCurrentlyPlaying ? 'border-[var(--theme-color)]/20 text-[var(--theme-color)]/80 bg-[var(--theme-color)]/5' : 'border-white/10 text-white/60 bg-white/5'}`}>
                            {song.available_length}
                          </span>
                        )}
                      </div>

                      <div className="w-20 shrink-0 hidden sm:flex items-center justify-end text-right text-xs font-mono whitespace-nowrap">
                        <span className={`${isCurrentlyPlaying ? 'text-[var(--theme-color)]/60' : 'text-white/40'}`}>{song.track_length || '-:--'}</span>
                      </div>

                      <div className="sm:w-28 shrink-0 flex items-center justify-end gap-1">
                        {(() => {
                          if (!isPlayable || !toggleFavorite || song.name === "Alright but the beat is Father Stretch My Hands Pt. 1") return null;
                          const rawUrl = song.url || (song.urls && song.urls.length > 0 ? song.urls[0] : '');
                          const isStarred = favoriteKeys.some(k => k.songName === song.name && k.url === rawUrl);
                          return (
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleFavorite(song, 'Misc'); }}
                              className={`p-1 rounded transition-all hover:bg-[var(--theme-color)]/20 cursor-pointer ${isStarred ? 'text-[var(--theme-color)]' : 'text-white/20 hover:text-[var(--theme-color)]'}`}
                              title={isStarred ? "Remove from Favorites" : "Add to Favorites"}
                            >
                              <Star className="w-3.5 h-3.5" fill={isStarred ? "currentColor" : "none"} />
                            </button>
                          );
                        })()}
                        {isPlayable && (() => {
                          const songUrl = song.url || (song.urls && song.urls.length > 0 ? song.urls[0] : '');
                          return (
                            <AddToPlaylistButton
                              song={song}
                              eraName="Misc"
                              url={songUrl}
                              isCurrentlyPlaying={isCurrentlyPlaying}
                            />
                          );
                        })()}
                        {!isEmpty && (
                          <button
                            onClick={(e) => handleShare(song, e)}
                            className="p-1 hover:bg-white/10 rounded cursor-pointer"
                            title="Copy link"
                          >
                            <Share2 className="w-3.5 h-3.5 text-white/50 hover:text-white" />
                          </button>
                        )}
                        <ListenTogetherButton title={song.name} songs={roomSongsFrom([song], selectedEra || '')} className="hidden sm:block" />
                        <CommentButton
                          tracker={activeConfig.slug}
                          entryKey={makeEntryKey('Misc', selectedEra || '', commentName(song))}
                          entryLabel={song.name}
                          entryType="Misc"
                          isCurrentlyPlaying={isCurrentlyPlaying}
                        />
                      </div>
                    </div>
                    </Fragment>
                  );
                })}
              </div>
            </div>
          </div>
        </motion.div>

        {typeof document !== 'undefined' && createPortal(
          <AnimatePresence>
            {toastMessage && (
              <motion.div
                initial={{ opacity: 0, y: 50, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 50, scale: 0.9 }}
                className="fixed bottom-12 left-1/2 -translate-x-1/2 bg-[#0ba345] text-white px-6 py-3.5 rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.4)] text-[15px] font-medium tracking-wide z-[9999] flex items-center gap-3"
              >
                <Check className="w-5 h-5 stroke-[2.5]" />
                {toastHref ? <a href={toastHref} target="_blank" rel="noopener noreferrer" className="underline">{toastMessage}</a> : toastMessage}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
      </>
    );
  }

  return (
    <motion.div
      key="misc-grid"
      initial={{ opacity: 0, filter: 'blur(10px)' }}
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, filter: 'blur(10px)' }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="p-6 md:p-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 md:gap-6 pb-32"
    >
      {filteredEras.map((era, i) => (
        <motion.div
          key={era.eraName}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: Math.min(i * 0.02, 0.5), duration: 0.3 }}
          onClick={() => setSelectedEra(era.eraName)}
          className="group flex flex-col gap-3 cursor-pointer"
        >
          <div className="relative aspect-square rounded-md overflow-hidden bg-white/5 border border-white/5 group-hover:border-white/20 transition-colors">
            {era.image ? (
              <Img w={300} src={era.image} alt={era.eraName} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-white/5 text-white/20 font-bold text-2xl text-center p-4">
                {displayEraName(era.eraName)}
              </div>
            )}
            <div className="absolute bottom-2 right-2 bg-black/70 backdrop-blur-sm text-white/80 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded">
              {era.songs.length} {era.songs.length === 1 ? 'Copy' : 'Copies'}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-white group-hover:underline truncate flex items-center gap-2">
              <div className="truncate">{formatTextWithTags(displayEraName(era.eraName))}</div>
            </h3>
          </div>
        </motion.div>
      ))}
    </motion.div>
  );
}
