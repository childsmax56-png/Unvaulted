// The Samples tab (eras → songs → what each one samples), read live from the
// tracker's sheet — see _liveSamples.ts.

import { liveJsonHandler } from './_liveCollections';
import { fetchLiveSamples, hasLiveSamples } from './_liveSamples';

export const onRequestGet = liveJsonHandler('samples', hasLiveSamples, fetchLiveSamples, { notes: [], eras: [] });
