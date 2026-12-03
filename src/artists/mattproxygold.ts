import type { ArtistConfig } from './types';

// matt proxy tracker. Data served from committed CSV snapshots under
// public/mattproxygold/data/*.csv, transformed from the source Google-Sheet exports by
// scripts/build-bigupdate-csvs.py. An era only appears in the Music grid if its
// name is a key in ALBUM_RELEASE_DATES.
export const mattproxygoldConfig: ArtistConfig = {
  slug: 'mattproxygold',
  SITE_NAME: 'MATTPROXYGOLD',
  SITE_DESCRIPTION: 'The Best matt proxy Tracker In The World!',
  SITE_URL: 'https://unvaulted.cc/mattproxygold/',
  OG_IMAGE_URL: '',
  STORAGE_PREFIX: 'mattproxygold_',
  // tracker credits aren't listed on the sheet

  HARDCODED_SHEET_ID: '1MVUvj_xStfCGpRJEBzhsmMfoTbeIFKtnJZMIJmk-Jek',
  HARDCODED_SHEET_GID: '',
  SHEET_URL_UNRELEASED: '',
  SHEET_URL_RECENT: '',

  accentColor: '#6366f1',
  artistLabel: 'matt proxy',
  cardLetter: 'M',
  logoUrl: '',
  artistPhotoUrl: '/artists/mattproxygold.jpg',

  getArtistName() {
    return 'matt proxy';
  },

  CUSTOM_IMAGES: {
    'cloutedmatt': '/mattproxygold/eras/cloutedmatt.jpg',
    'teenage genius': '/mattproxygold/eras/teenage-genius.jpg',
    'Mwru': '/mattproxygold/eras/mwru.jpg',
    'mp': '/mattproxygold/eras/mp.jpg',
    'beating a dead horse': '/mattproxygold/eras/beating-a-dead-horse.jpg',
    'horse play': '/mattproxygold/eras/horse-play.jpg',
    'trojan horse': '/mattproxygold/eras/trojan-horse.jpg',
    'Ongoing': '/mattproxygold/eras/ongoing.jpg',
  },

  ALBUM_RELEASE_DATES: {
    'cloutedmatt': '??/??/????',
    'teenage genius': '??/??/????',
    'Mwru': '06/09/2023',
    'mp': '05/09/2025',
    'beating a dead horse': '05/09/2025',
    'horse play': '11/21/2025',
    'trojan horse': '06/19/2026',
    'Ongoing': '??/??/????'
  },

  HIDDEN_ALBUMS: [],
  ALBUM_DESCRIPTIONS: {
    'cloutedmatt': 'Before being known as "matt proxy", Matt has been making music under various aliases, including “cloutedmatt”. This era consists of songs made under the name cloutedmatt.',
    'teenage genius': 'teenage genius is a series which are mini-EPs put into one long song form. The first part of the teenage genius series, which was split into 4 parts, would be released on January 28, 2024.  This era consists of songs made around the time teenage genius was being worked on.',
    'Mwru': 'mwru is matt’s first EP, recorded around 2022 entirely creative directed by Adres. This project was first released under the name of “cloutedmatt” and has since then been removed shortly after rebranding to “matt proxy”, while the album remained on Apple Music, for some reason. The title stands for "matt will rise up".',
    'mp': 'This era consists of the songs found on the mp SoundCloud account, and songs that were made around the time wtf do i gotta do to get my bitch back up until beating a dead horse.',
    'beating a dead horse': 'beating a dead horse is the first EP/project released under the stage name of “matt proxy”, as all of his prior works were released under “cloutedmatt”. This project would be the beginning of a horse trilogy in his discography, including horse play and Trojan Horse. When this album first dropped on SoundCloud, it had a fourth track but it would be shortly removed because matt didn’t like it anymore, and the name of the song is forgotten/lost. It would later drop on all platforms on May 9, 2025 with three songs, all fully self-produced by matt proxy himself.',
    'horse play': '"horse play" is the 2nd EP released by matt proxy. Originally being released on July 31st on the SoundCloud account "horse play", it later released on streaming platforms on November 21st, with some tracks being removed.',
    'trojan horse': 'trojan horse is matt proxy’s debut album and he continues his horse-themed series of projects, following the EPs beating a dead horse and horse play.  During the project’s early recording stages, proxy revealed on his Instagram that it would be entirely self-produced.',
  },
  ALBUM_SONG_COUNTS: {},
  CUSTOM_ALBUM_INFO: {},
  ERA_MAPPINGS: {},

  ALBUM_ORDER: [
    'cloutedmatt',
    'teenage genius',
    'Mwru',
    'mp',
    'beating a dead horse',
    'horse play',
    'trojan horse',
    'Ongoing'
  ],

  // the standard tracker key — sheets prefix song names with these emojis
  TAG_MAP: {
    '⭐': 'Best Of', '⭐️': 'Best Of',
    '✨': 'Special',
    '🏆': 'Grails',
    '🥇': 'Wanted', '🏅': 'Wanted',
    '🗑️': 'Worst Of', '🗑': 'Worst Of',
    '🤖': 'AI',
    '🚮': 'Unwanted',
    '🔞': 'NSFW',
  },
  TAG_TOOLTIP_MAP: {
    'Best Of': 'Some of the best leaks hosted on the tracker.',
    'Special': 'Standout songs that are not good enough to belong in Best Of, but still deserve to be highlighted.',
    'Grails': 'The most wanted songs that have not yet leaked in full.',
    'Wanted': 'Songs that are wanted, but not as wanted as Grails.',
    'Worst Of': 'Some of the worst leaks on the tracker.',
    'AI': 'Involves AI-generated content (e.g. an AI instrumental or AI artist).',
    'Unwanted': 'Songs the community does not want.',
    'NSFW': 'Contains adult, graphic, or explicit material.',
  },
  ERA_THEMES: {},
  hasSubAlbumsTab: false, // no sub-albums data for this tracker
};
