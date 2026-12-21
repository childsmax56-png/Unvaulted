// UNVAULTED service worker — leak-alert push notifications, plus streaming of
// MEGA tracks for the player. It never caches anything, and the fetch handler
// below answers only /__mega-stream/ requests; every other request goes
// straight to the network untouched.
//
// Pushes arrive without a payload; we ask the server what's new using this
// browser's own subscription endpoint as the key (see
// functions/api/alerts/push-pending.ts).

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Mirrors createSlug in src/utils.tsx.
function createSlug(name) {
  return encodeURIComponent(
    name.replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-').toLowerCase()
  );
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let items = [];
    let unread = 0;
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        const res = await fetch('/api/alerts/push-pending', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        if (res.ok) ({ items, unread } = await res.json());
      }
    } catch { /* fall through to a generic notification */ }

    // Browsers require a visible notification for every push.
    if (!items.length) {
      return self.registration.showNotification('UNVAULTED', {
        body: 'There are new updates on trackers you follow.',
        icon: '/icons/icon-192.png',
        tag: 'vg-alerts',
        data: { url: '/alerts' },
      });
    }
    const first = items[0];
    const title = unread > 1 ? `${first.name} + ${unread - 1} more update${unread > 2 ? 's' : ''}` : first.name;
    return self.registration.showNotification(title, {
      body: items.slice(0, 3).map((i) => `${i.name} — ${i.text}`).join('\n'),
      icon: '/icons/icon-192.png',
      tag: 'vg-alerts',
      renotify: true,
      data: { url: unread > 1 ? '/alerts' : first.tab ? `/${first.slug}/${first.tab}` : `/${first.slug}/album/${createSlug(first.era)}` },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/alerts';
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if ('navigate' in w) { await w.focus(); return w.navigate(url); }
    }
    return self.clients.openWindow(url);
  })());
});

// ---- MEGA streaming ---------------------------------------------------------
// MEGA files are AES-CTR encrypted, which can be decrypted from any 16-byte
// block, so a track plays and seeks while it downloads instead of downloading
// whole first. The page (src/player/megaStream.ts) sends
//   /__mega-stream/<folderHandle>/<nodeHandle>?k=<file key, base64url>&n=<file name>
// and this answers it like a normal ranged audio response: it asks MEGA's API
// for the file's download URL, fetches the requested byte range from MEGA's
// storage server, and decrypts it as it arrives.

const MEGA_PATH = /^\/__mega-stream\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/;
const MEGA_TYPES = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg',
};
// Download URLs last for hours; refetched sooner if MEGA starts refusing one.
const MEGA_URL_TTL = 60 * 60 * 1000;
const megaUrls = new Map();

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const m = url.pathname.match(MEGA_PATH);
  if (!m) return;
  event.respondWith(megaStream(event.request, m[1], m[2], url.searchParams));
});

function b64urlBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function megaDownloadUrl(folder, node, fresh) {
  const hit = megaUrls.get(node);
  if (hit && !fresh && Date.now() - hit.at < MEGA_URL_TTL) return hit;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://g.api.mega.co.nz/cs?id=${Date.now()}&n=${folder}`, {
      method: 'POST',
      body: JSON.stringify([{ a: 'g', g: 1, ssl: 2, n: node }]),
    });
    const body = await res.json();
    const info = Array.isArray(body) ? body[0] : body;
    // -3 (EAGAIN) / -15 (ESID) are MEGA's "slow down" answers: back off a bit.
    if (typeof info === 'number') {
      if ((info === -3 || info === -15) && attempt < 2) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
      throw new Error(`MEGA error ${info}`);
    }
    if (!info || !info.g || typeof info.s !== 'number') throw new Error('MEGA gave no download URL');
    const entry = { url: info.g, size: info.s, at: Date.now() };
    megaUrls.set(node, entry);
    return entry;
  }
}

// The CTR counter block for a byte offset: 8-byte nonce, then the block index.
function megaCounter(nonce, offset) {
  const c = new Uint8Array(16);
  c.set(nonce, 0);
  let block = Math.floor(offset / 16);
  for (let i = 15; i >= 8; i--) { c[i] = block % 256; block = Math.floor(block / 256); }
  return c;
}

async function megaStream(request, folder, node, params) {
  try {
    const key = b64urlBytes(params.get('k') || '');
    if (key.length !== 32) return new Response('Bad key', { status: 400 });
    const aes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) aes[i] = key[i] ^ key[i + 16];
    const nonce = key.slice(16, 24);
    const cryptoKey = await crypto.subtle.importKey('raw', aes, 'AES-CTR', false, ['decrypt']);
    const ext = (params.get('n') || '').split('.').pop().toLowerCase();

    let info = await megaDownloadUrl(folder, node, false);
    const size = info.size;
    const range = (request.headers.get('Range') || '').match(/^bytes=(\d*)-(\d*)$/);
    let start = 0;
    let end = size - 1;
    if (range) {
      if (range[1] === '' && range[2] !== '') start = Math.max(0, size - Number(range[2]));
      else {
        start = Number(range[1] || 0);
        if (range[2] !== '') end = Math.min(size - 1, Number(range[2]));
      }
      if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
    }

    const aligned = start - (start % 16);
    let upstream = await fetch(`${info.url}/${aligned}-${end}`);
    if (!upstream.ok && upstream.status !== 509) {
      info = await megaDownloadUrl(folder, node, true);
      upstream = await fetch(`${info.url}/${aligned}-${end}`);
    }
    if (upstream.status === 509) return new Response('MEGA transfer quota exceeded', { status: 509 });
    if (!upstream.ok || !upstream.body) return new Response(`MEGA download failed (${upstream.status})`, { status: 502 });

    let offset = aligned;       // file offset of the next byte to decrypt
    let skip = start - aligned; // decrypted bytes to drop before the range starts
    let pending = new Uint8Array(0);
    const decrypt = async (bytes) => {
      const out = new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-CTR', counter: megaCounter(nonce, offset), length: 64 }, cryptoKey, bytes,
      ));
      offset += bytes.length;
      if (skip) {
        const cut = Math.min(skip, out.length);
        skip -= cut;
        return out.subarray(cut);
      }
      return out;
    };
    const body = upstream.body.pipeThrough(new TransformStream({
      async transform(chunk, controller) {
        const data = new Uint8Array(pending.length + chunk.length);
        data.set(pending, 0);
        data.set(chunk, pending.length);
        const whole = data.length - (data.length % 16);
        pending = data.slice(whole);
        if (whole) {
          const out = await decrypt(data.subarray(0, whole));
          if (out.length) controller.enqueue(out);
        }
      },
      async flush(controller) {
        if (pending.length) {
          const out = await decrypt(pending);
          if (out.length) controller.enqueue(out);
        }
      },
    }));

    const headers = {
      'Content-Type': MEGA_TYPES[ext] || 'audio/mpeg',
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      // The bytes are whatever the MEGA file holds, served from our origin:
      // as with functions/api/_safeMedia.ts, never let them run as a page.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    return new Response(body, { status: range ? 206 : 200, headers });
  } catch (err) {
    return new Response(String(err && err.message || err), { status: 502 });
  }
}
