// Plays a room's YouTube entry in step with the room clock. Audio entries go
// through the shared <audio> element instead (see useRoom's sync loop).
import { useEffect, useRef } from 'react';

const DRIFT_S = 2;

function loadApi(): Promise<any> {
  const w = window as any;
  if (w.YT?.Player) return Promise.resolve(w.YT);
  // Same tag id as src/useYoutube.ts, so the script is only ever added once.
  if (!document.getElementById('yt-iframe-api')) {
    const s = document.createElement('script');
    s.id = 'yt-iframe-api';
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    document.head.appendChild(s);
  }
  return new Promise((resolve) => {
    const t = window.setInterval(() => {
      if (w.YT?.Player) { window.clearInterval(t); resolve(w.YT); }
    }, 100);
  });
}

export function RoomYouTube({ videoId, playing, target, volume, onEnded, onError, onProgress }: {
  videoId: string;
  playing: boolean;
  target: () => number;
  volume: number;
  onEnded: () => void;
  onError: () => void;
  onProgress: (time: number, duration: number) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const props = useRef({ playing, target, volume, onEnded, onError, onProgress });
  props.current = { playing, target, volume, onEnded, onError, onProgress };
  const syncRef = useRef<() => void>(() => {});

  useEffect(() => {
    let dead = false;
    let timer: number | undefined;
    // YT replaces the node it's given, so hand it one React doesn't own.
    const node = document.createElement('div');
    holder.current?.appendChild(node);

    void loadApi().then((YT) => {
      if (dead) return;
      const p = new YT.Player(node, {
        width: '100%', height: '100%', videoId,
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, start: Math.floor(props.current.target()) },
        events: {
          onReady: () => {
            if (dead) return;
            player.current = p;
            const sync = () => {
              const { playing: want, target: at, volume: vol, onProgress: report } = props.current;
              const state = p.getPlayerState();
              if (state === YT.PlayerState.BUFFERING || state === YT.PlayerState.ENDED) return;
              const t = p.getCurrentTime() || 0;
              const dur = p.getDuration() || 0;
              const goal = at();
              if (Math.abs(t - goal) > DRIFT_S && (!dur || goal < dur - 1)) p.seekTo(goal, true);
              if (want && state !== YT.PlayerState.PLAYING) p.playVideo();
              if (!want && state === YT.PlayerState.PLAYING) p.pauseVideo();
              p.setVolume(Math.round(vol * 100));
              report(t, dur);
            };
            syncRef.current = sync;
            sync();
            timer = window.setInterval(sync, 1000);
          },
          onStateChange: (e: { data: number }) => { if (!dead && e.data === YT.PlayerState.ENDED) props.current.onEnded(); },
          onError: () => { if (!dead) props.current.onError(); },
        },
      });
    });

    return () => {
      dead = true;
      window.clearInterval(timer);
      syncRef.current = () => {};
      try { player.current?.destroy(); } catch { /* already gone */ }
      player.current = null;
      if (holder.current) holder.current.innerHTML = '';
    };
  }, [videoId]);

  useEffect(() => { syncRef.current(); }, [playing]);

  return <div ref={holder} className="w-full aspect-video rounded-2xl overflow-hidden bg-black [&>iframe]:w-full [&>iframe]:h-full" />;
}
