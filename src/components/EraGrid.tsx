import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Grid2x2, Grid3x3, LayoutGrid } from 'lucide-react';
import { Era } from '../types';
import { formatTextWithTags, ALBUM_RELEASE_DATES, CUSTOM_IMAGES , Img} from '../utils';
import { activeConfig } from '../artists/activeConfig';

type EraSize = 'large' | 'medium' | 'small';

const SIZE_KEY = 'era_grid_size';
const SIZE_EVENT = 'era-grid-size-change';

// Large is the original layout; the others fit more covers per row.
const SIZES: Record<EraSize, { grid: string; title: string; imgW: number }> = {
  large: { grid: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 md:gap-6', title: 'text-sm', imgW: 300 },
  medium: { grid: 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-3 md:gap-4', title: 'text-xs', imgW: 220 },
  small: { grid: 'grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-2 md:gap-3', title: 'text-[11px]', imgW: 160 },
};

const SIZE_OPTIONS: { value: EraSize; label: string; Icon: typeof Grid2x2 }[] = [
  { value: 'large', label: 'Large', Icon: Grid2x2 },
  { value: 'medium', label: 'Medium', Icon: Grid3x3 },
  { value: 'small', label: 'Small', Icon: LayoutGrid },
];

function readSize(): EraSize {
  try {
    const saved = localStorage.getItem(SIZE_KEY);
    if (saved === 'large' || saved === 'medium' || saved === 'small') return saved;
  } catch {}
  return 'large';
}

// Shared across every era grid on the page and remembered between visits.
function useEraSize(): [EraSize, (size: EraSize) => void] {
  const [size, setSizeState] = useState<EraSize>(readSize);
  useEffect(() => {
    const sync = () => setSizeState(readSize());
    window.addEventListener(SIZE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SIZE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const setSize = (next: EraSize) => {
    try { localStorage.setItem(SIZE_KEY, next); } catch {}
    setSizeState(next);
    window.dispatchEvent(new Event(SIZE_EVENT));
  };
  return [size, setSize];
}

export function EraGrid({ eras, onSelectEra }: { key?: string, eras: Era[], onSelectEra: (era: Era) => void }) {
  const [size, setSize] = useEraSize();
  const s = SIZES[size];
  const compact = size !== 'large';

  return (
    <motion.div
      initial={{ opacity: 0, filter: 'blur(10px)' }}
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, filter: 'blur(10px)' }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="p-6 md:p-8 pb-32"
    >
      <div className="flex justify-end mb-4 -mt-2">
        <div role="group" aria-label="Era size" className="flex items-center gap-0.5 p-0.5 rounded-md bg-white/5 border border-white/10">
          {SIZE_OPTIONS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              onClick={() => setSize(value)}
              aria-pressed={size === value}
              title={`${label} eras`}
              className={`p-1.5 rounded transition-colors ${size === value ? 'bg-white/15 text-white' : 'text-white/40 hover:text-white/80'}`}
            >
              <Icon className="w-4 h-4" />
            </button>
          ))}
        </div>
      </div>

      <div className={`grid ${s.grid}`}>
      {eras.map((era, i) => {
        const imageSrc = CUSTOM_IMAGES[era.name] || era.image;
        const releaseDate = ALBUM_RELEASE_DATES[era.name] || activeConfig.MEMBER_RELEASE_DATES?.[era.name];

        return (
          <motion.div
            key={era.name}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i * 0.02, 0.5), duration: 0.3 }}
            onClick={() => onSelectEra({ ...era, image: imageSrc })}
            className={`group flex flex-col cursor-pointer ${compact ? 'gap-1.5' : 'gap-3'}`}
          >
            <div className="relative aspect-square rounded-md overflow-hidden bg-white/5 border border-white/5 group-hover:border-white/20 transition-colors">
              {imageSrc ? (
                <Img w={s.imgW} src={imageSrc} alt={era.name} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
              ) : (
                <div className={`w-full h-full flex items-center justify-center bg-white/5 text-white/20 font-bold text-center ${compact ? 'text-sm p-2' : 'text-2xl p-4'}`}>
                  {era.name}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <h3 className={`${s.title} font-bold text-white group-hover:underline truncate flex items-center gap-2`}>
                <div className="truncate">{formatTextWithTags(era.name)}</div>
                {releaseDate && size !== 'small' && <div className="text-white/40 font-medium text-[10px] shrink-0 bg-white/5 px-1.5 py-0.5 rounded uppercase tracking-wider">{releaseDate}</div>}
              </h3>
              <div className="flex items-center gap-2 mt-0.5">
                {era.extra && size !== 'small' && <p className="text-white/50 text-xs truncate">{formatTextWithTags(era.extra)}</p>}
                <p className={`text-white/30 shrink-0 ${compact ? 'text-[10px]' : 'text-xs'}`}>{Object.values(era.data).reduce((sum, songs) => sum + songs.length, 0)} songs</p>
              </div>
            </div>
          </motion.div>
        );
      })}
      </div>
    </motion.div>
  );
}
