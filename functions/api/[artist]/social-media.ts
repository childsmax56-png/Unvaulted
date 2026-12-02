// The Social Media Posts & Channels tab (accounts + posts per platform), read
// live from the tracker's sheet — see _liveCollections.ts.

import { fetchLiveSocialMedia, hasLiveSocialMedia, liveJsonHandler } from './_liveCollections';

export const onRequestGet = liveJsonHandler('social-media', hasLiveSocialMedia, fetchLiveSocialMedia, { channels: [], platforms: [] });
