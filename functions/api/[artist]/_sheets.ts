import { getCommunityTrackerCsv } from './_community';
import { fetchSheetApiCsv, getSheetApiTabRef, hasSheetApiSource } from './_sheetsApi';
import { fetchApiRows, fetchImportedCsv, getImportedTabRef, hasImportedSource } from './_importedSheets';
import { splitCSVRows, joinCSVRows } from './_csvParser';
import { fetchSiteCsv, hasSiteSource } from './_franktracker';
import { fetchSheetRowImages, fillRowsWithImages } from './_htmlview';

// Live Google Sheet fallback for trackers that don't ship committed CSVs.
//
// Most trackers store their data as static CSVs under public/<slug>/data/*.csv
// (exported from their Google Sheet and committed to the repo). A few trackers
// are wired to read straight from the live Google Sheet instead — for those the
// endpoints fetch the sheet's CSV export at request time. This keeps the tracker
// working without a committed snapshot, at the cost of a live dependency on the
// sheet staying public.
//
// Keyed by artist slug → spreadsheet id + per-tab gid. Add a tab here only when
// that tab's gid exists in the source sheet.
interface SheetSource {
  sheetId: string;
  gids: Record<string, string>;
  // Download-disabled sheets 401 on the CSV export, so their tabs are read through
  // the Sheets API instead (gid → tab title, the API's `ranges` key) and rebuilt
  // into the same raw CSV the export gave, with hyperlink hrefs swapped in for
  // label-only link cells. Needs env.GOOGLE_SHEETS_API_KEY. Gids without a title
  // here still use the plain export, so one label-link tab can go through the API
  // while the rest of the sheet keeps exporting.
  apiTitles?: Record<string, string>;
  // Per-tab header renames for sheets whose live column names differ from the
  // committed snapshot (tab → live header → snapshot header). A live header
  // matches by its whitespace-collapsed text or by its first line, so a hint
  // like "Notes\nDon't forget to join the Discord" matches "Notes".
  headers?: Record<string, Record<string, string>>;
}

// gids are enumerated from a sheet's public /htmlview by scripts/build-sheet-tabs.mjs.
// Only add a tracker here after confirming its live export preserves working links
// (some trackers merge links from a separate source into their committed CSV and the
// live sheet stores them differently — those must stay committed-CSV-only).
const SHEET_SOURCES: Record<string, SheetSource> = {
  // Download-disabled / label-link sheets read through the Sheets API (apiTitles),
  // enrolled per tab only where the live links match or beat the committed CSV.
  // Held back (committed CSV): jojigold fakes (live has fewer links), juicegold unreleased/released/recent + kengold unreleased/released/
  // recent/stems (the committed links are merged pixeldrain/lastshare copies; the
  // sheet has froste/exoshare links the player can't stream).
  jojigold: {
    sheetId: '1FPlWbXnx94y5FODJ2qniLf0BzViNSAmj6Xdfw1ZNwQ4',
    gids: {
      unreleased: '990933532',
      released: '108045339',
      recent: '583378522',
      stems: '1821222349',
      misc: '1199844386',
      'music-videos': '1271385780',
      art: '1419046321',
    },
    apiTitles: {
      '990933532': 'Unreleased',
      '108045339': 'Released',
      '583378522': '📆 Recent',
      '1821222349': '🌱 Stems',
      '1199844386': '🌸 Misc',
      '1271385780': 'Music Videos [WIP]',
      '1419046321': 'Art [WIP]',
    },
  },
  juicegold: {
    sheetId: '1tD3ytt5wPx4zfcefXi5ATeYhIiDaugWjMS46nZrP568',
    gids: {
      stems: '197907807',
      misc: '563585202',
      fakes: '127937350',
      art: '973925715',
    },
    apiTitles: {
      '197907807': 'Sessions & Stems - TBD',
      '563585202': 'Misc',
      '127937350': 'Fakes',
      '973925715': 'Art',
    },
  },
  kengold: {
    sheetId: '1OARID98xCqRaBr8gyQCvI3aD4jKQDGgtedyRaiP_pyo',
    gids: {
      misc: '1210294036',
      art: '1908257498',
    },
    apiTitles: {
      '1210294036': 'Misc.',
      '1908257498': 'Art',
    },
  },
  uzigold: {
    sheetId: '1zqqdIds1iwnx4lh29iF1IlraeuqfGhxH9qLNlWOnryo',
    gids: {
      unreleased: '1160569231',
      released: '927483225',
      recent: '1339726772',
      stems: '12383708',
      misc: '2052374717',
      art: '135971633',
    },
    apiTitles: {
      '1160569231': '💿 Unreleased',
      '927483225': '📻 Released',
      '1339726772': '🆕 Recent',
      '12383708': '🎙️ Stems',
      '2052374717': '📚 Misc (WIP)',
      '135971633': '🖼️ Art',
    },
  },
  // rihannagold's sheet is exportable again (its htmlview used to 410).
  rihannagold: {
    sheetId: '1HMqjw55sCPUGyI_UBc-JcO881FHzUTX08NvQY9oa61k',
    gids: {
      unreleased: '415494178',
      released: '285404113',
      recent: '1342576935',
      stems: '196376179',
    },
  },
  // frankgold: its Google Sheet is gone (export HTTP 410) — read live from
  // franktracker.net's published tables instead (_franktracker.ts).
  // xgold: Art stays on the committed CSV — its Link(s) point at artwork saved
  // under public/xgold/art/, where the sheet has Drive/SoundCloud pages.
  xgold: {
    sheetId: '1vMEIba05N8zD2iSh_knAkAMzyrm9rtreu1NJeyNZj0I',
    gids: {
      unreleased: '1286952088',
      released: '1470024127',
      stems: '1947711651',
      fakes: '1933130849',
      misc: '683920500',
    },
    headers: {
      unreleased: {
        Notes: 'Notes',
        'File / Aprox Date': 'File Date',
        'Track Length': 'Track Length',
        Status: 'Available Length',
        'Available Quality': 'Quality',
        'Download(s)': 'Link(s)',
      },
      released: {
        'Song Name': 'Name',
        'Notes & Information': 'Notes',
        'Track Length': 'Length',
        'Track Type': 'Type',
        'Download(s)': 'Link(s)',
      },
      stems: {
        'Instrumental Name & Notes': 'Notes',
        'Song BPM': 'BPM',
        Status: 'Available Length',
        'Links(s)': 'Link(s)',
      },
      fakes: { Notes: 'Notes' },
      misc: { Notes: 'Notes', 'Track Length': 'Length' },
    },
  },
  // futuregold: Released Discography is a credits list with no links and the
  // Music Videos tab is an abandoned "Old Format" — both left out.
  futuregold: {
    sheetId: '1alPlu5jpMv5-HbyKkBX-gH5SC4QPZH90StbAaUA9o0k',
    gids: {
      unreleased: '610753461',
      recent: '1932564138',
      stems: '883254410',
    },
    // Some Unreleased/Recent links are label-only hyperlinks the export drops.
    apiTitles: {
      '610753461': '💿Unreleased',
      '1932564138': '🆕Recent',
    },
  },
  yzygold: {
    sheetId: '12nGHPPh5dVTfLuBLVQYzC3QgPxKfvp-jgCoNccvEasM',
    gids: {
      unreleased: '199908479',
      released: '1295931150',
      recent: '1385926980',
      stems: '495336364',
      'album-copies': '1297512832',
      art: '1659647236',
      'music-videos': '1115193942',
      misc: '70063278',
      tracklists: '1372270223',
      fakes: '61838480',
    },
  },
  pushagold: {
    sheetId: '1bZ66RGgo5i_RorCtSTh4xX2tXwag2R-Zu3MsEGzrp1A',
    gids: {
      unreleased: '44489322',
      released: '1454863518',
      recent: '1122958563',
      stems: '1010941390',
      'album-copies': '1324887433',
      'music-videos': '1257792866',
      art: '1729133432',
      fakes: '510511701',
    },
  },
  aapgold: {
    sheetId: '1rbt_VyQyHEfVRv_XmVBNrwMyF0uMx7FF-1T8-N0wf0E',
    gids: {
      unreleased: '1701548408',
      released: '2062057461',
      recent: '575509772',
      stems: '1534576419',
      fakes: '1315686298',
      'music-videos': '951684041',
      'album-copies': '1730161920',
      tracklists: '1024624532',
      art: '926621481',
      misc: '53711288',
    },
  },
  colegold: {
    sheetId: '1hjMtB-acUEpXYkR6TWQVeVoUzSLrAVIdy1lMoM6aFFw',
    gids: {
      unreleased: '233442733',
      released: '415398936',
      recent: '809419204',
      art: '1382334609',
      stems: '1815223674',
      tracklists: '1282750024',
    },
  },
  dongold: {
    sheetId: '1qsO4SuzzB17d5orqbKWHsaQsRdk0lzTSF9rV2FwQf-Q',
    gids: {
      unreleased: '1535277716',
      released: '109676350',
      recent: '1891166449',
      art: '1054259274',
      stems: '999848743',
      fakes: '1830541966',
      'music-videos': '689795446',
      tracklists: '1236129964',
    },
  },
  drizzygold: {
    sheetId: '1v55XAPLzw1iuWxH1OQKajCIYPhW2BXcLoV4mXDZ55DI',
    gids: {
      unreleased: '755606328',
      recent: '1786784552',
      // Art-tab cover art is mostly in-cell images the CSV export drops; the art
      // path fills them back in from the sheet's htmlview (see _htmlview.ts).
      art: '1704963883',
      stems: '271384102',
      fakes: '1413935661',
      'music-videos': '1645905193',
      'album-copies': '1680594839',
      tracklists: '230473404',
    },
  },
  kdotgold: {
    sheetId: '1i4OQglDHiiqMDthqfUFPutGmpZzK7n63LaoWApqhQXI',
    gids: {
      unreleased: '1169728352',
      released: '95049489',
      recent: '1122958563',
      art: '1807741861',
      stems: '1574419325',
      misc: '1439258306',
      'music-videos': '1743777120',
      'album-copies': '224191847',
    },
  },
  luckigold: {
    sheetId: '1zoRNpy7Lvr-JzPqtQLLWRVVDbgKygpBaDf4cC-Lt6k4',
    gids: {
      unreleased: '306146520',
      released: '1101697369',
      recent: '1422898255',
      'music-videos': '112443966',
      tracklists: '1592344998',
    },
  },
  mfgold: {
    sheetId: '1zEbzMVXFXzuY4wLdPvdQA23lb3RwCSOKqWtHsllXNk8',
    gids: {
      art: '1434604144',
      unreleased: '1493533867',
      released: '1686511551',
      recent: '1476766908',
      misc: '146029414',
    },
  },
  mjgold: {
    sheetId: '1i59TKrIZ1OvFFPJFuOMw1VXlvyzaVOH0Wb0vVJp9BTw',
    gids: {
      unreleased: '528227019',
      released: '331829674',
      recent: '180906153',
      stems: '314764055',
      tracklists: '608188924',
    },
  },
  shadygold: {
    sheetId: '1x9tTOOqH5WpKOoptdQzABSN_x8oZbMgzIGlGH9w1IKA',
    gids: {
      unreleased: '1792554832',
      stems: '965054462',
      misc: '531726349',
      fakes: '336831316',
      released: '1452347467',
      recent: '824959194',
      tracklists: '1443132755',
      art: '909053212',
    },
  },
  slimegold: {
    sheetId: '12zc2reK5y8XP6SQhv1ujQtiG9VpJy7yDWwDuE-S-wpc',
    gids: {
      unreleased: '0',
      released: '1510699798',
      recent: '1507357362',
      art: '171524654',
      stems: '197907807',
      tracklists: '1999300901',
    },
  },
  sosagold: {
    sheetId: '1oDE9gTnEG7ufPQIOMjLTegfI47qtgNCxngmxxHZL4qA',
    gids: {
      unreleased: '1792554832',
      released: '766098554',
      recent: '1321754498',
      'music-videos': '943677178',
      tracklists: '1885470461',
      misc: '1820782191',
    },
  },
  vampgold: {
    sheetId: '1Irtfvymu26CShYowLMMfD-rM0o9CJqE6-BBSlYsAaF4',
    gids: {
      unreleased: '0',
      released: '245504108',
      recent: '1962169030',
      art: '487023460',
      stems: '711785744',
      misc: '1033793988',
      fakes: '1412910635',
      'album-copies': '19287955',
    },
  },
  wolfgold: {
    sheetId: '19GJTNp7PxK1OtyVBmGelZSMm5i8Fy82EGtcFdIkBpsY',
    gids: {
      art: '538700671',
      unreleased: '1246511510',
      released: '137554735',
      // Every tab here is read live from tylertracker.net first (_franktracker.ts);
      // these gids are the fallback if that site fails. Do not add a recent
      // gid: this sheet's recent tab has an "Info/Notes" column mapRecentItem()
      // can't read.
      stems: '1415457574',
      misc: '1044127471',
      'album-copies': '788275515',
      tracklists: '660032103',
      fakes: '810597041',
    },
  },
  twizzygold: {
    sheetId: '1FUzAZyTCgFTVxQ--qbCAS2bUk4dsAw6ASxwjURPHbyI',
    gids: {
      unreleased: '1241081326',
      released: '1617341558',
      recent: '1823522157',
      art: '1218331224',
      stems: '2044190869',
      misc: '1670912096',
      fakes: '473741106',
      'music-videos': '1411615262',
      'album-copies': '775892627',
      tracklists: '602198332',
    },
  },
  dregold: {
    sheetId: '10_QK8xP-WCdrfO6RaIkhdDtYUXaM966e6D1xWD__iIo',
    gids: {
      // "Unreleased (Main Projects/Collaborations)"; a.ts falls back to the
      // committed unreleased-main.csv. production.ts reads the Production Projects tab.
      unreleased: '1520634709',
      'unreleased-production': '1543029106',
      released: '197122594',
      art: '1835098630',
      stems: '1977589904',
      misc: '326443742',
      fakes: '935698299',
      tracklists: '1717251426',
      recent: '2048130339',
    },
  },
  fiftygold: {
    sheetId: '1UBHQ067bIEDH3TapHIt3MCdwDNRe30Qv0VdBP9JLgFM',
    gids: {
      unreleased: '1520634709',
      released: '197122594',
      recent: '2048130339',
      stems: '1252728591',
      fakes: '735521922',
      tracklists: '1717251426',
    },
  },
  keemgold: {
    sheetId: '1_SNZQS-AAXVleukgKlraegaozkLOu8WMHbUwmPm61hc',
    gids: {
      unreleased: '0',
      released: '2114619384',
      recent: '464931598',
      art: '1176231722',
      stems: '349506651',
      misc: '1825453290',
      tracklists: '489341454',
    },
  },
  denzelgold: {
    sheetId: '1Pyi72FNT6KWuQE3g4BmIDCV26HMfKFcE650Duyia43o',
    gids: {
      unreleased: '788157788',
      released: '573566409',
      recent: '70327685',
      stems: '1395730976',
      fakes: '2106390675',
    },
  },
  lonelygold: {
    sheetId: '1J16EyxHqZD4m0VZ6g6SoY_1GC21TU7P2kk9FeteSKvE',
    gids: {
      unreleased: '2018221909',
      released: '1350443570',
      recent: '1413127973',
      stems: '1334073369',
      tracklists: '654868102',
    },
  },
  teccagold: {
    sheetId: '15UwihAVwPeS6eIE1FE1J6v7xiBYFkculVrzhMSIcEew',
    gids: {
      unreleased: '0',
      released: '866178204',
    },
  },
  macgold: {
    sheetId: '17TycQCSpIm-6DyWId4ve8fVaM7Ewg3lgV1DDNRwauh0',
    gids: {
      art: '1372617490',
      unreleased: '1466156873',
      released: '206286767',
      recent: '336463588',
      stems: '546408943',
      tracklists: '179600863',
    },
    // Link cells are "Download" / "Stream" labels over hyperlinks, which the CSV
    // export drops (every song came out unplayable): read them via the Sheets API.
    apiTitles: {
      '1466156873': 'Unreleased',
      '206286767': 'Released',
      '336463588': 'Recent',
      '546408943': 'Stems',
    },
  },
  smokegold: {
    sheetId: '1-Kd8molYeR1WpmWR81DqmSCGng3g-AVmZfgd752kh3M',
    gids: {
      unreleased: '0',
      released: '2006526517',
      recent: '1507357362',
      art: '171524654',
      stems: '197907807',
      misc: '584899709',
      tracklists: '1999300901',
    },
  },
  gorillazgold: {
    sheetId: '1jauTeMKDULPud0hGD-gPeD-HM70HiBSedrLyOyAqUh0',
    gids: {
      unreleased: '339324838',
      released: '838739184',
      stems: '2144277951',
      tracklists: '710536063',
      art: '502377677',
    },
    // Unreleased/Released links are label-only hyperlinks the CSV export drops.
    apiTitles: {
      '339324838': 'Unreleased',
      '838739184': 'Released & Not on Streaming',
    },
  },
  cudigold: {
    sheetId: '1fj9HcbyLbu5NGwJzbl1lExQud3FNKv-JUU6NY4OKM9Y',
    gids: {
      unreleased: '1792554832',
      released: '1763054298',
      stems: '1395107855',
      misc: '1538684847',
      art: '632168101',
    },
    // Unreleased links are label-only hyperlinks the CSV export drops.
    apiTitles: { '1792554832': 'Unreleased' },
  },
  jayzgold: {
    sheetId: '18GwItf2M92QimNMAbUCfFsxCkiHlkf8DPJPLWHAcoxQ',
    gids: {
      unreleased: '1202580443',
      released: '1870935498',
      art: '1323374195',
      fakes: '1151658694',
      tracklists: '1236871730',
    },
  },
  szagold: {
    sheetId: '1mPq6ZvoQ1_kWqIH9JS8I2VbBb8WboFYyeMP2yqjtz7s',
    gids: {
      unreleased: '0',
      released: '1510699798',
      recent: '1507357362',
      stems: '197907807',
      misc: '2056492166',
      tracklists: '1999300901',
    },
  },
  ushergold: {
    sheetId: '10b5EFPYc5Qhn3A7arsruyeVOYdU4Ab9TuQqELV9joa8',
    gids: {
      unreleased: '0',
      recent: '1069608211',
    },
  },
  wutanggold: {
    sheetId: '1dA2h1kQffOmUUeCy6YMu8IYdGGqnhnWuabKdK7emyyU',
    gids: {
      unreleased: '1275210512',
      released: '538686042',
      recent: '1593953124',
      art: '1218630558',
      stems: '684268624',
      'music-videos': '147084403',
      tracklists: '1817611336',
      individual: '653347054',
      'individual-tracklists': '755186929',
      misc: '1992239716',
    },
  },
  aaliyahgold: {
    sheetId: '1QJR4Ku4Si5kLUL1P_vi9hCkkjDQvDWqafWiYc1v_Z8E',
    gids: {
      unreleased: '0',
    },
  },
  antclemonsgold: {
    sheetId: '11Ta0gixhRv9uUq-_O9nID_rjUf3oembw57f2sblMP3k',
    gids: {
      unreleased: '768529073',
      released: '1295931150',
      recent: '1385926980',
      art: '1659647236',
      stems: '495336364',
      misc: '70063278',
      fakes: '436581104',
      'album-copies': '1297512832',
      tracklists: '1372270223',
    },
  },
  badbunnygold: {
    sheetId: '1O5RFNuOF4-K7xWCYMRQXy3Y_WkYOWu6o9zClsw8lPi4',
    gids: {
      unreleased: '1545615123',
      released: '1438821582',
      recent: '386822022',
      stems: '803627503',
      tracklists: '2035478417',
      fakes: '1227206575',
    },
  },
  chancegold: {
    sheetId: '1GdfybfLFKseuArE_Mz9iO4AatmAYWIKahn_vwGR-nTc',
    gids: {
      unreleased: '997745212',
      released: '1996914149',
      recent: '949413255',
      art: '911302545',
      misc: '151105392',
    },
  },
  gambinogold: {
    sheetId: '1eyBjj7qPxIT_P93RaSPZf5hTJemGi5jMqSJF777OsdE',
    gids: {
      unreleased: '167922964',
      released: '257930529',
      recent: '229959219',
      art: '1922779540',
      stems: '43253513',
      misc: '2041549706',
      'album-copies': '655342835',
      tracklists: '1016050461',
    },
  },
  chrisbrowngold: {
    sheetId: '1o2M9juqyzh7EUCHm0ApKx0XSnGda6ZiM1kGrOp0EfMM',
    gids: {
      unreleased: '883120125',
      released: '2116936182',
      recent: '1774364092',
    },
  },
  coldplaygold: {
    sheetId: '1i4xfiqtONMps_FL9n_2O5UmpKKio6HUCh5y6zQniyPk',
    gids: {
      unreleased: '0',
      released: '1510699798',
      art: '171524654',
      fakes: '1642376975',
      tracklists: '1999300901',
      stems: '197907807',
      misc: '563585202',
    },
  },
  dannybrowngold: {
    sheetId: '1ybtg3wbiB63eHKGv8_ZFek3qQIoRbB8DUYAWObfeDZI',
    gids: {
      unreleased: '321437127',
    },
  },
  doechiigold: {
    sheetId: '1P2inSuDEuS_kp45qDAXJpb_hmj__Lj409bytyp4xiw8',
    gids: {
      unreleased: '0',
      released: '1563164834',
      recent: '1962169030',
      tracklists: '1038033313',
    },
  },
  gunnagold: {
    sheetId: '1P_BA-CIy05lDl9j1H06awxNqvXYJcD-KeBPVdgTO7Eo',
    gids: {
      unreleased: '1630289126',
      released: '219194829',
      recent: '263415468',
      art: '79062216',
      stems: '898457124',
      'music-videos': '1965487704',
      'album-copies': '1539349886',
      tracklists: '1476869338',
    },
  },
  icecubegold: {
    sheetId: '1bsNrVejh4H27uafX6jpnllbAuiVqRnDUMegKdTYAFQA',
    gids: {
      recent: '777399216',
      unreleased: '1360798347',
      released: '181755066',
      art: '480621125',
      misc: '346516143',
      'album-copies': '121169492',
      tracklists: '1369615792',
    },
  },
  jamesblakegold: {
    sheetId: '1_bPMUWLNzeMY0CtVEE3PHkuCsZL80wnA-6joAUfx7p4',
    gids: {
      unreleased: '2092886681',
    },
  },
  lauryngold: {
    sheetId: '1mq4kMsy_ntvh-yI3i2YsriW_PgFRXeaJWg5nS1v-5mU',
    gids: {
      unreleased: '1520634709',
      released: '197122594',
      recent: '2048130339',
    },
  },
  nasgold: {
    sheetId: '1-UZb9y-GQB5v3sysdUlYBxfUKDu58_Cw-TqUd8-v4U4',
    gids: {
      unreleased: '1520634709',
      released: '197122594',
      recent: '2048130339',
      misc: '716734258',
      stems: '35307781',
      tracklists: '1717251426',
      art: '1835098630',
      groupbuys: '1841567237',
    },
  },
  stevelacygold: {
    sheetId: '1xqnIw0wymufIjKfoaXGDC-KAVuF81S5quMCCX7lYQyc',
    gids: {
      unreleased: '944094987',
      released: '1546054641',
      recent: '924482142',
      stems: '1747609232',
      fakes: '974887049',
      tracklists: '1251519406',
      art: '1488101424',
    },
  },
  trippiegold: {
    sheetId: '1hZdGFBZmukWGH4IlnH0NJvphwEct2XEMJT_moTFhTvc',
    gids: {
      unreleased: '235787845',
      released: '1120395642',
      recent: '358090838',
      stems: '1785743284',
      'music-videos': '732956569',
      tracklists: '1800483758',
    },
  },
  weekndgold: {
    sheetId: '1luU-KL_vKt72goUpSO2F0qMvXyqaT_q8VwYNjPeLgTg',
    gids: {
      unreleased: '766670282',
      released: '340594683',
      recent: '881985249',
      art: '140625672',
      stems: '472927053',
      misc: '685628973',
      tracklists: '337423375',
    },
  },
  tydollagold: {
    sheetId: '11Kk3Mi8iiFmXEFV8vzcmTrnjcMkfgImABCavXhC4D48',
    // Stems/Art/Released tabs were recreated (old gids 400). The new Released tab's era
    // names match the live Unreleased tab, and Art keeps its links, so both are live;
    // the new Stems tab loses links, so it stays on the committed CSV.
    gids: {
      unreleased: '2000110692',
      recent: '1432839591',
      misc: '1323869477',
      tracklists: '813585500',
      released: '848768915',
      art: '2123382817',
    },
  },
  d4vdgold: {
    sheetId: '1N6_EyCC6AM_cpFkIJivCN0kWzEwJRev7vQCmFAChnjk',
    // Released/Art tabs were recreated (old gids 400) with a different column layout.
    // Art is live (canonicalizeLiveHeaders maps its Link/Description columns); Released
    // splits links across per-platform columns, so it stays on the committed CSV.
    gids: {
      unreleased: '1194098099',
      recent: '352145936',
      stems: '376357246',
      fakes: '1822712170',
      tracklists: '745709653',
      art: '375081282',
    },
  },
  daftpunkgold: {
    sheetId: '1ua9PA27-_LdSddNcU5i4PsvrzI7NMLalsOsXlDTsjuw',
    gids: {
      fakes: '259166354',
      unreleased: '0',
    },
  },
  gibbsgold: {
    sheetId: '1CCe1DI9VIp0J4MQyTsdMuOriZ9ucmCVMw6nS9j8e4N0',
    gids: {
      unreleased: '1913240258',
    },
  },
  westsidegold: {
    sheetId: '1_dFPF4tSdIuwRUj_UXUFz5qeNVJm-9lCl3zhIGXt0wI',
    gids: {
      unreleased: '1783689060',
    },
  },
  yegold: {
    sheetId: '1shKl9S-r5d1vgzYGSEyWflyyn0LS_AKJ7Ydjsczbb0Y',
    gids: {
      unreleased: '34972268',
      released: '762588265',
      recent: '77894385',
      stems: '495336364',
      tracklists: '1372270223',
      'album-copies': '1297512832',
      misc: '70063278',
      art: '1219860820',
      fakes: '61838480',
      groupbuys: '1022200924',
    },
  },
  // Hidden "Unvaulted Promotional" Ye tracker — a copy of yegold's template;
  // only its Unreleased + Recent tabs are used.
  promogold: {
    sheetId: '1zKk5p9lDA40p0EXrvtfNTyUzUTVUW1kCpqy7BF0WyWo',
    gids: {
      unreleased: '34972268',
      recent: '77894385',
    },
  },
  // yecomgold (yetracker.com) is another downloads-disabled fork of the same template.
  yecomgold: {
    sheetId: '1JcJOHsNdCo7rBS6dbOUbBGjeq_CS8x0FqdW9_cnTozs',
    gids: {
      unreleased: '199908479',
      released: '1295931150',
      recent: '689133373',
      tracklists: '1372270223',
      stems: '495336364',
      'album-copies': '1297512832',
      'music-videos': '837199839',
      misc: '70063278',
      art: '1659647236',
      fakes: '61838480',
      groupbuys: '1022200924',
    },
    apiTitles: {
      '199908479': 'Unreleased',
      '1295931150': 'Released',
      '689133373': 'Recent',
      '1372270223': 'Tracklists',
      '495336364': 'Stems',
      '1297512832': 'Album Copies',
      '837199839': 'Music Videos',
      '70063278': 'Misc',
      '1659647236': 'Art',
      '61838480': 'Fakes / Detags',
      '1022200924': 'Groupbuys',
      '1333371598': 'SSC',
    },
  },
  // travisgold (Yerlsd's Travis Scott Tracker) is a downloads-disabled sheet on
  // the same yetracker template. Its Fakes / Remixes tab (515737333) is still a
  // "coming soon" placeholder, so it's left out.
  travisgold: {
    sheetId: '18Ht_QECCPW3zPkuBmGeJDTRMjFEinRlWyAtbkBivjPo',
    gids: {
      unreleased: '199908479',
      released: '1295931150',
      recent: '1385926980',
      tracklists: '1372270223',
      stems: '495336364',
      'album-copies': '1297512832',
      art: '887765608',
      misc: '1436880299',
      'music-videos': '837199839',
    },
    apiTitles: {
      '199908479': 'Unreleased',
      '1295931150': 'Released',
      '1385926980': 'Recent',
      '1372270223': 'Tracklists',
      '495336364': 'Stems',
      '1297512832': 'Album Copies',
      '887765608': 'Art',
      '1436880299': 'Misc',
      '837199839': 'Music Videos',
    },
  },
};

// yegold's and yelolgold's source sheets both split their Sunday Service Choir
// content out into its own "SSC" tab (gid 1333371598, same on both — see
// SSC_TAG_GIDS below) instead of keeping it in the main Unreleased tab. It
// uses the same 9-column layout as the main Unreleased tab, so its data rows
// are appended under the Unreleased tab's own header rather than fetched as a
// separate tab.
const EXTRA_UNRELEASED_GIDS: Record<string, string[]> = {
  yegold: ['1333371598'],
  yecomgold: ['1333371598'],
};

// jojigold's live Unreleased tab hard-wraps long Era cells on song rows
// ("Head In\nThe Clouds"), and a.ts reads any multi-line Era cell as an era
// header — so each of those songs turned into its own empty era. Its real
// headers always carry digit file counts, so unwrap the digit-free ones.
const UNWRAP_SONG_ERA_ARTISTS = new Set(['jojigold']);

function unwrapSongEraCells(csv: string): string {
  const rows = splitCSVRows(csv);
  let changed = false;
  for (const row of rows) {
    const era = row[0] ?? '';
    if (era.includes('\n') && !/\d/.test(era)) {
      row[0] = era.replace(/\s+/g, ' ').trim();
      changed = true;
    }
  }
  return changed ? joinCSVRows(rows) : csv;
}

function renameLiveHeaders(csv: string, renames: Record<string, string>): string {
  const rows = splitCSVRows(csv);
  const h = rows.findIndex(r => (r[0] ?? '').trim().toLowerCase() === 'era');
  if (h === -1) return csv;
  rows[h] = rows[h].map(cell => {
    const full = cell.replace(/\s+/g, ' ').trim();
    const first = cell.split('\n')[0].trim();
    return renames[full] ?? renames[first] ?? cell;
  });
  return joinCSVRows(rows);
}

// Live Unreleased tabs aren't run through canonicalizeLiveHeaders (its aliases
// are tuned for the side tabs), but a.ts reads a few columns by exact name: join
// wrapped header words ("Leak\nDate") and name a Notes column whose header cell
// is a bare link (futuregold's is its Discord invite). Only fills a canonical
// name that's missing, so a tab that already has it is left alone.
//
// gorillazgold's sheet shifted its labels one column left: the Era column reads
// "TItle", the song-name column has no label, and the Notes column is labelled
// with its Discord server's name. a.ts renames column A to "Era" and then finds
// no Name column, so every row is dropped (0 songs). When column A carries the
// name/title label and column B is blank, label them Era / Name and call the
// next column Notes if no column already is.
const UNRELEASED_HEADER_NAMES = ['Leak Date', 'File Date', 'Track Length', 'Available Length'];
const KNOWN_UNRELEASED_HEADER = /^(era|name|title|notes|info|track length|length|file date|leak date|type|available length|availability|portion|quality|link\(s\)|links?|source)$/i;

function fixUnreleasedHeaders(csv: string): string {
  const rows = splitCSVRows(csv);
  const h = rows.findIndex(r => r.slice(0, 3).some(c => /^\s*(name|title)\b/i.test(c)));
  if (h === -1) return csv;
  const header = rows[h];
  let changed = false;
  const norm = (c: string) => c.replace(/\s+/g, ' ').trim();
  if (/^\s*(name|title)\s*$/i.test(header[0] ?? '') && !(header[1] ?? '').trim()) {
    header[0] = 'Era';
    header[1] = 'Name';
    const notesAt = 2;
    if (header.length > notesAt && !header.some(x => /^\s*(Notes|Info)\b/.test(x)) && !KNOWN_UNRELEASED_HEADER.test(norm(header[notesAt]))) {
      header[notesAt] = 'Notes';
    }
    changed = true;
  }
  const present = new Set(header.map(c => c.trim()));
  rows[h] = header.map(cell => {
    const c = norm(cell);
    let target = c;
    if (/^https?:\/\/\S+$/.test(c) && !header.some(x => /^\s*Notes\b/.test(x))) target = 'Notes';
    else {
      // Case-insensitive, so "FILE DATE" matches too.
      const canonical = UNRELEASED_HEADER_NAMES.find(n => n.toLowerCase() === c.toLowerCase());
      if (!canonical) return cell;
      target = canonical;
    }
    if (target === cell || present.has(target)) return cell;
    present.add(target);
    changed = true;
    return target;
  });
  return changed ? joinCSVRows(rows) : csv;
}

const isCountHeaderRow = (era: string): boolean =>
  era.includes('\n') && /\b(Full|Tagged|Partial|OG|Snippet|Unavailable)\b/i.test(era);

// The SSC ("Sunday Service Choir") tab shared by yegold/yelolgold marks each
// row's studio origin (Yandhi, JESUS IS KING, DONDA [V1], "Unknown" if
// unidentified, ...) in the Era column instead of filing it under its own
// name — except the choir's own standalone album, "Jesus Is Born", which
// keeps its own section. Every other row collapses into one "Sunday Service
// Choir" era (matching yzygold/Suzy), with the row's original Era value
// folded into the song's name as a tag instead, so you can still tell a
// Sunday Service rendition of e.g. a JESUS IS KING song apart from another
// one recorded during Yandhi — without it being scattered across those
// albums' own separate pages. Display names are normalized the same way
// a.ts's ERA_NAME_MAP would (e.g. "JESUS IS LORD" -> "God's Country").
const SSC_TAG_GIDS = new Set(['1333371598']);

const SSC_ERA_DISPLAY_NAMES: Record<string, string> = {
  'JESUS IS LORD': "God's Country",
  'DONDA 2': 'DONDA 2 [V1]',
};

function tagSundayServiceRow(row: string[]): string[] {
  const era = (row[0] || '').trim();
  const name = (row[1] || '').trim();
  // Skip header/disclaimer rows (e.g. "This tab only tracks Sunday Service
  // Choir..."), which have no Name — only their long sentence sits in the Era
  // cell, which would otherwise get renamed into a fake tagged "song".
  if (!era || !name || era === 'Jesus Is Born' || isCountHeaderRow(row[0] || '')) return row;
  const tagged = [...row];
  if (era !== 'Unknown') {
    const displayEra = SSC_ERA_DISPLAY_NAMES[era] ?? era;
    tagged[1] = `${tagged[1] || ''} (${displayEra})`;
  }
  tagged[0] = 'Sunday Service Choir';
  return tagged;
}

const normalizeHeader = (h: string): string => (h || '').replace(/\n/g, ' ').trim().toLowerCase();

// The SSC tab has an extra "Type" column (10 columns vs. the Unreleased tab's
// 9) positioned before "Available Length", so appending its rows as-is shifts
// Available Length/Quality/Link(s) left by one and silently drops the real
// link — this remaps each extra row to the base header's column order by
// header name instead of assuming identical positions.
function remapRowToBaseHeader(baseHeaders: string[], extraHeaders: string[], row: string[]): string[] {
  const normExtra = extraHeaders.map(normalizeHeader);
  return baseHeaders.map(bh => {
    const normBase = normalizeHeader(bh);
    let idx = normExtra.indexOf(normBase);
    if (idx === -1) {
      // "Track Length" (base) vs "Length" (extra) and similar: match on the
      // base header's last significant word.
      const lastWord = normBase.split(' ').pop() || normBase;
      idx = normExtra.indexOf(lastWord);
    }
    if (idx === -1) {
      idx = normExtra.findIndex(eh => eh.includes(normBase) || normBase.includes(eh));
    }
    return idx !== -1 && idx < row.length ? row[idx] : '';
  });
}

// Fetch one tab of a SHEET_SOURCES sheet as raw CSV text — via the Sheets API for
// apiTitles sheets, else the plain CSV export. Throws a short reason on failure
// (reported by the admin health dashboard).
async function fetchSheetTabCsv(src: SheetSource, gid: string, apiKey: string | undefined): Promise<string> {
  const title = src.apiTitles?.[gid];
  if (title) {
    if (!apiKey) throw new Error('GOOGLE_SHEETS_API_KEY not set');
    const rows = await fetchApiRows(src.sheetId, title, apiKey);
    if (!rows) throw new Error('Sheets API request failed');
    return joinCSVRows(rows);
  }
  const res = await fetch(
    `https://docs.google.com/spreadsheets/d/${src.sheetId}/export?format=csv&gid=${gid}`,
    { headers: { 'User-Agent': 'Mozilla/5.0' } },
  );
  if (!res.ok) throw new Error(`Sheet export HTTP ${res.status}`);
  const text = await res.text();
  if (!isCsvText(text)) throw new Error('Sheet export returned HTML (sheet private or gid gone?)');
  return text;
}

async function mergeExtraUnreleasedTabs(artist: string, baseCsv: string, apiKey: string | undefined): Promise<string> {
  const extraGids = EXTRA_UNRELEASED_GIDS[artist];
  const src = SHEET_SOURCES[artist];
  if (!extraGids || !src) return baseCsv;

  const rows = splitCSVRows(baseCsv);
  const baseHeaders = rows[0] ?? [];
  for (const gid of extraGids) {
    try {
      const text = await fetchSheetTabCsv(src, gid, apiKey);
      const extraAll = splitCSVRows(text);
      const extraHeaders = extraAll[0] ?? [];
      const sameLayout = extraHeaders.length === baseHeaders.length
        && extraHeaders.every((h, i) => normalizeHeader(h) === normalizeHeader(baseHeaders[i]));
      let extraRows = extraAll
        .slice(1) // drop this tab's own header row — reuse the Unreleased tab's header
        .filter(row => row.some(cell => cell.trim() !== ''));
      if (!sameLayout) extraRows = extraRows.map(row => remapRowToBaseHeader(baseHeaders, extraHeaders, row));
      if (SSC_TAG_GIDS.has(gid)) extraRows = extraRows.map(tagSundayServiceRow);
      rows.push(...extraRows);
    } catch {
      // skip this extra tab on failure; the base tab's rows are still returned
    }
  }
  return joinCSVRows(rows);
}

// The SPA catch-all (_redirects /* /index.html 200) means missing static files
// return index.html with status 200 — detect real CSV text by its leading char.
const isCsvText = (t: string): boolean => !t.trimStart().startsWith('<');

// Live sheet tabs often name columns differently from the committed CSV snapshots the
// views were written against ("Links" / "Link" for "Link(s)", "Leak\nDate", "Usage",
// "Title", ...). Rename those header cells to the canonical names on the live path so
// the tab renders the same as its snapshot. A header is only renamed when the canonical
// name isn't already a column, and Name/Notes headers are left alone (the client maps
// their "Name\n(hint)" / "Notes\n(hint)" variants itself).
const HEADER_ALIASES_ALL: Record<string, string> = {
  Link: 'Link(s)',
  Links: 'Link(s)',
  Title: 'Name',
  Info: 'Notes',
  'Info / Notes': 'Notes',
  Description: 'Notes',
  Usage: 'Use',
  Used: 'Use',
  Images: 'Image',
};
const HEADER_ALIASES_TAB: Record<string, Record<string, string>> = {
  art: { Type: 'Art Type', 'Designer / Photographer': 'Designer' },
  misc: { Date: 'Date Made', 'Recording Date': 'File Date', 'Currently Available': 'Available Length', 'Entry Length': 'Length' },
  fakes: { 'Currently Available': 'Available Length', 'when it leeked': 'Leak Date' },
  released: { Date: 'Release Date' },
  // uzigold's Recent tab: "Date of Recording", "Surface/ Release Date",
  // "Availability/ Release Method" (the "/ ..." part is handled below).
  recent: {
    'Date of Recording': 'File Date', Surface: 'Leak Date', 'Surface Date': 'Leak Date',
    Availability: 'Available Length', 'Currently Available': 'Available Length',
  },
};
// Columns the views read by exact name. A compound live header whose first part
// is one of these (or an alias of one) is renamed to it: "Links/ Streaming Links
// (pillows.su)" → "Link(s)", "Quality/ Currently on DSPs?" → "Quality".
const CANONICAL_COLUMNS = new Set([
  'Era', 'Track Length', 'File Date', 'Leak Date', 'Available Length', 'Quality', 'Link(s)', 'Type', 'Length',
]);
// recent: some sheets suffix the link header with a hint ("Link(s)\n(for 1+ links, ...)").
const CANONICALIZED_TABS = new Set(Object.keys(HEADER_ALIASES_TAB).concat('stems', 'recent'));

// Tabs read as one object per row, keyed by the header row's names.
const ROW_TABS = new Set(['released', 'recent', 'stems', 'misc', 'fakes']);

function headerIndex(rows: string[][]): number {
  const h = rows.findIndex(r => ['era', 'year', 'row', 'album', 'title'].includes((r[0] ?? '').trim().toLowerCase()));
  return h === -1 ? 0 : h;
}

// A header row names its song column (Name / Title / Track) somewhere near the top.
function hasHeaderRow(csv: string): boolean {
  return splitCSVRows(csv).slice(0, 6).some(r => r.some(c => /^\s*(name|title|track)\b/i.test(c)));
}

// The views read a tab's links from "Link(s)". Some sheets split them over other
// columns instead — uzigold Released "Streaming Links" + "Download Links", macgold
// Stems "Download Hyperlinks" + "Streaming Hyperlinks", aapgold Released
// "Download / Link(s)", juicegold Fakes "Main Link" + "Alternate Links". Build
// "Link(s)" from them: download links first (they play), alternates last. Fakes
// and Recent read the cell as one URL, so they get the first column's only.
const MULTI_LINK_TABS = new Set(['released', 'stems', 'misc']);
function ensureLinkColumn(tab: string, csv: string): string {
  if (!ROW_TABS.has(tab)) return csv;
  const rows = splitCSVRows(csv);
  const h = headerIndex(rows);
  const header = rows[h];
  if (!header || header.some(c => c.trim() === 'Link(s)')) return csv;
  if (tab === 'released' && header.some(c => /^(Links|Link)$/.test(c.trim()))) return csv;
  const rank = (c: string) => (/alternate/i.test(c) ? 3 : /download|main/i.test(c) ? 0 : /stream/i.test(c) ? 1 : 2);
  const cols = header
    .map((c, i) => ({ c: c.replace(/\s+/g, ' ').trim(), i }))
    .filter(({ c }) => /\blinks?\b|\blink\(s\)|hyperlinks?/i.test(c))
    .sort((a, b) => rank(a.c) - rank(b.c));
  if (!cols.length) return csv;
  const use = MULTI_LINK_TABS.has(tab) ? cols : cols.slice(0, 1);
  rows[h] = [...header, 'Link(s)'];
  for (let r = h + 1; r < rows.length; r++) {
    const urls: string[] = [];
    for (const { i } of use) {
      for (const line of (rows[r][i] ?? '').split('\n')) {
        const u = line.trim();
        if (/^https?:\/\//i.test(u) && !urls.includes(u)) urls.push(u);
      }
    }
    rows[r] = [...rows[r], urls.join('\n')];
  }
  return joinCSVRows(rows);
}

function canonicalizeLiveHeaders(tab: string, csv: string): string {
  if (!CANONICALIZED_TABS.has(tab)) return csv;
  const rows = splitCSVRows(csv);
  // Same header detection as parseCSV: skip leading banner/formula rows.
  let h = rows.findIndex(r => ['era', 'year', 'row', 'album', 'title'].includes((r[0] ?? '').trim().toLowerCase()));
  if (h === -1) h = 0;
  const header = rows[h];
  if (!header) return csv;
  // Some sheets leave the era column's header blank (yzygold Art: " ") — the
  // views group rows by row.Era, so name it.
  let changed = false;
  // A stray character typed over the era header ("]" in tydollagold Misc, "R" in
  // trippiegold Recent) loses the Era column; the views group rows by row.Era.
  if (header[0]?.trim() && !/[a-z]{2}/i.test(header[0]) && /^\s*name\b/i.test(header[1] ?? '') && !header.some(c => c.trim() === 'Era')) {
    header[0] = '';
  }
  if (!header[0]?.trim() && header.some(c => /^\s*name\b/i.test(c)) && !header.some(c => c.trim() === 'Era')) {
    header[0] = 'Era';
    changed = true;
  }
  // Collapse "Leak\nDate" → "Leak Date" and drop a trailing hint like "Link(s)\n(Soon)".
  const clean = (c: string) => c.replace(/\s+/g, ' ').trim().replace(/\s+\([^)]*\)$/, '');
  const present = new Set(header.map(clean));
  const tabAliases = HEADER_ALIASES_TAB[tab] ?? {};
  rows[h] = header.map(cell => {
    const c = clean(cell);
    // ArtGallery reads row.Name / row.Notes exactly (no hint-suffix matching like
    // the music views), so strip a "Notes\nLinks are being re-uped" hint there.
    const hinted = cell.trim().match(/^(Name|Notes)\s*\n/);
    if (tab === 'art' && hinted && !present.has(hinted[1])) {
      present.add(hinted[1]);
      changed = true;
      return hinted[1];
    }
    if (/^(Name|Notes)\b/.test(cell.trim())) return cell;
    const aliasOf = (x: string): string | undefined =>
      tabAliases[x] ?? HEADER_ALIASES_ALL[x] ?? (CANONICAL_COLUMNS.has(x) ? x : undefined);
    // "Links/ Streaming Links", "Quality / Currently on DSPs?": go by the part before the slash.
    const compound = c.includes('/') ? aliasOf(c.split('/')[0].trim()) : undefined;
    const target = /^https?:\/\/\S+$/.test(c) ? 'Notes' : tabAliases[c] ?? HEADER_ALIASES_ALL[c] ?? compound ?? c;
    if (target === cell) return cell;
    if (target !== c && present.has(target)) return cell;
    if (target === 'Name' && header.some(x => x.trim().startsWith('Name'))) return cell;
    if (target === 'Notes' && header.some(x => x.trim().startsWith('Notes'))) return cell;
    present.add(target);
    changed = true;
    return target;
  });
  return changed ? joinCSVRows(rows) : csv;
}

// The live sheet + gid backing a tracker tab, across all three live-source
// registries (plain export, Sheets-API column specs, bigupdate importer). Used by
// era-meta to read the Unreleased tab's in-cell era covers.
export function getLiveTabRef(artist: string, tab: string): { sheetId: string; gid: string } | null {
  const src = SHEET_SOURCES[artist];
  if (src?.gids[tab]) return { sheetId: src.sheetId, gid: src.gids[tab] };
  return getImportedTabRef(artist, tab) ?? getSheetApiTabRef(artist, tab);
}

export type TrackerCsvSource = 'community' | 'sheets-api' | 'live' | 'committed';

export interface TrackerCsvResult {
  text: string | null;
  source: TrackerCsvSource | null;
  // True when a live source (Sheets API or CSV export) is configured for this tab.
  liveConfigured: boolean;
  // Why the configured live source didn't serve (only set when it was tried and failed).
  liveError?: string;
}

// Resolve a tracker tab's CSV text: DB-backed community tracker first, then the
// live Google Sheet export (when a gid is configured for the tab), then the committed
// static file. Returns null when no source yields CSV. `env`/`request` are optional so
// official trackers work unchanged; `request` lets the creator/admin preview an
// unapproved tracker.
//
// The live sheet is tried BEFORE the committed CSV so editors' edits (new songs,
// renames, moved tabs) show up without re-running a build/commit — the committed CSV
// is a snapshot fallback used only when the sheet fetch fails or isn't configured.
// Responses are edge-cached 5 min (see csvResponse), so this doesn't hammer Google.
export async function fetchTrackerCsv(
  origin: string,
  artist: string,
  tab: string,
  env?: Env,
  request?: Request,
): Promise<string | null> {
  return (await resolveTrackerCsv(origin, artist, tab, env, request)).text;
}

// Same resolution as fetchTrackerCsv, but also reports WHICH source served the
// tab and why a configured live source fell through — used by the admin health
// dashboard (functions/api/admin/health.ts) to spot sheets silently falling back
// to their committed snapshot.
export async function resolveTrackerCsv(
  origin: string,
  artist: string,
  tab: string,
  env?: Env,
  request?: Request,
): Promise<TrackerCsvResult> {
  const community = await getCommunityTrackerCsv(env, artist, tab, request);
  if (community !== null) return { text: community, source: 'community', liveConfigured: false };

  const errors: string[] = [];
  const siteConfigured = hasSiteSource(artist, tab);
  const apiConfigured = hasSheetApiSource(artist, tab);
  const importedConfigured = hasImportedSource(artist, tab);

  // Trackers whose sheet is gone but whose tracker site still publishes the
  // tabs as HTML tables (frankgold → franktracker.net; see _franktracker.ts).
  if (siteConfigured) {
    try {
      const csv = canonicalizeLiveHeaders(tab, await fetchSiteCsv(artist, tab));
      return { text: csv, source: 'live', liveConfigured: true };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // Trackers added by scripts/build-bigupdate-csvs.py: fetch the raw tab and run
  // the importer's normalization live (see _importedSheets.ts).
  if (importedConfigured) {
    try {
      const csv = await fetchImportedCsv(artist, tab, env?.GOOGLE_SHEETS_API_KEY);
      return { text: csv, source: 'live', liveConfigured: true };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // Live via the Sheets API for download-disabled sheets whose plain CSV export
  // is blocked and strips hrefs (e.g. cactigold). Reconstructs the canonical CSV
  // with real hyperlink URLs; falls through to the committed snapshot on failure.
  if (apiConfigured) {
    const apiCsv = await fetchSheetApiCsv(artist, tab, env?.GOOGLE_SHEETS_API_KEY);
    if (apiCsv !== null) return { text: apiCsv, source: 'sheets-api', liveConfigured: true };
    errors.push(env?.GOOGLE_SHEETS_API_KEY ? 'Sheets API request failed' : 'GOOGLE_SHEETS_API_KEY not set');
  }

  // Live Google Sheet first, when this tab has a configured gid.
  const src = SHEET_SOURCES[artist];
  const remote = !!src?.gids[tab];
  if (remote) {
    try {
      const apiKey = env?.GOOGLE_SHEETS_API_KEY;
      // Art-tab images are pasted in as in-cell images the export drops; read
      // them from the sheet's htmlview in parallel and fill them back in.
      const [rawText, images] = await Promise.all([
        fetchSheetTabCsv(src, src.gids[tab], apiKey),
        tab === 'art' ? fetchSheetRowImages(src.sheetId, src.gids[tab]).catch(() => null) : null,
      ]);
      let text = images ? joinCSVRows(fillRowsWithImages(splitCSVRows(rawText), images)) : rawText;
      const renames = src.headers?.[tab];
      if (renames) text = renameLiveHeaders(text, renames);
      let csv = tab === 'unreleased'
        ? await mergeExtraUnreleasedTabs(artist, text, apiKey)
        : ensureLinkColumn(tab, canonicalizeLiveHeaders(tab, text));
      if (ROW_TABS.has(tab) && !hasHeaderRow(csv)) {
        // The editors deleted or overwrote the header row (d4vdgold/jayzgold Fakes):
        // every row would be read as if the first song were the column names.
        throw new Error('live tab has no header row');
      }
      if (tab === 'unreleased') csv = fixUnreleasedHeaders(csv);
      if (tab === 'unreleased' && UNWRAP_SONG_ERA_ARTISTS.has(artist)) csv = unwrapSongEraCells(csv);
      return { text: csv, source: src.apiTitles?.[src.gids[tab]] ? 'sheets-api' : 'live', liveConfigured: true };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const liveConfigured = siteConfigured || apiConfigured || importedConfigured || !!remote;
  const liveError = errors.length ? errors.join('; ') : undefined;

  // Committed static CSV snapshot (fallback, or the sole source for unconfigured tabs).
  try {
    const res = await fetch(`${origin}/${artist}/data/${tab}.csv`);
    if (res.ok) {
      const text = await res.text();
      if (isCsvText(text)) return { text, source: 'committed', liveConfigured, liveError };
    }
  } catch {
    // no committed CSV either
  }

  return { text: null, source: null, liveConfigured, liveError };
}
