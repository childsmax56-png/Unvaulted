// The trackers' full player (PlayerBar, its full-screen view and the queue) for
// routes where the per-artist <App> isn't mounted: the homepage, Playlists,
// Yedits and so on. It drives the shared audioStore, which holds the same queue
// App uses, so music keeps going between trackers and the homepage with the
// same controls, lyrics, menu and pull-up sheet.
//
// Rooms keep the simpler GlobalMiniPlayer (see main.tsx): the room page drives
// playback itself.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import * as audioStore from './audioStore';
import { PlayerBar } from '../components/PlayerBar';
import { FullScreenPlayer } from '../components/FullScreenPlayer';
import { QueueModal } from '../components/QueueModal';
import { SettingsProvider } from '../SettingsContext';
import type { Era } from '../types';
import { createSlug } from '../utils';

export function GlobalPlayer() {
  return <SettingsProvider><GlobalPlayerInner /></SettingsProvider>;
}

function GlobalPlayerInner() {
  const navigate = useNavigate();
  const {
    currentSong, currentEra, activePlayer, isPlaying, currentTime, duration, volume, isShuffle, loopMode,
    currentArtwork, currentArtistLabel, currentTracker, playlist, currentSongIndex, shuffledQueue,
  } = audioStore.useAudioState();
  const [closed, setClosed] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [showQueue, setShowQueue] = useState(false);

  // Plays HTML5 audio and Spotify (through GlobalSpotifyHost). App's YouTube
  // and SoundCloud players are tied to App and stop on navigation.
  if ((activePlayer !== 'audio' && activePlayer !== 'spotify') || !currentSong) return null;

  const playAt = (idx: number) => {
    const target = playlist[idx];
    if (!target) return;
    void audioStore.playSongList(playlist, idx, ((target as { realEra?: Era }).realEra || currentEra) as Era);
  };
  const tracker = (currentSong as { tracker?: string }).tracker || currentTracker;
  const nextSong = playlist.length > 0 ? playlist[(currentSongIndex + 1) % playlist.length] : null;

  return createPortal(
    <div data-global-player>
      <AnimatePresence>
        {closed ? (
          <motion.button
            key="restore"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            onClick={() => setClosed(false)}
            className="fixed right-6 z-[60] flex items-center justify-center cursor-pointer hover:scale-105 transition-transform drop-shadow-2xl bg-transparent border-0 p-0"
            style={{ bottom: 'calc(100vh - 100dvh + 1.5rem)' }}
            title="Show player"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="52" height="52" viewBox="0 0 2000 2000">
              <circle fill="#222" stroke="rgba(255,255,255,0.15)" strokeWidth="80" cx="1000.5" cy="1000.5" r="890.5" />
              <g transform="translate(1000.5, 1020)">
                <path stroke="white" strokeWidth="80" strokeLinecap="round" strokeLinejoin="round" fill="none" d="M -250 125 L 0 -125 L 250 125" />
              </g>
            </svg>
          </motion.button>
        ) : (
          <PlayerBar
            key="bar"
            currentSong={currentSong}
            isPlaying={isPlaying}
            togglePlay={audioStore.togglePlay}
            onFullScreen={() => { setFullScreen(true); setShowQueue(false); }}
            onClose={() => setClosed(true)}
            era={currentEra}
            currentTime={currentTime}
            duration={duration}
            onSeek={audioStore.seek}
            volume={volume}
            onVolumeChange={audioStore.setVolume}
            onNext={audioStore.playNext}
            onPrev={audioStore.playPrev}
            isShuffle={isShuffle}
            toggleShuffle={audioStore.toggleShuffle}
            loopMode={loopMode}
            toggleLoop={audioStore.cycleLoop}
            onShowQueue={() => setShowQueue(true)}
            showQueue={showQueue}
            setShowQueue={setShowQueue}
            allowDownload={activePlayer === 'audio'}
            artworkOverride={currentArtwork || undefined}
            artistOverride={currentArtistLabel || undefined}
            eras={[]}
            onOpenSettings={tracker ? () => navigate(`/${tracker}/settings`) : undefined}
            onOpenEra={tracker ? (eraName) => navigate(`/${tracker}/album/${createSlug(eraName)}`) : undefined}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {fullScreen && (
          <FullScreenPlayer
            currentSong={currentSong}
            nextSong={nextSong}
            isPlaying={isPlaying}
            togglePlay={audioStore.togglePlay}
            onClose={() => setFullScreen(false)}
            era={currentEra}
            currentTime={currentTime}
            duration={duration}
            onSeek={audioStore.seek}
            audioRef={audioStore.audioRef as { current: HTMLAudioElement | null }}
            onNext={audioStore.playNext}
            onPrev={audioStore.playPrev}
            isShuffle={isShuffle}
            toggleShuffle={audioStore.toggleShuffle}
            loopMode={loopMode}
            toggleLoop={audioStore.cycleLoop}
            playlist={playlist}
            currentSongIndex={currentSongIndex}
            shuffledQueue={shuffledQueue}
            volume={volume}
            onVolumeChange={audioStore.setVolume}
            artworkOverride={currentArtwork || undefined}
            artistOverride={currentArtistLabel || undefined}
            onPlaySong={playAt}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showQueue && (
          <QueueModal
            onClose={() => setShowQueue(false)}
            playlist={playlist}
            currentSongIndex={currentSongIndex}
            shuffledQueue={shuffledQueue}
            isShuffle={isShuffle}
            loopMode={loopMode}
            currentEra={currentEra}
            onPlaySong={playAt}
          />
        )}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
