import { json, options } from './_auth';
import { checkOwnerOrClaim } from './_yedits-auth';
import { readMeta, writeMeta, type AlbumMeta } from './_yedits-meta';

export const onRequestOptions: PagesFunction<Env> = async () => options();

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const key = url.searchParams.get('key');
  if (!key) return json({ error: 'Missing key' }, 400);

  return json(await readMeta(context.env.YEDITS_BUCKET, key));
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  let body: { token?: string; folderPath?: string; meta?: AlbumMeta };
  try {
    body = await context.request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const { token, folderPath, meta } = body;
  if (!token || !folderPath || !meta) return json({ error: 'Missing fields' }, 400);

  const creatorName = folderPath.split('/')[0];
  const allowed = await checkOwnerOrClaim(token, creatorName, context.env);
  if (!allowed) return json({ error: 'Unauthorized' }, 401);

  return json({ ok: true, meta: await writeMeta(context.env.YEDITS_BUCKET, folderPath, meta) });
};
