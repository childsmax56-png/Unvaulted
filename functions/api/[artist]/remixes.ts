// The Remixes tab (eras → sections → remixes), read live from the tracker's
// sheet — see _liveRemixes.ts.

import { liveJsonHandler } from './_liveCollections';
import { fetchLiveRemixes, hasLiveRemixes } from './_liveRemixes';

export const onRequestGet = liveJsonHandler('remixes', hasLiveRemixes, fetchLiveRemixes, { fields: [], notes: [], parts: [] });
