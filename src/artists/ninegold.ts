import type { ArtistConfig } from './types';

// Nine Vicious tracker. Data served from committed CSV snapshots under
// public/ninegold/data/*.csv, transformed from the source Google-Sheet exports by
// scripts/build-bigupdate-csvs.py. An era only appears in the Music grid if its
// name is a key in ALBUM_RELEASE_DATES.
export const ninegoldConfig: ArtistConfig = {
  slug: 'ninegold',
  SITE_NAME: 'NINEGOLD',
  SITE_DESCRIPTION: 'The Best Nine Vicious Tracker In The World!',
  SITE_URL: 'https://unvaulted.cc/ninegold/',
  OG_IMAGE_URL: '',
  STORAGE_PREFIX: 'ninegold_',

  HARDCODED_SHEET_ID: '16JZhKfPIpxjmGvvmgE8fV8H5LWLMFFvV5yvy6UZJccI',
  HARDCODED_SHEET_GID: '',
  SHEET_URL_UNRELEASED: '',
  SHEET_URL_RECENT: '',

  accentColor: '#dc2626',
  artistLabel: 'Nine Vicious',
  cardLetter: 'N',
  logoUrl: '',
  artistPhotoUrl: '/artists/ninegold.jpg',

  getArtistName() {
    return 'Nine Vicious';
  },

  CUSTOM_IMAGES: {
    'Lil Trey': '/ninegold/eras/lil-trey.jpg',
    'Naz': '/ninegold/eras/naz.jpg',
    'Nsomnia': '/ninegold/eras/nsomnia.jpg',
    'Studio Addict': '/ninegold/eras/studio-addict.jpg',
    'Tumblr Music': '/ninegold/eras/tumblr-music.jpg',
    'FOR NOTHING': '/ninegold/eras/for-nothing.jpg',
    'EMOTIONS': '/ninegold/eras/emotions.jpg',
    'SEDITION': '/ninegold/eras/sedition.png',
    'LIFE IS BEAUTIFUL': '/ninegold/eras/life-is-beautiful.jpg',
    'DECARNIN': '/ninegold/eras/decarnin.png',
  },

  ALBUM_RELEASE_DATES: {
    'Lil Trey': '07/09/2019',
    'Naz': '08/21/2020',
    'Nsomnia': '??/??/????',
    'Studio Addict': '12/13/2024',
    'Tumblr Music': '03/31/2025',
    'FOR NOTHING': '07/04/2025',
    'EMOTIONS': '04/03/2026',
    'SEDITION': '09/11/2026',
    'LIFE IS BEAUTIFUL': '??/??/????',
    'DECARNIN': '??/??/????',
    'NINE HUB': '??/??/????'
  },

  HIDDEN_ALBUMS: [],
  ALBUM_DESCRIPTIONS: {
    'Lil Trey': 'Treyvion (Lil Trey) started making music on his IPhone in 2016, and was inspired by people in the scene such as Duwap Kaine, he also collabarated with Summrs on a song. In his first years he would drop some songs here and there but not really be active in the scene. In 2019 he would drop multiple songs in a month and add it into a playlist on soundcloud which was prusembly to be the album "Slime Brothers" but all the songs got deleted, all this music is lost and was most likely deleted around 2019-2020.',
    'Naz': 'Naz is a album that released when Nine Vicious had his name as "Big Tino" which he removed off most streaming services but Apple Music. The album had\'nt surfaced until 5 years later... The album is heavily influenced by Lil Gotit and Lil Keed and its shown throughout all the tracks. He also has some features on here who he still collabrates till this day (like Roqstar) and this tape is one of the lost music that Nine Vicious has published.',
    'Nsomnia': 'Nsomnia is an era which is still uncomfirmed on what the timeline is. Nine had renamed himself to BabyNine, and then Nine Vicious after being called Big Tino in 2020-2021 and he was going more for a \'Yeat\' type of sound, which can be heard in the songs he released and surfaced. It is unknown what went on in this era due to Nine Vicious deleting a lot of stuff from here which is questionable but most likely he barely dropped and there was no album. It wasnt until Late 2023/2024 he would start filming music videos, and really dropping good songs.',
    'Studio Addict': 'Studio Addict is Nine Vicious debut album where he would gain traction through his sound, and his already famous single "U Fancy". The album mainly got popular due to the song "F&N" would get popular and really boost Nine Vicious\' Career. It is now seen as a classic and flawless album. Studio Addict can be called "Tumblr Music V1" due to Nine Vicious stating he was gonna drop Tumblr Music in June 2024, but it most likely got renamed to Studio Addict and totally different from the 2025 version of Tumblr Music.',
    'Tumblr Music': 'Tumblr Music is Nine Vicious\' second album, the sound expands on more of a simple vibe, and a solid album with some of his classics. He worked more with his main producers like prodbypatrick to Jwade. Unlike Studio Addict, Tumblr Music focuses more on the \'rage\' sound, with heavier beats and lyrics, seemingly moving away from the \'melodic\' sound. The melodic sound would later be continued on other projects, like FOR NOTHING and EMOTIONS.',
    'FOR NOTHING': 'FOR NOTHING Era could be seen as Nine Vicious\' best era, this album also is the most streamed out of the three. He would also around the time get signed to Young Thug\'s label "YOUNG STONER LIFE (YSL)" where he would get a boost in popularity, and he also would blow up from trying to diss uzi or from the snippets that came out of the era. He also would experiment a slight bit with vocals but not much, and 406ahmad still remained as his main producer in the project.',
    'EMOTIONS': 'The ongoing era of Nine Vicious seems bright, but also very questionable. Before For Nothing released he had announce the album after FOR NOTHING would be called "SEDITION" around June 2025, but after For Nothing released he would go on to say FOR NOTHING DELUXE would be in the works. But after three weeks there was no word on it and most likely got scrapped. In mid July 2025, Nine Vicious would take to a groupchat and say he will drop a album literally fucking called "ALBUM" but he was trolling, and around the same time he would say SEDITION would be renamed to EMOTIONS, and now Nine Vicious has stated every week that the album will drop "Right Now" but still hasn\'t. After a long wait and a lot of teases, B4EM would drop but would contain songs that were seemingly meant for EMOTIONS.',
  },
  ALBUM_SONG_COUNTS: {},
  CUSTOM_ALBUM_INFO: {},
  ERA_MAPPINGS: {},

  ALBUM_ORDER: [
    'Lil Trey',
    'Naz',
    'Nsomnia',
    'Studio Addict',
    'Tumblr Music',
    'FOR NOTHING',
    'EMOTIONS',
    'SEDITION',
    'LIFE IS BEAUTIFUL',
    'DECARNIN',
    'NINE HUB'
  ],

  // the standard tracker key — sheets prefix song names with these emojis
  TAG_MAP: {
    '⭐': 'Best Of', '⭐️': 'Best Of',
    '✨': 'Special',
    '🏆': 'Grails',
    '🥇': 'Wanted', '🥈': 'Wanted', '🥉': 'Wanted', '🏅': 'Wanted',
    '🗑️': 'Worst Of', '🗑': 'Worst Of',
    '🤖': 'AI',
  },
  TAG_TOOLTIP_MAP: {
    'Best Of': 'Some of the best leaks hosted on the tracker.',
    'Special': 'Standout songs that are not good enough to belong in Best Of, but still deserve to be highlighted.',
    'Grails': 'The most wanted songs that have not yet leaked in full.',
    'Wanted': 'Songs that are wanted, but not as wanted as Grails.',
    'Worst Of': 'Some of the worst leaks on the tracker.',
    'AI': 'Involves AI-generated content (e.g. an AI instrumental or AI artist).',
  },
  ERA_THEMES: {},
  hasSubAlbumsTab: false, // no sub-albums data for this tracker
  hasGroupbuysTab: true,
};
