import type { ArtistConfig } from './types';
import { vampgoldConfig } from './vampgold';

// Main Playboi Carti tracker, read live from "Playboi Carti Tracker [CTH]"
// (Carti Tracker Hub). Viewer downloads are disabled, so tabs go through the
// Sheets API and the importer's transforms (IMPORTED_SOURCES in
// functions/api/[artist]/_importedSheets.ts), with committed CSV snapshots under
// public/cartigold/data/*.csv as the fallback (scripts/build-bigupdate-csvs.py
// 2026-12c). The previous tracker, vampgold, is now an alternate reachable from
// this card's picker.
const V = vampgoldConfig;

export const cartigoldConfig: ArtistConfig = {
  slug: 'cartigold',
  SITE_NAME: 'Playboi Carti Tracker',
  SITE_DESCRIPTION: 'The Playboi Carti tracker',
  SITE_URL: 'https://unvaulted.cc/cartigold/',
  OG_IMAGE_URL: '',
  STORAGE_PREFIX: 'cartigold_',
  sheetCreator: 'Carti Tracker Hub',

  HARDCODED_SHEET_ID: '1ivoRJskby8zykhH_szifY4a1HIQCTnVh6c2WfIfMbkM',
  HARDCODED_SHEET_GID: '', // export 401s; the API reads it (see top)
  SHEET_URL_UNRELEASED: '',
  SHEET_URL_RECENT: '',

  accentColor: V.accentColor,
  artistLabel: 'Playboi Carti',
  cardLetter: 'PBC',
  logoUrl: '', // vampgold's logo is VAMPgold-branded
  artistPhotoUrl: V.artistPhotoUrl,

  alternateTrackers: [
    { slug: 'vampgold', label: 'VAMPgold' },
  ],

  getArtistName() {
    return 'Playboi Carti';
  },

  // Covers come from vampgold; the CTH sheet renamed a few eras.
  CUSTOM_IMAGES: {
    ...V.CUSTOM_IMAGES,
    '$ensation': V.CUSTOM_IMAGES['Sen$ation'],
    'TMB Collab': V.CUSTOM_IMAGES['TrapMoneyBenny Collab'],
    'Rich The Kid Collab': V.CUSTOM_IMAGES['No Pressure'],
  },

  ALBUM_RELEASE_DATES: {
    'Aviation Class': '??/??/2010',
    'Killing Me Softly': '??/??/2011',
    'THC: The High Chronical$': '11/05/2011',
    'Kream': '??/??/2012',
    'Young Mi$fit': '??/??/2014',
    '$ensation': '??/??/2015',
    'Awful Records': '??/??/2014',
    'Cash Carti The Mixtape': '??/??/2015',
    'Ca$h Carti Season': '??/??/2016',
    'Digital Nas Collab': '??/??/2016',
    'TMB Collab': '??/??/2018',
    'Playboi Carti': '04/14/2017',
    'Rich The Kid Collab': '??/??/2017',
    'Die Lit': '05/11/2018',
    '16*29': '??/??/2017',
    'Whole Lotta Red [V1]': '??/??/2018',
    'WE DON\'T DIAL 911': '??/??/2019',
    'Whole Lotta Red [V2]': '??/??/2020',
    'Whole Lotta Red [V3]': '??/??/2020',
    'Whole Lotta Red [V4]': '12/25/2020',
    'Whole Lotta Red (Deluxe)': '??/??/2021',
    'Narcissist': '??/??/2021',
    'MUSIC [V1]': '??/??/2022',
    '004KT': '??/??/2022',
    'MUSIC [V2]': '??/??/2023',
    'CARTI YE': '??/??/2025',
    'MUSIC [V3]': '??/??/2024',
    'BABY BOI': '??/??/2024',
    'YT + PBC': '??/??/2026'
  },

  HIDDEN_ALBUMS: [],
  // the sheet's pinned Discord promo row sits in its own "CARTI TRACKER" era
  EXCLUDED_ALBUMS: ['CARTI TRACKER'],
  ALBUM_DESCRIPTIONS: {
    'Aviation Class': 'Carti would first starting working on music around 2009, with his first musical appearance being the "Jordan acting stupid" video, At the time, he was going by the name "JCee" (Abbreviation of Jordan and Carter, very creative Carti !), he revealed in an interview that his childhood nickname is "Moot". An old classmate of his revealed that he used to be at the after-class activities to make music in the school studio where the "Jordan acting stupid" video was filmed. He would first announce a mixtape called "Aviation class" on Sep 19, 2010, but didn\'t release anything, except a couple of singles 5 months later. On Apr 10, 2011 he would end up changing his name to $ir Cartier, and on Apr 27, 2011 he would announce a new mixtape called Killing Me Softly, which would not drop as well.',
    'Awful Records': 'In 2014, Playboi Carti signed to Awful Records and started gaining a lot of popularity and momentum. During this era, Carti used a red cover for his SoundCloud singles, hence Red Tape also being a popular name for this period of Carti’s career. The era ended with the release of the Death in Tune EP, after which he changed his style and started working more with MexikoDro and different people than he worked with during the Awful Records era.',
    'Cash Carti The Mixtape': 'After the release of Death in Tune, Playboi Carti\'s style shifted. He started collaborating more with MexikoDro and went deeper into the Plugg sound. The era gets its name from the Chucky-inspired covers for Carti\'s SoundCloud singles during this era. The era ended on January 2, 2016, because Carti failed to release a project and changed his sound and aesthetic again.',
    'Ca$h Carti Season': 'Carti changed his style in early 2016 after meeting many famous rappers. This was his third era, which he referred to as Ca$h Carti, and it was the strongest embodiment of this era. Carti was at the peak of his flexing game, and his career was moving at its fastest. This era concluded with him signing to AWGE and reworking the mixtape once again, which was later released in 2017.',
    'Digital Nas Collab': 'Alongside work on Carti\'s third mixtape, Digital Nas and Carti worked on a collaboration project together. Digital Nas mentioned the project on Instagram, but the album never materialized aside from the song "Run It" being released by Digital Nas on SoundCloud in 2015. The album as a whole was likely quietly scrapped sometime in 2017. The cover for this era is taken from the SoundCloud release of "Run It."',
    'TMB Collab': 'First information about this tape was revealed by Plankton on Sep 30, 2023, along with the Dancer snippet. It was confirmed that leakers have the whole tape and an eventual groupbuy of the whole project is possible. The leakers also said that the tape features 9 songs. The cover for this era is fan-made.',
    'Rich The Kid Collab': 'On Oct 31, 2017, a fan asked Rich the Kid on his Reddit AMA if he has any unreleased collaborations with Playboi Carti, to which Rich the Kid responded, "WE HAVE A WHOLE UNRELEASED MIXTAPE TOGETHER." The project was eventually scrapped due to unknown reasons, and most of the songs from the tape were given to either Rich the Kid or featured artists.',
    'Die Lit': 'Die Lit is Playboi Carti’s debut studio album and a follow-up to his self-titled debut mixtape. The album is executive produced by Pi’erre Bourne and features Young Thug, Lil Uzi Vert, Travis Scott, Nicki Minaj, and Skepta, among others. Die Lit highlights the power of simplicity, with effortless vibes and hypnotic flows creating a range of catchy, simple tracks. Carti explores different vocal inflections, emphasizing his Atlanta accent in his delivery. Before the album’s release, fifteen songs recorded during the album’s production leaked online. However, only four of those tracks made the final album: “Shoota” (the leaked version was a rough demo), “Love Hurts,” “Choppa Won’t Miss,” and “Foreign.” On May 2, 2018, Carti officially released “Love Hurts” on SoundCloud as the album’s lead single.',
    '16*29': 'In September of 2017, Playboi Carti announced via Snapchat and Twitter that he would be collaborating with Lil Uzi Vert on a joint album titled 1629*. The following month, a tour for the album was announced by the two, but it was shortly canceled afterward when Uzi said he would not be going on tour with Carti because he "needed to focus." The album would fall by the wayside until July of 2018, when Carti mentioned that he and Uzi had recorded "like 100 songs." After that, all talk of the album pretty much subsided. It should be noted that many insiders have claimed that there was never a tracklist, cover art, or marketing plan put together. The cover art for this era is fanmade.',
    'Whole Lotta Red [V1]': 'The first iteration of Whole Lotta Red aimed for a sound very similar to Die Lit, with Carti rapping over cloudy trap beats and producer Pi\'erre Bourne reprising his role as the premier beatmaker, the key difference being his now-famous "Baby Voice," which is prominent on songs like "Pissy Pamper" and "Goku." Around a month after the release of Die Lit, Carti previewed "Buffy The Body" on a private Instagram Live account and announced that he was working on Die Lit 2. In August of 2018, a video surfaced of Carti discussing the album, now referring to it as Whole Lotta Red.',
    'Whole Lotta Red [V2]': 'The second iteration of Whole Lotta Red represents Carti’s peak of experimentation, extending his use of the “baby voice” and high-pitched vocals to new extremes. During this period, he collaborated with Pi’erre Bourne, Richie Souf, and Art Dealer, performing over a blend of ethereal synth-driven production and hard trap beats. However, following the mixed reception to the single “@ MEH,” Carti abandoned and reworked the project prior to its final release. The cover art associated with this era comes from the “@ MEH” single, marking a transitional phase in his career.  Carti also underwent a significant aesthetic transformation, dyeing his hair blonde, transitioning from freeform dreads to re-twists, and embracing avant-garde fashion, particularly Rick Owens. The upside-down cross became a central motif in his imagery, symbolically tied to his Opium collective. Although divisive at the time, the V2 sound is now widely regarded as a fan favorite, with many of its tracks considered grails, solidifying this as one of the most experimental and influential phases of his career.',
    'Whole Lotta Red [V3]': 'Following the death of his friend Bigg Sosa, Carti delayed the release of the album and withdrew from social media until October, when he returned to announce the rollout of his second studio album, Whole Lotta Red. While Carti is not typically recognized for lyrical depth, several tracks address the grief he experienced after Bigg Sosa’s passing and how he coped with it, most notably on ILoveUIHateU, where he reflects on his struggles with drug addiction. The music from this period adopts a more somber and subdued tone compared to his earlier work, replacing the baby voice delivery with an early form of his raspy vocal style. This artistic shift was partly a response to the widespread criticism directed at his use of the baby voice, leading him to explore a darker and more aggressive approach. According to leakers, a September version of Whole Lotta Red existed with a finalized tracklist, although it is unlikely this version will ever be publicly heard.',
    'Whole Lotta Red (Deluxe)': 'One day after the release of Whole Lotta Red, Carti took to Twitter to ask fans which songs they wanted on a deluxe edition, marking the first time he had ever planned a deluxe release for one of his projects. Many of the songs considered for the deluxe were already well-known leaks, alongside potential new tracks created specifically for the project. These songs underwent multiple tweaks and changes, including mixing, mastering, and name changes, in preparation for an official release. Two tracklist versions of the deluxe have been revealed by insiders and leakers, with speculation that more versions may exist but have yet to surface. Carti eventually went silent about the deluxe, and the project was shelved. It is rumored that the label did not allow him to release it, forcing him to abandon it and focus on his next album, NARCISSIST.',
    '004KT': '004KT, stylized a 004KTWHOYOUHATE?, is a (likely scrapped) collaboration project between Playboi Carti and NBA Youngboy, first teased in February 2023 when DJ Swamp Izzo claimed that \'YoungBoys tape with Carti is almost done\'. Then, in the summer of 2023, Carti gifted YoungBoy an opium chain and then posted a picture of YoungBoy wearing the chain. F1LTHY also tweeted the words \'004KT\' (00 meaning Opium and 4KT standing for YoungBoys label) hinting at his potetional involvement in a collaboration between the two. The album was in the works up until early 2024, when YoungBoy was raided and arrested for running a large scale drug ring.',
    'CARTI YE': 'CARTI YE is a collaborative project between Playboi Carti and Kanye West. Little is known about the album, except that sessions took place and it was ultimately scrapped. Kanye posted the album cover on X on March 15, 2025, while confirming that the project was discontinued due to bad blood from being left off \'MUSIC\' as well as feeling betrayed by a lyric on the album that premotes SKIMS (Kim Kardashian\'s clothing line). Later, on a stream, F1LTHY claimed that \'ALIVE\' was actually meant for their scrapped collaborative album. Ye uploading it without Carti was most likely part of the episode he was having at the time, incidentally fueling the beef with Carti. YoungBoy, for his part, decided to side with Carti, generating more anticipation for future collaborations.',
  },
  ALBUM_SONG_COUNTS: {},
  CUSTOM_ALBUM_INFO: {},
  ERA_MAPPINGS: { 'THC: The High Chronicals': 'THC: The High Chronical$' },

  ALBUM_ORDER: [
    'Aviation Class',
    'Killing Me Softly',
    'THC: The High Chronical$',
    'Kream',
    'Young Mi$fit',
    '$ensation',
    'Awful Records',
    'Cash Carti The Mixtape',
    'Ca$h Carti Season',
    'Digital Nas Collab',
    'TMB Collab',
    'Playboi Carti',
    'Rich The Kid Collab',
    'Die Lit',
    '16*29',
    'Whole Lotta Red [V1]',
    'WE DON\'T DIAL 911',
    'Whole Lotta Red [V2]',
    'Whole Lotta Red [V3]',
    'Whole Lotta Red [V4]',
    'Whole Lotta Red (Deluxe)',
    'Narcissist',
    'MUSIC [V1]',
    '004KT',
    'MUSIC [V2]',
    'CARTI YE',
    'MUSIC [V3]',
    'BABY BOI',
    'YT + PBC',
    'CARTI TRACKER'
  ],

  // the standard tracker key — sheets prefix song names with these emojis
  TAG_MAP: {
    '⭐': 'Best Of', '⭐️': 'Best Of',
    '✨': 'Special',
    '🏆': 'Grails',
    '🥇': 'Wanted', '🏅': 'Wanted',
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
  hasAlbumCopiesTab: true,
  hasGroupbuysTab: true,
};
