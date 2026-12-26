import { parseCSV, csvResponse } from './_csvParser';
import { fetchTrackerCsv } from './_sheets';
import { isBlockedArt, mentionsBlockedSheetImage } from '../_takedowns';

export const onRequestGet: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  const artist = (context.params as Record<string, string>).artist ?? "yzygold";

  const text = await fetchTrackerCsv(url.origin, artist, 'art', context.env as Env, context.request);
  if (text === null) return new Response('CSV not found', { status: 404 });

  // Taken-down images (see _takedowns.ts) stay off the site even if the sheet still has them.
  const rows = parseCSV(text).filter(r =>
    !isBlockedArt(artist, r.Era, r.Name) && !mentionsBlockedSheetImage(r['Link(s)']) && !mentionsBlockedSheetImage(r.Images));

  return csvResponse(rows);
};
