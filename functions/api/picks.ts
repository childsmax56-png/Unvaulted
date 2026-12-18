// GET /api/picks?slug=yegold — a small random handful of playable songs straight
// off one tracker, favouring the ones its editors marked as best (⭐ ✨ 🏆 …).
//
// The homepage feed asks for a few trackers at a time. Doing the picking here
// means a phone downloads a few KB instead of whole tracker catalogs.
const MARKS: [RegExp, number][] = [[/🏆/u, 6], [/⭐/u, 6], [/✨/u, 4], [/🥇|💎/u, 3], [/🗑/u, -20], [/🤖|⚠️/u, -10]];
const PLAYABLE = /pillows\.su\/f\/|pillowcase\.su\/f\/|imgur\.gg\/f\/|pixeldrain\.com\/u\/|krakenfiles\.com\/view\//;
const MAX_PICKS = 40;
const PER_ERA = 5;

interface Pick { era: string; eraImage?: string; name: string; extra?: string; url: string; length?: string; best: boolean }

export const onRequestGet: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  const slug = url.searchParams.get('slug') ?? '';
  const reply = (picks: Pick[], cacheControl: string) => new Response(JSON.stringify({ slug, picks }), {
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': cacheControl },
  });
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) return reply([], 'no-store');

  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(`${url.origin}/api/picks?slug=${slug}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  let eras: Record<string, any>;
  try {
    const res = await fetch(`${url.origin}/api/${slug}/a`);
    if (!res.ok) return reply([], 'no-store');
    eras = ((await res.json()) as { eras?: Record<string, any> }).eras ?? {};
  } catch {
    return reply([], 'no-store');
  }

  const scored: { pick: Pick; score: number }[] = [];
  for (const era of Object.values(eras)) {
    const inEra: { pick: Pick; score: number }[] = [];
    for (const bucket of Object.values(era?.data ?? {})) {
      if (!Array.isArray(bucket)) continue;
      for (const s of bucket) {
        const name = String(s?.name ?? '').split('\n')[0].trim();
        const link = s?.url || s?.urls?.[0] || '';
        if (!name || name.includes('???') || !PLAYABLE.test(link)) continue;
        let score = Math.random() * 5;
        for (const [re, w] of MARKS) if (re.test(name)) score += w;
        // Snippets make poor recommendations.
        if (/snippet|partial|beat only/i.test(`${s.available_length ?? ''} ${s.quality ?? ''}`)) score -= 6;
        inEra.push({
          score,
          pick: {
            era: era.name, eraImage: era.image || undefined, name, url: link,
            extra: s.extra ? String(s.extra).split('\n')[0].slice(0, 160) : undefined,
            length: s.track_length || undefined, best: /🏆|⭐|✨/u.test(name),
          },
        });
      }
    }
    inEra.sort((a, b) => b.score - a.score);
    scored.push(...inEra.slice(0, PER_ERA));
  }
  scored.sort((a, b) => b.score - a.score);

  const res = reply(scored.slice(0, MAX_PICKS).map(s => s.pick), 'public, max-age=1800');
  if (scored.length) context.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
};
