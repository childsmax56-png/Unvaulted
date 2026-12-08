// An image drawn over an era's top banner that drifts with the cursor
// (parallax). Positions are in units of the banner's height, measured from its
// right edge, so they line up with a right-anchored `cover` background.
export interface EraThemeLayer {
  src: string;
  /** Distance from the banner's right edge to the layer's centre, in banner heights. */
  right: number;
  /** Distance from the banner's top edge to the layer's centre, in banner heights. */
  top: number;
  /** Layer height, in banner heights. */
  height: number;
  /** How many pixels the layer moves at the edge of the window. Negative moves against the cursor. */
  depth?: number;
  /** Soft black glow around the layer's outline. */
  aura?: { size: number; intensity: number };
}

export interface EraTheme {
  topBanner?: string;
  /** Animated images drawn over `topBanner` (shown on md+ screens). */
  topBannerLayers?: EraThemeLayer[];
  /** Shadow cast by the top banner onto the content below it. */
  topBannerAura?: { size: number; intensity: number };
  bottomBanner?: string;
  bottomBannerRepeat?: boolean;
  bottomBannerPosition?: string;
  bottomBannerContentBg?: string;
  miniPlayer?: string;
  fullPicturePlayer?: string;
}

export interface ArtistConfig {
  // Identity
  slug: string;
  SITE_NAME: string;
  SITE_DESCRIPTION: string;
  SITE_URL: string;
  OG_IMAGE_URL: string;
  STORAGE_PREFIX: string;

  // Google Sheets sync
  HARDCODED_SHEET_ID: string;
  HARDCODED_SHEET_GID: string;

  // Public link to the source spreadsheet/tracker, shown as the in-tracker
  // "Link For The Sheet". Overrides the docs.google.com URL built from
  // HARDCODED_SHEET_ID (used by trackers whose source isn't a plain Google Sheet).
  sheetUrl?: string;
  // Community members credited as the source sheet's creators/maintainers,
  // shown in the in-tracker footer ("...made by ..."). Sourced from the
  // TrackerHub credits sheet.
  sheetCreator?: string;
  SHEET_URL_UNRELEASED: string;
  SHEET_URL_RECENT: string;

  // Artist name resolver
  getArtistName: (eraName: string | undefined) => string;

  // Era data
  CUSTOM_IMAGES: Record<string, string>;
  ALBUM_RELEASE_DATES: Record<string, string>;
  HIDDEN_ALBUMS: string[];
  ALBUM_DESCRIPTIONS: Record<string, string>;
  ALBUM_SONG_COUNTS: Record<string, number>;
  CUSTOM_ALBUM_INFO: Record<string, string[]>;
  ERA_MAPPINGS: Record<string, string>;
  ALBUM_ORDER?: string[]; // explicit era order, overrides Object.keys(ALBUM_RELEASE_DATES) which hoists integer-named keys

  // Optional per-era disclaimer banner (e.g. copyright notice redirecting to another tracker)
  ERA_DISCLAIMERS?: Record<string, { text: string; linkText?: string; linkUrl?: string }>;

  // Tags
  TAG_MAP: Record<string, string>;
  TAG_TOOLTIP_MAP: Record<string, string>;

  // Themes
  ERA_THEMES: Record<string, EraTheme>;

  // Optional tabs
  hasProductionTab?: boolean;
  hasYeditsTab?: boolean;
  hasRecentTab?: boolean;
  hasReleasedTab?: boolean; // set false to force-hide the Released tab when the sheet has no Released data
  hasCompsTab?: boolean;
  hasConcertsTab?: boolean;
  hasSubAlbumsTab?: boolean;
  hasArtTab?: boolean; // set false to force-hide the Art tab regardless of data
  hasVideosTab?: boolean; // set false to force-hide the Videos tab regardless of data
  hasMiscTab?: boolean; // set false to force-hide the Misc tab regardless of data
  hasStemsTab?: boolean; // set false to force-hide the Stems tab regardless of data
  miscLabel?: string; // override the "Misc" tab label
  hasTracklistsTab?: boolean; // set false to force-hide the Tracklists tab regardless of data
  hasAlbumCopiesTab?: boolean; // set true to enable the Album Copies tab (data from data/album-copies.csv)
  hasGroupbuysTab?: boolean; // set true to enable the Groupbuys tab (data from data/groupbuys.csv)
  hasIndividualProjectsTab?: boolean; // set true to enable a second Unreleased-style tab (e.g. a group's members' solo projects), sourced from the 'individual' sheet tab
  individualProjectsLabel?: string; // override the "Individual Projects" tab label
  // Group trackers: one Unreleased-style tab per member (Migos -> Quavo/Offset/Takeoff),
  // each served from the 'member-<key>' tracker tab, shown right after the main tab.
  memberTabs?: { key: string; label: string }[];
  musicLabel?: string; // override the main "Music" tab label (e.g. the group's name)
  // Release dates for eras that exist only in member tabs. They can't go in
  // ALBUM_RELEASE_DATES, which also seeds (empty) eras into the main grid.
  MEMBER_RELEASE_DATES?: Record<string, string>;
  hasClothingTab?: boolean; // set true to enable the Clothing tab (live from the sheet, see functions/api/[artist]/_liveCollections.ts)
  hasSamplesTab?: boolean; // set true to enable the Samples tab (live from the sheet, see functions/api/[artist]/_liveSamples.ts)
  hasRemixesTab?: boolean; // set true to enable the Remixes tab (live from the sheet, see functions/api/[artist]/_liveRemixes.ts)
  hasSocialMediaTab?: boolean; // set true to enable the Social Media Posts & Channels tab (live from the sheet, see _liveCollections.ts)
  hasIndividualTracklistsTab?: boolean; // set true to enable a Tracklists-style tab for the Individual Projects catalog, sourced from the 'individual-tracklists' sheet tab
  // Set false when the sheet's Recent tab logs additions from EVERY tab (Misc
  // concerts/videos, etc.), not just Unreleased songs — merging it into the eras
  // would file those under Unreleased. Only safe when the Unreleased tab itself
  // is live-synced (SHEET_SOURCES), since that already carries every new song.
  mergeRecentIntoEras?: boolean;
  SHEET_URL_RECENT_PRODUCTION?: string; // CSV export URL for a second recent tab (production projects)
  productionFirst?: boolean; // show Production Projects before Music in navbar
  productionSecond?: boolean; // show Production Projects second (right after Music) in navbar

  // Albums to exclude from all views (neither Music nor Related)
  EXCLUDED_ALBUMS?: string[];

  // Albums that appear only in the Art tab (not in Music/Related listings)
  ART_ONLY_ALBUMS?: string[];

  // Easter-egg: keep this artist off the landing-page grid. It stays reachable
  // by URL. A hidden artist does NOT match its own name/slug in search — it only
  // appears when the query contains one of its secret `searchAliases` passphrases.
  hidden?: boolean;
  searchAliases?: string[];

  // Landing page card
  accentColor: string;
  artistLabel: string;
  cardLetter: string;
  logoUrl: string; // path to logo image, e.g. /logos/yzygold.png
  navLogoUrl?: string; // optional override logo for the navbar
  artistPhotoUrl?: string; // optional artist photo for landing page cards
  photoObjectPosition?: string; // optional CSS object-position for the card photo (default 'top center')

  // Artist-specific loading screens (overrides the default set)
  loadingScreens?: { id: string; label: string; type: 'none' | 'gif' | 'video'; url?: string }[];

  // Community trackers — user-built trackers resolved at runtime from D1 rather
  // than the static registry. `community` marks the tracker as user-made (used to
  // hide official-only UI like the source-sheet link); `createdBy` is the author.
  community?: boolean;
  createdBy?: string;

  // Other tracker variants for this same artist (different sheet/source). Surfaced as a
  // picker button on this artist's landing-page card (see AlternateTrackerButton).
  alternateTrackers?: { slug: string; label: string }[];
}
