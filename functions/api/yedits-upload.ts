import { json, options } from './_auth';
import { authorizeCreator } from './_yedits-auth';
import { readMeta, sanitizeSegment, writeMeta, type AlbumMeta, type TrackerSong } from './_yedits-meta';

export const onRequestOptions: PagesFunction<Env> = async () => options();

// Finishes an upload (or creates a comp made only of tracker songs) by writing
// the album's details. Adding to an album that already exists keeps its titles,
// notes, order and songs; only the details sent here change.
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { YEDITS_BUCKET } = context.env;

  if (!YEDITS_BUCKET) {
    return json({ error: 'Storage not configured' }, 500);
  }

  let body: {
    token?: string;
    creator?: string;
    album?: string;
    trackerSongs?: TrackerSong[];
  } & Pick<AlbumMeta, 'sourceArtist' | 'sourceEra' | 'description' | 'samplyUrl' | 'untitledUrl' | 'allowDownload'>;
  try {
    body = await context.request.json();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }

  const { token } = body;
  if (!token || !body.creator?.trim() || !body.album?.trim()) {
    return json({ error: 'Missing required fields' }, 400);
  }

  const creatorDir = sanitizeSegment(body.creator) || 'untitled';
  const albumDir = sanitizeSegment(body.album) || 'untitled';

  const denied = await authorizeCreator(token, creatorDir, context.env);
  if (denied) return json({ error: denied.error }, denied.status);

  const folderPath = `${creatorDir}/${albumDir}`;
  const meta = await readMeta(YEDITS_BUCKET, folderPath);
  const { sourceArtist, sourceEra, description, samplyUrl, untitledUrl, allowDownload } = body;
  if (sourceArtist) meta.sourceArtist = sourceArtist;
  if (sourceEra) meta.sourceEra = sourceEra;
  if (description) meta.description = description;
  if (samplyUrl) meta.samplyUrl = samplyUrl;
  if (untitledUrl) meta.untitledUrl = untitledUrl;
  if (allowDownload !== undefined) meta.allowDownload = allowDownload;
  if (body.trackerSongs?.length) meta.trackerSongs = [...(meta.trackerSongs ?? []), ...body.trackerSongs];

  if (Object.keys(meta).length > 0) await writeMeta(YEDITS_BUCKET, folderPath, meta);

  return json({ folderPath });
};
