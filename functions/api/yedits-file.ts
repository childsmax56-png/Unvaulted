import { servableType, hardenMediaHeaders } from './_safeMedia';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { YEDITS_BUCKET } = context.env;
  const url = new URL(context.request.url);
  const key = url.searchParams.get('key');

  if (!key) {
    return new Response('Missing key parameter', { status: 400 });
  }

  // Players seek (and iOS won't start at all) with Range requests.
  const rangeHeader = context.request.headers.get('Range');
  const wantsRange = !!rangeHeader && /^bytes=(\d+-\d*|-\d+)$/.test(rangeHeader.trim());

  let obj: R2ObjectBody | null;
  try {
    obj = await YEDITS_BUCKET.get(key, wantsRange ? { range: context.request.headers } : undefined);
  } catch {
    // R2 throws when the range starts past the end of the file.
    const head = await YEDITS_BUCKET.head(key);
    if (!head) return new Response('File not found', { status: 404 });
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${head.size}` } });
  }
  if (!obj) {
    return new Response('File not found', { status: 404 });
  }

  // Uploads carry whatever Content-Type the uploader sent (a presigned PUT
  // can't pin it), so only media and JSON are served as themselves.
  const headers = hardenMediaHeaders(new Headers());
  headers.set('Content-Type', servableType(obj.httpMetadata?.contentType || 'audio/mpeg', true));
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'public, max-age=3600');
  headers.set('ETag', obj.httpEtag);

  if (wantsRange && obj.range) {
    const r = obj.range as { offset?: number; length?: number; suffix?: number };
    const start = r.suffix !== undefined ? Math.max(0, obj.size - r.suffix) : r.offset ?? 0;
    const length = Math.min(r.length ?? obj.size - start, obj.size - start);
    headers.set('Content-Range', `bytes ${start}-${start + length - 1}/${obj.size}`);
    headers.set('Content-Length', String(length));
    return new Response(obj.body, { status: 206, headers });
  }

  headers.set('Content-Length', String(obj.size));
  return new Response(obj.body, { headers });
};
