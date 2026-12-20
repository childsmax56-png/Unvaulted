// Global per-song play counter, the data behind a "most played songs"
// leaderboard. Anonymous: every listener counts, signed in or not.
//
// POST { artistSlug, eraName, track }
//   Counts one play. The client sends it once a play "counts as a listen"
//   (past halfway or 4 minutes in, same rule as scrobbling). A listener
//   (hashed IP) counts each song at most once per DEDUPE_WINDOW_MS, and at most
//   MAX_PLAYS_PER_HOUR songs an hour, so the board can't be padded by replaying
//   a track or scripting the endpoint from one address.
//
// GET ?artist=<slug>&era=<era name>&limit=<1-200>
//   Top songs by plays, most played first. `artist` and `era` are optional
//   filters; with neither it's the all-trackers leaderboard.
//   -> { songs: [{ artistSlug, eraName, track, plays, lastPlayedAt }] }
//
// Tables are created lazily on first use, matching artist-visits.ts.
import { json, options } from './_auth';

export const onRequestOptions = options;

const DEDUPE_WINDOW_MS = 60 * 60 * 1000;
const MAX_PLAYS_PER_HOUR = 40;
const EVENT_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_NAME_LEN = 200;

let ensured = false;
async function ensureTables(db: D1Database): Promise<void> {
  if (ensured) return;
  await db.batch([
    // One row per song. The *_key columns are normalized (lowercased, spaces
    // collapsed) so casing differences between sheets don't split a song's
    // count; era_name/track keep the display spelling of the first play, so
    // a crafted request can't rename a song on the board.
    db.prepare(
      `CREATE TABLE IF NOT EXISTS song_plays (
        artist_slug TEXT NOT NULL,
        era_key TEXT NOT NULL,
        track_key TEXT NOT NULL,
        era_name TEXT NOT NULL,
        track TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        last_played_at INTEGER NOT NULL,
        PRIMARY KEY (artist_slug, era_key, track_key)
      )`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_song_plays_count ON song_plays(count DESC)`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_song_plays_artist_count
        ON song_plays(artist_slug, count DESC)`
    ),
    // Recent counted plays per listener, only for dedupe and rate limiting.
    // Pruned to the last EVENT_RETENTION_MS.
    db.prepare(
      `CREATE TABLE IF NOT EXISTS song_play_events (
        listener TEXT NOT NULL,
        artist_slug TEXT NOT NULL,
        era_key TEXT NOT NULL,
        track_key TEXT NOT NULL,
        played_at INTEGER NOT NULL
      )`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_song_play_events_listener
        ON song_play_events(listener, played_at)`
    ),
  ]);
  ensured = true;
}

function normKey(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

function cleanName(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LEN) : '';
}

const SLUG_RE = /^[a-z0-9_-]{1,64}$/;

async function listenerId(request: Request): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`song-play:${ip}`));
  return Array.from(new Uint8Array(digest).slice(0, 12), b => b.toString(16).padStart(2, '0')).join('');
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const artist = (url.searchParams.get('artist') || '').trim().toLowerCase();
  const era = cleanName(url.searchParams.get('era'));
  const limitRaw = parseInt(url.searchParams.get('limit') || '50', 10);
  const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 50, 1), 200);

  if (artist && !SLUG_RE.test(artist)) return json({ error: 'invalid artist' }, 400);

  await ensureTables(env.DB);

  const where: string[] = [];
  const binds: (string | number)[] = [];
  if (artist) { where.push('artist_slug = ?'); binds.push(artist); }
  if (era) { where.push('era_key = ?'); binds.push(normKey(era)); }
  binds.push(limit);

  const { results } = await env.DB.prepare(
    `SELECT artist_slug, era_name, track, count, last_played_at FROM song_plays
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY count DESC, last_played_at DESC
     LIMIT ?`
  )
    .bind(...binds)
    .all<{ artist_slug: string; era_name: string; track: string; count: number; last_played_at: number }>();

  const songs = (results ?? []).map(r => ({
    artistSlug: r.artist_slug,
    eraName: r.era_name,
    track: r.track,
    plays: r.count,
    lastPlayedAt: r.last_played_at,
  }));
  const res = json({ songs });
  res.headers.set('Cache-Control', 'public, max-age=60');
  return res;
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  let body: { artistSlug?: unknown; eraName?: unknown; track?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const artistSlug = typeof body.artistSlug === 'string' ? body.artistSlug.trim().toLowerCase() : '';
  const eraName = cleanName(body.eraName);
  const track = cleanName(body.track);
  if (!SLUG_RE.test(artistSlug)) return json({ error: 'invalid artistSlug' }, 400);
  if (!track) return json({ error: 'track is required' }, 400);

  const eraKey = normKey(eraName);
  const trackKey = normKey(track);
  const now = Date.now();
  const listener = await listenerId(request);

  await ensureTables(env.DB);

  const recent = await env.DB.prepare(
    `SELECT
       COUNT(*) AS n,
       SUM(CASE WHEN artist_slug = ? AND era_key = ? AND track_key = ? THEN 1 ELSE 0 END) AS same
     FROM song_play_events WHERE listener = ? AND played_at > ?`
  )
    .bind(artistSlug, eraKey, trackKey, listener, now - DEDUPE_WINDOW_MS)
    .first<{ n: number; same: number | null }>();

  // Report success either way so the player stays quiet; `counted` says
  // whether this play moved the number.
  if ((recent?.same ?? 0) > 0) return json({ ok: true, counted: false, reason: 'duplicate' });
  if ((recent?.n ?? 0) >= MAX_PLAYS_PER_HOUR) return json({ ok: true, counted: false, reason: 'rate_limited' });

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO song_play_events (listener, artist_slug, era_key, track_key, played_at)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(listener, artistSlug, eraKey, trackKey, now),
    env.DB.prepare(
      `INSERT INTO song_plays (artist_slug, era_key, track_key, era_name, track, count, last_played_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(artist_slug, era_key, track_key) DO UPDATE SET
         count = count + 1,
         last_played_at = excluded.last_played_at`
    ).bind(artistSlug, eraKey, trackKey, eraName, track, now),
  ]);

  // Prune old dedupe rows now and then; it doesn't need to run on every play.
  if (Math.random() < 0.02) {
    waitUntil(
      env.DB.prepare(`DELETE FROM song_play_events WHERE played_at < ?`)
        .bind(now - EVENT_RETENTION_MS)
        .run()
        .catch(() => {})
    );
  }

  return json({ ok: true, counted: true });
};
