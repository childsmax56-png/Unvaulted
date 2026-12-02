// Shared bits for the sheet-only collection tabs (Clothing, Social Media):
// fetching their live JSON, in-cell sheet images, status pills, milestone
// chips and an image lightbox.

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ExternalLink } from 'lucide-react';
import axios from 'axios';
import { activeConfig } from '../artists/activeConfig';

export interface Milestone { date: string; label: string }

export interface SectionHeader {
  name: string;
  count: string;
  milestones: Milestone[];
  description: string;
}

// Fetch /api/<slug>/<endpoint> once per mount.
export function useLiveJson<T>(endpoint: string, empty: T): { data: T; loading: boolean; failed: boolean } {
  const [state, setState] = useState({ data: empty, loading: true, failed: false });
  useEffect(() => {
    let alive = true;
    axios.get(`/api/${activeConfig.slug}/${endpoint}`)
      .then(res => { if (alive) setState({ data: (res.data ?? empty) as T, loading: false, failed: false }); })
      .catch(() => { if (alive) setState({ data: empty, loading: false, failed: true }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint]);
  return state;
}

// docsubipk in-cell image URLs resize with a trailing =wNNN.
export const sheetImage = (url: string, width: number): string =>
  url.includes('googleusercontent.com/docsubipk/') ? `${url}=w${width}` : url;

const STATUS_STYLES: Record<string, string> = {
  live: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25',
  deleted: 'text-red-400 bg-red-500/10 border-red-500/25',
  archived: 'text-sky-400 bg-sky-500/10 border-sky-500/25',
  inactive: 'text-white/45 bg-white/5 border-white/10',
};

export function StatusPill({ status }: { status: string }) {
  if (!status) return null;
  const cls = STATUS_STYLES[status.toLowerCase()] ?? 'text-white/60 bg-white/5 border-white/10';
  return (
    <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}

export function Chip({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`text-[10px] px-2 py-0.5 rounded border border-white/10 text-white/60 bg-white/5 whitespace-nowrap inline-flex items-center gap-1 ${className}`}>
      {children}
    </span>
  );
}

export function Milestones({ items }: { items: Milestone[] }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 mt-3">
      {items.map((m, i) => (
        <span key={i} className="text-[11px] px-2 py-1 rounded-md border border-white/10 bg-white/[0.03] text-white/60">
          {m.date && <span className="font-semibold text-[var(--theme-color)] mr-1.5">{m.date}</span>}
          {m.label}
        </span>
      ))}
    </div>
  );
}

// Small era cover next to an era name, when the tracker has one.
export function EraThumb({ era, size = 16 }: { era: string; size?: number }) {
  const src = activeConfig.CUSTOM_IMAGES?.[era];
  if (!src) return null;
  return <img src={src} alt="" loading="lazy" className="rounded-sm object-cover shrink-0" style={{ width: size, height: size }} />;
}

export interface LightboxImage { src: string; caption?: string; link?: string }

export function Lightbox({ image, onClose }: { image: LightboxImage | null; onClose: () => void }) {
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [image, onClose]);
  return (
    <AnimatePresence>
      {image && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4 cursor-zoom-out"
          onClick={onClose}
        >
          <button className="absolute top-4 right-4 text-white/60 hover:text-white cursor-pointer" aria-label="Close">
            <X className="w-6 h-6" />
          </button>
          <img
            src={sheetImage(image.src, 1600)}
            alt={image.caption ?? ''}
            className="max-w-full max-h-[80vh] object-contain rounded-lg"
            onClick={e => e.stopPropagation()}
          />
          {(image.caption || image.link) && (
            <div className="mt-4 max-w-2xl text-center flex flex-col items-center gap-2" onClick={e => e.stopPropagation()}>
              {image.caption && <div className="text-white/80 text-sm whitespace-pre-wrap">{image.caption}</div>}
              {image.link && (
                <a href={image.link} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--theme-color)] hover:underline">
                  <ExternalLink className="w-3.5 h-3.5" /> Open source
                </a>
              )}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const hostOf = (url: string): string => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Link'; }
};

export function PageHeader({ title, badge, stats, blurb }: {
  title: string;
  badge: string;
  stats: { value: string; label: string }[];
  blurb: string;
}) {
  const accent = activeConfig.accentColor;
  return (
    <div className="px-6 md:px-8 pt-6 md:pt-8 pb-6 border-b border-white/5">
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <h1 className="text-3xl md:text-4xl font-bold text-white tracking-tight">{title}</h1>
        <span
          className="text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full border"
          style={{ background: `${accent}1a`, color: accent, borderColor: `${accent}33` }}
        >
          {badge}
        </span>
      </div>
      <div className="flex items-center gap-6 flex-wrap">
        {stats.map(s => (
          <div key={s.label}>
            <div className="text-2xl font-bold text-white leading-none">{s.value}</div>
            <div className="text-white/40 text-xs uppercase tracking-wider mt-1">{s.label}</div>
          </div>
        ))}
      </div>
      <p className="text-white/40 text-sm mt-4 max-w-2xl">{blurb}</p>
    </div>
  );
}
