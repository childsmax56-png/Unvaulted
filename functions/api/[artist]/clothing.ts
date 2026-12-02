// The Clothing tab (eras → sections → pieces), read live from the tracker's
// sheet — see _liveCollections.ts.

import { fetchLiveClothing, hasLiveClothing, liveJsonHandler } from './_liveCollections';

export const onRequestGet = liveJsonHandler('clothing', hasLiveClothing, fetchLiveClothing, []);
