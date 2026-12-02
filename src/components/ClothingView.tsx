import { motion } from 'motion/react';
import { useCallback, useMemo, useState } from 'react';
import { ExternalLink, Calendar, Shirt } from 'lucide-react';
import {
  Chip, Lightbox, LightboxImage, Milestones, PageHeader, SectionHeader, hostOf, sheetImage, useLiveJson,
} from './sheetCollections';

export interface ClothingItem {
  name: string;
  variant: string;
  notes: string;
  date: string;
  price: string;
  images: string[];
  links: string[];
}

export interface ClothingSection { title: string; items: ClothingItem[] }

export interface ClothingEra extends SectionHeader { sections: ClothingSection[] }

const EMPTY: ClothingEra[] = [];

const eraId = (name: string) => `clothing-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

export function ClothingView({ searchQuery }: { searchQuery: string }) {
  const { data, loading, failed } = useLiveJson<ClothingEra[]>('clothing', EMPTY);
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const closeLightbox = useCallback(() => setLightbox(null), []);
  const query = searchQuery.trim().toLowerCase();

  const eras = useMemo(() => {
    if (!query) return data;
    return data
      .map(era => {
        const eraHit = era.name.toLowerCase().includes(query);
        return {
          ...era,
          sections: era.sections
            .map(s => ({
              ...s,
              items: eraHit || s.title.toLowerCase().includes(query) ? s.items : s.items.filter(i =>
                [i.name, i.variant, i.notes, i.date, i.price].some(f => f.toLowerCase().includes(query)),
              ),
            }))
            .filter(s => s.items.length),
        };
      })
      .filter(e => e.sections.length);
  }, [data, query]);

  const totalPieces = useMemo(
    () => data.reduce((n, e) => n + e.sections.reduce((m, s) => m + s.items.length, 0), 0),
    [data],
  );

  return (
    <motion.div
      key="clothing"
      initial={{ opacity: 0, filter: 'blur(10px)' }}
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, filter: 'blur(10px)' }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="pb-12"
    >
      <PageHeader
        title="Clothing"
        badge="Merch & Collabs"
        stats={[
          { value: totalPieces.toLocaleString(), label: 'Pieces' },
          { value: data.length.toLocaleString(), label: 'Collections' },
        ]}
        blurb="Official merch, tour gear, capsules and brand collaborations, grouped by collection with release dates and retail prices."
      />

      {data.length > 0 && (
        <div className="px-4 md:px-8 pt-4 flex gap-1.5 overflow-x-auto hide-scrollbar">
          {eras.map(e => (
            <button
              key={e.name}
              onClick={() => document.getElementById(eraId(e.name))?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="shrink-0 text-[11px] px-2.5 py-1 rounded-full border border-white/10 bg-white/[0.03] text-white/60 hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap"
            >
              {e.name}
            </button>
          ))}
        </div>
      )}

      <div className="px-4 md:px-8 mt-6 max-w-6xl mx-auto flex flex-col gap-12">
        {eras.map(era => (
          <section key={era.name} id={eraId(era.name)} className="scroll-mt-4">
            <div className="sticky top-0 z-20 -mx-4 md:-mx-8 px-4 md:px-8 py-3 bg-yzy-black/90 backdrop-blur-sm flex items-baseline gap-3 border-b border-white/5">
              <h2 className="text-2xl md:text-3xl font-bold text-white tracking-tight">{era.name}</h2>
              <span className="text-white/30 text-xs uppercase tracking-wider ml-auto shrink-0">{era.count}</span>
            </div>
            {era.description && <p className="text-white/50 text-sm leading-relaxed mt-3 max-w-3xl">{era.description}</p>}
            <Milestones items={era.milestones} />

            {era.sections.map((section, si) => (
              <div key={section.title + si} className="mt-6">
                {section.title && (
                  <div className="text-xs font-bold uppercase tracking-widest text-white/40 mb-3">{section.title}</div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {section.items.map((item, i) => (
                    <ClothingCard key={item.name + i} item={item} onOpenImage={setLightbox} />
                  ))}
                </div>
              </div>
            ))}
          </section>
        ))}
        {!loading && eras.length === 0 && (
          <div className="text-white/40 text-sm py-12 text-center">
            {failed ? "Couldn't load the Clothing tab right now." : data.length ? 'No pieces match your search.' : 'No clothing listed yet.'}
          </div>
        )}
        {loading && <div className="text-white/40 text-sm py-12 text-center">Loading clothing…</div>}
      </div>
      <Lightbox image={lightbox} onClose={closeLightbox} />
    </motion.div>
  );
}

function ClothingCard({ item, onOpenImage }: { item: ClothingItem; onOpenImage: (img: LightboxImage) => void }) {
  const [expanded, setExpanded] = useState(false);
  const image = item.images[0];
  const caption = [item.name, item.variant].filter(Boolean).join('\n');
  return (
    <div className="rounded-lg border border-white/10 hover:border-white/25 bg-white/[0.03] transition-colors overflow-hidden flex flex-col">
      <button
        className="aspect-[4/3] bg-black/40 flex items-center justify-center cursor-zoom-in"
        onClick={() => image && onOpenImage({ src: image, caption, link: item.links[0] })}
        disabled={!image}
      >
        {image
          ? <img src={sheetImage(image, 600)} alt={item.name} loading="lazy" className="w-full h-full object-contain" />
          : <Shirt className="w-10 h-10 text-white/15" />}
      </button>
      <div className="p-4 flex flex-col gap-2 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-white font-semibold text-sm leading-snug">{item.name}</div>
            {item.variant && <div className="text-white/40 text-xs mt-0.5">{item.variant}</div>}
          </div>
          {item.price && <div className="text-[var(--theme-color)] font-bold text-sm shrink-0">{item.price}</div>}
        </div>
        {item.date && (
          <div className="flex gap-1.5 flex-wrap">
            <Chip><Calendar className="w-3 h-3" /> {item.date}</Chip>
          </div>
        )}
        {item.notes && (
          <button
            onClick={() => setExpanded(v => !v)}
            className={`text-left text-white/55 text-xs leading-relaxed whitespace-pre-wrap cursor-pointer ${expanded ? '' : 'line-clamp-3'}`}
            title={expanded ? 'Show less' : 'Show more'}
          >
            {item.notes}
          </button>
        )}
        {item.links.length > 0 && (
          <div className="mt-auto pt-1 flex gap-3 flex-wrap">
            {item.links.map(l => (
              <a key={l} href={l} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 text-[11px] font-semibold text-[var(--theme-color)] hover:underline">
                <ExternalLink className="w-3 h-3" /> {hostOf(l)}
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
