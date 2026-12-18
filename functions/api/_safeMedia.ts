// What the site may serve from its own origin on behalf of uploads and proxied
// hosts. Anything that can run script once opened as a page (HTML, SVG, XML,
// JavaScript...) is refused or served as an inert download, because a script on
// unvaulted.cc can read the login token in localStorage.

const MEDIA_TYPE = /^(?:audio\/[\w.+-]+|video\/[\w.+-]+|image\/(?:png|jpeg|jpg|gif|webp|avif)|application\/ogg)$/;

// The bare type of a Content-Type value: "Audio/MPEG; x=y" → "audio/mpeg".
export function baseType(contentType: string | null | undefined): string {
  return (contentType ?? '').split(';')[0].trim().toLowerCase();
}

// Audio, video or a raster image: safe to serve inline from our origin.
export function isMediaType(contentType: string | null | undefined): boolean {
  return MEDIA_TYPE.test(baseType(contentType));
}

export function isRasterImageType(contentType: string | null | undefined): boolean {
  return /^image\//.test(baseType(contentType)) && isMediaType(contentType);
}

// The type to serve a stored or proxied file as: its own type when that is
// media (or JSON, for yedits _metadata.json sidecars), else a download.
export function servableType(contentType: string | null | undefined, allowJson = false): string {
  const t = baseType(contentType);
  if (isMediaType(t)) return t;
  if (allowJson && t === 'application/json') return t;
  return 'application/octet-stream';
}

// Belt and braces on every such response: the browser must not guess another
// type, and if the response is ever opened as a page it gets no script, no
// subresources and an opaque origin.
export function hardenMediaHeaders(headers: Headers): Headers {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  return headers;
}
