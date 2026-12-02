import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, AtSign, ArrowDownUp, Calendar } from 'lucide-react';
import { activeConfig } from '../artists/activeConfig';
import {
  Chip, EraThumb, Lightbox, LightboxImage, Milestones, PageHeader, SectionHeader, StatusPill, hostOf, sheetImage,
  useLiveJson,
} from './sheetCollections';

export interface SocialChannel {
  platform: string;
  handle: string;
  label: string;
  notes: string;
  since: string;
  status: string;
  link: string;
}

export interface SocialPost {
  era: string;
  text: string;
  date: string;
  images: string[];
  type: string;
  status: string;
  links: string[];
}

export interface SocialPlatform extends SectionHeader { posts: SocialPost[] }

export interface SocialMediaData { channels: SocialChannel[]; platforms: SocialPlatform[] }

const EMPTY: SocialMediaData = { channels: [], platforms: [] };
const PAGE = 60;
const CHANNELS = '__channels';

export function SocialMediaView({ searchQuery }: { searchQuery: string }) {
  const { data, loading, failed } = useLiveJson<SocialMediaData>('social-media', EMPTY);
  const [tab, setTab] = useState(CHANNELS);
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const closeLightbox = useCallback(() => setLightbox(null), []);
  const query = searchQuery.trim().toLowerCase();

  const totalPosts = useMemo(() => data.platforms.reduce((n, p) => n + p.posts.length, 0), [data]);
  const platform = data.platforms.find(p => p.name === tab) ?? null;

  return (
    <motion.div
      key="socialmedia"
      initial={{ opacity: 0, filter: 'blur(10px)' }}
      animate={{ opacity: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, filter: 'blur(10px)' }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="pb-12"
    >
      <PageHeader
        title="Social Media"
        badge="Posts & Channels"
        stats={[
          { value: totalPosts.toLocaleString(), label: 'Posts' },
          { value: data.channels.length.toLocaleString(), label: 'Channels' },
        ]}
        blurb={`${activeConfig.artistLabel}'s accounts across every platform, plus an archive of posts, tweets and stories by era — including deleted ones.`}
      />

      {(data.channels.length > 0 || data.platforms.length > 0) && (
        <div className="px-4 md:px-8 pt-4 flex gap-1.5 overflow-x-auto hide-scrollbar">
          <TabButton active={tab === CHANNELS} onClick={() => setTab(CHANNELS)} label="Channels" count={data.channels.length} />
          {data.platforms.map(p => (
            <TabButton key={p.name} active={tab === p.name} onClick={() => setTab(p.name)} label={p.name} count={p.posts.length} />
          ))}
        </div>
      )}

      <div className="px-4 md:px-8 mt-6 max-w-5xl mx-auto">
        {loading && <div className="text-white/40 text-sm py-12 text-center">Loading social media…</div>}
        {!loading && failed && <div className="text-white/40 text-sm py-12 text-center">Couldn't load the Social Media tab right now.</div>}
        {!loading && !failed && tab === CHANNELS && <Channels channels={data.channels} query={query} />}
        {!loading && platform && (
          <Posts key={platform.name} platform={platform} query={query} onOpenImage={setLightbox} />
        )}
      </div>
      <Lightbox image={lightbox} onClose={closeLightbox} />
    </motion.div>
  );
}

function TabButton({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 text-xs px-3 py-1.5 rounded-full border transition-colors cursor-pointer whitespace-nowrap ${
        active
          ? 'border-[var(--theme-color)]/50 bg-[var(--theme-color)]/15 text-white'
          : 'border-white/10 bg-white/[0.03] text-white/60 hover:text-white hover:border-white/30'
      }`}
    >
      {label} <span className="text-white/40 ml-1">{count.toLocaleString()}</span>
    </button>
  );
}

// ── Channels ──────────────────────────────────────────────────────────────────

function Channels({ channels, query }: { channels: SocialChannel[]; query: string }) {
  const groups = useMemo(() => {
    const filtered = query
      ? channels.filter(c => [c.platform, c.handle, c.label, c.notes].some(f => f.toLowerCase().includes(query)))
      : channels;
    const order: string[] = [];
    const by: Record<string, SocialChannel[]> = {};
    for (const c of filtered) {
      if (!by[c.platform]) { by[c.platform] = []; order.push(c.platform); }
      by[c.platform].push(c);
    }
    return order.map(p => ({ platform: p, items: by[p] }));
  }, [channels, query]);

  if (!groups.length) {
    return <div className="text-white/40 text-sm py-12 text-center">{channels.length ? 'No channels match your search.' : 'No channels listed yet.'}</div>;
  }
  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-8">
      {groups.map(g => (
        <section key={g.platform}>
          <div className="text-xs font-bold uppercase tracking-widest text-white/40 mb-3">{g.platform}</div>
          <div className="flex flex-col gap-2">
            {g.items.map((c, i) => <ChannelRow key={c.handle + i} channel={c} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

function ChannelRow({ channel }: { channel: SocialChannel }) {
  const inner = (
    <>
      <AtSign className="w-4 h-4 shrink-0 mt-0.5 text-[var(--theme-color)]" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-bold text-white">{channel.handle}</span>
          {channel.label && <span className="text-xs text-white/50">{channel.label}</span>}
          <StatusPill status={channel.status} />
          {channel.since && <span className="text-[10px] text-white/35">since {channel.since}</span>}
        </div>
        {channel.notes && <div className="text-xs text-white/40 mt-1 leading-relaxed">{channel.notes}</div>}
      </div>
      {channel.link && <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 text-[var(--theme-color)]" />}
    </>
  );
  const className = 'flex items-start gap-3 p-3 rounded-lg border border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.05] transition-colors';
  return channel.link
    ? <a href={channel.link} target="_blank" rel="noopener noreferrer" className={className}>{inner}</a>
    : <div className={className}>{inner}</div>;
}

// ── Posts ─────────────────────────────────────────────────────────────────────

function Posts({ platform, query, onOpenImage }: {
  platform: SocialPlatform;
  query: string;
  onOpenImage: (img: LightboxImage) => void;
}) {
  const [era, setEra] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [newestFirst, setNewestFirst] = useState(false);
  const [shown, setShown] = useState(PAGE);

  const distinct = (key: 'era' | 'type' | 'status') => {
    const out: string[] = [];
    for (const p of platform.posts) if (p[key] && !out.includes(p[key])) out.push(p[key]);
    return out;
  };
  const eras = useMemo(() => distinct('era'), [platform]); // eslint-disable-line react-hooks/exhaustive-deps
  const types = useMemo(() => distinct('type'), [platform]); // eslint-disable-line react-hooks/exhaustive-deps
  const statuses = useMemo(() => distinct('status'), [platform]); // eslint-disable-line react-hooks/exhaustive-deps

  const posts = useMemo(() => {
    const out = platform.posts.filter(p =>
      (!era || p.era === era) &&
      (!type || p.type === type) &&
      (!status || p.status === status) &&
      (!query || [p.text, p.era, p.date, p.type].some(f => f.toLowerCase().includes(query))),
    );
    return newestFirst ? out.reverse() : out;
  }, [platform, era, type, status, query, newestFirst]);

  useEffect(() => setShown(PAGE), [era, type, status, query, newestFirst]);

  // Mostly-photo platforms (Instagram) read better as a grid.
  const grid = platform.posts.filter(p => p.images.length).length >= platform.posts.length / 2;

  return (
    <div>
      {platform.description && <p className="text-white/50 text-sm leading-relaxed max-w-3xl">{platform.description}</p>}
      <Milestones items={platform.milestones} />

      <div className="flex items-center gap-2 flex-wrap mt-5 mb-5">
        <Select value={era} onChange={setEra} all="All eras" options={eras} />
        {types.length > 1 && <Select value={type} onChange={setType} all="All types" options={types} />}
        {statuses.length > 1 && <Select value={status} onChange={setStatus} all="Any status" options={statuses} />}
        <button
          onClick={() => setNewestFirst(v => !v)}
          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-white/10 bg-white/[0.03] text-white/70 hover:text-white hover:border-white/30 cursor-pointer"
        >
          <ArrowDownUp className="w-3.5 h-3.5" /> {newestFirst ? 'Newest first' : 'Oldest first'}
        </button>
        <span className="text-white/35 text-xs ml-auto">{posts.length.toLocaleString()} posts</span>
      </div>

      {posts.length === 0 ? (
        <div className="text-white/40 text-sm py-12 text-center">No posts match these filters.</div>
      ) : grid ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {posts.slice(0, shown).map((p, i) => <PostCard key={i + p.date + p.text.slice(0, 20)} post={p} onOpenImage={onOpenImage} stacked />)}
        </div>
      ) : (
        <div className="flex flex-col gap-2 max-w-3xl mx-auto">
          {posts.slice(0, shown).map((p, i) => <PostCard key={i + p.date + p.text.slice(0, 20)} post={p} onOpenImage={onOpenImage} />)}
        </div>
      )}

      {shown < posts.length && (
        <div className="flex justify-center mt-6">
          <button
            onClick={() => setShown(n => n + PAGE)}
            className="px-5 py-2 rounded-full bg-[var(--theme-color)]/15 hover:bg-[var(--theme-color)]/25 text-[var(--theme-color)] text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            Show more ({(posts.length - shown).toLocaleString()} left)
          </button>
        </div>
      )}
    </div>
  );
}

function Select({ value, onChange, all, options }: { value: string; onChange: (v: string) => void; all: string; options: string[] }) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="text-xs px-2.5 py-1.5 rounded-md border border-white/10 bg-yzy-black text-white/80 hover:border-white/30 focus:outline-none focus:border-white/40 cursor-pointer max-w-[60vw]"
    >
      <option value="">{all}</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

// Bare URLs in post text become links.
function linkify(text: string) {
  return text.split(/(https?:\/\/\S+)/g).map((part, i) =>
    /^https?:\/\//.test(part)
      ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-[var(--theme-color)] hover:underline break-all">{part}</a>
      : part,
  );
}

function PostCard({ post, onOpenImage, stacked = false }: {
  post: SocialPost;
  onOpenImage: (img: LightboxImage) => void;
  stacked?: boolean;
}) {
  const image = post.images[0];
  const link = post.links[0];
  const deleted = post.status.toLowerCase() === 'deleted';
  const open = () => image && onOpenImage({ src: image, caption: post.text, link });

  const meta = (
    <div className="flex items-center gap-1.5 flex-wrap">
      {post.era && (
        <Chip><EraThumb era={post.era} size={12} /> {post.era}</Chip>
      )}
      {post.date && <Chip><Calendar className="w-3 h-3" /> {post.date}</Chip>}
      {post.type && <Chip>{post.type}</Chip>}
      <StatusPill status={post.status} />
    </div>
  );
  const linkEl = link && (
    <a href={link} target="_blank" rel="noopener noreferrer"
      className="flex items-center gap-1 text-[11px] font-semibold text-[var(--theme-color)] hover:underline shrink-0">
      <ExternalLink className="w-3 h-3" /> {hostOf(link)}
    </a>
  );
  const text = (
    <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${deleted ? 'text-white/55' : 'text-white/85'}`}>
      {linkify(post.text)}
    </p>
  );

  if (stacked) {
    return (
      <div className="rounded-lg border border-white/10 hover:border-white/25 bg-white/[0.03] transition-colors overflow-hidden flex flex-col">
        {image && (
          <button className="aspect-square bg-black/40 cursor-zoom-in" onClick={open}>
            <img src={sheetImage(image, 600)} alt="" loading="lazy" className="w-full h-full object-cover" />
          </button>
        )}
        <div className="p-3 flex flex-col gap-2 flex-1">
          {text}
          <div className="mt-auto flex flex-col gap-2">{meta}{linkEl}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-white/10 hover:border-white/25 bg-white/[0.03] transition-colors p-3 flex gap-3">
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        {text}
        <div className="flex items-end justify-between gap-2 flex-wrap">{meta}{linkEl}</div>
      </div>
      {image && (
        <button className="w-20 h-20 md:w-24 md:h-24 shrink-0 rounded-md overflow-hidden bg-black/40 cursor-zoom-in" onClick={open}>
          <img src={sheetImage(image, 300)} alt="" loading="lazy" className="w-full h-full object-cover" />
        </button>
      )}
    </div>
  );
}
