import { AwsClient } from 'aws4fetch';
import { authorizeCreator } from './_yedits-auth';
import { sanitizeSegment } from './_yedits-meta';
import { isMediaType, isRasterImageType, baseType } from './_safeMedia';

interface FileSpec {
  name: string;
  type: string;
  size: number;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { YEDITS_BUCKET, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = context.env;

  if (!YEDITS_BUCKET || !R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    return json({ error: 'Storage not configured' }, 500);
  }

  let body: {
    token?: string;
    creator?: string;
    album?: string;
    cover?: FileSpec;
    tracks?: FileSpec[];
  };
  try {
    body = await context.request.json();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }

  const { token, cover, tracks } = body;
  const creator = body.creator?.trim();
  const album = body.album?.trim();

  if (!token || !creator || !album) {
    return json({ error: 'Missing required fields' }, 400);
  }

  const sanitize = (s: string) => sanitizeSegment(s) || 'untitled';

  // Mobile browsers frequently report an empty `file.type` for audio/images
  // picked from the Files app, so fall back to the extension. Getting this right
  // matters for playback: iOS <audio> refuses tracks served with a mismatched
  // Content-Type, so an .m4a/.wav must not be stored as audio/mpeg.
  const MIME_BY_EXT: Record<string, string> = {
    mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav',
    ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/opus', flac: 'audio/flac',
    aac: 'audio/aac', aiff: 'audio/aiff', aif: 'audio/aiff', wma: 'audio/x-ms-wma',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  };
  // Only media types are handed out: the file is served back from our origin
  // as this type (yedits-file.ts), and HTML/SVG there could run script.
  const contentTypeFor = (name: string, provided: string, fallback: string) => {
    const ok = fallback.startsWith('image/') ? isRasterImageType : isMediaType;
    if (ok(provided)) return baseType(provided);
    const dot = name.lastIndexOf('.');
    const ext = dot > -1 ? name.slice(dot + 1).toLowerCase() : '';
    const byExt = MIME_BY_EXT[ext];
    return byExt && ok(byExt) ? byExt : fallback;
  };

  const creatorDir = sanitize(creator);
  const albumDir = sanitize(album);

  const denied = await authorizeCreator(token, creatorDir, context.env);
  if (denied) return json({ error: denied.error }, denied.status);

  const client = new AwsClient({
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    service: 's3',
    region: 'auto',
  });

  const bucketHost = `${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const bucketName = 'yeditsgold-uploads';

  const presign = async (key: string, contentType: string) => {
    const url = `https://${bucketHost}/${bucketName}/${key.split('/').map(encodeURIComponent).join('/')}`;
    const signed = await client.sign(url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      aws: { signQuery: true },
    });
    return signed.url;
  };

  const uploads: { field: 'cover' | 'track'; name: string; key: string; url: string; contentType: string }[] = [];

  if (cover && cover.size > 0) {
    const key = `${creatorDir}/${albumDir}/${sanitize(cover.name)}`;
    const contentType = contentTypeFor(cover.name, cover.type, 'image/jpeg');
    const url = await presign(key, contentType);
    uploads.push({ field: 'cover', name: cover.name, key, url, contentType });
  }

  for (const track of tracks ?? []) {
    if (!track || track.size === 0) continue;
    const key = `${creatorDir}/${albumDir}/${sanitize(track.name)}`;
    const contentType = contentTypeFor(track.name, track.type, 'audio/mpeg');
    const url = await presign(key, contentType);
    uploads.push({ field: 'track', name: track.name, key, url, contentType });
  }

  if (uploads.length === 0) {
    return json({ error: 'No files to upload' }, 400);
  }

  return json({ uploads, folderPath: `${creatorDir}/${albumDir}` });
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
