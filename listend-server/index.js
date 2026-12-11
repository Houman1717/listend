// v2 - cache bust restart
// listend backend server
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { query, param, body, validationResult } = require('express-validator');
const cron = require('node-cron');
const supabase = require('./db');
const { sendPush } = require('./sendPush');
const { runReengagement } = require('./reengagement');
const { runReleaseFriday } = require('./releaseFriday');
const { runRefresh, refreshHomeArtists } = require('./refresh');
const { getCached, setCache, deleteCache, deleteCachePrefix, pruneExpiredCache, TTL_24H, TTL_7D } = require('./cache');
const path = require('path');
const generateAppleToken = require('./utils/appleToken');
const {
  MANUAL_ALBUMS, MANUAL_ARTISTS, manualAlbumById, manualTrackById,
  manualArtistById, manualAlbumsByArtist, manualAlbumAsArtistItem,
} = require('./manualAlbums');
const { handleOrName } = require('./userHandle');
const { GENRE_ALBUMS } = require('./genreData');
const { DECADE_ALBUMS } = require('./decadeData');
const { NEW_RELEASE_ALBUMS } = require('./newReleaseData');
const { FEATURED_PLAYLIST_META, PLAYLIST_ALBUMS, RESERVE_ALBUMS } = require('./featuredPlaylistsData');

async function amFetch(path) {
  const resp = await fetch(`https://api.music.apple.com/v1${path}`, {
    headers: { Authorization: `Bearer ${generateAppleToken()}` },
  });
  if (!resp.ok) throw new Error(`Apple Music ${path} → ${resp.status}`);
  return resp.json();
}

const amArtwork = raw => (raw?.url ?? '').replace('{w}x{h}', '500x500');

// ── Song artist backfill ──────────────────────────────────────────────────────
// top5_changes only stores a song's id, name and image — never its artist — so
// anything built from it comes back with a blank artist. Resolve the names from
// the catalog in one batched call per storefront rather than one per song.
// A failed chunk leaves those artists blank instead of failing the whole
// section, since a nameless song still renders fine.

async function attachSongArtists(tracks) {
  const missing = tracks.filter(t => t.id && !t.artist);
  if (missing.length === 0) return tracks;

  // A song off an album Listend carries itself has no Apple id to look up, and
  // mixing one into a batch would cost the whole chunk its names.
  const names = new Map();
  const byStorefront = new Map();
  for (const t of missing) {
    const manual = manualTrackById(t.id);
    if (manual) { names.set(t.id, manual.album.artist); continue; }
    const sf = storefrontFor(t.id);
    if (!byStorefront.has(sf)) byStorefront.set(sf, []);
    byStorefront.get(sf).push(t.id);
  }
  await Promise.all(Array.from(byStorefront.entries()).map(async ([sf, ids]) => {
    // Apple caps the ids param, so chunk well under it.
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      try {
        const data = await amFetch(`/catalog/${sf}/songs?ids=${chunk.join(',')}`);
        for (const song of (data?.data ?? [])) {
          const name = song?.attributes?.artistName;
          if (song?.id && name) names.set(song.id, name);
        }
      } catch (err) {
        console.error('[attachSongArtists]', sf, err.message ?? err);
      }
    }
  }));

  for (const t of tracks) {
    const name = names.get(t.id);
    if (name) t.artist = name;
  }
  return tracks;
}

// ── Storefront overrides ──────────────────────────────────────────────────────
// A handful of catalog IDs (albums + their tracks) aren't licensed for the
// `us` Apple Music storefront but are fully available elsewhere — resolve just
// these specific IDs against that storefront instead of the default `us`
// everywhere a catalog lookup takes an id. Everything else keeps using `us`.
const NON_US_STOREFRONT_IDS = new Map();
const pinStorefront = (storefront, ids) => {
  for (const id of ids) NON_US_STOREFRONT_IDS.set(id, storefront);
};

// my bloody valentine — loveless (1991)
pinStorefront('gb', [
  '1556921230',
  '1556921231', '1556921232', '1556921233', '1556921234', '1556921235', '1556921236',
  '1556921237', '1556921238', '1556921239', '1556921240', '1556921241',
]);
// my bloody valentine — isn't anything (1988)
pinStorefront('gb', [
  '1556913225',
  '1556913228', '1556913229', '1556913230', '1556913231', '1556913232', '1556913233',
  '1556913234', '1556913235', '1556913236', '1556913237', '1556913238', '1556913239',
]);
// Jorge Ben Jor — Força Bruta (1970)
pinStorefront('gb', [
  '1402139880',
  '1402140083', '1402140091', '1402140100', '1402140145', '1402140146', '1402140147',
  '1402140450', '1402140456', '1402140458', '1402140459',
]);
// Fabri Fibra — Turbe giovanili (2002). The original; only the 20th-anniversary
// re-recording is licensed for `us`, and the discography's base-title dedup
// prefers this untitled-suffix original over it.
pinStorefront('it', [
  '1440767333',
  '1440767336', '1440767338', '1440767339', '1440767340', '1440767342', '1440767344',
  '1440767345', '1440767347', '1440767591', '1440767598', '1440767599', '1440767603',
  '1440767604', '1440767605', '1440767606', '1440767608', '1440767610', '1440767614',
]);
// Fabri Fibra — Applausi Per Fibra - EP (2006)
pinStorefront('it', [
  '1445125411',
  '1445125416', '1445125418', '1445125419', '1445125573',
]);
// Fabri Fibra — Chi Vuole Essere Fabri Fibra ? (2009)
pinStorefront('it', [
  '1442532919',
  '1442533301', '1442533306', '1442533311', '1442533321', '1442533578', '1442533589',
  '1442533592', '1442533597', '1442533781', '1442533787',
]);

// Verdena — Wow (2011)
pinStorefront('it', [
  '1442395552',
  '1442395555', '1442395563', '1442395565', '1442395568', '1442395569', '1442395632',
  '1442395633', '1442395635', '1442395640', '1442395641', '1442395642', '1442395644',
  '1442395647', '1442395651', '1442395652', '1442395660', '1442395842', '1442395847',
  '1442395851', '1442395852', '1442395858', '1442395862', '1442395869', '1442396055',
  '1442396060', '1442396068', '1442396073',
]);
// Verdena — Il suicidio dei samurai (2004)
pinStorefront('it', [
  '1443998256',
  '1443998258', '1443998444', '1443998445', '1443998447', '1443998449', '1443998452',
  '1443998453', '1443998455', '1443998463', '1443998465', '1443998470',
]);
// Verdena — Valvonauta - EP (1999)
pinStorefront('it', [
  '1445115972',
  '1445115988', '1445115992', '1445115998', '1445116171',
]);
// Verdena — Viba - EP (2000)
pinStorefront('it', [
  '1443377495',
  '1443378021', '1443378191', '1443378196', '1443378202',
]);
// Verdena — Spaceman - EP (2001)
pinStorefront('it', [
  '1442490156',
  '1442490271', '1442490279', '1442490552', '1442490556',
]);
// Verdena — Miami safari - EP (2002)
pinStorefront('it', [
  '1445119582',
  '1445119585', '1445119589', '1445119594', '1445119633', '1445119635',
]);
// Verdena — Luna - EP (2004)
pinStorefront('it', [
  '1445134816',
  '1445134827', '1445134832', '1445135008', '1445135012', '1445135013',
]);
// Verdena — Canos - EP (2007)
pinStorefront('it', [
  '1443332712',
  '1443332717', '1443332721', '1443332724', '1443332726', '1443332730', '1443332733',
]);
// Verdena — Split - EP (2016)
pinStorefront('it', [
  '1444586649',
  '1444586727', '1444586738', '1444586740', '1444586925',
]);

// 高中正義 (Masayoshi Takanaka) — SUPER STUDIO LIVE! (1980)
pinStorefront('jp', [
  '910928809',
  '910928820', '910928821', '910928822', '910928823', '910928824', '910928825',
  '910928826', '910928827', '910928828', '910928830',
]);
// 高中正義 — 虹伝説 -The Rainbow Goblins- (1981; Apple's jp entry carries a 1986
// reissue date, but MusicBrainz dates the record 1981-03-10)
pinStorefront('jp', [
  '1444174484',
  '1444174488', '1444174494', '1444174496', '1444174498', '1444174499', '1444174501',
  '1444174505', '1444174506', '1444174509', '1444174632', '1444174633', '1444174637',
  '1444174639', '1444174640',
]);
// 高中正義 — 夏道 (2009)
pinStorefront('jp', [
  '1793109857',
  '1793109980', '1793110129', '1793110147', '1793110151', '1793110154', '1793110373',
  '1793110386', '1793110390', '1793110397', '1793110525',
]);

// Prozac+ — Acido Acida (1998)
pinStorefront('it', [
  '723408924',
  '723409035', '723409042', '723409085', '723409087', '723409089', '723409095',
  '723409097', '723409100', '723409104', '723409108', '723409114', '723409121',
  '723409123', '723409125',
]);
// Prozac+ — Testa Plastica (1998)
pinStorefront('it', [
  '724235741',
  '724235764', '724235766', '724235768', '724235771', '724235773', '724235850',
  '724235858', '724235859', '724235862', '724235863', '724235864', '724235866',
  '724235867',
]);
// Prozac+ — 3 Prozac+ (2000)
pinStorefront('it', [
  '724904764',
  '724905114', '724905215', '724905231', '724905240', '724905261', '724905325',
  '724905433', '724905441', '724905622', '724905629', '724905646', '724905825',
  '724905848',
]);
// Prozac+ — Miodio (2002)
pinStorefront('it', [
  '713867071',
  '713867072', '713867073', '713867075', '713867076', '713867077', '713867078',
  '713867079', '713867080', '713867081', '713867082', '713867083', '713867084',
  '713867087', '713867091',
]);
// Prozac+ — Prozac+: The Best (2007)
pinStorefront('it', [
  '713485902',
  '713485985', '713485986', '713485987', '713485988', '713485995', '713485996',
  '713485997', '713485998', '713486005', '713486016', '713486083', '713486084',
  '713486085', '713486086', '713486087', '713486089', '713486091', '713486092',
  '713486093', '713486094', '713486095', '713486096',
]);
// Prozac+ — The EMI Album Collection (2011)
pinStorefront('it', [
  '713948896',
  '713948913', '713948916', '713948920', '713949024', '713949027', '713949030',
  '713949032', '713949035', '713949037', '713949040', '713949081', '713949089',
  '713949091', '713949093', '713949095', '713949097', '713949098', '713949100',
  '713949102', '713949103', '713949113', '713949115', '713949117', '713949119',
  '713949121', '713949122', '713949131', '713949158', '713949167', '713949172',
  '713949175', '713949178', '713949218', '713949220', '713949228', '713949229',
  '713949233', '713949279', '713949359', '713949361', '713949362', '713949364',
  '713949367', '713949373', '713949378', '713949386', '713949390', '713949393',
  '713949395', '713949426', '713949433', '713949446', '713949448', '713949451',
  '713949452', '713949460', '713949464', '713949475', '713949482', '713949508',
  '713949516', '713949521', '713949525', '713949530', '713949536', '713949548',
  '713949554',
]);
// Prozac+ — Essential (2012)
pinStorefront('it', [
  '713582680',
  '713582716', '713582721', '713582728', '713582731', '713582739', '713582747',
  '713582754', '713582761', '713582792', '713582801', '713582834', '713582846',
]);

// CCCP Fedeli Alla Linea — Affinità - Divergenze fra il compagno togliatti e noi del conseguimento della maggiore età (Remastered) (1986)
pinStorefront('it', [
  '713209816',
  '713209907', '713209909', '713209911', '713209913', '713209916', '713209917',
  '713209919', '713209925', '713209927', '713209930',
]);
// CCCP Fedeli Alla Linea — Socialismo e Barbarie (Remastered) (1987)
pinStorefront('it', [
  '712924519',
  '712924524', '712924526', '712924528', '712924530', '712924532', '712924535',
  '712924538', '712924539', '712924577', '712924578', '712924579', '712924580',
  '712924582',
]);
// CCCP Fedeli Alla Linea — Canzoni, Preghiere e Danze del II Millennio - Sezione Europa (Remastered) (1989)
pinStorefront('it', [
  '713235757',
  '713235787', '713235789', '713235790', '713235793', '713235794', '713235817',
  '713235969', '713236160', '713236349', '713236547', '713236675', '713236676',
  '713236677',
]);
// CCCP Fedeli Alla Linea — Ecco I Miei Gioielli (Remastered) (1992)
pinStorefront('it', [
  '713251486',
  '713251539', '713251541', '713251543', '713251545', '713251547', '713251549',
  '713251551', '713251553', '713251584', '713251585', '713251586', '713251587',
  '713251588', '713251589',
]);
// CCCP Fedeli Alla Linea — Live In Punkow (1996)
pinStorefront('it', [
  '713049015',
  '713049241', '713049243', '713049246', '713049249', '713049252', '713049255',
  '713049278', '713049281', '713049284', '713049287', '713049291', '713049294',
  '713049297', '713049301', '713049382', '713049384', '713049386', '713049388',
]);
// CCCP Fedeli Alla Linea — Ortodossia ii / Compagni, cittadini, fratelli, partigiani (Remastered) (2004)
pinStorefront('it', [
  '711918155',
  '711918231', '711918243', '711918304', '711918308', '711918310', '711918364',
  '711918366', '711918369',
]);
// CCCP Fedeli Alla Linea — Enjoy CCCP (Remastered) (2008)
pinStorefront('it', [
  '713260107',
  '713260191', '713260192', '713260194', '713260196', '713260198', '713260200',
  '713260202', '713260204', '713260206', '713260210', '713260214', '713260219',
  '713260224', '713260228', '713260233', '713260237', '713260241', '713260332',
  '713260385', '713260388', '713260390', '713260392', '713260400', '713260403',
]);
// CCCP Fedeli Alla Linea — Essential (Remastered) (2012)
pinStorefront('it', [
  '713278044',
  '713278098', '713278100', '713278102', '713278103', '713278105', '713278107',
  '713278109', '713278110', '713278112', '713278114', '713278118', '713278122',
]);

// Cro — trip (2021). The standard edition; `de` also has a 35-track deluxe,
// left unpinned so the discography shows one entry for the record.
pinStorefront('de', [
  '1579322186',
  '1579322434', '1579322565', '1579322568', '1579322573', '1579322576', '1579322579',
  '1579322580', '1579322583', '1579322918', '1579322923', '1579322927', '1579322942',
  '1579323249', '1579323257', '1579323521', '1579323524', '1579323530', '1579323535',
  '1579323641', '1579323642', '1579323644', '1579323649', '1579323848', '1579323852',
  '1579323857', '1579323858', '1579323865', '1579323873', '1579324178', '1579324186',
  '1579324193', '1579324195',
]);
// Cro — Horst & Monika (Special Version) [feat. Cro] - EP (2012)
pinStorefront('de', [
  '1445887603',
  '1445887610', '1445887615', '1445887617', '1445887621', '1445887624', '1445887626',
]);

// Tokio Hotel — Durch den Monsun - EP (2005)
pinStorefront('de', [
  '1444397848',
  '1444397860', '1444398111', '1444398120', '1444398123', '1444398127',
]);
// Tokio Hotel — Übers Ende der Welt - EP (2007)
pinStorefront('de', [
  '1444424549',
  '1444424891', '1444424903', '1444424907',
]);
// Tokio Hotel — Spring nicht - EP (2007)
pinStorefront('de', [
  '1444330561',
  '1444330565', '1444330566', '1444330568',
]);
// Tokio Hotel — Zimmer 483 (2007)
pinStorefront('de', [
  '1443261021',
  '1443261033', '1443261038', '1443261162', '1443261166', '1443261168', '1443261170',
  '1443261173', '1443261175', '1443261178', '1443261181', '1443261184', '1443261186',
]);
// Tokio Hotel — Room 483 (2007)
pinStorefront('de', [
  '1443332298',
  '1443332472', '1443332488', '1443332497', '1443332630', '1443332638', '1443332643',
  '1443332647', '1443332837', '1443332846', '1443332856', '1443333106', '1443333117',
]);
// Tokio Hotel — Automatic - EP (2009)
pinStorefront('de', [
  '1445128553',
  '1445128559', '1445128566', '1445128567', '1445128569',
]);
// Tokio Hotel — Feel It All - EP (2015)
pinStorefront('de', [
  '1445299099',
  '1445299182', '1445299193', '1445299195', '1445299197', '1445299200',
]);
// Coolio — The Return of the Gangsta (2007)
pinStorefront('it', [
  '213411635',
  '213411637', '213411660', '213411721', '213411827', '213411905', '213411939',
  '213411942', '213412022', '213412094', '213412136', '213412323', '213412339',
  '213412443', '213412549', '213412557', '213412756', '213413046', '213413150',
]);
// Coolio — From the Bottom 2 the Top (2009)
pinStorefront('de', [
  '322794169',
  '322794178', '322794261', '322794266', '322794272', '322794275', '322794276',
  '322794279', '322794280', '322794281', '322794284',
]);
// Primal Scream — Demodelica (1991)
pinStorefront('it', [
  '1590338719',
  '1590338723', '1590338725', '1590338726', '1590338730', '1590338731', '1590338733',
  '1590339006', '1590339007', '1590339008', '1590339011', '1590339013', '1590339015',
  '1590339016', '1590339017', '1590339018', '1590339020',
]);
// Primal Scream — Dixie Narco - EP (1992)
pinStorefront('it', [
  '1568698448',
  '1568698450', '1568698455', '1568698456', '1568698457',
]);
// Primal Scream — Echo Dek (1997)
pinStorefront('it', [
  '207360599',
  '207360600', '207360692', '207360786', '207360938', '207361247', '207361494',
  '207361512', '207361554', '207361587',
]);
// Primal Scream — Live In Japan (2003)
pinStorefront('it', [
  '483578085',
  '483578114', '483578116', '483578124', '483578128', '483578182', '483578258',
  '483578291', '483578292', '483578293', '483578294', '483578295', '483578296',
  '483578297', '483578299', '483578300', '483578301',
]);
// Primal Scream — Riot City Blues (2006)
pinStorefront('it', [
  '207012507',
  '207012578', '207013106', '207013330', '207014109', '207014515', '207014886',
  '207014939', '207015187', '207015309', '207015410',
]);
// Primal Scream — Maximum Rock 'n' Roll: The Singles (Remastered) (2019)
pinStorefront('it', [
  '1459271784',
  '1459271885', '1459271886', '1459271889', '1459271890', '1459271895', '1459271898',
  '1459271899', '1459271904', '1459272118', '1459272124', '1459272125', '1459272127',
  '1459272133', '1459272136', '1459272298', '1459272301', '1459272308', '1459272312',
  '1459272313', '1459272314', '1459272315', '1459272447', '1459272451', '1459272452',
  '1459272455', '1459272460', '1459272461', '1459272464', '1459272469', '1459272470',
  '1459272472',
]);
// Primal Scream — The Screamadelica 12" Singles (2021)
pinStorefront('it', [
  '1581970344',
  '1581970757', '1581970764', '1581970767', '1581970771', '1581970772', '1581971259',
  '1581971260', '1581971264', '1581971278', '1581971285', '1581971316', '1581971320',
  '1581971321', '1581971323', '1581971325', '1581971328', '1581971330', '1581971341',
  '1581971647', '1581971658', '1581971659', '1581971661',
]);
// Catapilla — Catapilla (1971)
pinStorefront('gb', [
  '1442531945',
  '1442532086', '1442532093', '1442532097', '1442532477',
]);
// Catapilla — Changes (1972)
pinStorefront('gb', [
  '1442531414',
  '1442531432', '1442531440', '1442531715', '1442531722',
]);
// LL COOL J — Radio (1985)
pinStorefront('it', [
  '1443530975',
  '1443531268', '1443531378', '1443531384', '1443531394', '1443531399', '1443531705',
  '1443531714', '1443531726', '1443531856', '1443531868', '1443531876',
]);
// LL COOL J — Bigger and Deffer (1987)
pinStorefront('it', [
  '1440834457',
  '1440834459', '1440834460', '1440835001', '1440835002', '1440835004', '1440835005',
  '1440835006', '1440835011', '1440835013', '1440835014', '1440835015', '1440835016',
]);
// LL COOL J — Walking With a Panther (1989)
pinStorefront('it', [
  '1443938253',
  '1443938382', '1443938388', '1443938391', '1443938395', '1443938399', '1443938401',
  '1443938405', '1443938406', '1443938409', '1443938501', '1443938503', '1443938508',
  '1443938511', '1443938514', '1443938516', '1443938518', '1443938522', '1443938524',
]);
// LL COOL J — Mama Said Knock You Out (1990)
pinStorefront('it', [
  '1443212742',
  '1443212748', '1443212751', '1443212754', '1443212757', '1443212759', '1443212760',
  '1443212762', '1443212765', '1443212767', '1443212769', '1443212861', '1443212864',
  '1443212866', '1443212869',
]);
// LL COOL J — All World (1996)
pinStorefront('it', [
  '1440911214',
  '1440911223', '1440911230', '1440911264', '1440911267', '1440911269', '1440911273',
  '1440911275', '1440911277', '1440911279', '1440911283', '1440911285', '1440911288',
  '1440911383', '1440911386', '1440911387', '1440911388',
]);
// LL COOL J — All World 2 (2009)
pinStorefront('it', [
  '1443266187',
  '1443266191', '1443266194', '1443266197', '1443266261', '1443266263', '1443266266',
  '1443266270', '1443266272', '1443266276', '1443266280', '1443266283', '1443266288',
  '1443266383', '1443266387', '1443266391', '1443266395', '1443266398',
]);
// LL COOL J — Austin City Limits - Live (2018)
pinStorefront('it', [
  '1339115756',
  '1339115937', '1339115939', '1339115940', '1339115941', '1339115942', '1339115943',
  '1339115944', '1339115945', '1339115946', '1339115947', '1339115948', '1339115949',
  '1339115950', '1339115951', '1339115952', '1339115953', '1339115954', '1339115955',
  '1339115956',
]);
// Kayah — Kayah & Bregović (1999)
pinStorefront('pl', [
  '339040577',
  '339040739', '339040741', '339040743', '339040758', '339040760', '339040762',
  '339040766', '339040767', '339040845', '339040847',
]);
// Kayah — Stereo Typ (2004)
pinStorefront('pl', [
  '1046879822',
  '1046880177', '1046880178', '1046880179', '1046880180', '1046880181', '1046880182',
  '1046880183', '1046880184', '1046880305', '1046880306', '1046880308', '1046880309',
  '1046880310',
]);
// Subsonica — Microchip emozionale (2001)
pinStorefront('it', [
  '716686233',
  '716686396', '716686444', '716686515', '716686517', '716686518', '716686519',
  '716686520', '716686527', '716686531', '716686532', '716686533', '716686539',
  '716686540', '716686542',
]);
// Subsonica — Amorematico (2002)
pinStorefront('it', [
  '715981025',
  '715982172', '715982191', '715982214', '715982247', '715982288', '715982316',
  '715982399', '715982447', '715982452', '715982458', '715982538', '715982545',
  '715982559', '715982568',
]);
// Subsonica — Terrestre (2005)
pinStorefront('it', [
  '715817377',
  '715817622', '715817637', '715817656', '715817680', '715817776', '715817826',
  '715817837', '715817883', '715819005', '715819178', '715819328', '715819354',
  '715819373', '715819425',
]);
// Subsonica — L'eclissi (2007)
pinStorefront('it', [
  '715526200',
  '715526499', '715526501', '715526503', '715526510', '715526523', '715526537',
  '715526542', '715526571', '715526574', '715526599', '715526602', '715526610',
]);
// Subsonica — Eden (Deluxe Edition) (2011)
pinStorefront('it', [
  '888396571',
  '888396620', '888396622', '888396624', '888396625', '888396639', '888396641',
  '888396642', '888396644', '888396647', '888396651', '888396727', '888396733',
  '888396738',
]);
// Subsonica — Subsonica (2012)
pinStorefront('it', [
  '716071359',
  '716071561', '716071563', '716071567', '716071570', '716071577', '716071583',
  '716071651', '716071654', '716071657', '716071662', '716071669', '716071675',
]);
// Subsonica — The Platinum Collection (2016)
pinStorefront('it', [
  '1443308060',
  '1443308063', '1443308069', '1443308072', '1443308075', '1443308078', '1443308142',
  '1443308146', '1443308150', '1443308152', '1443308155', '1443308161', '1443308165',
  '1443308170', '1443308233', '1443308240', '1443308243', '1443308249', '1443308254',
  '1443308259', '1443308325', '1443308329', '1443308335', '1443308340', '1443308344',
  '1443308348', '1443308383', '1443308385', '1443308390', '1443308393', '1443308398',
  '1443308403', '1443308406', '1443308532', '1443308537', '1443308540', '1443308546',
  '1443308549', '1443308554', '1443308558', '1443308560', '1443308629', '1443308631',
  '1443308635', '1443308639', '1443308640', '1443308647', '1443308802', '1443308809',
]);
// Nimo — K¡K¡ (2017). Not licensed for `us`; Apple only carries the edition
// with the 16 instrumentals appended.
pinStorefront('de', [
  '1440890163',
  '1440890165', '1440890168', '1440890170', '1440890472', '1440890474', '1440890476',
  '1440890480', '1440890483', '1440890485', '1440890487', '1440890489', '1440890491',
  '1440890496', '1440890498', '1440890500', '1440890713', '1440890717', '1440890719',
  '1440890721', '1440890724', '1440890728', '1440890737', '1440890893', '1440890897',
  '1440890899', '1440890901', '1440890904', '1440890908', '1440890910', '1440890920',
  '1440890962', '1440890963',
]);
// Haftbefehl — Russisch Roulette (2014). Not licensed for `us`; the Deluxe
// edition is the only one Apple carries anywhere.
pinStorefront('de', [
  '1443215360',
  '1443215362', '1443215363', '1443215365', '1443215369', '1443215370', '1443215371',
  '1443215373', '1443215376', '1443215378', '1443215379', '1443215591', '1443215595',
  '1443215597', '1443215599', '1443215603', '1443215609', '1443215613', '1443215616',
  '1443215619', '1443215714', '1443215719', '1443215722', '1443215725', '1443215730',
  '1443215734', '1443215738', '1443215802', '1443215809', '1443215815',
]);
// Bloque — Hombre, Tierra y Alma (1979). Not licensed for `us`.
pinStorefront('es', [
  '256078220',
  '256078328', '256078761', '256078954', '256079032', '256079059', '256079340',
  '256079448',
]);
// Tatsuro Yamashita — ずっと一緒さ - EP (2008)
pinStorefront('jp', [
  '275800353',
  '275800403', '275800411', '275800417', '275800418', '275800419',
]);
// Tatsuro Yamashita — Ray Of Hope (2008)
pinStorefront('jp', [
  '458558845',
  '458558852', '458558867', '458558878', '458558985', '458559016', '458559023',
  '458559050', '458559051', '458559053', '458559054', '458559055', '458559056',
  '458559057', '458559067',
]);
// Tatsuro Yamashita — Christmas Eve (30th Anniversary Edition) - EP (2013)
pinStorefront('jp', [
  '1300669892',
  '1300670407', '1300670408', '1300670409', '1300670410', '1300670471',
]);
// Tatsuro Yamashita — Reborn (2017)
pinStorefront('jp', [
  '1272184934',
  '1272184936', '1272184937', '1272184938', '1272184939', '1272184940', '1272184941',
  '1272184942',
]);
// Tatsuro Yamashita — SOFTLY (2022)
pinStorefront('jp', [
  '1641424361',
  '1641424362', '1641424363', '1641424364', '1641424365', '1641424726', '1641424727',
  '1641424728', '1641424729', '1641424730', '1641424731', '1641424732', '1641424733',
  '1641424734', '1641424735', '1641424736',
]);
// Tatsuro Yamashita — Sync Of Summer - EP (2023)
pinStorefront('jp', [
  '1692931100',
  '1692931101', '1692931103', '1692931105', '1692931107', '1692931109', '1692931110',
]);
// Lole y Manuel — Al Alba con Alegría (1992)
pinStorefront('es', [
  '1278656663',
  '1278656667', '1278656668', '1278656669', '1278656670', '1278656671', '1278656672',
  '1278656673', '1278656674',
]);
// Ride — 4 EPs (1990)
pinStorefront('gb', [
  '1621584649',
  '1621584653', '1621584658', '1621584940', '1621584943', '1621584946', '1621585206',
  '1621585213', '1621585217', '1621585221', '1621585226', '1621585232', '1621585513',
  '1621585517', '1621585521', '1621585528', '1621585529',
]);
// Ride — Nowhere (1990)
pinStorefront('gb', [
  '1621525281',
  '1621525513', '1621525529', '1621525718', '1621525722', '1621525961', '1621526048',
  '1621526054', '1621526063',
]);
// Ride — Going Blank Again (1992)
pinStorefront('gb', [
  '1621531296',
  '1621531298', '1621531301', '1621531317', '1621531320', '1621531323', '1621531570',
  '1621531574', '1621531657', '1621531665', '1621531668', '1621531670', '1621531680',
  '1621531901', '1621531916',
]);
// Ride — Waves: Radio 1 Sessions 90-94 (2003)
pinStorefront('gb', [
  '884012274',
  '884012296', '884012298', '884012299', '884012300', '884012301', '884012302',
  '884012303', '884012304', '884012305', '884012306', '884012307', '884012308',
  '884012309', '884012310', '884012311', '884012312', '884012313',
]);
// Little Richard & 高中正義 (Masayoshi Takanaka) — Little Richard meet Takanaka (1992)
pinStorefront('jp', [
  '715890826',
  '715891353', '715891429', '715891436', '715891439', '715891457', '715891461',
  '715891465', '715891469', '715891481', '715891512',
]);
// The Opposites — Begin 20 (2007)
pinStorefront('nl', [
  '1442498983',
  '1442498989', '1442498999', '1442499001', '1442499006', '1442499009', '1442499074',
  '1442499079', '1442499082', '1442499085', '1442499088', '1442499092', '1442499096',
  '1442499099', '1442499193', '1442499195', '1442499198', '1442499200', '1442499202',
  '1442499204', '1442499208',
]);
// The Opposites — Succes / Ik Ben Twan (2010)
pinStorefront('nl', [
  '1443322400',
  '1443322405', '1443322409', '1443322412', '1443322417', '1443322571', '1443322575',
  '1443322579', '1443322581', '1443322584', '1443322587', '1443322588', '1443322591',
  '1443322595', '1443322598', '1443322782', '1443322786', '1443322789', '1443322793',
  '1443322799', '1443322805', '1443322871', '1443322877', '1443322882', '1443322886',
  '1443322892', '1443322897', '1443322899', '1443322994', '1443322999', '1443323001',
  '1443323006', '1443323009', '1443323013',
]);
// Courteeners — Concrete Love (Deluxe Version) (2014)
pinStorefront('gb', [
  '890940637',
  '890940687', '890940709', '890940720', '890940799', '890940800', '890940801',
  '890940802', '890940808', '890940809', '890940811', '890940877', '890940879',
  '890940881', '890940882', '890940894', '890940896', '890940897', '890940900',
  '890940910', '890940928', '890940929', '890940933', '890940934', '890940966',
  '890940971', '890940974', '890940978', '890940980', '890940987', '890941111',
  '890941153', '890941155', '890941163', '890941181',
]);
// Duran Duran — Duran Duran (1981), the original UK tracklist
pinStorefront('gb', [
  '699707771',
  '699708694', '699708745', '699708788', '699708789', '699708790', '699708796',
  '699708854', '699708857', '699708859',
]);
// The Cure — Boys Don't Cry (1980)
pinStorefront('it', [
  '1444133380',
  '1444133817', '1444133819', '1444133822', '1444133828', '1444134294', '1444134299',
  '1444134305', '1444134434', '1444134443', '1444134451', '1444134458', '1444134761',
]);
// The Cure — Concert - The Cure Live (1984)
pinStorefront('it', [
  '1443914840',
  '1443915407', '1443915416', '1443915419', '1443915422', '1443915428', '1443915618',
  '1443915626', '1443915639', '1443915794', '1443915801',
]);
// Pixies — Demos (1987)
pinStorefront('it', [
  '1852632212',
  '1852632213', '1852632214', '1852632215', '1852632216', '1852632231', '1852632233',
  '1852632234', '1852632235', '1852632236',
]);
// KAYTRANADA — Kaytra to Do (2013)
pinStorefront('it', [
  '1834599129',
  '1834599130', '1834599131', '1834599132', '1834599133', '1834599134', '1834599135',
  '1834599136', '1834599137',
]);
// Oslo Ess — Frie radikaler (2018)
pinStorefront('no', [
  '1678602629',
  '1678602633', '1678602640', '1678602642', '1678602645', '1678602981', '1678602987',
  '1678602990', '1678602992', '1678602994',
]);
// Oslo Ess — Det blir bra når det kommer folk (Live Akustisk) (2018)
pinStorefront('no', [
  '1678602741',
  '1678602748', '1678602754', '1678602763', '1678603097', '1678603103', '1678603105',
  '1678603109', '1678603119', '1678603123', '1678603366', '1678603385', '1678603387',
  '1678603389', '1678603392',
]);
// Oslo Ess — Pønk, rock og harde kår (2021)
pinStorefront('no', [
  '1678594519',
  '1678595056', '1678595208', '1678595213', '1678595387', '1678595392', '1678595396',
  '1678595536', '1678595688', '1678595696', '1678595806',
]);
// Charlie Brown Jr. — Preço Curto, Prazo Longo (1999)
pinStorefront('br', [
  '1442604017',
  '1442604184', '1442604297', '1442604308', '1442604438', '1442604444', '1442604453',
  '1442604458', '1442604677', '1442604684', '1442604699', '1442604864', '1442604878',
  '1442604974', '1442604978', '1442604982', '1442604985', '1442604994', '1442605355',
  '1442605360', '1442605548', '1442605555', '1442605560', '1442605566', '1442605753',
  '1442605762',
]);
// Charlie Brown Jr. — Acústico (Ao Vivo) (2003)
pinStorefront('br', [
  '1442597460',
  '1442597734', '1442598020', '1442598024', '1442598029', '1442598033', '1442598040',
  '1442598379', '1442598389', '1442598399', '1442598572', '1442598576', '1442598579',
  '1442598763', '1442598766', '1442598770', '1442598773', '1442598777', '1442598780',
  '1442598786', '1442599123',
]);
// Charlie Brown Jr. — Ritmo, Ritual e Responsa (2007)
pinStorefront('br', [
  '1470538350',
  '1470538355', '1470538358', '1470538360', '1470538361', '1470538362', '1470538364',
  '1470538365', '1470538366', '1470538369', '1470538371', '1470538375', '1470538527',
  '1470538528', '1470538530', '1470538531', '1470538536', '1470538537', '1470538538',
  '1470538539', '1470538540', '1470538542',
]);
// Charlie Brown Jr. — De 1997 a 2007 (2008)
pinStorefront('br', [
  '713797057',
  '713797099', '713797102', '713797103', '713797104', '713797105', '713797106',
  '713797107', '713797108', '713797110', '713797111', '713797112', '713797113',
  '713797114', '713797115', '713797116', '713797118', '713797120', '713797123',
  '713797125', '713797129', '713797131', '713797133', '713797136', '713797139',
  '713797168', '713797170', '713797171', '713797172',
]);
// Charlie Brown Jr. — Papo Reto (2011)
pinStorefront('br', [
  '1442385847',
  '1442385849', '1442386151', '1442386153', '1442386154', '1442386155', '1442386156',
  '1442386158', '1442386159', '1442386160', '1442386169', '1442386170', '1442386171',
  '1442386173', '1442386174', '1442386177', '1442386178',
]);
// Charlie Brown Jr. — A Arte de Charlie Brown Jr. (2015)
pinStorefront('br', [
  '1442673813',
  '1442673820', '1442674010', '1442674013', '1442674017', '1442674019', '1442674021',
  '1442674025', '1442674028', '1442674093', '1442674096', '1442674098', '1442674102',
  '1442674105', '1442674110', '1442674113', '1442674114', '1442674119', '1442674182',
  '1442674187', '1442674190',
]);
// The Shirelles — Baby It's You (1962)
pinStorefront('jp', [
  '1763620272',
  '1763620429', '1763620438', '1763620645', '1763620664', '1763620678', '1763620688',
  '1763620692', '1763620911', '1763620912', '1763620916', '1763620919', '1763620929',
  '1763620931', '1763620934', '1763621179', '1763621180', '1763621185',
]);
// De Jeugd van Tegenwoordig — Watskeburt - EP (2005)
pinStorefront('nl', [
  '1444274415',
  '1444274417', '1444274418', '1444274420', '1444274421',
]);
// De Jeugd van Tegenwoordig — Buma in me zak - EP (2008)
pinStorefront('nl', [
  '1444400541',
  '1444400542', '1444400544', '1444400546',
]);
// De Jeugd van Tegenwoordig — Manon (2015)
pinStorefront('nl', [
  '1442642360',
  '1442642376', '1442642802', '1442642811', '1442642820', '1442642828', '1442643044',
  '1442643046', '1442643051', '1442643054', '1442643061', '1442643064', '1442643521',
]);
// De Jeugd van Tegenwoordig — Luek (2018)
pinStorefront('nl', [
  '1440897609',
  '1440897852', '1440897858', '1440897863', '1440897865', '1440897867', '1440897870',
  '1440897872', '1440897873', '1440897875', '1440897878', '1440897879', '1440897880',
  '1440898062',
]);
// Black Sabbath — Black Sabbath (1970), the UK edition in its original order
pinStorefront('gb', [
  '1433910689',
  '1433910694', '1433910699', '1433910881', '1433910883', '1433910886', '1433910888',
  '1433910895', '1433910898',
]);

// Sniff 'n' the Tears — Fickle Heart (Plus Two Bonus Cuts) (1978)
pinStorefront('it', [
  '1621365197',
  '1621365200', '1621365208', '1621365210', '1621365214', '1621365548', '1621365552',
  '1621365556', '1621365559', '1621365562', '1621365565', '1621365567', '1621365570',
  '1621365945',
]);
// Sniff 'n' the Tears — The Game's Up (1980)
pinStorefront('it', [
  '1621398780',
  '1621399338', '1621399347', '1621399582', '1621399753', '1621399763', '1621400016',
  '1621400039', '1621400235', '1621400242',
]);
const storefrontFor = id => NON_US_STOREFRONT_IDS.get(id) ?? 'us';

// Absolute base for images this server hosts itself, under public/.
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL ?? 'https://listend-production.up.railway.app').replace(/\/$/, '');

// ── Artist image overrides ────────────────────────────────────────────────────
// Apple's artist artwork is whatever the artist's team supplies, and some of it
// is a blank square: Kanye West's is solid black and the "Ye" entry solid white,
// which reads as a broken image everywhere Listend shows an artist. Override
// those with a real photograph. Keyed by Apple artist id and, because several
// call sites know only a name, by name as well.
//
// Public-domain or openly-licensed photographs only.
const ARTIST_IMAGE_OVERRIDES = [
  {
    ids: ['2715720', '1714710847'],   // "Kanye West" (black) and "Ye" (white)
    names: ['Kanye West', 'Ye'],
    // ?v bumps whenever the file is recropped — the path is cached for a week
    // by the server and by whatever already fetched it.
    url: `${PUBLIC_BASE_URL}/static/artists/kanye-west.jpg?v=2`,
  },
];
const ARTIST_IMAGE_BY_ID = new Map(
  ARTIST_IMAGE_OVERRIDES.flatMap(o => o.ids.map(id => [id, o.url]))
);
const ARTIST_IMAGE_BY_NAME = new Map(
  ARTIST_IMAGE_OVERRIDES.flatMap(o => o.names.map(n => [n.toLowerCase(), o.url]))
);
// Lists of artists get their images from stored rows as often as from Apple, and
// most are cached for hours, so run the override over the outgoing list rather
// than only where Apple's response is first read.
const withArtistImages = artists => (artists ?? []).map(a => {
  const url = artistImageFor(a?.id, a?.name, a?.artworkUrl);
  return url === a?.artworkUrl ? a : { ...a, artworkUrl: url };
});

// liked_artists and home_artists store an artwork url at write time, and the
// app reads those rows straight from Supabase, so an override has to be written
// into them as well. Runs on boot and is idempotent — the neq() means a row is
// touched only while it still holds the old image.
let lastArtistImageSync = { ranAt: null, result: null };

// The profiles fallback reads every row, which is real egress to repeat on each
// deploy for nothing. Fingerprint the override table and skip the scan while it
// is unchanged — the column updates below stay, being cheap and filtered.
const ARTIST_IMAGE_SIGNATURE = require('crypto')
  .createHash('sha1').update(JSON.stringify(ARTIST_IMAGE_OVERRIDES)).digest('hex').slice(0, 12);
const ARTIST_IMAGE_SIG_KEY = 'artist_image_overrides_signature';

async function syncArtistImageOverrides() {
  const summary = { likedArtists: 0, homeArtists: 0, top5Changes: 0, profiles: 0, profilesScanned: 0, scanSkipped: false, errors: [] };
  const seenSignature = await getCached(ARTIST_IMAGE_SIG_KEY, TTL_7D).catch(() => null);
  const unchanged = seenSignature === ARTIST_IMAGE_SIGNATURE;
  for (const o of ARTIST_IMAGE_OVERRIDES) {
    const targets = [
      ['liked_artists', 'artist_id', o.ids],
      ['liked_artists', 'name',      o.names],
      ['home_artists',  'spotify_id', o.ids],
      ['home_artists',  'name',       o.names],
    ];
    for (const [table, column, values] of targets) {
      const { data, error } = await supabase
        .from(table)
        .update({ artwork_url: o.url })
        .in(column, values)
        .neq('artwork_url', o.url)
        .select('*', { count: 'exact' });
      if (error) { console.warn(`[artist-images] ${table}.${column}:`, error.message); summary.errors.push(`${table}.${column}: ${error.message}`); continue; }
      if (data?.length) {
        console.log(`[artist-images] updated ${data.length} ${table} row(s) by ${column}`);
        summary[table === 'liked_artists' ? 'likedArtists' : 'homeArtists'] += data.length;
      }
    }

    // top5_changes feeds the home and Discover artist lists, which already
    // override on the way out — rewrite the stored image anyway so the two
    // agree if anything else ever reads the column.
    for (const [column, values] of [['item_id', o.ids], ['item_name', o.names]]) {
      const { data, error } = await supabase
        .from('top5_changes')
        .update({ item_image_url: o.url })
        .eq('category', 'artists')
        .in(column, values)
        .neq('item_image_url', o.url)
        .select('id');
      if (error) { console.warn(`[artist-images] top5_changes.${column}:`, error.message); summary.errors.push(`top5_changes.${column}: ${error.message}`); continue; }
      if (data?.length) { console.log(`[artist-images] updated ${data.length} top5_changes row(s) by ${column}`); summary.top5Changes += data.length; }
    }

    // A profile's Top 5 artists are a JSONB array, each entry holding the image
    // it was picked with, so these need reading and rewriting rather than a
    // column update. Containment narrows it to the handful of profiles that
    // actually picked this artist.
    // profiles.top_artists is `json`, not `jsonb`, so a containment query on it
    // errors outright — the only way in is to read the rows. Gated on the
    // fingerprint so this costs one pass per change to the table above, not one
    // per deploy. 224 profiles had the black square the first time it ran.
    const profiles = new Map();
    if (unchanged) {
      summary.scanSkipped = true;
    } else {
      for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, top_artists')
          .not('top_artists', 'is', null)
          .range(from, from + 999);
        if (error) { console.warn('[artist-images] profiles scan:', error.message); summary.errors.push(`scan: ${error.message}`); break; }
        summary.profilesScanned += data?.length ?? 0;
        for (const row of data ?? []) {
          const entries = Array.isArray(row.top_artists) ? row.top_artists : [];
          if (entries.some(e => e && artistImageFor(e.id, e.name, e.artworkUrl) !== e.artworkUrl)) profiles.set(row.id, row);
        }
        if ((data?.length ?? 0) < 1000) break;
      }
    }
    let rewritten = 0;
    for (const row of profiles.values()) {
      const entries = Array.isArray(row.top_artists) ? row.top_artists : [];
      let changed = false;
      const next = entries.map(e => {
        if (!e) return e;
        const url = artistImageFor(e.id, e.name, e.artworkUrl);
        if (url === e.artworkUrl) return e;
        changed = true;
        return { ...e, artworkUrl: url };
      });
      if (!changed) continue;
      const { error } = await supabase.from('profiles').update({ top_artists: next }).eq('id', row.id);
      if (error) { console.warn('[artist-images] profiles update:', error.message); summary.errors.push(`profiles: ${error.message}`); continue; }
      rewritten++;
    }
    if (rewritten) console.log(`[artist-images] rewrote Top 5 artists on ${rewritten} profile(s)`);
    summary.profiles += rewritten;
  }
  if (summary.errors.length === 0) await setCache(ARTIST_IMAGE_SIG_KEY, ARTIST_IMAGE_SIGNATURE).catch(() => {});
  lastArtistImageSync = { ranAt: new Date().toISOString(), result: summary, signature: ARTIST_IMAGE_SIGNATURE };
  console.log('[artist-images] sync summary:', JSON.stringify(summary));
  return summary;
}

const artistImageFor = (id, name, fallback) =>
  ARTIST_IMAGE_BY_ID.get(String(id ?? '')) ??
  ARTIST_IMAGE_BY_NAME.get(String(name ?? '').toLowerCase()) ??
  fallback;

// ── Canonical album resolution ────────────────────────────────────────────────
// Pins one Apple Music catalog ID per (artist, title) so independently-seeded
// lists (genre, decade, etc.) and album logging all agree on the same album,
// instead of each list's own search landing on a different catalog entry —
// e.g. an unrequested remaster/anniversary edition nobody asked for.

const EDITION_QUALIFIERS = ['remaster', 'anniversary', 'deluxe', 'edition', 'reissue', 'bonus', 'expanded'];
// Characters stripped as typographic noise: whitespace, every apostrophe/
// quote/dash form, brackets and sentence punctuation. Folding these is what
// lets "Isn't Anything" match "Isn’t Anything" and keeps "(Deluxe)"
// collapsing exactly as it always has.
const TYPOGRAPHIC = /[\s'‘’‛`´"“”«»_.,;:!?()\[\]{}\/\\|@–—‑-]/g;

// Symbols that are part of the title itself rather than punctuation around
// it, so they have to survive normalization. Stripping them collapsed
// genuinely different records onto one key: "#NDA" and "NDA" are two
// separate Trippie Redd albums, and Ed Sheeran's "+", "=" and "÷" all
// normalized to the empty string, so whichever was logged first made the
// other two permanently unreachable. Deliberately excludes "&" and "$",
// which are near-always stylistic — keeping those would re-key every
// "X & Y" artist and every A$AP release without fixing any collision.
const SIGNIFICANT_SYMBOLS = '#+=×÷';
const INSIGNIFICANT = new RegExp(`[^a-z0-9${SIGNIFICANT_SYMBOLS}]`, 'g');

const normalizeKey = s => {
  const lowered = (s ?? '').toLowerCase();
  const folded  = lowered.replace(TYPOGRAPHIC, '');
  const key     = folded.replace(INSIGNIFICANT, '');
  // A title written in a non-Latin script (Kino's "Группа крови") or made up
  // entirely of stripped characters (Ed Sheeran's "-") keys to the empty
  // string under the rule above, colliding with every other such title by
  // the same artist — that's 11 Kino albums on one key. Fall back to the
  // punctuation-folded form, then to the raw text, so those stay distinct
  // while still matching each other across punctuation differences.
  return key || folded || lowered.replace(/\s/g, '');
};
const hasQualifier = s => EDITION_QUALIFIERS.some(w => (s ?? '').toLowerCase().includes(w));

// Narrower than EDITION_QUALIFIERS above — only "same content, re-released"
// cases (remaster/anniversary/reissue). Deliberately excludes deluxe/bonus/
// expanded editions, which usually add genuinely different bonus content and
// should stay separately findable (e.g. an artist's Collections tab already
// correctly lists a deluxe edition as its own distinct item).
// A dated new mix — "Abbey Road (2019 Mix)", "Revolver (2022 Remix)" — is the
// same record too, unlike a "(Remixes)" album, so only "<year> mix" counts.
const SAME_CONTENT_QUALIFIERS = ['remaster', 'anniversary', 'reissue'];
const DATED_MIX_RE = /\b\d{4}\s+(?:stereo\s+)?(?:re)?mix(?:ed)?\b/i;
const stripSameContentQualifier = title => (title ?? '')
  .replace(/[([][^)\]]*\b(?:remaster(?:ed)?|anniversary|reissue|\d{4}\s+(?:stereo\s+)?(?:re)?mix(?:ed)?)\b[^)\]]*[)\]]/gi, '')
  .trim();

// Explicit/clean is a content-advisory marker some catalog entries bake
// directly into the title text (e.g. "Deluxe Edition (Explicit)" vs. "Deluxe
// Edition") — it's the same tracklist either way, unlike a genuine deluxe/
// standard distinction, so this always collapses regardless of edition type.
const CONTENT_TAGS = ['explicit', 'clean'];
const stripContentTag = title => (title ?? '')
  .replace(/[([][^)\]]*\b(?:explicit|clean)\b[^)\]]*[)\]]/gi, '')
  .trim();

// Lower = more preferred representative when multiple search results collapse
// into the same group.
function editionScore(title) {
  const t = (title ?? '').toLowerCase();
  let score = 0;
  if (SAME_CONTENT_QUALIFIERS.some(w => t.includes(w))) score += 1;
  if (CONTENT_TAGS.some(w => t.includes(w))) score += 1;
  // Behind a remaster: the remaster is the record most people logged, and
  // the one whose page carries the ratings (Abbey Road: 294 vs the mix's 71).
  if (DATED_MIX_RE.test(t)) score += 2;
  return score;
}

// Pins for albums whose real catalog match Apple's `us` search can't reliably
// surface — e.g. "my bloody valentine loveless" ranks "m b v" ahead of the
// actual album, so the search-based resolver below would silently land on
// the wrong Apple Music id. Checked before the search call runs.
const CANONICAL_ALBUM_OVERRIDES = {
  // Featured playlists (2026-11-16): Apple's search sent these hand-picked
  // albums to a single, a greatest-hits or another record (Who's Next → a
  // single by another band, Catch a Fire → Legend, Disintegration → Greatest
  // Hits). Pinned to the edition people on Listend log most.
  'thewho::whosnext': {
    id: '1706357665', title: 'Who\'s Next', artist: 'The Who', year: 1971,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/a5/e7/70/a5e7703c-4e30-da7a-a319-2d3caef42c0e/23UM1IM04872.rgb.jpg/500x500bb.jpg',
  },
  'marvingaye::letsgetiton': {
    id: '1442835298', title: 'Let\'s Get It On', artist: 'Marvin Gaye', year: 1973,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/dc/fa/3a/dcfa3a34-a2eb-8144-7fda-b978b7afbe19/06UMGIM11335.rgb.jpg/500x500bb.jpg',
  },
  'bobmarleythewailers::catchafire': {
    id: '1423269033', title: 'Catch a Fire', artist: 'Bob Marley & The Wailers', year: 1973,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/25/b3/cd/25b3cd5f-2e29-8c3f-68ed-677786a7d55a/06UMGIM06492.rgb.jpg/500x500bb.jpg',
  },
  'davidbowie::stationtostation': {
    id: '1195104858', title: 'Station to Station', artist: 'David Bowie', year: 1976,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/91/d8/47/91d847ac-8e39-85b0-36a6-ab3b8db46803/190295990268.jpg/500x500bb.jpg',
  },
  'thecure::disintegration': {
    id: '372100016', title: 'Disintegration', artist: 'The Cure', year: 1989,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/93/3c/2c/mzi.ujtdsknz.jpg/500x500bb.jpg',
  },
  'thekinks::thekinksarethevillagegreenpreservationsociety': {
    id: '1415003287', title: 'The Kinks Are the Village Green Preservation Society', artist: 'The Kinks', year: 1968,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/19/1c/4b/191c4b01-df7c-638c-7c55-529c71e82447/4050538402223.jpg/500x500bb.jpg',
  },
  'usher::confessions': {
    id: '386153476', title: 'Confessions', artist: 'USHER', year: 2004,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/02/c6/e1/02c6e1cd-8d57-97b4-6ef1-77d2be004509/mzi.sjrqsmrq.jpg/500x500bb.jpg',
  },
  'leonbridges::cominghome': {
    id: '1079234232', title: 'Coming Home', artist: 'Leon Bridges', year: 2015,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/27/37/70/273770eb-92ac-1d00-87e6-e0f5ec0e97ab/886445452204.jpg/500x500bb.jpg',
  },
  'beastieboys::paulsboutique': {
    id: '721276795', title: 'Paul\'s Boutique', artist: 'Beastie Boys', year: 1989,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/bf/b9/82/bfb9825b-e130-0664-2f2f-3a766a1161c6/05099969330056.rgb.jpg/500x500bb.jpg',
  },
  'cocteautwins::heavenorlasvegas': {
    id: '258198881', title: 'Heaven or Las Vegas', artist: 'Cocteau Twins', year: 1990,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/76/cd/61/76cd61e7-0714-dce5-c48e-0f05f8fcb84b/652637001280.png/500x500bb.jpg',
  },
  'tomwaits::closingtime': {
    id: '1485071375', title: 'Closing Time', artist: 'Tom Waits', year: 1973,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/c2/3b/dc/c23bdc61-b686-eab1-5f3c-677a9afacc2b/0045778756506.png/500x500bb.jpg',
  },
  'norahjones::comeawaywithme': {
    id: '1624173298', title: 'Come Away with Me', artist: 'Norah Jones', year: 2002,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/a0/a0/8d/a0a08df2-390b-ad05-0d32-6673bcf7a2a9/13UABIM02784.rgb.jpg/500x500bb.jpg',
  },
  'nickdrake::fiveleavesleft': {
    id: '1440656068', title: 'Five Leaves Left', artist: 'Nick Drake', year: 1969,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/be/97/b3/be97b362-d4aa-c0d5-368f-e3a154a94671/00042284291521.rgb.jpg/500x500bb.jpg',
  },
  'mybloodyvalentine::loveless': {
    id: '1556921230', title: 'loveless', artist: 'my bloody valentine', year: 1991,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/4c/e1/51/4ce15131-7ac5-daf5-bf62-0202f27d691d/887830015998.png/500x500bb.jpg',
  },
  'mybloodyvalentine::isntanything': {
    id: '1556913225', title: "Isn't Anything", artist: 'my bloody valentine', year: 1988,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/ed/21/ad/ed21ad88-eead-909a-5303-e8d02fd2fed1/887830015868.png/500x500bb.jpg',
  },
  'fabrifibra::turbegiovanili': {
    id: '1440767333', title: 'Turbe giovanili', artist: 'Fabri Fibra', year: 2002,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/6f/66/ee/6f66ee1b-fd42-1397-d222-f284115c8b5a/00602527404899.rgb.jpg/500x500bb.jpg',
  },
  // Same shape as Invisible below: Apple has the record but doesn't return it
  // for its own title or artist, and leaves it off the artist page.
  'tokiohotel::durchdenmonsunep': {
    id: '1444397848', title: 'Durch den Monsun - EP', artist: 'Tokio Hotel', year: 2005,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/45/92/35/459235a8-8e29-f8e8-dc60-9591779ccfd9/00602498735091.rgb.jpg/500x500bb.jpg',
  },
  'tokiohotel::bersendederweltep': {
    id: '1444424549', title: 'Übers Ende der Welt - EP', artist: 'Tokio Hotel', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/d0/28/d5/d028d5dd-d3c5-03c4-bb58-696e45e7ea6e/00602517230989.rgb.jpg/500x500bb.jpg',
  },
  'tokiohotel::springnichtep': {
    id: '1444330561', title: 'Spring nicht - EP', artist: 'Tokio Hotel', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/12/2f/e7/122fe790-b350-16f7-4063-a1d6bdda7cd2/00602517323582.rgb.jpg/500x500bb.jpg',
  },
  'tokiohotel::zimmer483': {
    id: '1443261021', title: 'Zimmer 483', artist: 'Tokio Hotel', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/55/1a/f6/551af64c-1856-103c-8b43-64b2234156f4/07UMGIM00940.rgb.jpg/500x500bb.jpg',
  },
  'tokiohotel::room483': {
    id: '1443332298', title: 'Room 483', artist: 'Tokio Hotel', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/c7/73/3c/c7733cf9-8538-7ca2-fa97-2393cb948b7a/07UMGIM07448.rgb.jpg/500x500bb.jpg',
  },
  'tokiohotel::automaticep': {
    id: '1445128553', title: 'Automatic - EP', artist: 'Tokio Hotel', year: 2009,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/4e/3b/64/4e3b64a8-d833-ff79-5607-5e479b07e11f/00602527217550.rgb.jpg/500x500bb.jpg',
  },
  'tokiohotel::feelitallep': {
    id: '1445299099', title: 'Feel It All - EP', artist: 'Tokio Hotel', year: 2015,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/d2/35/93/d2359392-fdc3-a212-f290-cd0450f44467/00602547299529.rgb.jpg/500x500bb.jpg',
  },
  'coolio::thereturnofthegangsta': {
    id: '213411635', title: 'The Return of the Gangsta', artist: 'Coolio', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/eb/94/fc/eb94fca8-fb1c-fd19-8e73-f37a939fe783/8022745031714.jpg/500x500bb.jpg',
  },
  'coolio::fromthebottom2thetop': {
    id: '322794169', title: 'From the Bottom 2 the Top', artist: 'Coolio', year: 2009,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/60/e0/ba/mzi.dapzlwun.jpg/500x500bb.jpg',
  },
  'primalscream::demodelica': {
    id: '1590338719', title: 'Demodelica', artist: 'Primal Scream', year: 1991,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/c8/2a/2b/c82a2be1-afcf-1fad-388e-febf6a8973c7/886449244751.jpg/500x500bb.jpg',
  },
  'primalscream::dixienarcoep': {
    id: '1568698448', title: 'Dixie Narco - EP', artist: 'Primal Scream', year: 1992,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/fe/57/c7/fe57c77a-953b-76a8-56b0-d5523eeedd92/886449159321.jpg/500x500bb.jpg',
  },
  'primalscream::echodek': {
    id: '207360599', title: 'Echo Dek', artist: 'Primal Scream', year: 1997,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/41/1a/99/mzi.hrpqyztj.jpg/500x500bb.jpg',
  },
  'primalscream::liveinjapan': {
    id: '483578085', title: 'Live In Japan', artist: 'Primal Scream', year: 2003,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/96/e1/bf/mzi.yhoynqnv.jpg/500x500bb.jpg',
  },
  'primalscream::riotcityblues': {
    id: '207012507', title: 'Riot City Blues', artist: 'Primal Scream', year: 2006,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/3c/1b/71/3c1b711d-96ca-428c-854f-27cb3acd2674/828768316528.jpg/500x500bb.jpg',
  },
  'primalscream::maximumrocknrollthesinglesremastered': {
    id: '1459271784', title: 'Maximum Rock \'n\' Roll: The Singles (Remastered)', artist: 'Primal Scream', year: 2019,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/0b/87/19/0b871931-2469-b94a-c29f-a74ba2e7d417/886446721750.jpg/500x500bb.jpg',
  },
  'primalscream::thescreamadelica12singles': {
    id: '1581970344', title: 'The Screamadelica 12" Singles', artist: 'Primal Scream', year: 2021,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/49/44/ca/4944ca04-25f7-124b-9c90-34dc0851cd99/886449244768.jpg/500x500bb.jpg',
  },
  'catapilla::catapilla': {
    id: '1442531945', title: 'Catapilla', artist: 'Catapilla', year: 1971,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/fa/57/f0/fa57f014-4f4e-3fe8-5408-ea419cceb0e9/00602517638532.rgb.jpg/500x500bb.jpg',
  },
  'catapilla::changes': {
    id: '1442531414', title: 'Changes', artist: 'Catapilla', year: 1972,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/29/db/59/29db5966-8b9c-7df2-2751-f2c0c1c8a147/00602517638563.rgb.jpg/500x500bb.jpg',
  },
  'llcoolj::radio': {
    id: '1443530975', title: 'Radio', artist: 'LL COOL J', year: 1985,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/5f/92/83/5f92835e-4c6f-dad1-1941-4934674611f2/00602537402625.rgb.jpg/500x500bb.jpg',
  },
  'llcoolj::biggeranddeffer': {
    id: '1440834457', title: 'Bigger and Deffer', artist: 'LL COOL J', year: 1987,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/ac/9a/4b/ac9a4b1c-2bf7-095e-4138-7cefb3837bbc/00602547742155.rgb.jpg/500x500bb.jpg',
  },
  'llcoolj::walkingwithapanther': {
    id: '1443938253', title: 'Walking With a Panther', artist: 'LL COOL J', year: 1989,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/42/14/fa/4214fa69-0df2-fbbe-dab7-ebf1186dc92c/00731452735522.rgb.jpg/500x500bb.jpg',
  },
  'llcoolj::mamasaidknockyouout': {
    id: '1443212742', title: 'Mama Said Knock You Out', artist: 'LL COOL J', year: 1990,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/74/82/a0/7482a0f8-52d7-d5d3-ea57-176ee6ec3f4c/00602547742278.rgb.jpg/500x500bb.jpg',
  },
  'llcoolj::allworld': {
    id: '1440911214', title: 'All World', artist: 'LL COOL J', year: 1996,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/99/7e/2b/997e2bf0-8401-dc80-8e66-a1070fd104dd/06UMGIM05536.rgb.jpg/500x500bb.jpg',
  },
  'llcoolj::allworld2': {
    id: '1443266187', title: 'All World 2', artist: 'LL COOL J', year: 2009,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/95/d0/e3/95d0e329-fc3e-d6fb-0837-928a84f54b37/00602527191225.rgb.jpg/500x500bb.jpg',
  },
  'llcoolj::austincitylimitslive': {
    id: '1339115756', title: 'Austin City Limits - Live', artist: 'LL COOL J', year: 2018,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/6c/ac/07/6cac0707-d573-73f8-f63f-f3c975fb446e/Cover.jpg/500x500bb.jpg',
  },
  // Apple never linked these to SpaceGhostPurrp, so its search doesn't return
  // them either. The mixtape is only on Apple as the 2014 remaster; the plain
  // title is keyed too so a log of "Nasa Gang" resolves to it.
  'spaceghostpurrp::nasagangremastered': {
    id: '925087164', title: 'Nasa Gang (Remastered)', artist: 'SpaceGhostPurrp', year: 2014,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music5/v4/c3/46/4c/c3464c1c-0b0d-c9e4-4d8b-c9d0362e9260/859713369702_cover.tif/500x500bb.jpg',
  },
  'spaceghostpurrp::nasagang': {
    id: '925087164', title: 'Nasa Gang (Remastered)', artist: 'SpaceGhostPurrp', year: 2014,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music5/v4/c3/46/4c/c3464c1c-0b0d-c9e4-4d8b-c9d0362e9260/859713369702_cover.tif/500x500bb.jpg',
  },
  'spaceghostpurrp::intoxxxicated': {
    id: '877748547', title: 'IntoXXXicated', artist: 'SpaceGhostPurrp', year: 2014,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/41/99/7d/41997d14-61fb-61db-a59e-0d26e05010f1/859712603159_cover.tif/500x500bb.jpg',
  },
  // Never linked to Donell Jones on Apple, so resolving it by title landed on
  // Damjonboi's The Lost Files instead.
  'donelljones::thelostfiles': {
    id: '340509255', title: 'The Lost Files', artist: 'Donell Jones', year: 2009,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/45/59/55/mzi.ipzzmvpy.jpg/500x500bb.jpg',
  },
  'kayah::kayahbregovi': {
    id: '339040577', title: 'Kayah & Bregović', artist: 'Kayah', year: 1999,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/eb/b3/78/ebb37829-4ce8-9595-81cd-9d059a69495d/dj.oulafnin.jpg/500x500bb.jpg',
  },
  // The key drops "ć" rather than folding it, so the unaccented spelling
  // keys differently and needs its own entry.
  'kayah::kayahbregovic': {
    id: '339040577', title: 'Kayah & Bregović', artist: 'Kayah', year: 1999,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/eb/b3/78/ebb37829-4ce8-9595-81cd-9d059a69495d/dj.oulafnin.jpg/500x500bb.jpg',
  },
  'kayah::stereotyp': {
    id: '1046879822', title: 'Stereo Typ', artist: 'Kayah', year: 2004,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/7e/b9/95/7eb99564-896f-d6b0-f547-8ecb79090cfa/886445509236.jpg/500x500bb.jpg',
  },
  'subsonica::microchipemozionale': {
    id: '716686233', title: 'Microchip emozionale', artist: 'Subsonica', year: 2001,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/51/20/a3/5120a358-399b-f08b-8586-ead60a26284d/05099963542554.jpg/500x500bb.jpg',
  },
  'subsonica::amorematico': {
    id: '715981025', title: 'Amorematico', artist: 'Subsonica', year: 2002,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/b5/82/63/b58263ba-977b-6752-2078-ea8c92ce05ab/05099963542653.jpg/500x500bb.jpg',
  },
  'subsonica::terrestre': {
    id: '715817377', title: 'Terrestre', artist: 'Subsonica', year: 2005,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/05/45/33/0545332d-3b90-e170-29c7-065fe6054ed4/05099963542752.jpg/500x500bb.jpg',
  },
  'subsonica::leclissi': {
    id: '715526200', title: 'L\'eclissi', artist: 'Subsonica', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/62/fa/2d/62fa2d7b-16ef-2f40-aa95-b9dc199fcd63/05099963542851.jpg/500x500bb.jpg',
  },
  'subsonica::edendeluxeedition': {
    id: '888396571', title: 'Eden (Deluxe Edition)', artist: 'Subsonica', year: 2011,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/7d/36/d7/7d36d7a2-95a7-ce79-6462-c34579706a0d/05099994172256.jpg/500x500bb.jpg',
  },
  'subsonica::subsonica': {
    id: '716071359', title: 'Subsonica', artist: 'Subsonica', year: 2012,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/7a/61/0e/7a610ea9-1d8e-577d-938b-dd79b8980311/05099963542455.jpg/500x500bb.jpg',
  },
  'subsonica::theplatinumcollection': {
    id: '1443308060', title: 'The Platinum Collection', artist: 'Subsonica', year: 2016,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/80/44/13/804413fb-b245-1f9d-2549-24737e8dbdb5/00602547902573.rgb.jpg/500x500bb.jpg',
  },
  'tatsuroyamashita::ep': {
    id: '275800353', title: 'ずっと一緒さ - EP', artist: 'Tatsuro Yamashita', year: 2008,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/46/1b/f7/mzi.jntexrwt.jpg/500x500bb.jpg',
  },
  'tatsuroyamashita::rayofhope': {
    id: '458558845', title: 'Ray Of Hope', artist: 'Tatsuro Yamashita', year: 2008,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/72/25/c4/mzi.zmsjmery.jpg/500x500bb.jpg',
  },
  'tatsuroyamashita::christmaseve30thanniversaryeditionep': {
    id: '1300669892', title: 'Christmas Eve (30th Anniversary Edition) - EP', artist: 'Tatsuro Yamashita', year: 2013,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/b9/e6/bd/b9e6bd41-c0ab-7647-f4ca-816e26aa3012/825646350612.jpg/500x500bb.jpg',
  },
  'tatsuroyamashita::reborn': {
    id: '1272184934', title: 'Reborn', artist: 'Tatsuro Yamashita', year: 2017,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/85/07/a9/8507a950-19f5-ac0c-5698-25058188c172/190295750121.jpg/500x500bb.jpg',
  },
  'tatsuroyamashita::softly': {
    id: '1641424361', title: 'SOFTLY', artist: 'Tatsuro Yamashita', year: 2022,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/b7/30/7e/b7307ec7-cbd3-b6df-b43c-05dc5c76e1d5/5054197322037.jpg/500x500bb.jpg',
  },
  'tatsuroyamashita::syncofsummerep': {
    id: '1692931100', title: 'Sync Of Summer - EP', artist: 'Tatsuro Yamashita', year: 2023,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/b6/4e/f4/b64ef4c1-f577-d521-79ef-171868ff502c/5054197727184.jpg/500x500bb.jpg',
  },
  'loleymanuel::alalbaconalegra': {
    id: '1278656663', title: 'Al Alba con Alegría', artist: 'Lole y Manuel', year: 1992,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/9b/6b/65/9b6b65f6-fbcc-a262-2db4-2ac3f2caa4a6/5099703233421.jpg/500x500bb.jpg',
  },
  // "í" drops out of the key rather than folding, so the unaccented
  // spelling needs its own entry.
  'loleymanuel::alalbaconalegria': {
    id: '1278656663', title: 'Al Alba con Alegría', artist: 'Lole y Manuel', year: 1992,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/9b/6b/65/9b6b65f6-fbcc-a262-2db4-2ac3f2caa4a6/5099703233421.jpg/500x500bb.jpg',
  },
  'ride::4eps': {
    id: '1621584649', title: '4 EPs', artist: 'Ride', year: 1990,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/98/8d/17/988d17ff-5d27-5465-8aa4-54b2239e3a77/5055036255745_cover.jpg/500x500bb.jpg',
  },
  'ride::nowhere': {
    id: '1621525281', title: 'Nowhere', artist: 'Ride', year: 1990,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/8a/ee/be/8aeebebb-cdc8-c004-2313-57e0403777d2/5055036255721_cover.jpg/500x500bb.jpg',
  },
  'ride::goingblankagain': {
    id: '1621531296', title: 'Going Blank Again', artist: 'Ride', year: 1992,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/79/b0/b8/79b0b8f4-e81e-b743-87a8-317f35c90c72/5055036255738_cover.jpg/500x500bb.jpg',
  },
  'ride::wavesradio1sessions9094': {
    id: '884012274', title: 'Waves: Radio 1 Sessions 90-94', artist: 'Ride', year: 2003,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/87/77/76/87777614-13f5-764a-91eb-2fb426208016/Ride_-_Waves_packshot.jpg/500x500bb.jpg',
  },
  // Never linked to Uomini di Mare (Fabri Fibra and Lato) on Apple, so its
  // search didn't return it and their page was empty.
  'uominidimare::latofabrifibra': {
    id: '1796468607', title: 'Lato & Fabri Fibra', artist: 'Uomini Di Mare', year: 2004,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/dd/08/c1/dd08c1e6-5396-13c5-9504-11b5dd4cd73e/5021732603449.jpg/500x500bb.jpg',
  },
  // Apple credits it to Takanaka alone (高中正義) and only on jp; keyed under
  // Little Richard, and by the title MusicBrainz and fans use.
  'littlerichard::littlerichardmeettakanaka': {
    id: '715890826', title: 'Little Richard meet Takanaka', artist: 'Little Richard', year: 1992,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/4c/1b/a5/4c1ba518-cdb0-32ef-f9d6-40a9e5ccc6b1/00094631372353.jpg/500x500bb.jpg',
  },
  'littlerichard::littlerichardmeetsmasayoshitakanaka': {
    id: '715890826', title: 'Little Richard meet Takanaka', artist: 'Little Richard', year: 1992,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/4c/1b/a5/4c1ba518-cdb0-32ef-f9d6-40a9e5ccc6b1/00094631372353.jpg/500x500bb.jpg',
  },
  'theopposites::begin20': {
    id: '1442498983', title: 'Begin 20', artist: 'The Opposites', year: 2007,
    aliases: ['Begin Twintig'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/e5/ea/06/e5ea06e7-24ec-6a8a-dfb8-e01d9e6ec55e/00602517769250.rgb.jpg/500x500bb.jpg',
  },
  // Often written out as "Begin Twintig".
  'theopposites::begintwintig': {
    id: '1442498983', title: 'Begin 20', artist: 'The Opposites', year: 2007,
    aliases: ['Begin Twintig'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/e5/ea/06/e5ea06e7-24ec-6a8a-dfb8-e01d9e6ec55e/00602517769250.rgb.jpg/500x500bb.jpg',
  },
  'theopposites::succesikbentwan': {
    id: '1443322400', title: 'Succes / Ik Ben Twan', artist: 'The Opposites', year: 2010,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/20/d1/12/20d11244-0d36-f5db-fb22-ea266f79acbd/00602527365855.rgb.jpg/500x500bb.jpg',
  },
  'courteeners::concretelovedeluxeversion': {
    id: '890940637', title: 'Concrete Love (Deluxe Version)', artist: 'Courteeners', year: 2014,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/d5/b9/bc/d5b9bc0f-c024-03b9-9ae3-0243f1f1d67e/cover.jpg/500x500bb.jpg',
  },
  // Asked for by this name; Apple calls it the Deluxe Version.
  'courteeners::concretelovedeluxeedition': {
    id: '890940637', title: 'Concrete Love (Deluxe Version)', artist: 'Courteeners', year: 2014,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/d5/b9/bc/d5b9bc0f-c024-03b9-9ae3-0243f1f1d67e/cover.jpg/500x500bb.jpg',
  },
  // The original UK tracklist rather than the US reissue `us` carries.
  'duranduran::duranduran': {
    id: '699707771', title: 'Duran Duran', artist: 'Duran Duran', year: 1981,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/86/e7/e3/86e7e307-a6f0-b8ef-2fd4-f61386d4b7ea/5099950030354.jpg/500x500bb.jpg',
  },
  'thecure::boysdontcry': {
    id: '1444133380', title: 'Boys Don\'t Cry', artist: 'The Cure', year: 1980,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/33/20/75/3320757e-c24d-3d35-f22e-961f244beeb6/00042281501128.rgb.jpg/500x500bb.jpg',
  },
  'thecure::concertthecurelive': {
    id: '1443914840', title: 'Concert - The Cure Live', artist: 'The Cure', year: 1984,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/34/8c/18/348c18c5-cf80-478f-262c-2d2690054be5/00042282368225.rgb.jpg/500x500bb.jpg',
  },
  'pixies::demos': {
    id: '1852632212', title: 'Demos', artist: 'Pixies', year: 1987,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/47/1e/56/471e5675-4a6d-fb85-17ea-3fc1666afa26/118787.jpg/500x500bb.jpg',
  },
  // Bangladeshi releases on \`us\` that resolve or search badly. Black: by
  // title + artist this resolved to Dierks Bentley's Black, and Apple's
  // search never ranks the band's own. Aushomapto 1 is often written
  // "Aushamapto I". Warfaze resolved to a duplicate Warfaze artist's copy.
  'black::black': {
    id: '1661090016', title: 'Black', artist: 'Black', year: 2011,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/47/f9/43/47f9436f-4c73-8289-84d4-a6ecf9a78399/cover.jpg/500x500bb.jpg',
  },
  'aurthohin::aushomapto1': {
    id: '1665061749', title: 'Aushomapto 1', artist: 'Aurthohin', year: 2008,
    aliases: ['Aushamapto I', 'Aushomapto I'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/fa/d4/80/fad48034-c280-6cbd-850b-686b488dfab0/cover.jpg/500x500bb.jpg',
  },
  'aurthohin::aushamaptoi': {
    id: '1665061749', title: 'Aushomapto 1', artist: 'Aurthohin', year: 2008,
    aliases: ['Aushamapto I', 'Aushomapto I'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/fa/d4/80/fad48034-c280-6cbd-850b-686b488dfab0/cover.jpg/500x500bb.jpg',
  },
  'warfaze::warfaze': {
    id: '1738823879', title: 'Warfaze', artist: 'Warfaze', year: 1991,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/82/23/15/822315b2-67f5-0ab3-3e1c-c65ddde48cb6/46a02d27-bbbf-4497-87de-8e3f671bfd8d.jpg/500x500bb.jpg',
  },
  // The original by Otomo Yoshihide's Ground Zero; resolving the title
  // landed on a 2021 cover by Igor Krutogolov's Toy Orchestra.
  'groundzero::consumered': {
    id: '269238587', title: 'Consume Red', artist: 'Ground Zero', year: 1996,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/93/4e/07/mzi.odzgzmqh.jpg/500x500bb.jpg',
  },
  'kaytranada::kaytratodo': {
    id: '1834599129', title: 'Kaytra to Do', artist: 'KAYTRANADA', year: 2013,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/6f/52/40/6f524027-2f43-d1d9-e275-8bacdb784771/4018939239664.png/500x500bb.jpg',
  },
  'osloess::frieradikaler': {
    id: '1678602629', title: 'Frie radikaler', artist: 'Oslo Ess', year: 2018,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/72/d5/be/72d5be43-3d35-29d6-e36a-e904cfc485b7/196589660572.jpg/500x500bb.jpg',
  },
  'osloess::detblirbranrdetkommerfolkliveakustisk': {
    id: '1678602741', title: 'Det blir bra når det kommer folk (Live Akustisk)', artist: 'Oslo Ess', year: 2018,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/d9/2a/e6/d92ae635-42bb-0caa-bdb6-96564768ec4c/196589660411.jpg/500x500bb.jpg',
  },
  'osloess::pnkrockoghardekr': {
    id: '1678594519', title: 'Pønk, rock og harde kår', artist: 'Oslo Ess', year: 2021,
    aliases: ['Ponk, rock og harde kar'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/f2/36/c3/f236c3bf-9865-1434-871f-9b4258e310a5/196589660381.jpg/500x500bb.jpg',
  },
  // ø and å drop out of the key rather than folding; the plain spelling too.
  'osloess::ponkrockoghardekar': {
    id: '1678594519', title: 'Pønk, rock og harde kår', artist: 'Oslo Ess', year: 2021,
    aliases: ['Ponk, rock og harde kar'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/f2/36/c3/f236c3bf-9865-1434-871f-9b4258e310a5/196589660381.jpg/500x500bb.jpg',
  },
  // Commonly spelled "Jamz"; the manual entry only keys its own title.
  'jpegmafia::communistslowjamz': {
    id: 'lst-communist-slow-jams', title: 'Communist Slow Jams', artist: 'JPEGMAFIA', year: 2015,
    artworkUrl: `${PUBLIC_BASE_URL}/static/albums/communist-slow-jams.jpg`,
  },
  'charliebrownjr::preocurtoprazolongo': {
    id: '1442604017', title: 'Preço Curto, Prazo Longo', artist: 'Charlie Brown Jr.', year: 1999,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/2f/6e/07/2f6e07b5-26bd-ae6e-c452-e8a9d07a5823/17UM1IM42754.rgb.jpg/500x500bb.jpg',
  },
  'charliebrownjr::acsticoaovivo': {
    id: '1442597460', title: 'Acústico (Ao Vivo)', artist: 'Charlie Brown Jr.', year: 2003,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e7/3a/40/e73a4096-c33a-bb38-c1ae-68ea834ee8f4/17UM1IM42476.rgb.jpg/500x500bb.jpg',
  },
  'charliebrownjr::ritmoritualeresponsa': {
    id: '1470538350', title: 'Ritmo, Ritual e Responsa', artist: 'Charlie Brown Jr.', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/f2/ad/2e/f2ad2eeb-342f-04c3-efa4-eefbf2d9af87/19UMGIM03811.rgb.jpg/500x500bb.jpg',
  },
  'charliebrownjr::de1997a2007': {
    id: '713797057', title: 'De 1997 a 2007', artist: 'Charlie Brown Jr.', year: 2008,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/0d/ea/95/0dea95e0-f5b2-f4cf-3c98-9c1173cbda75/14ULAIM00455.rgb.jpg/500x500bb.jpg',
  },
  'charliebrownjr::paporeto': {
    id: '1442385847', title: 'Papo Reto', artist: 'Charlie Brown Jr.', year: 2011,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/3f/90/60/3f90600f-fa0f-3db0-f563-748a452f3ca3/17UM1IM44318.rgb.jpg/500x500bb.jpg',
  },
  'charliebrownjr::aartedecharliebrownjr': {
    id: '1442673813', title: 'A Arte de Charlie Brown Jr.', artist: 'Charlie Brown Jr.', year: 2015,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/06/16/3c/06163c07-6c58-5ce5-2743-be5be74284c9/15UMGIM53809.rgb.jpg/500x500bb.jpg',
  },
  // A Hungarian band's only release, which Apple titles "- Single"; search
  // buried it under other Head On Collisions.
  'headoncollision::headoncollisionsingle': {
    id: '6794932634', title: 'Head On Collision - Single', artist: 'HEAD ON COLLISION', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/79/81/9e/79819ef3-f94a-703b-c516-edc54ea3e02f/artwork.jpg/500x500bb.jpg',
  },
  'headoncollision::headoncollision': {
    id: '6794932634', title: 'Head On Collision - Single', artist: 'HEAD ON COLLISION', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/79/81/9e/79819ef3-f94a-703b-c516-edc54ea3e02f/artwork.jpg/500x500bb.jpg',
  },
  'theshirelles::babyitsyou': {
    id: '1763620272', title: 'Baby It\'s You', artist: 'The Shirelles', year: 1962,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/81/a7/39/81a739ad-d568-85c6-a801-56421bab5758/4582239497661_cover.jpg/500x500bb.jpg',
  },
  'dejeugdvantegenwoordig::watskeburtep': {
    id: '1444274415', title: 'Watskeburt - EP', artist: 'De Jeugd van Tegenwoordig', year: 2005,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/a6/78/8a/a6788a0b-63d4-8954-64d9-768338f397be/00602527396149.rgb.jpg/500x500bb.jpg',
  },
  'dejeugdvantegenwoordig::bumainmezakep': {
    id: '1444400541', title: 'Buma in me zak - EP', artist: 'De Jeugd van Tegenwoordig', year: 2008,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/63/11/bf/6311bfdd-8c2a-6cef-7c16-109127684397/00602517900547.rgb.jpg/500x500bb.jpg',
  },
  'dejeugdvantegenwoordig::manon': {
    id: '1442642360', title: 'Manon', artist: 'De Jeugd van Tegenwoordig', year: 2015,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/c0/97/30/c0973064-090c-7b88-2c37-dae6b8a48f74/00602547593542.rgb.jpg/500x500bb.jpg',
  },
  'dejeugdvantegenwoordig::luek': {
    id: '1440897609', title: 'Luek', artist: 'De Jeugd van Tegenwoordig', year: 2018,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/27/89/55/27895588-7136-38cc-af5a-702287f23649/00602567425366.rgb.jpg/500x500bb.jpg',
  },
  // The UK running order rather than the US edition \`us\` carries.
  'blacksabbath::blacksabbath': {
    id: '1433910689', title: 'Black Sabbath', artist: 'Black Sabbath', year: 1970,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/a6/fe/ba/a6feba14-8ba0-045f-0996-d11d4e9ba1d0/5414939680571.jpg/500x500bb.jpg',
  },
  'sniffnthetears::fickleheartplustwobonuscuts': {
    id: '1621365197', title: 'Fickle Heart (Plus Two Bonus Cuts)', artist: 'Sniff \'n\' the Tears', year: 1978,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/0c/b4/21/0cb42133-331c-1076-6be8-4513912530d7/29667831482.jpg/500x500bb.jpg',
  },
  'sniffnthetears::thegamesup': {
    id: '1621398780', title: 'The Game\'s Up', artist: 'Sniff \'n\' the Tears', year: 1980,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/db/ed/00/dbed007d-7139-a8ba-e1c5-3d24922242c0/29667831581.jpg/500x500bb.jpg',
  },
  'sniffnthetears::fickleheart': {
    id: '1621365197', title: 'Fickle Heart (Plus Two Bonus Cuts)', artist: 'Sniff \'n\' the Tears', year: 1978,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/0c/b4/21/0cb42133-331c-1076-6be8-4513912530d7/29667831482.jpg/500x500bb.jpg',
  },
  'cro::trip': {
    id: '1579322186', title: 'trip', artist: 'Cro', year: 2021,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/89/44/47/894447b8-a219-b329-37ec-d44003f2e946/20UMGIM88246.rgb.jpg/500x500bb.jpg',
  },
  'centaur::instreams': {
    id: '470365934', title: 'In Streams', artist: 'Centaur', year: 2002,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/44/14/e1/mzi.dqyzxcwn.jpg/500x500bb.jpg',
  },
  // Apple has this record but never linked it to Invisible, so it reached
  // neither the discography nor search. Keyed under both spellings of the
  // title: normalizeKey strips the accent from "Jardín" rather than folding it,
  // so the accented and plain spellings key differently.
  'prozac+::acidoacida': {
    id: '723408924', title: 'Acido Acida', artist: 'Prozac+', year: 1998,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/3c/99/9f/3c999fc1-d20b-f883-ed2a-810a8e51ace3/00724349319752.jpg/500x500bb.jpg',
  },
  'prozac+::testaplastica': {
    id: '724235741', title: 'Testa Plastica', artist: 'Prozac+', year: 1998,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/59/79/d6/5979d6fe-2f9b-6967-cd98-2be54fd96fdc/00724382380856.jpg/500x500bb.jpg',
  },
  'prozac+::3prozac+': {
    id: '724904764', title: '3 Prozac+', artist: 'Prozac+', year: 2000,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/0b/b0/0c/0bb00c6c-939f-243e-8651-249c13bce64b/00724352505159.jpg/500x500bb.jpg',
  },
  'prozac+::miodio': {
    id: '713867071', title: 'Miodio', artist: 'Prozac+', year: 2002,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/a7/9b/7b/a79b7b94-a1af-442c-477a-27c2d0121bf1/00724353818357.jpg/500x500bb.jpg',
  },
  'prozac+::prozac+thebest': {
    id: '713485902', title: 'Prozac+: The Best', artist: 'Prozac+', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/93/a8/e7/93a8e71b-73eb-e563-fc38-05b3f2ab54d2/00094638710653.jpg/500x500bb.jpg',
  },
  'prozac+::theemialbumcollection': {
    id: '713948896', title: 'The EMI Album Collection', artist: 'Prozac+', year: 2011,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/25/6c/17/256c17c7-3ea4-5183-5c57-188d6aed67a3/05099908388155.jpg/500x500bb.jpg',
  },
  'prozac+::essential': {
    id: '713582680', title: 'Essential', artist: 'Prozac+', year: 2012,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/d8/c1/48/d8c14825-8a27-cad0-d740-3fec774f15ac/05099962411554.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::affinitdivergenzefrailcompagnotogliattienoidelconseguimentodellamaggioreetremastered': {
    id: '713209816', title: 'Affinità - Divergenze fra il compagno togliatti e noi del conseguimento della maggiore età (Remastered)', artist: 'CCCP Fedeli Alla Linea', year: 1986,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/08/bc/21/08bc21fb-c73b-653a-5cee-ecf83da33bb4/05099950039555.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::socialismoebarbarieremastered': {
    id: '712924519', title: 'Socialismo e Barbarie (Remastered)', artist: 'CCCP Fedeli Alla Linea', year: 1987,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/22/0c/a8/220ca8ba-a390-f0ff-dca2-9ab10356f7cc/05099950039852.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::canzonipreghiereedanzedeliimillenniosezioneeuroparemastered': {
    id: '713235757', title: 'Canzoni, Preghiere e Danze del II Millennio - Sezione Europa (Remastered)', artist: 'CCCP Fedeli Alla Linea', year: 1989,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/bd/32/17/bd321727-336c-ecfc-c12e-9e57770ff7f9/05099950040056.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::eccoimieigioielliremastered': {
    id: '713251486', title: 'Ecco I Miei Gioielli (Remastered)', artist: 'CCCP Fedeli Alla Linea', year: 1992,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/c5/24/39/c52439d1-db17-9856-4ef5-e51453dd0a16/05099952228858.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::liveinpunkow': {
    id: '713049015', title: 'Live In Punkow', artist: 'CCCP Fedeli Alla Linea', year: 1996,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/22/be/e2/22bee282-2916-a50e-9d8a-4491e59d757b/05099922709257.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::ortodossiaiicompagnicittadinifratellipartigianiremastered': {
    id: '711918155', title: 'Ortodossia ii / Compagni, cittadini, fratelli, partigiani (Remastered)', artist: 'CCCP Fedeli Alla Linea', year: 2004,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/3c/d8/69/3cd869bf-28f3-a2e4-8b29-f96eed611020/05099950039357.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::enjoycccpremastered': {
    id: '713260107', title: 'Enjoy CCCP (Remastered)', artist: 'CCCP Fedeli Alla Linea', year: 2008,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/d5/97/1f/d5971f81-ab39-e5a1-dc3c-9b85266a6cad/05099952228551.jpg/500x500bb.jpg',
  },
  'cccpfedeliallalinea::essentialremastered': {
    id: '713278044', title: 'Essential (Remastered)', artist: 'CCCP Fedeli Alla Linea', year: 2012,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/d5/05/e9/d505e9d4-e6f5-70eb-4347-6ee0debf21df/05099962411158.jpg/500x500bb.jpg',
  },
  'invisible::eljardindelospresentes': {
    id: '401686454', title: 'El Jardin de los Presentes', artist: 'Invisible', year: 1976,
    aliases: ['El Jardín de los Presentes'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/44/f2/db/mzi.guvztiab.jpg/500x500bb.jpg',
  },
  'invisible::eljardndelospresentes': {
    id: '401686454', title: 'El Jardin de los Presentes', artist: 'Invisible', year: 1976,
    aliases: ['El Jardín de los Presentes'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/44/f2/db/mzi.guvztiab.jpg/500x500bb.jpg',
  },
  // Released 2026-10-02 and already in the catalog by id, but Apple's search
  // index hadn't picked it up yet, so populate-new-releases couldn't find it.
  // Keyed under both spellings of the artist: normalizeKey strips the "é".
  'victoriamont::frequencyoflove': {
    id: '6791645195', title: 'Frequency Of Love', artist: 'Victoria Monét', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/61/fa/63/61fa635a-fc24-b63a-00eb-a88371c28eab/196874323458.jpg/500x500bb.jpg',
  },
  'victoriamonet::frequencyoflove': {
    id: '6791645195', title: 'Frequency Of Love', artist: 'Victoria Monét', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/61/fa/63/61fa635a-fc24-b63a-00eb-a88371c28eab/196874323458.jpg/500x500bb.jpg',
  },
  // Released 2026-10-09 and already in the catalog by id, but Apple's search
  // index hadn't picked them up yet, so populate-new-releases couldn't find them.
  'troyesivan::shesthebest': {
    id: '6799851049', title: 'She’s the Best', artist: 'Troye Sivan', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/1b/e7/92/1be79297-2ced-d845-f3c2-31b30eb2bac2/26UM1IM00508.rgb.jpg/500x500bb.jpg',
  },
  'remiwolf::mud': {
    id: '6800467151', title: 'Mud', artist: 'Remi Wolf', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/9e/c6/db/9ec6db05-040b-4e63-c099-42406602a4e7/26UMGIM96852.rgb.jpg/500x500bb.jpg',
  },
  'jamiet::ghosts100daysofmorning': {
    id: '6802241223', title: 'Ghosts (100 Days of Morning)', artist: 'Jamie T', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/8d/85/b3/8d85b384-a176-55ac-0282-0a876e93ab3e/26UM1IM02156.rgb.jpg/500x500bb.jpg',
  },
  // Released 2026-10-16 and already in the catalog by id, but Apple's search
  // index hadn't picked them up yet, so populate-new-releases couldn't find them.
  'fontainesdc::dopaminechamber': {
    id: '6792085051', title: 'Dopamine Chamber', artist: 'Fontaines D.C.', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/24/10/8c/24108c9c-845b-40f3-6175-9effb95e1d5c/191404167373.png/500x500bb.jpg',
  },
  'ashe::thegirlofyourdreams': {
    id: '6805240956', title: 'The Girl Of Your Dreams', artist: 'Ashe', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/1b/86/c9/1b86c988-03b8-ca21-10a5-0963d09f5bcf/075679561893.jpg/500x500bb.jpg',
  },
  'theavalanches::nobadmemories': {
    id: '6794202148', title: 'No Bad Memories', artist: 'The Avalanches', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/ba/f2/3c/baf23ce1-3ebc-f950-024e-52d9b38e62e1/26UMGIM98135.rgb.jpg/500x500bb.jpg',
  },
  'lucki::lastlaugharchivetape': {
    id: '6821145872', title: 'Last Laugh (archive tape)', artist: 'LUCKI', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/f2/86/5b/f2865b24-38e4-3dd5-ec09-79237f827052/199316782172_cover.jpg/500x500bb.jpg',
  },
  'luckydaye::aloud': {
    id: '6815831824', title: 'ALOUD!', artist: 'Lucky Daye', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/34/1e/a5/341ea54e-9d83-75b3-e4db-861facb919d4/093624820109.jpg/500x500bb.jpg',
  },
  'rachelchinouriri::ithinkispoketoosoon': {
    id: '6792960696', title: 'I think I spoke too soon', artist: 'Rachel Chinouriri', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/be/f0/af/bef0afae-6902-b97b-084a-1222eff76df7/1200214614201.jpg/500x500bb.jpg',
  },
  // Released 2026-10-23. Yeat, girl in red and LISA weren't in Apple's search
  // index yet; the other three were, but are pinned anyway so search can't
  // pick a variant (e.g. Heavy Is The Crown's Video Bundle) over the album.
  'yeat::luhleakyzvol1': {
    id: '6825987374', title: 'Luh Leakyz Vol. 1', artist: 'Yeat & Lyfestyle Corporation', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/76/a8/aa/76a8aa34-3e82-73e5-fdd7-1844f35d31b6/26UM1IM37849.rgb.jpg/500x500bb.jpg',
  },
  'johnlegend::muse': {
    id: '6808409890', title: 'Muse', artist: 'John Legend', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/e0/d8/e2/e0d8e283-e48d-2245-0107-08da6aa60d68/26UM1IM12676.rgb.jpg/500x500bb.jpg',
  },
  'girlinred::blueep': {
    id: '6822855701', title: 'BLUE - EP', artist: 'girl in red', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/67/aa/47/67aa47f5-d394-8269-9571-5b464a367481/196874792438.jpg/500x500bb.jpg',
  },
  'andersonpaakcordae::heavyisthecrown': {
    id: '6812869309', title: 'Heavy Is The Crown', artist: 'Anderson .Paak & Cordae', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/18/03/52/1803527d-769c-a4ec-1db3-14aeb9bc9fc6/199316778021_cover.jpg/500x500bb.jpg',
  },
  'lisa::pressplay': {
    id: '6804002989', title: 'PRESS PLAY', artist: 'LISA', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/1d/de/67/1dde6726-f217-b447-46cd-94d5f9621797/196874712696.jpg/500x500bb.jpg',
  },
  'michaelkiwanuka::fudge': {
    id: '1828246469', title: 'FUDGE', artist: 'Michael Kiwanuka', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/8a/87/68/8a8768b3-d686-dac5-25da-fca1ea373114/25UMGIM95889.rgb.jpg/500x500bb.jpg',
  },
  // Released 2026-10-30. Dominic Fike, Queens of the Stone Age and Nines
  // weren't in Apple's search index yet, and search only returns the clean
  // edition of BETTER OVER TIME, so all five are pinned to the explicit album.
  'dominicfike::howtoquitsmoking': {
    id: '6805707169', title: 'HOW TO QUIT SMOKING', artist: 'Dominic Fike', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/81/24/65/812465c4-b20f-af62-4303-59a120c4199f/196874725467.jpg/500x500bb.jpg',
  },
  'queensofthestoneage::perfecth': {
    id: '6797444451', title: 'Perfecth', artist: 'Queens of the Stone Age', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/89/4a/62/894a62a0-230a-cff6-e25a-a7de7e95fb40/191401225373.png/500x500bb.jpg',
  },
  'bigxthaplug::betterovertime': {
    id: '6815463121', title: 'BETTER OVER TIME', artist: 'BigXthaPlug', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/82/07/30/820730a7-6ce6-d559-d9f5-9760071d7034/888193763601.png/500x500bb.jpg',
  },
  'nines::youngnina': {
    id: '6824979873', title: 'Young Nina', artist: 'Nines', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/41/28/ad/4128ada5-f019-73f0-9104-c947c61932c7/26SYMIM36691.rgb.jpg/500x500bb.jpg',
  },
  'diiv::zirp': {
    id: '6790597250', title: 'ZIRP!', artist: 'DIIV', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/54/31/87/54318724-e4d1-7254-a7d4-d2e671dff8ea/26CRGIM55137.rgb.jpg/500x500bb.jpg',
  },
  // Released 2026-11-06. Search only returns the clean edition of Sweet
  // Action II (6830926750, 7 tracks), so it's pinned to the explicit album.
  'jackharlow::sweetactionii': {
    id: '6829221591', title: 'Sweet Action II', artist: 'Jack Harlow', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/44/3f/e8/443fe891-43ef-1f3d-a2e3-8a2bccae58e0/075679547897.jpg/500x500bb.jpg',
  },
  // New Releases for 2026-11-13 (2hollis came out 11-11, Royal Blood 11-06).
  // U2, Westside Gunn, Wiz Khalifa, Royal Blood and 2hollis weren't in Apple's
  // search index yet. Search only returns the clean editions of GMFU and
  // Cruel World…So It Ends. U2 is pinned to the 12-track standard album, not
  // the Deluxe or Bonus Track Version. 2hollis has two explicit 16-track
  // albums; this is the one dated 11-11 (ends "Heaven Speaker", "My One And
  // Only", "Daisy"), not the 11-09 one ending in "Outro".
  'u2::carnavaldeluz': {
    id: '6812412381', title: 'Carnaval De Luz', artist: 'U2', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/22/aa/69/22aa69a4-2ab6-c37b-1491-8f0d6423c2a3/26UMGIM93067.rgb.jpg/500x500bb.jpg',
  },
  'offset::gmfu': {
    id: '6832783991', title: 'GMFU', artist: 'Offset', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/c1/26/bc/c126bca7-bee0-8d53-c8eb-72d3df9c3731/26UM1IM16316.rgb.jpg/500x500bb.jpg',
  },
  'snohaalegra::legendarylove': {
    id: '6819862096', title: 'Legendary Love', artist: 'Snoh Aalegra', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/11/17/75/11177586-6ecd-6183-ef18-11252eb229ca/193436490245_LLAlbumCover.jpg/500x500bb.jpg',
  },
  'westsidegunn::heelmatic': {
    id: '6825097873', title: 'HEELMATIC', artist: 'Westside Gunn', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/e0/08/cf/e008cf0c-ef36-af3c-92cb-64263cf140d7/711641044048.jpg/500x500bb.jpg',
  },
  'hollyhumberstone::cruelworldsoitends': {
    id: '6805958199', title: 'Cruel World…So It Ends', artist: 'Holly Humberstone', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/7d/74/d3/7d74d31c-62fe-d0b7-0cb1-a1d1aafd727e/26UM1IM09221.rgb.jpg/500x500bb.jpg',
  },
  'wizkhalifa::cool': {
    id: '6825151344', title: 'Cool', artist: 'Wiz Khalifa', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/95/d4/60/95d46028-a177-e197-863d-1138ff32df4f/ticket.ycnpqwog.jpg/500x500bb.jpg',
  },
  'royalblood::deadcompany': {
    id: '6800026500', title: 'Dead Company', artist: 'Royal Blood', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/71/a4/de/71a4de9a-a29a-56cc-ffa9-102f6ca76a43/1200214816384.jpg/500x500bb.jpg',
  },
  '2hollis::pirouette': {
    id: '6812861964', title: 'Pirouette', artist: '2hollis', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/dd/1f/b4/dd1fb404-93e5-4259-8230-27dec2c70675/26UM1IM13151.rgb.jpg/500x500bb.jpg',
  },
  // New Releases for 2026-11-20. The GTA VI album, OTIS and Crown In The Grave
  // weren't in Apple's search index yet (the GTA search only turns up Justice's
  // Original Score and cover singles). ZAZA and Unusua were, but are pinned
  // anyway so search can't pick a variant over the album.
  'variousartists::grandtheftautovithealbum': {
    id: '6812476961', title: 'Grand Theft Auto VI: The Album', artist: 'Various Artists', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/5d/d3/1c/5dd31c9c-1e1c-0bbc-104f-4a42e2bb4c59/075679556424.jpg/500x500bb.jpg',
  },
  'conwaythemachine::otis': {
    id: '6826458152', title: 'OTIS', artist: 'Conway the Machine', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/c8/e7/f5/c8e7f5e2-600b-3568-7c6a-b7d74ae09f32/8721639421845.png/500x500bb.jpg',
  },
  'trivium::crowninthegrave': {
    id: '6818635321', title: 'Crown In The Grave', artist: 'Trivium', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/43/b7/ce/43b7ce91-a19e-454e-208d-7ad7ceff459e/075679558688.jpg/500x500bb.jpg',
  },
  'iza::zaza': {
    id: '6831860219', title: 'ZAZA', artist: 'IZA', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/d1/e1/07/d1e1078d-ee86-8ca9-4236-da4a93964fc2/1200220455881.jpg/500x500bb.jpg',
  },
  'toroymoi::unusua': {
    id: '6823370459', title: 'Unusua', artist: 'Toro y Moi', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/42/0d/42/420d42e6-04cc-3588-be3e-aa58f9c1e03b/193436491488_TyMUnusuax.jpg/500x500bb.jpg',
  },
  // New Releases for 2026-12-11. All pinned on release day. Justice's score
  // has two uploads: this is the 51-track one (the other lacks "My Only
  // Vice"). Wale's is the explicit deluxe, everything is a lot (still), not
  // 2025's everything is a lot. or the clean upload (6845219086).
  'justice::grandtheftautovioriginalscore': {
    id: '6844984231', title: 'Grand Theft Auto VI: Original Score', artist: 'Justice', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/26/d4/e7/26d4e790-b43a-8ad9-9e1f-4b392e7a2ae5/5056556193326_cover.jpg/500x500bb.jpg',
  },
  'kidcudirager::visionsinthenight': {
    id: '6843135946', title: 'VISIONS IN THE NIGHT', artist: 'Kid Cudi & RAGER', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/9b/bb/b7/9bbbb77a-2a75-c05f-15ef-5481ae465c8b/1200220597154.jpg/500x500bb.jpg',
  },
  'alansilvestri::avengersdoomsdayoriginalmotionpicturesoundtrack': {
    id: '6844787605', title: 'Avengers: Doomsday (Original Motion Picture Soundtrack)', artist: 'Alan Silvestri', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/a7/3f/69/a73f69fc-f9d7-ca87-5a27-98390dc561f5/26UM1IM56958.rgb.jpg/500x500bb.jpg',
  },
  'wale::everythingisalotstilldeluxe': {
    id: '6845209959', title: 'everything is a lot (still). [Deluxe]', artist: 'Wale', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/c9/31/f2/c931f26c-764d-700f-6852-54c0e1c9b182/26UM1IM55245.rgb.jpg/500x500bb.jpg',
  },
  // New Releases for 2026-12-04. All pinned on release day: Slayyyter's
  // wor$t man in america is out as an expanded WOR$T GIRL IN AMERICA (23
  // tracks), so search could pick March's 14-track original; the other three
  // are pinned so search can't pick a single or a duplicate upload.
  'dontoliver::nitrous': {
    id: '6842594048', title: 'NITROUS', artist: 'Don Toliver', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/a3/87/aa/a387aaf2-367f-5445-1196-5ae316b7eba4/075679547279.jpg/500x500bb.jpg',
  },
  'slayyyter::wortgirlinamericawortmaninamerica': {
    id: '6818244685', title: 'WOR$T GIRL IN AMERICA / wor$t man in america', artist: 'Slayyyter', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/36/31/c0/3631c09b-428c-59d9-f2a0-7b93ff0d24a2/196874787007.jpg/500x500bb.jpg',
  },
  '2chainz::playazonlyliveonce': {
    id: '6829967567', title: 'Playaz Only Live Once', artist: '2 Chainz', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/d0/66/c0/d066c0a3-6d8e-b13c-55d6-8ca7bd7a5a54/199316846348_cover.jpg/500x500bb.jpg',
  },
  'soak::decembers': {
    id: '6810744638', title: 'decembers', artist: 'SOAK', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/26/d4/97/26d497f4-6c61-c629-e089-0fc231cf0f85/191402060676.png/500x500bb.jpg',
  },
  // New Releases for 2026-11-27. 6LACK and Molly Santana weren't in Apple's
  // search index yet; o\i and Ed Maverick's Vol. II were, but are pinned so
  // search can't pick a single or Vol. I instead.
  '6lack::vault6ep': {
    id: '6836598663', title: 'Vault 6 - EP', artist: '6LACK', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/50/f5/5d/50f55dcf-8741-5345-b52e-54aef9f20daf/26UM1IM46954.rgb.jpg/500x500bb.jpg',
  },
  'petergabriel::oi': {
    id: '6818148729', title: 'o\\i', artist: 'Peter Gabriel', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/58/df/92/58df923b-ea4e-b9d6-65d4-fcaa57013812/PG24_PeterGabriel_OI_3000pxls.jpg/500x500bb.jpg',
  },
  'mollysantana::blackpunk': {
    id: '6837459760', title: 'Black Punk', artist: 'Molly Santana', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/8d/91/e8/8d91e8bd-5ed0-ae13-cc19-5c35a1d02676/196874977132.jpg/500x500bb.jpg',
  },
  'edmaverick::sinaguaesrutayermavolii': {
    id: '6837373563', title: 'Sin Agua Es Ruta Yerma (Vol. II)', artist: 'Ed Maverick', year: 2026,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/62/ca/06/62ca06f6-1034-c932-8145-d1d288dea180/26UM1IM33914.rgb.jpg/500x500bb.jpg',
  },
  '高中正義::therainbowgoblins': {
    id: '1444174484', title: '虹伝説 -The Rainbow Goblins-', artist: '高中正義', year: 1981,
    aliases: ['Masayoshi Takanaka', 'Niji Densetsu'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/a2/33/3b/a2333b15-c21e-7979-cfd0-5e42c2fa362d/00602498911693.rgb.jpg/500x500bb.jpg',
  },
  '高中正義::superstudiolive': {
    id: '910928809', title: 'SUPER STUDIO LIVE!', artist: '高中正義', year: 1980,
    aliases: ['Masayoshi Takanaka'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music5/v4/4b/61/be/4b61beb4-d52e-6f62-387e-fdf3fb3f6e36/SUPER_STUDIO_LIVE_mid.jpg/500x500bb.jpg',
  },
  '高中正義::夏道': {
    id: '1793109857', title: '夏道', artist: '高中正義', year: 2009,
    aliases: ['Masayoshi Takanaka', 'Natsumichi'],
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/db/9f/d4/db9fd471-7d57-cb46-4007-1cdaa24c0f40/199066487341.jpg/500x500bb.jpg',
  },
  'fabrifibra::applausiperfibraep': {
    id: '1445125411', title: 'Applausi Per Fibra - EP', artist: 'Fabri Fibra', year: 2006,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/2b/8e/98/2b8e9884-c957-42f0-b7a8-ce4ff3c84597/00602498780053.rgb.jpg/500x500bb.jpg',
  },
  'fabrifibra::chivuoleesserefabrifibra': {
    id: '1442532919', title: 'Chi Vuole Essere Fabri Fibra ?', artist: 'Fabri Fibra', year: 2009,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/ad/1e/08/ad1e085d-b976-9a79-7a0a-b5e715bd2854/00602527028484.rgb.jpg/500x500bb.jpg',
  },
  'verdena::wow': {
    id: '1442395552', title: 'Wow', artist: 'Verdena', year: 2011,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/36/60/e4/3660e4dd-deec-01e5-06a0-ef5fef98a0f7/00602527613536.rgb.jpg/500x500bb.jpg',
  },
  'verdena::ilsuicidiodeisamurai': {
    id: '1443998256', title: 'Il suicidio dei samurai', artist: 'Verdena', year: 2004,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/3b/89/63/3b8963c0-9cce-03f6-14e9-bb95139fbb62/00602498159446.rgb.jpg/500x500bb.jpg',
  },
  'verdena::valvonautaep': {
    id: '1445115972', title: 'Valvonauta - EP', artist: 'Verdena', year: 1999,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/26/6f/06/266f0624-448b-83c9-5def-62174f80906e/00602527483245.rgb.jpg/500x500bb.jpg',
  },
  'verdena::vibaep': {
    id: '1443377495', title: 'Viba - EP', artist: 'Verdena', year: 2000,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/da/24/40/da24404d-90cc-aed6-8858-47d38c7fc438/00602527483252.rgb.jpg/500x500bb.jpg',
  },
  'verdena::spacemanep': {
    id: '1442490156', title: 'Spaceman - EP', artist: 'Verdena', year: 2001,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/fd/f1/d7/fdf1d78a-42ca-2b6c-abf9-6f92d970a9bb/00602527483269.rgb.jpg/500x500bb.jpg',
  },
  'verdena::miamisafariep': {
    id: '1445119582', title: 'Miami safari - EP', artist: 'Verdena', year: 2002,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/62/ec/89/62ec89c9-3c88-a05b-c7ba-f91075c2cc37/00731458897927.rgb.jpg/500x500bb.jpg',
  },
  'verdena::lunaep': {
    id: '1445134816', title: 'Luna - EP', artist: 'Verdena', year: 2004,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/e0/37/02/e03702dd-d905-140e-1646-98d71052f2fa/00602498159460.rgb.jpg/500x500bb.jpg',
  },
  'verdena::canosep': {
    id: '1443332712', title: 'Canos - EP', artist: 'Verdena', year: 2007,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/9c/14/b3/9c14b339-53a4-f094-90ea-4ab04b8ba091/00602517390287.rgb.jpg/500x500bb.jpg',
  },
  'verdena::splitep': {
    id: '1444586649', title: 'Split - EP', artist: 'Verdena', year: 2016,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/37/7d/ef/377defa0-e34c-1941-b909-254ce2b2f734/00602557116946.rgb.jpg/500x500bb.jpg',
  },
  'jorgebenjor::forabruta': {
    id: '1402139880', title: 'Força Bruta', artist: 'Jorge Ben Jor', year: 1970,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/bf/13/b2/bf13b2eb-a141-f0d2-4a8f-76448b17163e/18UMGIM38575.rgb.jpg/500x500bb.jpg',
  },  // "¡" keys to nothing, so without the alias a search for "kiki" misses it.
  'nimo::kk': {
    id: '1440890163', title: 'K¡K¡', artist: 'Nimo', year: 2017,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/a1/a4/4a/a1a44a74-792d-bbe8-d0db-7c9e6e36a499/00602557584561.rgb.jpg/500x500bb.jpg',
    aliases: ['KiKi'],
  },
  // Only the Deluxe exists on Apple Music, so the plain title resolves to it too.
  'haftbefehl::russischroulettedeluxe': {
    id: '1443215360', title: 'Russisch Roulette (Deluxe)', artist: 'Haftbefehl', year: 2014,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/eb/95/15/eb9515b2-1535-4e74-ea52-b5b4f12b3009/00602547098498.rgb.jpg/500x500bb.jpg',
  },
  'bloque::hombretierrayalma': {
    id: '256078220', title: 'Hombre, Tierra y Alma', artist: 'Bloque', year: 1979,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/2f/d3/58/mzi.gvtugzgg.jpg/500x500bb.jpg',
  },
  'haftbefehl::russischroulette': {
    id: '1443215360', title: 'Russisch Roulette (Deluxe)', artist: 'Haftbefehl', year: 2014,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/eb/95/15/eb9515b2-1535-4e74-ea52-b5b4f12b3009/00602547098498.rgb.jpg/500x500bb.jpg',
  },
  // Reggae genre list (2026-10-25). Apple's search ranks Legend above the
  // studio albums, so plain Exodus and Uprising both resolved to it.
  'bobmarleythewailers::exodus': {
    id: '1625213430', title: 'Exodus (2013 Remaster)', artist: 'Bob Marley & The Wailers', year: 1977,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/23/fa/f8/23faf820-c4fa-2bf1-d672-846971f5cf5c/06UMGIM31355.rgb.jpg/500x500bb.jpg',
  },
  'bobmarleythewailers::rastamanvibration': {
    id: '1440858988', title: 'Rastaman Vibration (2013 Remaster)', artist: 'Bob Marley & The Wailers', year: 1976,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/eb/62/b5/eb62b5e3-2c34-bd7f-dc88-c509c3914068/06UMGIM07210.rgb.jpg/500x500bb.jpg',
  },
  // The 1970s decade list credits plain "Bob Marley" — Exodus landed on
  // Exodus 40 and Rastaman Vibration on the One Love film soundtrack.
  'bobmarley::exodus': {
    id: '1625213430', title: 'Exodus (2013 Remaster)', artist: 'Bob Marley & The Wailers', year: 1977,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/23/fa/f8/23faf820-c4fa-2bf1-d672-846971f5cf5c/06UMGIM31355.rgb.jpg/500x500bb.jpg',
  },
  'bobmarley::rastamanvibration': {
    id: '1440858988', title: 'Rastaman Vibration (2013 Remaster)', artist: 'Bob Marley & The Wailers', year: 1976,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/eb/62/b5/eb62b5e3-2c34-bd7f-dc88-c509c3914068/06UMGIM07210.rgb.jpg/500x500bb.jpg',
  },
  'bobmarleythewailers::uprising': {
    id: '1740845714', title: 'Uprising', artist: 'Bob Marley & The Wailers', year: 1980,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/80/61/a5/8061a5cc-3372-7679-7396-e42e86041d21/15UMGIM05274.rgb.jpg/500x500bb.jpg',
  },
  // The album, not the 2022 Prince Jammy 12" mix single.
  'wailingsouls::firehouserock': {
    id: '383417721', title: 'Fire House Rock', artist: 'Wailing Souls', year: 1980,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/15/f7/91/15f791ad-8c25-d4f6-2fa5-e8155791bc9e/601811002162.jpg/500x500bb.jpg',
  },
  // Original-year editions, not a 1995 reissue / 2026 remaster / 30th anniversary.
  'scientist::scientificdub': {
    id: '327625871', title: 'Scientific Dub', artist: 'Scientist', year: 1981,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/05/c2/da/05c2dae0-3619-bbe1-85a1-38aeecb70446/mzi.qmbqxzyx.jpg/500x500bb.jpg',
  },
  'mightydiamonds::righttime': {
    id: '1595645083', title: 'Right Time', artist: 'Mighty Diamonds', year: 1976,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/95/0c/37/950c37ac-89d2-2d17-5b6f-1c64090992bc/cover.jpg/500x500bb.jpg',
  },
  'culture::twosevensclash': {
    id: '1565501418', title: 'Two Sevens Clash', artist: 'Culture', year: 1977,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/bc/f5/28/bcf528af-51bd-b61c-d940-e7a54ddca0fc/00016351440129_Cover.jpg/500x500bb.jpg',
  },
  // Nirvana — Bleach (1989). `us` only had the 26-track Deluxe Edition until
  // Apple added the plain 13-track album (Nov 2026), so the key was cached to
  // the deluxe and rating "Bleach" saved "Bleach (Deluxe Edition)", leaving it
  // out of the artist page's "X of Y albums". Existing deluxe logs were moved
  // to this id on 2026-11-16; "Bleach (Deluxe Edition)" itself still resolves
  // to the deluxe.
  'nirvana::bleach': {
    id: '6830857209', title: 'Bleach', artist: 'Nirvana', year: 1989,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/88/e9/cf/88e9cfd7-8e05-9419-8bdb-bb199c27f33d/098787003468.png/500x500bb.jpg',
  },
  // FKA twigs — EUSEXUA (Jan 2025, the tracklist on the vinyl and the one the
  // artist page lists). Apple also carries a second "EUSEXUA" (1852333140,
  // dated Nov 2025) that swaps four songs for Perfectly, The Dare, Got To Feel
  // and Lonely But Exciting Road. The key had been cached to that one, so
  // rating tracks on the real album logged the other, and the library entry
  // then opened a tracklist missing half the ratings. Logs were moved to this
  // id on 2026-11-19; the artist override below hides 1852333140 from search.
  'fkatwigs::eusexua': {
    id: '1767658574', title: 'EUSEXUA', artist: 'FKA twigs', year: 2025,
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/ae/c8/24/aec824cf-8748-fb40-12c8-b7fb69a5ffe3/075679634382.jpg/500x500bb.jpg',
  },
};

// Albums Listend carries itself (manualAlbums.js) pin exactly like the
// us-unlicensed ones — without this, resolving one by title+artist would fall
// through to an Apple Music search and land on a compilation instead.
for (const a of MANUAL_ALBUMS) {
  // An album inherits its artist's aliases too, so searching "GY!BE" in the
  // album tab finds their records and not just the artist.
  const artistAliases = MANUAL_ARTISTS.find(x => x.id === a.artistId)?.aliases ?? [];
  CANONICAL_ALBUM_OVERRIDES[`${normalizeKey(a.artist)}::${normalizeKey(a.title)}`] = {
    id: a.id, title: a.title, artist: a.artist, year: a.year,
    artworkUrl: a.artworkUrl, aliases: [...(a.aliases ?? []), ...artistAliases],
  };
}

async function resolveCanonicalAlbum({ title, artist, fallbackId, fallbackYear, fallbackArtworkUrl }) {
  const normalizedKey = `${normalizeKey(artist)}::${normalizeKey(title)}`;

  // Overrides are authoritative — checked, and re-upserted, ahead of the
  // Supabase cache so a bad resolution cached before this pin existed (or
  // before Apple's search ranking changes) can't shadow it indefinitely.
  const override = CANONICAL_ALBUM_OVERRIDES[normalizedKey];
  if (override) {
    const { error: upsertErr } = await supabase.from('canonical_albums').upsert({
      normalized_key: normalizedKey,
      canonical_id:   override.id,
      title:          override.title,
      artist:         override.artist,
      year:           override.year,
      artwork_url:    override.artworkUrl,
    }, { onConflict: 'normalized_key' });
    if (upsertErr) console.error('[resolveCanonicalAlbum] override upsert error:', upsertErr.message);
    return { id: override.id, title: override.title, artist: override.artist, year: override.year, artworkUrl: override.artworkUrl };
  }

  const { data: existing } = await supabase
    .from('canonical_albums')
    .select('canonical_id, title, artist, year, artwork_url')
    .eq('normalized_key', normalizedKey)
    .maybeSingle();

  // The key is title+artist only, so artists with several self-titled records
  // share one: Weezer's 2026 album is catalogued as plain "Weezer", the same
  // key its 1994 debut uses and the one Teal (2019) had been cached under —
  // so logging the new album silently wrote a Teal row instead. When the
  // caller already holds a specific catalog id whose release year disagrees
  // with the canonical pick, it's a different record, not another edition of
  // the same one: keep the caller's id. (±1 tolerates regional release dates
  // straddling New Year.)
  const yearConflicts = r =>
    fallbackId && fallbackYear && r?.year && r.id !== fallbackId && Math.abs(r.year - fallbackYear) > 1;
  const asFallback = () =>
    ({ id: fallbackId, title, artist, year: fallbackYear, artworkUrl: fallbackArtworkUrl ?? '' });

  if (existing) {
    const cached = { id: existing.canonical_id, title: existing.title, artist: existing.artist, year: existing.year, artworkUrl: existing.artwork_url };
    return yearConflicts(cached) ? asFallback() : cached;
  }

  let resolved = null;

  try {
    const q = encodeURIComponent(`${artist} ${title}`);
    const data = await amFetch(`/catalog/us/search?term=${q}&types=albums&limit=10`);
    const rawCandidates = data.results?.albums?.data ?? [];
    // Same-year candidates first (stable), so every branch below prefers the
    // record the caller actually meant when several share a title.
    const releaseYear = item => parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10);
    const candidates = fallbackYear
      ? [...rawCandidates].sort((a, b) =>
          (Math.abs(releaseYear(a) - fallbackYear) <= 1 ? 0 : 1) - (Math.abs(releaseYear(b) - fallbackYear) <= 1 ? 0 : 1))
      : rawCandidates;

    if (candidates.length > 0) {
      const nt = normalizeKey(title);
      const na = normalizeKey(artist);
      const queryHasQualifier = hasQualifier(title);

      // Unless the query itself asked for a remaster/deluxe/etc., filter those
      // out of the candidate pool first — this is what stops a plain "Dark
      // Side of the Moon" search from landing on the "50th Anniversary
      // Remastered" entry. Don't discard everything if every result happens
      // to carry a qualifier (some albums genuinely only exist that way).
      const filtered = queryHasQualifier ? candidates : candidates.filter(item => !hasQualifier(item.attributes?.name));
      const pool = filtered.length > 0 ? filtered : candidates;

      // Artist agreement is the strongest signal there is, so every
      // artist-matching branch runs before the title-only one. Getting that
      // order wrong is what sent Blood, Sweat & Tears' self-titled album to
      // Ace Hood's "Blood Sweat & Tears": the real record is catalogued as
      // "Blood, Sweat & Tears (Expanded Edition)", the qualifier filter
      // dropped it out of `pool`, and the title-only branch then handed the
      // key to a same-named album by a different artist 40 years later.
      const match =
        pool.find(item => normalizeKey(item.attributes?.name) === nt && normalizeKey(item.attributes?.artistName) === na) ??
        // Same exact-title-and-artist test against the *unfiltered* list, for
        // when the query itself was unqualified but every catalog entry for
        // it carries a qualifier.
        candidates.find(item => normalizeKey(item.attributes?.name) === nt && normalizeKey(item.attributes?.artistName) === na) ??
        // Some albums (e.g. Drake's "Take Care", or the Blood, Sweat & Tears
        // case above) only exist on the catalog as a "Deluxe"/"Anniversary"/
        // "Expanded" edition — the qualifier filter stripped that candidate
        // out of `pool` entirely. Check the unfiltered candidates for one
        // whose artist matches exactly and whose title starts with the query
        // title; requiring the exact artist match keeps this safe from false
        // positives.
        candidates.find(item => normalizeKey(item.attributes?.artistName) === na && normalizeKey(item.attributes?.name).startsWith(nt)) ??
        // Last resort before pool[0]: title matches but the artist string
        // doesn't. Legitimately needed for collaboration/credit differences
        // ("Jay-Z" vs "JAY-Z & Kanye West"), which is why it stays — but only
        // after every artist-verified option above has been ruled out.
        pool.find(item => normalizeKey(item.attributes?.name) === nt) ??
        // Apple's top hit only when the caller has nothing better. With no
        // title match it's some other record: "Lum.e For The Best - EP" put
        // Rick Ross & Pharrell's "For The Money" first, and logging the EP
        // saved that; Taake's self-titled album got a Drake single. A caller
        // holding the record's own id keeps it (the fallback below).
        (fallbackId ? null : pool[0]);

      if (match) {
        resolved = {
          id:         match.id,
          title:      match.attributes?.name       ?? title,
          artist:     match.attributes?.artistName ?? artist,
          year:       parseInt(match.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
          artworkUrl: amArtwork(match.attributes?.artwork),
        };
      }
    }
  } catch (e) {
    console.error('[resolveCanonicalAlbum] search error:', e.message);
  }

  if (!resolved) {
    resolved = { id: fallbackId, title, artist, year: fallbackYear ?? 0, artworkUrl: fallbackArtworkUrl ?? '' };
  }

  if (resolved.id) {
    const { error: upsertErr } = await supabase.from('canonical_albums').upsert({
      normalized_key: normalizedKey,
      canonical_id:   resolved.id,
      title:          resolved.title,
      artist:         resolved.artist,
      year:           resolved.year,
      artwork_url:    resolved.artworkUrl,
    }, { onConflict: 'normalized_key' });
    if (upsertErr) console.error('[resolveCanonicalAlbum] cache upsert error:', upsertErr.message);
  }

  // The pick stays cached as the key's canonical entry; this caller just
  // keeps their own, differently-dated record.
  return yearConflicts(resolved) ? asFallback() : resolved;
}

const app = express();
app.set('trust proxy', 1); // Railway sits behind a proxy
const PORT = process.env.PORT || 8080;

// ── Security headers ───────────────────────────────────────────────────────────
app.use(helmet());

// ── Rate limiting — 100 req / 15 min per IP ───────────────────────────────────
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
}));

// ── Kill switch ───────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  if (process.env.KILL_SWITCH === 'true') {
    return res.status(503).json({ error: 'The app is temporarily unavailable for maintenance.' });
  }
  next();
});

// ── Startup env check ─────────────────────────────────────────────────────────
const REQUIRED_VARS = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'LASTFM_API_KEY', 'GENIUS_ACCESS_TOKEN'];
for (const v of REQUIRED_VARS) {
  if (!process.env[v]) console.warn(`[startup] WARNING: env var ${v} is not set`);
  else console.log(`[startup] ${v}: set ✓`);
}
// Only the key's type, never its value: sb_secret = rotated key, eyJ = legacy JWT.
console.log('[startup] SUPABASE_SERVICE_KEY type:',
  process.env.SUPABASE_SERVICE_KEY?.startsWith('sb_secret_') ? 'sb_secret (new)' : 'legacy JWT (old)');

// ── In-memory response cache ───────────────────────────────────────────────────

const memCache = new Map();

const TTL_6H  = 6  * 60 * 60 * 1000;
const TTL_1H  = 1  * 60 * 60 * 1000;
const TTL_30M = 30 * 60 * 1000;
const TTL_10M = 10 * 60 * 1000;

function cacheGet(key) {
  const entry = memCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) { memCache.delete(key); return null; }
  return entry.data;
}

function cacheSet(key, data, ttlMs) {
  memCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function cacheClear(...keys) {
  if (keys.length === 0) { memCache.clear(); return; }
  for (const k of keys) memCache.delete(k);
}

// Supabase/PostgREST silently caps every response at 1000 rows regardless of
// .limit() — so any query expecting more than 1000 rows (e.g. all-time
// aggregations) must paginate with .range() or it silently drops the rest.
//
// maxPages is a runaway guard, not a limit anyone should hit. It used to be 20,
// which capped every caller at 20,000 rows — and user_albums passed that long
// ago (27,655 rated rows alone), so the all-time Discover aggregations were
// silently ranking on about three quarters of the data with no error anywhere.
// The loop stops as soon as a short page comes back, so date-filtered callers
// still make exactly the requests they did before; only the ones that genuinely
// have more rows than this see any change.
async function fetchAllRows(buildQuery, pageSize = 1000, maxPages = 200) {
  let rows = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const { data, error } = await buildQuery(from, from + pageSize - 1);
    if (error) throw error;
    rows = rows.concat(data ?? []);
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

// fetchAllRows for an `.in(column, ids)` filter over a list that can grow
// without bound. PostgREST puts the list in the URL, and past ~16 KB the
// gateway rejects the request outright — Node surfaces that as a bare
// "TypeError: fetch failed" (UND_ERR_HEADERS_OVERFLOW). 325 review target_ids
// in one week was enough to 500 /api/home/this-week on every request. Chunks
// run sequentially so a big list doesn't fan out into a burst of queries —
// or `concurrency` at a time, where someone is waiting on the answer.
async function fetchAllRowsIn(ids, buildQuery, chunkSize = 100, concurrency = 1) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += chunkSize) chunks.push(ids.slice(i, i + chunkSize));
  let rows = [];
  for (let i = 0; i < chunks.length; i += concurrency) {
    const batch = await Promise.all(chunks.slice(i, i + concurrency)
      .map(chunk => fetchAllRows((from, to) => buildQuery(chunk, from, to))));
    rows = rows.concat(...batch);
  }
  return rows;
}

// Strips accents/diacritics (e.g. "Björk" → "Bjork") so title/artist grouping
// keys aren't split just because different catalog sources spell a name
// differently.
function foldDiacritics(s) {
  return (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

// Strips a trailing parenthetical/bracketed suffix — "Album (Deluxe Edition)"
// and "Album [Remastered]" are the same record as "Album". Used both to dedupe
// a discography and to match logged albums back onto it, so an edition suffix
// on either side can't split one album's ratings across two buckets.
// A bracket at the very start is part of the title, not a suffix: without the
// lookbehind "(What's the Story) Morning Glory? [Deluxe…]" stripped to "" and
// the deluxe edition was promoted into Albums as an edition-only release.
const VARIANT_SUFFIX_RE = /(?<=\S)\s*[\(\[].*[\)\]]\s*$/i;

// Except a "(… Album)" nickname, which is the title itself: every Weezer
// self-titled record is "Weezer (Blue/Green/Red/White/Teal/Black Album)",
// and stripping that folded all six into one discography entry. Any edition
// suffix after it ("Weezer (Red Album) [Deluxe Edition]") still goes.
const NAMED_ALBUM_RE = /^.*?[\(\[]([^()\[\]]*\balbum)\s*[\)\]]/i;

// The nickname is keyed without a leading "the", so Apple's "The Beatles (The
// White Album)" and "The Beatles (White Album) (Super Deluxe…)" are one record.
const baseTitle = title => {
  const t = title ?? '';
  const named = t.match(NAMED_ALBUM_RE);
  if (named && !hasQualifier(named[1])) {
    const open = Math.max(named[0].lastIndexOf('('), named[0].lastIndexOf('['));
    const nick = named[1].trim().replace(/^the\s+/i, '');
    return `${named[0].slice(0, open).trim()} (${nick})`.toLowerCase();
  }
  return t.replace(VARIANT_SUFFIX_RE, '').trim().toLowerCase();
};

// ── CORS ───────────────────────────────────────────────────────────────────────
const ALLOWED_ORIGINS = [
  'https://listend-production.up.railway.app',
  'http://localhost:8081',
  'http://localhost:3000',
];
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Parse JSON bodies — limit raised to 10 MB to handle base64-encoded images
app.use(express.json({ limit: '10mb' }));

// Images Listend hosts itself (public/artists/…), for the few artists whose
// Apple artwork is unusable. Long cache: the files change only on deploy.
// helmet() sends Cross-Origin-Resource-Policy: same-origin, which makes browsers
// refuse these images on listend.uk profile pages (the app ignores CORP), so
// these public images opt out.
app.use('/static', (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(path.join(__dirname, 'public'), {
  maxAge: '7d',
  fallthrough: false,
}));

// Counts only — no user data — so the artist image sync can be checked without
// a secret. Declared here, below `const app`, not beside the sync itself.
app.get('/api/artist-image-sync', (req, res) => res.json(lastArtistImageSync));

// ── Auth middleware ────────────────────────────────────────────────────────────
// Verifies the Supabase JWT from the Authorization header and attaches req.user.

async function requireAuth(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }
  const { data: { user }, error } = await supabase.auth.getUser(auth.slice(7));
  if (error || !user) return res.status(401).json({ error: 'Invalid or expired token' });
  req.user = user;
  next();
}

// ── Admin middleware ───────────────────────────────────────────────────────────
// Guards ops/admin routes with a static secret sent as X-Admin-Secret header.
// Set ADMIN_SECRET in Railway env vars.

function requireAdmin(req, res, next) {
  const secret = req.headers['x-admin-secret'];
  if (!process.env.ADMIN_SECRET || secret !== process.env.ADMIN_SECRET) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
}

// ── Input sanitization helpers ────────────────────────────────────────────────

const stripHtml = v => (typeof v === 'string' ? v.replace(/<[^>]*>/g, '') : v);

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });
  next();
}

// ── GET /health ───────────────────────────────────────────────────────────────

app.get('/health', (req, res) => res.json({ ok: true }));


// ── GET /home ─────────────────────────────────────────────────────────────────

app.get('/home', async (req, res) => {
  const CACHE_KEY = 'home';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    // TODO: swap chartAlbums to a Supabase query once real user listening data exists
    const [chartData, songsRes, artistsRes] = await Promise.all([
      amFetch('/catalog/us/charts?types=albums&limit=10'),
      supabase.from('home_songs').select('*').order('updated_at', { ascending: false }).limit(10),
      supabase.from('home_artists').select('*').order('updated_at', { ascending: false }).limit(8),
    ]);

    if (songsRes.error) throw songsRes.error;
    if (artistsRes.error) throw artistsRes.error;

    const chartAlbums = (chartData?.results?.albums?.[0]?.data ?? []).map(item => {
      const attrs = item.attributes ?? {};
      return {
        id:         item.id,
        title:      attrs.name ?? '',
        artist:     attrs.artistName ?? '',
        artworkUrl: amArtwork(attrs.artwork),
        year:       parseInt(attrs.releaseDate?.slice(0, 4) ?? '0', 10),
      };
    });

    const payload = {
      albums: chartAlbums,
      songs: (songsRes.data ?? []).map(r => ({
        id: r.spotify_id,
        title: r.title,
        artist: r.artist,
        artworkUrl: r.artwork_url,
        releaseDate: r.year ? String(r.year) : undefined,
      })),
      artists: withArtistImages((artistsRes.data ?? []).map(r => ({
        id: r.spotify_id,
        name: r.name,
        artworkUrl: r.artwork_url,
        genre: r.genre ?? '',
      }))),
    };

    cacheSet(CACHE_KEY, payload, TTL_6H);
    await setCache(CACHE_KEY, payload);
    res.json(payload);
  } catch (err) {
    console.error('[/home]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /genres ───────────────────────────────────────────────────────────────

app.get('/genres', async (req, res) => {
  const CACHE_KEY = 'genres';
  const allGenreKeys = Object.keys(GENRE_ALBUMS);

  const mem = cacheGet(CACHE_KEY);
  if (mem && allGenreKeys.every(g => mem[g])) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db && allGenreKeys.every(g => db[g])) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const { data, error } = await supabase
      .from('genre_albums')
      .select('*')
      .order('genre_label');

    if (error) throw error;

    const grouped = {};
    for (const r of data ?? []) {
      if (!grouped[r.genre_label]) grouped[r.genre_label] = [];
      grouped[r.genre_label].push({
        id: r.spotify_id,
        title: r.title,
        artist: r.artist,
        artworkUrl: r.artwork_url,
        year: r.year ?? 0,
      });
    }

    // Auto-seed any genres defined in genreData.js that aren't in the DB yet.
    const missingGenres = Object.keys(GENRE_ALBUMS).filter(g => !grouped[g]);
    if (missingGenres.length > 0) {
      console.log('[/genres] auto-seeding missing genres:', missingGenres);
      // Fire-and-forget: seed in background, don't block this response.
      (async () => {
        for (const genre of missingGenres) {
          const albums = GENRE_ALBUMS[genre];
          for (let i = 0; i < albums.length; i += 4) {
            const batch = albums.slice(i, i + 4);
            await Promise.all(batch.map(async ({ artist, title }) => {
              try {
                // Same resolver as /api/admin/populate-genres — the top raw
                // search hit is often a single or remix sharing the title.
                const resolved = await resolveCanonicalAlbum({ title, artist });
                if (!resolved?.id) return;
                await supabase.from('genre_albums').upsert({
                  genre_label: genre,
                  spotify_id:  resolved.id,
                  title:       resolved.title,
                  artist:      resolved.artist,
                  artwork_url: resolved.artworkUrl,
                  year:        resolved.year,
                }, { onConflict: 'genre_label,spotify_id', ignoreDuplicates: true });
              } catch (e) {
                console.error(`[/genres] auto-seed error ${genre} — ${artist} ${title}:`, e.message);
              }
            }));
            await new Promise(r => setTimeout(r, 500));
          }
          console.log(`[/genres] auto-seeded: ${genre}`);
        }
        // Bust cache so next request picks up newly seeded genres.
        cacheClear('genres');
        await deleteCache('genres');
        cacheClear(GENRE_DECADE_CACHE_KEY);
        await deleteCache(GENRE_DECADE_CACHE_KEY);
      })();
    }

    cacheSet(CACHE_KEY, grouped, TTL_6H);
    await setCache(CACHE_KEY, grouped);
    res.json(grouped);
  } catch (err) {
    console.error('[/genres]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /decades ──────────────────────────────────────────────────────────────

app.get('/decades', async (req, res) => {
  const CACHE_KEY = 'decades';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const { data, error } = await supabase
      .from('decade_albums')
      .select('*')
      .order('decade_label');

    if (error) throw error;

    const grouped = {};
    for (const r of data ?? []) {
      if (!grouped[r.decade_label]) grouped[r.decade_label] = [];
      grouped[r.decade_label].push({
        id: r.spotify_id,
        title: r.title,
        artist: r.artist,
        artworkUrl: r.artwork_url,
        year: r.year ?? 0,
      });
    }

    cacheSet(CACHE_KEY, grouped, TTL_6H);
    await setCache(CACHE_KEY, grouped);
    res.json(grouped);
  } catch (err) {
    console.error('[/decades]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /search ───────────────────────────────────────────────────────────────

// Album search only queries the `us` storefront, so neither the non-US-licensed
// albums pinned in CANONICAL_ALBUM_OVERRIDES nor the ones Listend carries
// itself (manualAlbums.js) ever come back from it. Prepend any whose
// artist+title contains every word of the query. Applied on the way out
// (not before caching) so results cached before an override was added pick it
// up too. Accents are folded so "forca bruta" finds "Força Bruta".
const foldForMatch = s => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Keeps letters and digits of every script, so a Japanese or Cyrillic query
// still has something to match on — stripping to [a-z0-9] emptied "虹伝説" and
// no search in a non-Latin script could ever hit these albums.
const searchKey = s => foldForMatch(s).replace(/[^\p{L}\p{N}]/gu, '');

function withAlbumSearchOverrides(q, results) {
  results = results.filter(r => !REPLACED_ALBUM_IDS.has(r.id));
  const words = foldForMatch(q).split(/\s+/).map(searchKey).filter(Boolean);
  if (words.join('').length < 3) return results; // a stray letter shouldn't match every override
  // Every entry here is an album deliberately pinned because Apple's own
  // search mishandles it — off-storefront, carried by us, or (Invisible's El
  // Jardin de los Presentes) simply never returned for its own title.
  const seenIds = new Set();
  const hits = Object.values(CANONICAL_ALBUM_OVERRIDES)
    .filter(o => { if (seenIds.has(o.id)) return false; seenIds.add(o.id); return true; })
    .filter(o => {
      const haystack = searchKey(`${o.artist} ${o.title} ${(o.aliases ?? []).join(' ')}`);
      return words.every(w => haystack.includes(w));
    })
    .filter(o => !results.some(r => r.id === o.id))
    .map(o => ({ id: o.id, title: o.title, artist: o.artist, year: o.year, artworkUrl: o.artworkUrl }));
  return hits.length > 0 ? [...hits, ...results] : results;
}

// Songs from those albums, so they can be picked as a Top 5 song — the picker
// searches type=track, which only ever asked Apple, so none of them could be.
const MANUAL_TRACKS = MANUAL_ALBUMS.flatMap(a => a.tracks.map(t => ({
  id: t.id,
  title: t.title,
  artist: a.artist,
  artworkUrl: a.artworkUrl,
  releaseDate: String(a.year),
  albumTitle: a.title,
})));

function withTrackSearchOverrides(q, results) {
  const words = foldForMatch(q).split(/\s+/).map(searchKey).filter(Boolean);
  if (words.join('').length < 3) return results;
  const hits = MANUAL_TRACKS
    .filter(t => {
      // Album title included so "exmilitary beware" finds the right Beware.
      const haystack = searchKey(`${t.artist} ${t.title} ${t.albumTitle}`);
      return words.every(w => haystack.includes(w));
    })
    .filter(t => !results.some(r => r.id === t.id))
    .slice(0, 10)
    .map(({ albumTitle, ...t }) => t);
  return hits.length > 0 ? [...hits, ...results] : results;
}

// Artists whose name Apple's own search answers with somebody else. Searching
// "The Sound" returns a Christian act and three bands with longer names, while
// the post-punk band whose From the Lion's Mouth people are looking at is
// nowhere in the results — so the album page opened a stranger. Keyed by the
// exact searched name.
const ARTIST_SEARCH_PINS = {
  thesound: '201473744',   // The Sound (post-punk, Adrian Borland)
  elea: '1656811522',       // Ele A, the Italian rapper (Pixel, 26); Apple ranks a Puerto Rican act first on `us`
};

async function pinnedArtistFor(q) {
  const id = ARTIST_SEARCH_PINS[searchKey(q)];
  if (!id) return null;
  const CACHE_KEY = `pinned_artist_${id}`;
  let hit = cacheGet(CACHE_KEY) ?? await getCached(CACHE_KEY, TTL_7D);
  if (!hit) {
    try {
      const a = (await amFetch(`/catalog/us/artists/${id}`)).data?.[0];
      if (!a) return null;
      hit = {
        id,
        name: a.attributes?.name ?? '',
        genre: a.attributes?.genreNames?.[0] ?? '',
        artworkUrl: amArtwork(a.attributes?.artwork),
      };
      cacheSet(CACHE_KEY, hit, TTL_7D);
      await setCache(CACHE_KEY, hit);
    } catch (err) {
      console.warn('[/search] pinned artist lookup failed:', err.message ?? err);
      return null;
    }
  }
  return { ...hit, artworkUrl: artistImageFor(hit.id, hit.name, hit.artworkUrl) };
}

// Same idea for artists Listend carries itself (manualAlbums.js). Apple's
// artist search returns *someone* for any name — for In The Panchine it's
// Noyz Narcos, a guest on their record — and the artist page opens the first
// result, so a manual artist has to come first or the wrong page opens.
function withArtistSearchOverrides(q, results) {
  // Artist search is cached for a day, so an image override has to be applied
  // on the way out too — otherwise a cached row keeps Apple's blank square
  // until the cache expires.
  results = results.map(r => {
    const url = artistImageFor(r.id, r.name, r.artworkUrl);
    return url === r.artworkUrl ? r : { ...r, artworkUrl: url };
  });
  const words = foldForMatch(q).split(/\s+/).map(searchKey).filter(Boolean);
  if (words.join('').length < 3) return results;
  const hits = MANUAL_ARTISTS
    .filter(a => {
      const haystack = searchKey(`${a.name} ${(a.aliases ?? []).join(' ')}`);
      return words.every(w => haystack.includes(w));
    })
    .filter(a => !results.some(r => r.id === a.id))
    .map(a => ({ id: a.id, name: a.name, genre: a.genre, artworkUrl: a.artworkUrl }));
  return hits.length > 0 ? [...hits, ...results] : results;
}

// ── Search ranking ────────────────────────────────────────────────────────────
// Apple's first hit is usually right, but what follows was noise: "- Single"
// uploads and karaoke covers ahead of real records, the same song six times,
// four nameless "Drake"s. Results are re-scored on the way out from three
// signals — how well the name matches the query, Apple's own order (which
// carries its popularity), and how often Listend members have logged that
// album / artist — then near-duplicates are collapsed.

// Listend popularity: logs per album id and per artist, rebuilt every 6h.
let listendPopularity = { albums: new Map(), artists: new Map() };

async function loadListendPopularity() {
  const albums = new Map(), artists = new Map();
  try {
    for (let from = 0, page = 0; page < 200; from += 1000, page++) {
      const { data, error } = await supabase
        .from('user_albums')
        .select('spotify_id, artist')
        .not('listened_at', 'is', null)
        .order('user_id').order('spotify_id')
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) {
        if (r.spotify_id) albums.set(r.spotify_id, (albums.get(r.spotify_id) ?? 0) + 1);
        const a = searchKey(r.artist);
        if (a) artists.set(a, (artists.get(a) ?? 0) + 1);
      }
      if ((data ?? []).length < 1000) break;
    }
    listendPopularity = { albums, artists };
    console.log(`[search-popularity] ${albums.size} albums, ${artists.size} artists`);
  } catch (err) {
    console.warn('[search-popularity] load failed:', err.message ?? err);
  }
}

// Covers, karaoke and tribute uploads — real, but almost never what's wanted.
const SEARCH_JUNK = /\b(karaoke|tribute|covers?|instrumental|8[- ]?bit|lullab(y|ies)|in the style of|originally performed|made famous|kidz bop|performs|piano version|metal version)\b/i;

const cleanSearchTitle = t => stripContentTag(stripSameContentQualifier(t))
  .replace(/\s*-\s*(single|ep)\s*$/i, '')
  .replace(/\s*[([][^)\]]*[)\]]/g, '')
  .trim();

// 0–100: exact title > title starts with query > every query word somewhere
// in title + artist (so "kanye graduation" and "kanye" both land) > weak.
function searchTextScore(q, primary, secondary = '') {
  const qk = searchKey(q);
  if (!qk) return 0;
  const pk = searchKey(cleanSearchTitle(primary));
  if (pk === qk) return 100;
  if (secondary && searchKey(secondary) === qk) return 70;
  if (pk.startsWith(qk)) return 75;
  const words = foldForMatch(q).split(/\s+/).map(searchKey).filter(Boolean);
  const hay = searchKey(`${primary} ${secondary}`);
  if (words.length > 0 && words.every(w => hay.includes(w))) return 60;
  return 25;
}

// "lum.e for the best", "zhu my life remixes": the query names the artist and
// the rest of it is in the title. That's someone asking for one record, so it
// ranks just under an exact title match. Without this it only scored 60, and
// popular records that matched one word ("The Best of Talking Heads") beat it
// on Listend popularity alone.
function namesArtistAndTitle(q, title, artist) {
  const qk = searchKey(q);
  const ak = searchKey(artist);
  if (ak.length < 2 || !qk.includes(ak)) return false;
  const artistWords = new Set(foldForMatch(artist).split(/\s+/).map(searchKey).filter(Boolean));
  const rest = foldForMatch(q).split(/\s+/).map(searchKey).filter(w => w && !artistWords.has(w));
  const tk = searchKey(title.replace(/\s*-\s*(single|ep)\s*$/i, ''));
  // The title has to start with what's left, and that has to be a real word:
  // "a salty dog" leaves "a" once the band Salty Dog is taken out, and "a" is
  // somewhere in nearly every title.
  return rest.join('').length >= 3 && tk.startsWith(rest[0]) && rest.every(w => tk.includes(w));
}

const popBoost = (count, weight, cap) => Math.min(cap, weight * Math.log10(1 + (count ?? 0)));

function rankSearchResults(type, q, results) {
  const { albums, artists } = listendPopularity;
  const scored = results.map((r, rank) => {
    const appleBoost = Math.max(0, 30 - rank * 2);
    let score;
    if (type === 'album') {
      const named = namesArtistAndTitle(q, r.title, r.artist);
      const text = named ? 90 : searchTextScore(q, r.title, r.artist);
      // Popularity picks between real matches. A record that misses some of
      // the query's words only gets half of it, so it can't outrank one that
      // has them all.
      const popWeight = text >= 60 ? 1 : 0.5;
      score = text + appleBoost
        + popWeight * popBoost(albums.get(r.id), 12, 35)
        + popWeight * popBoost(artists.get(searchKey(r.artist)), 8, 25);
      // Apple labels some multi-track remix releases "- Single" too. When the
      // query names that release, it's not noise.
      if (/\s-\s*single\s*$/i.test(r.title) && !named) score -= 30;
      if (/^various artists$/i.test(r.artist ?? '')) score -= 10;
      if (SEARCH_JUNK.test(`${r.title} ${r.artist}`)) score -= 40;
    } else if (type === 'track') {
      score = searchTextScore(q, r.title, r.artist) + appleBoost
        + popBoost(artists.get(searchKey(r.artist)), 8, 20);
      if (SEARCH_JUNK.test(`${r.title} ${r.artist}`)) score -= 40;
    } else {
      const hasImage = !!artistImageFor(r.id, r.name, r.artworkUrl);
      score = searchTextScore(q, r.name) + appleBoost
        + popBoost(artists.get(searchKey(r.name)), 12, 35);
      if (!hasImage) score -= 25;
      if (SEARCH_JUNK.test(r.name)) score -= 40;
    }
    return { r, rank, score };
  });
  scored.sort((a, b) => b.score - a.score || a.rank - b.rank);

  // Collapse near-duplicates, keeping the best-scored one: the same song on
  // several releases / remasters, or several artists sharing one name (four
  // "Drake"s) — Apple's order puts the real one first, so the rest are noise.
  const seen = new Set();
  const out = [];
  for (const { r } of scored) {
    let key = null;
    if (type === 'track') key = `${normalizeKey(r.artist)}::${normalizeKey(stripSameContentQualifier(r.title))}`;
    if (type === 'artist') key = searchKey(r.name) || r.id;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(r);
  }
  return out.slice(0, 15);
}

app.get('/search', [
  query('q').trim().customSanitizer(stripHtml).isLength({ max: 200 }).withMessage('q must be 200 characters or fewer'),
  query('type').trim(),
  validate,
], async (req, res) => {
  const { q, type } = req.query;
  if (!q || !type) return res.status(400).json({ error: 'q and type are required' });
  if (!['album', 'track', 'artist'].includes(type)) {
    return res.status(400).json({ error: 'type must be album, track, or artist' });
  }

  // v2: 25 candidates per query (was 10) so ranking has something to work with.
  // v3: albums take a second page — see below.
  const CACHE_KEY = `search4:${type}:${q.trim().toLowerCase()}`;

  const withOverrides = rawResults => {
    const results = rankSearchResults(type, q, rawResults);
    return type === 'album'  ? withAlbumSearchOverrides(q, results)  :
      type === 'artist' ? withArtistSearchOverrides(q, results) :
      type === 'track'  ? withTrackSearchOverrides(q, results)  :
      results;
  };

  // The artist page navigates by name and opens the first result, so a pinned
  // artist has to lead — ahead of whatever Apple ranked first.
  const respond = async rawResults => {
    const results = withOverrides(rawResults);
    if (type !== 'artist') return res.json(results);
    const pin = await pinnedArtistFor(q);
    if (!pin) return res.json(results);
    return res.json([pin, ...results.filter(r => r.id !== pin.id)]);
  };

  const mem = cacheGet(CACHE_KEY);
  if (mem) return respond(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_10M); return respond(db); }

  try {
    const amType = type === 'album' ? 'albums' : type === 'track' ? 'songs' : 'artists';
    const url = `https://api.music.apple.com/v1/catalog/us/search?term=${encodeURIComponent(q)}&types=${amType}&limit=25`;
    const headers = { Authorization: `Bearer ${generateAppleToken()}` };
    // A title shared by dozens of minor releases buries the album people mean:
    // Apple puts The Corrs' White Light 26th for "white light", one past the
    // first page, so ranking never saw it. Albums take a second page (Apple
    // caps a page at 25); if it fails, the first page still stands.
    const [resp, page2] = await Promise.all([
      fetch(url, { headers }),
      type === 'album'
        ? fetch(`${url}&offset=25`, { headers }).then(r => (r.ok ? r.json() : null)).catch(() => null)
        : null,
    ]);
    if (!resp.ok) throw new Error(`Apple Music search → ${resp.status}`);
    const data = await resp.json();
    if (page2?.results?.albums?.data && data.results?.albums?.data) {
      data.results.albums.data = data.results.albums.data.concat(page2.results.albums.data);
    }

    const artworkUrl = raw => (raw?.url ?? '').replace('{w}x{h}', '500x500');

    let results;
    if (type === 'album') {
      const raw = (data.results?.albums?.data ?? []).map(item => ({
        id: item.id,
        title: item.attributes?.name ?? '',
        artist: item.attributes?.artistName ?? '',
        year: parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
        artworkUrl: artworkUrl(item.attributes?.artwork),
      }));

      // Collapse remaster/anniversary/reissue/explicit-tag duplicates of the
      // same album into one result (preferring the cleanest title) so
      // searching doesn't show near-duplicate entries for what's really one
      // album. Deluxe/bonus editions are left alone — those stay separately
      // searchable, since they usually carry genuinely different content.
      const groups = new Map();
      const order  = [];
      for (const album of raw) {
        const strippedTitle = stripContentTag(stripSameContentQualifier(album.title));
        const key = `${normalizeKey(album.artist)}::${normalizeKey(strippedTitle)}`;
        const existing = groups.get(key);
        if (!existing) {
          groups.set(key, album);
          order.push(key);
        } else if (editionScore(album.title) < editionScore(existing.title)) {
          groups.set(key, album); // prefer the cleaner-titled representative
        }
      }
      results = order.map(key => groups.get(key));
    } else if (type === 'track') {
      results = (data.results?.songs?.data ?? []).map(item => ({
        id: item.id,
        title: item.attributes?.name ?? '',
        artist: item.attributes?.artistName ?? '',
        artworkUrl: artworkUrl(item.attributes?.artwork),
        releaseDate: item.attributes?.releaseDate?.slice(0, 4) ?? '',
        albumTitle: item.attributes?.albumName ?? '',
        durationMs: item.attributes?.durationInMillis ?? 0,
      }));
    } else {
      results = (data.results?.artists?.data ?? []).map(item => {
        const name = item.attributes?.name ?? '';
        return {
          id: item.id,
          name,
          genre: item.attributes?.genreNames?.[0] ?? '',
          artworkUrl: artistImageFor(item.id, name, artworkUrl(item.attributes?.artwork)),
        };
      });
    }

    cacheSet(CACHE_KEY, results, TTL_10M);
    await setCache(CACHE_KEY, results);
    await respond(results);
  } catch (err) {
    console.error('[/search]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/resolve-album ─────────────────────────────────────────────────────
// Resolves title+artist to one pinned canonical Apple Music album ID. Used by
// the client (navigateToAlbum, album logging) and internally by the genre/
// decade seeding scripts, so everything agrees on the same album regardless
// of which list or screen it came from.

app.get('/api/resolve-album', [
  query('title').trim().isLength({ min: 1, max: 200 }),
  query('artist').trim().isLength({ min: 1, max: 200 }),
  query('fallbackId').optional().trim().isLength({ max: 50 }),
  query('fallbackYear').optional().trim().isLength({ max: 10 }),
  query('fallbackArtworkUrl').optional().trim().isLength({ max: 500 }),
  validate,
], async (req, res) => {
  try {
    const { title, artist, fallbackId, fallbackYear, fallbackArtworkUrl } = req.query;
    const resolved = await resolveCanonicalAlbum({
      title,
      artist,
      fallbackId:         fallbackId || undefined,
      fallbackYear:       fallbackYear ? parseInt(fallbackYear, 10) : undefined,
      fallbackArtworkUrl: fallbackArtworkUrl || undefined,
    });
    res.json(resolved);
  } catch (err) {
    console.error('[/api/resolve-album]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /discover/new-releases ────────────────────────────────────────────────
// Curated ordered list (NEW_RELEASE_ALBUMS) seeded into new_release_albums via
// /api/admin/populate-new-releases — replaces the old AM most-played chart,
// which lagged actual release dates since new albums haven't accumulated
// plays yet.

app.get('/discover/new-releases', async (req, res) => {
  const CACHE_KEY = 'discover:new-releases';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const { data, error } = await supabase
      .from('new_release_albums')
      .select('*')
      .order('position');
    if (error) throw error;

    const results = (data ?? []).map(r => ({
      id:         r.spotify_id,
      title:      r.title,
      artist:     r.artist,
      year:       r.year ?? 0,
      artworkUrl: r.artwork_url,
    }));
    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/new-releases]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /discover/popular ─────────────────────────────────────────────────────
// Hardcoded list of 48 widely-streamed albums searched via Apple Music catalog.

const POPULAR_ALBUMS = [
  { artist: 'Bad Bunny',        title: 'Un Verano Sin Ti' },
  { artist: 'The Weeknd',       title: 'Starboy' },
  { artist: 'Ed Sheeran',       title: '÷' },
  { artist: 'Olivia Rodrigo',   title: 'SOUR' },
  { artist: 'The Weeknd',       title: 'After Hours' },
  { artist: 'SZA',              title: 'SOS' },
  { artist: 'Post Malone',      title: "Hollywood's Bleeding" },
  { artist: 'Taylor Swift',     title: 'Lover' },
  { artist: 'Arctic Monkeys',   title: 'AM' },
  { artist: 'Billie Eilish',    title: 'WHEN WE ALL FALL ASLEEP, WHERE DO WE GO?' },
  { artist: 'Dua Lipa',         title: 'Future Nostalgia' },
  { artist: 'Post Malone',      title: 'beerbongs & bentleys' },
  { artist: 'XXXTENTACION',     title: '?' },
  { artist: 'Karol G',          title: 'MAÑANA SERÁ BONITO' },
  { artist: 'Bad Bunny',        title: 'YHLQMDLG' },
  { artist: 'Bruno Mars',       title: "Doo-Wops & Hooligans" },
  { artist: 'Drake',            title: 'Views' },
  { artist: 'Taylor Swift',     title: 'Midnights' },
  { artist: 'Drake',            title: 'Scorpion' },
  { artist: 'The Weeknd',       title: 'Beauty Behind The Madness' },
  { artist: 'Taylor Swift',     title: 'folklore' },
  { artist: 'Travis Scott',     title: 'ASTROWORLD' },
  { artist: 'Harry Styles',     title: 'Fine Line' },
  { artist: 'Justin Bieber',    title: 'Purpose' },
  { artist: 'Ed Sheeran',       title: 'x' },
  { artist: 'Juice WRLD',       title: 'Goodbye & Good Riddance' },
  { artist: 'Lana Del Rey',     title: 'Born to Die' },
  { artist: 'Taylor Swift',     title: 'reputation' },
  { artist: 'Lewis Capaldi',    title: 'Divinely Uninspired To A Hellish Extent' },
  { artist: 'Kendrick Lamar',   title: 'DAMN.' },
  { artist: 'Sam Smith',        title: 'In The Lonely Hour' },
  { artist: 'XXXTENTACION',     title: '17' },
  { artist: 'Billie Eilish',    title: "don't smile at me" },
  { artist: 'Taylor Swift',     title: '1989' },
  { artist: 'Ariana Grande',    title: 'thank u, next' },
  { artist: 'Harry Styles',     title: "Harry's House" },
  { artist: 'Dua Lipa',         title: 'Dua Lipa' },
  { artist: 'Imagine Dragons',  title: 'Evolve' },
  { artist: 'Post Malone',      title: 'Stoney' },
  { artist: 'Khalid',           title: 'American Teen' },
  { artist: 'Ariana Grande',    title: 'Dangerous Woman' },
  { artist: 'J Balvin',         title: 'Vibras' },
  { artist: 'Maroon 5',         title: 'V' },
  { artist: 'The Chainsmokers', title: 'Collage' },
  { artist: 'Hozier',           title: 'Hozier' },
  { artist: 'One Direction',    title: 'Midnight Memories' },
  { artist: 'Shawn Mendes',     title: 'Illuminate' },
  { artist: '21 Savage',        title: 'i am > i was' },
];

app.get('/discover/popular', async (req, res) => {
  const CACHE_KEY = 'discover:popular';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const results = [];
    const BATCH = 4, DELAY = 500;

    for (let i = 0; i < POPULAR_ALBUMS.length; i += BATCH) {
      const batch = POPULAR_ALBUMS.slice(i, i + BATCH);
      const fetched = await Promise.all(batch.map(async ({ artist, title }) => {
        try {
          const q = encodeURIComponent(`${artist} ${title}`);
          const data = await amFetch(`/catalog/us/search?types=albums&term=${q}&limit=5`);
          const albums = data?.results?.albums?.data ?? [];
          const match = albums.find(a =>
            a.attributes?.name?.toLowerCase() === title.toLowerCase()
          ) ?? albums.find(a =>
            a.attributes?.name?.toLowerCase().includes(title.toLowerCase().slice(0, 8))
          ) ?? albums[0];
          if (!match) return null;
          return {
            id:         match.id,
            title:      match.attributes?.name ?? title,
            artist:     match.attributes?.artistName ?? artist,
            year:       parseInt(match.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
            artworkUrl: amArtwork(match.attributes?.artwork),
          };
        } catch { return null; }
      }));
      results.push(...fetched.filter(Boolean));
      if (i + BATCH < POPULAR_ALBUMS.length) await new Promise(r => setTimeout(r, DELAY));
    }

    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/popular]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /discover/coming-soon ─────────────────────────────────────────────────
// Pulls Apple Music's top-pre-adds chart (covers top pre-adds, coming this week,
// coming next week, and editor's picks in one ranked feed).
// Cached 6 h in-memory, 7 days in Supabase — weekly cron busts it every Monday.

app.get('/discover/coming-soon', async (req, res) => {
  const CACHE_KEY = 'discover:coming-soon';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    // Fetch pre-adds and upcoming new releases in parallel then deduplicate.
    const [preAdds, newReleases] = await Promise.allSettled([
      amFetch('/catalog/us/charts?types=albums&chart=top-pre-adds&limit=30'),
      amFetch('/catalog/us/charts?types=albums&chart=most-played&limit=20'),
    ]);

    const normalize = item => ({
      id:         item.id,
      title:      item.attributes?.name ?? '',
      artist:     item.attributes?.artistName ?? '',
      year:       parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
      artworkUrl: amArtwork(item.attributes?.artwork),
    });

    const seen    = new Set();
    const results = [];

    const addItems = items => {
      for (const item of items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          results.push(normalize(item));
        }
      }
    };

    if (preAdds.status === 'fulfilled') {
      addItems(preAdds.value?.results?.albums?.[0]?.data ?? []);
    }
    if (newReleases.status === 'fulfilled') {
      addItems(newReleases.value?.results?.albums?.[0]?.data ?? []);
    }

    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/coming-soon]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /discover/classics ────────────────────────────────────────────────────

// 48 all-time classic albums — Apple Music catalog IDs in list order
const CLASSIC_IDS = [
  268443092,   // Kind of Blue – Miles Davis
  1538081586,  // What's Going On – Marvin Gaye
  1065973699,  // The Dark Side of the Moon – Pink Floyd
  1441164426,  // Abbey Road – The Beatles
  1440788438,  // Songs in the Key of Life – Stevie Wonder
  594061854,   // Rumours – Fleetwood Mac
  1039796877,  // The Rise and Fall of Ziggy Stardust – David Bowie
  1746833068,  // Purple Rain – Prince
  269572838,   // Thriller – Michael Jackson
  1492263092,  // Blue – Joni Mitchell
  1440851613,  // The Velvet Underground & Nico – The Velvet Underground
  1440841241,  // Pet Sounds – The Beach Boys
  684811762,   // London Calling – The Clash
  1440783617,  // Nevermind – Nirvana
  1276760743,  // The Miseducation of Lauryn Hill – Lauryn Hill
  580708175,   // Led Zeppelin IV – Led Zeppelin
  201281514,   // Highway 61 Revisited – Bob Dylan
  1440713018,  // A Love Supreme – John Coltrane
  1422677780,  // Back to Black – Amy Winehouse
  1440828886,  // To Pimp a Butterfly – Kendrick Lamar
  1097861387,  // OK Computer – Radiohead
  800092985,   // The Queen Is Dead – The Smiths
  1377813284,  // Appetite for Destruction – Guns N' Roses
  310730204,   // Born to Run – Bruce Springsteen
  324127933,   // Bridge Over Troubled Water – Simon & Garfunkel
  697194953,   // Discovery – Daft Punk
  186166282,   // Off the Wall – Michael Jackson
  1440872228,  // Exile on Main St. – The Rolling Stones
  1039798000,  // Hunky Dory – David Bowie
  1440806790,  // Innervisions – Stevie Wonder
  1441164670,  // Revolver – The Beatles
  1443155637,  // The Joshua Tree – U2
  1544303593,  // Sign o' the Times – Prince (212852926 left Apple's us catalog)
  204669326,   // Ready to Die – The Notorious B.I.G.
  1065975633,  // The Wall – Pink Floyd
  529574560,   // Graceland – Paul Simon
  357652252,   // Electric Ladyland – Jimi Hendrix
  357225315,   // Are You Experienced – Jimi Hendrix
  1440673959,  // Synchronicity – The Police
  747087657,   // Tapestry – Carole King
  1038568061,  // Horses – Patti Smith
  158320766,   // Blood on the Tracks – Bob Dylan
  1065973975,  // Wish You Were Here – Pink Floyd
  1097862870,  // Kid A – Radiohead
  662324135,   // Illmatic – Nas
  266376953,   // Is This It – The Strokes
  1440798539,  // Moving Pictures – Rush
  1440742903,  // My Beautiful Dark Twisted Fantasy – Kanye West
].join(',');

app.get('/discover/classics', async (req, res) => {
  const CACHE_KEY = 'discover:classics';

  try {
    const mem = cacheGet(CACHE_KEY);
    if (mem) return res.json(mem);

    const db = await getCached(CACHE_KEY, TTL_24H);
    if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

    const url = `https://api.music.apple.com/v1/catalog/us/albums?ids=${CLASSIC_IDS}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${generateAppleToken()}` },
    });

    const rawText = await resp.text();
    console.log(`[/discover/classics] AM status=${resp.status} body[0..200]=${rawText.slice(0, 200)}`);

    if (!resp.ok) {
      throw new Error(`Apple Music /catalog/us/albums → ${resp.status}: ${rawText.slice(0, 200)}`);
    }

    let data;
    try {
      data = JSON.parse(rawText);
    } catch (parseErr) {
      throw new Error(`Apple Music returned non-JSON (status ${resp.status}): ${rawText.slice(0, 200)}`);
    }

    const results = (data.data ?? []).map(item => ({
      id: item.id,
      title: item.attributes?.name ?? '',
      artist: item.attributes?.artistName ?? '',
      year: parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
      artworkUrl: amArtwork(item.attributes?.artwork),
    }));
    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/classics] error:', err.message ?? err);
    res.status(500).json({ error: true, message: err.message ?? 'Internal server error' });
  }
});

// ── GET /discover/top-rated ───────────────────────────────────────────────────
// Acclaimed Music aggregate top 48 albums of all time

const TOP_RATED_IDS = [
  1440841241,  // Pet Sounds – The Beach Boys
  1440783617,  // Nevermind – Nirvana
  1441164670,  // Revolver – The Beatles
  1440851613,  // The Velvet Underground & Nico – The Velvet Underground
  1538081586,  // What's Going On – Marvin Gaye
  1441164604,  // Sgt. Pepper's Lonely Hearts Club Band – The Beatles
  684811762,   // London Calling – The Clash
  1097861387,  // OK Computer – Radiohead
  178049863,   // Blonde on Blonde – Bob Dylan
  1440872228,  // Exile on Main St. – The Rolling Stones
  201281514,   // Highway 61 Revisited – Bob Dylan
  266317242,   // Never Mind the Bollocks – Sex Pistols
  1441133180,  // The Beatles (White Album) – The Beatles
  357225315,   // Are You Experienced – Jimi Hendrix
  1031002336,  // Astral Weeks – Van Morrison
  310730204,   // Born to Run – Bruce Springsteen
  1440828886,  // To Pimp a Butterfly – Kendrick Lamar
  1440837788,  // It Takes a Nation of Millions to Hold Us Back – Public Enemy
  1039796877,  // The Rise and Fall of Ziggy Stardust – David Bowie
  1441164426,  // Abbey Road – The Beatles
  1065973699,  // The Dark Side of the Moon – Pink Floyd
  158320766,   // Blood on the Tracks – Bob Dylan
  269572838,   // Thriller – Michael Jackson
  1249417623,  // Funeral – Arcade Fire
  1038568061,  // Horses – Patti Smith
  1440742903,  // My Beautiful Dark Twisted Fantasy – Kanye West
  800092985,   // The Queen Is Dead – The Smiths
  1049069472,  // Marquee Moon – Television
  268443092,   // Kind of Blue – Miles Davis
  1544303593,  // Sign o' the Times – Prince (212852926 left Apple's us catalog)
  357652252,   // Electric Ladyland – Jimi Hendrix
  1441164359,  // Rubber Soul – The Beatles
  580708175,   // Led Zeppelin IV – Led Zeppelin
  266376953,   // Is This It – The Strokes
  1097862870,  // Kid A – Radiohead
  1622368510,  // The Doors – The Doors
  300948043,   // Remain in Light – Talking Heads
  1440850317,  // Who's Next – The Who
  1500643395,  // Beggars Banquet – The Rolling Stones
  1443155637,  // The Joshua Tree – U2
  847972873,   // Ramones – Ramones
  1500642838,  // Let It Bleed – The Rolling Stones
  715864097,   // Blue Lines – Massive Attack
  1445669062,  // Live at the Apollo – James Brown
  1440788438,  // Songs in the Key of Life – Stevie Wonder
  1440949853,  // Automatic for the People – R.E.M.
  1746833068,  // Purple Rain – Prince
  1440806790,  // Innervisions – Stevie Wonder
].join(',');

app.get('/discover/top-rated', async (req, res) => {
  const CACHE_KEY = 'discover:top-rated';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const data = await amFetch(`/catalog/us/albums?ids=${TOP_RATED_IDS}`);
    const results = (data.data ?? []).map(item => ({
      id: item.id,
      title: item.attributes?.name ?? '',
      artist: item.attributes?.artistName ?? '',
      year: parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
      artworkUrl: amArtwork(item.attributes?.artwork),
    }));
    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/top-rated]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Year for a title+artist group = the one most rows agree on, not whichever row
// came first. album-detail filters community ratings by year (plus 0/null), so
// one stray row (a reissue's year, a bad import) becoming the group's year hides
// everyone else's ratings — Lift Your Skinny Fists opened as "2026" from one
// row and showed 1 rating instead of 32.
function tallyYear(counts, year) {
  if (year > 0) counts.set(year, (counts.get(year) ?? 0) + 1);
}
function mostCommonYear(counts) {
  let best = 0, bestCount = 0;
  for (const [year, count] of counts) {
    if (count > bestCount) { best = year; bestCount = count; }
  }
  return best;
}

// Grouping key for the community lists: edition tags stripped (baseTitle), so
// "good kid, m.A.A.d city", "(Deluxe)" and "(Deluxe Version)" are one album
// instead of three entries splitting its ratings/logs.
function communityAlbumKey(title, artist) {
  return `${foldDiacritics(baseTitle(title))}::${foldDiacritics(artist)}`;
}

// Which catalog entry stands for a merged group: whichever id the most rows
// use, a plain title (no edition suffix) only breaking ties. The plain title
// used to win outright, but album-detail counts ratings by exact title — one
// stray "Abbey Road" log beat 294 "Abbey Road (Remastered)" ones, and Top
// Rated opened Abbey Road showing 0 ratings.
function tallyRepresentative(reps, r) {
  const e = reps.get(r.spotify_id);
  if (e) { e.count++; if (!e.artworkUrl && r.artwork_url) e.artworkUrl = r.artwork_url; return; }
  reps.set(r.spotify_id, { id: r.spotify_id, title: r.title, artist: r.artist, artworkUrl: r.artwork_url ?? '', count: 1 });
}
function pickRepresentative(reps) {
  const plain = t => !/[\(\[]/.test(t ?? '');
  let best = null;
  for (const r of reps.values()) {
    if (!best
      || r.count > best.count
      || (r.count === best.count && plain(r.title) && !plain(best.title))) best = r;
  }
  const artworkUrl = best.artworkUrl || ([...reps.values()].find(r => r.artworkUrl)?.artworkUrl ?? '');
  return { id: best.id, title: best.title, artist: best.artist, artworkUrl };
}

// Discover's all-time album charts read every album log (~115k rows), so
// rebuilding them on request — every 30 min, whenever the cache ran out — left
// whoever opened Discover next on placeholders until it finished. Cron
// rebuilds them instead; warmChart shares one in-flight build per chart.
const chartBuilds = new Map();
function warmChart(key, compute) {
  if (!chartBuilds.has(key)) {
    chartBuilds.set(key, (async () => {
      const results = await compute();
      cacheSet(key, results, TTL_1H);
      await setCache(key, results);
      return results;
    })().finally(() => chartBuilds.delete(key)));
  }
  return chartBuilds.get(key);
}

// ── GET /api/discover/community-popular ──────────────────────────────────────
// All-time most-logged albums from real Listend user data.
// Aggregates in JS (same pattern as fetchTopAlbumsThisWeek) over up to 5000 rows.
// Cached 30 min in-memory, 30 min in Supabase — kept short because with a small
// user base, a handful of new logs/re-listens can visibly shift rank.

app.get('/api/discover/community-popular', async (req, res) => {
  const CACHE_KEY = 'discover:community-popular';
  // Up to a day old — cron rebuilds it every 30 min (see warmChart).
  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);
  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_30M); return res.json(db); }
  try {
    res.json(await warmChart(CACHE_KEY, computeCommunityPopular));
  } catch (err) {
    console.error('[/api/discover/community-popular]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

async function computeCommunityPopular() {
  const [data, relistenData] = await Promise.all([
    fetchAllRows((from, to) => supabase
      .from('user_albums')
      .select('spotify_id, user_id, title, artist, year, artwork_url')
      .not('listened_at', 'is', null)
      .range(from, to)),
    fetchAllRows((from, to) => supabase
      .from('re_listens')
      .select('spotify_id, user_id, title, artist, year, artwork_url')
      .not('listened_at', 'is', null)
      .range(from, to)),
  ]);

  // Cap each user's contribution to an album at 2 (one base log + one
  // re-listen bonus) regardless of how many times they actually re-listen —
  // otherwise a single user could spam re-listens to push an album to the
  // top on their own.
  //
  // Grouped by title (edition tags stripped) + artist rather than
  // spotify_id — the same release often gets logged under different catalog
  // IDs (reissues, remasters, deluxe editions), which used to split its
  // popularity count into separate buckets and show the album twice.
  const entries = new Map();
  const getEntry = (r) => {
    const key = communityAlbumKey(r.title, r.artist);
    let e = entries.get(key);
    if (!e) {
      e = { reps: new Map(), baseUsers: new Set(), relistenUsers: new Set(), yearCounts: new Map() };
      entries.set(key, e);
    }
    tallyRepresentative(e.reps, r);
    tallyYear(e.yearCounts, r.year);
    return e;
  };

  for (const r of (data ?? [])) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist) continue;
    getEntry(r).baseUsers.add(r.user_id);
  }
  for (const r of (relistenData ?? [])) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist) continue;
    getEntry(r).relistenUsers.add(r.user_id);
  }

  const results = Array.from(entries.values())
    .sort((a, b) => (b.baseUsers.size + b.relistenUsers.size) - (a.baseUsers.size + a.relistenUsers.size))
    .slice(0, 201)
    .map(e => ({ ...pickRepresentative(e.reps), year: mostCommonYear(e.yearCounts) }));

  return results;
}

// ── GET /api/discover/community-top-rated ────────────────────────────────────
// All-time top-rated albums from real Listend user data.
// Requires MIN_RATINGS reviews per album to appear.
// Cached 30 min in-memory, 30 min in Supabase — kept short because with a small
// user base, a handful of new ratings can visibly shift average/rank.

const MIN_RATINGS = 10;

app.get('/api/discover/community-top-rated', async (req, res) => {
  const CACHE_KEY = 'discover:community-top-rated';
  // Up to a day old — cron rebuilds it every 30 min (see warmChart).
  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);
  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_30M); return res.json(db); }
  try {
    res.json(await warmChart(CACHE_KEY, computeCommunityTopRated));
  } catch (err) {
    console.error('[/api/discover/community-top-rated]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

async function computeCommunityTopRated() {
  const data = await fetchAllRows((from, to) => supabase
    .from('user_albums')
    .select('spotify_id, user_id, title, artist, year, artwork_url, rating')
    .not('rating', 'is', null)
    .gt('rating', 0)
    .range(from, to));

  // Group by title (edition tags stripped) + artist rather than spotify_id
  // — the same release often gets logged under different catalog IDs
  // (reissues, remasters, deluxe editions), which used to split its ratings
  // into separate buckets and list the album two or three times.
  //
  // One vote per person per album: someone who rated both the plain and the
  // deluxe edition counts once, at the average of their ratings.
  const groups = new Map();
  for (const r of (data ?? [])) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist) continue;
    const key = communityAlbumKey(r.title, r.artist);
    let g = groups.get(key);
    if (!g) {
      g = { reps: new Map(), users: new Map(), yearCounts: new Map() };
      groups.set(key, g);
    }
    tallyRepresentative(g.reps, r);
    tallyYear(g.yearCounts, r.year);
    const u = g.users.get(r.user_id) ?? { sum: 0, n: 0 };
    u.sum += r.rating; u.n++;
    g.users.set(r.user_id, u);
  }
  const agg = new Map();
  for (const [key, g] of groups) {
    let totalRating = 0;
    for (const u of g.users.values()) totalRating += u.sum / u.n;
    agg.set(key, { album: pickRepresentative(g.reps), totalRating, count: g.users.size, yearCounts: g.yearCounts });
  }

  const qualifying = Array.from(agg.values()).filter(e => e.count >= MIN_RATINGS);

  // Rank on a confidence-weighted average rather than the raw one. A raw
  // average lets a barely-rated album outrank a beloved one — 10 ratings all
  // at 10 beats 80 ratings averaging 9.4, which is not what "top rated"
  // should mean. So pull every album's average toward the site-wide mean,
  // weighted by how much evidence it has: albums with many ratings barely
  // move, thinly-rated ones get pulled most of the way back.
  //
  // Same shape as IMDb's weighted rating. PRIOR_WEIGHT is "how many ratings
  // of the average album we pretend every album starts with" — at 10 it
  // roughly halves the pull once an album has 10 real ratings of its own.
  // The mean is computed from the data, not hardcoded, so it tracks as the
  // rating pool grows.
  const PRIOR_WEIGHT = 10;
  const totalRatings = qualifying.reduce((sum, e) => sum + e.count, 0);
  const globalMean = totalRatings > 0
    ? qualifying.reduce((sum, e) => sum + e.totalRating, 0) / totalRatings
    : 0;
  const weighted = (e) =>
    (e.totalRating + globalMean * PRIOR_WEIGHT) / (e.count + PRIOR_WEIGHT);

  const results = qualifying
    .sort((a, b) => weighted(b) - weighted(a))
    .slice(0, 201)
    .map(e => ({ ...e.album, year: mostCommonYear(e.yearCounts) }));

  return results;
}

// ── GET /api/discover/genre-charts + /api/discover/decade-charts ─────────────
// Discover's Genre and By Decade lists, ranked from real Listend logs instead
// of the hand-picked genreData.js / decadeData.js lists.
//
// One list per genre/decade: the CHART_LIST_SIZE most-listend albums (distinct
// people, re-listens capped at +1 per person — same count as community-popular),
// each carrying its stats so the app's Sort & Filter sheet can re-order by
// popularity or rating without another request. An album belongs to one genre
// (the primary genre most people's logs tag it with — the same rule as My
// Listend's genre filter) and one decade (its most common release year).
//
// Small genres/decades don't have CHART_LIST_SIZE albums with real signal yet,
// so the old hand-picked albums (genre_albums / decade_albums tables) fill the
// rest, after the stat-ranked ones; they drop out as real data grows.
//
// Reads every album log, so it's rebuilt by cron every 3 h (these all-time
// lists move slowly) and served from cache in between.

// User decision 2026-11-16: 102 per list for now, to be raised later.
const CHART_LIST_SIZE = 102;
// Fewer listeners than this isn't a signal — one person's log shouldn't
// outrank a hand-picked classic.
const CHART_MIN_LISTENERS = 3;
// Ratings needed before an album's average counts for the rating sort — same
// threshold as lib/communityStats.ts; under it the album reads as unrated.
const CHART_MIN_RATINGS = 5;
// Same pull-to-the-mean as Discover Highest Rated (computeCommunityTopRated).
const CHART_PRIOR_WEIGHT = 10;
const DECADE_LABELS = ['1950s', '1960s', '1970s', '1980s', '1990s', '2000s', '2010s', '2020s'];
// genre_tags says "Latin"; the genre lists (and the app's chips) key it "Reggaeton".
const CHART_GENRE_KEY = { 'Latin': 'Reggaeton' };

// Featured playlists ranked from the same pass (see STAT_PLAYLIST_IDS):
//   hidden-gems   — 5+ ratings, at most HIDDEN_GEM_MAX_LISTENERS listeners,
//                   by weighted average: loved by the few who found them.
//   new-classics  — released this year or the NEW_CLASSIC_YEARS before it,
//                   NEW_CLASSIC_MIN_RATINGS+ ratings, by weighted average.
//   most-divisive — DIVISIVE_MIN_RATINGS+ ratings, by how far people's
//                   ratings spread (standard deviation), widest first.
const STAT_PLAYLIST_SIZE = 48; // same as the hand-picked featured playlists
const HIDDEN_GEM_MAX_LISTENERS = 15;
const NEW_CLASSIC_YEARS = 2;
const NEW_CLASSIC_MIN_RATINGS = 10;
// Live records, remasters and anniversary remixes carry a new year but aren't
// new albums ("Pink Floyd at Pompeii – MCMLXXII (2025 Mix)").
const NOT_NEW_RE = /\b(live|remaster(ed)?|anniversary|\d{4} mix)\b/i;
const DIVISIVE_MIN_RATINGS = 15;
// Below this the ratings broadly agree — not divisive, however few qualify.
const DIVISIVE_MIN_SPREAD = 2;

// v2: also carries the stat-ranked featured playlists. v3: deluxe/EP fixes.
const GENRE_DECADE_CACHE_KEY = 'discover:genre-decade-charts:v5';

// ── Albums only, no greatest hits ──────────────────────────────────────────
// The Discover lists and featured playlists are album lists: no singles, no
// EPs, no greatest hits. Decided by title — Apple names singles and EPs
// "… - Single" / "… - EP". Its own isSingle/isCompilation flags were tried
// and dropped (2026-11-16): isCompilation is set on plenty of studio albums
// (Since I Left You, Veckatimest, XO, Maxinquaye, most classical recordings)
// and isSingle on one-track albums like Fishmans' Long Season. Live albums
// and deluxe editions stay — they're albums.
const SINGLE_OR_EP_RE = /\s-\s(single|ep)$|\bep\b|\be\.\s?p\./i;
const GREATEST_HITS_RE = /\b(greatest\s+hits?|best\s+of|very\s+best|the\s+essential|retrospective|golden\s+records|the\s+hits|(a|the|ultimate|definitive|hits)\s+collection|number\s+ones|#1'?s)\b|^(gold|hits)\b/i;

// Why an album doesn't belong in a playlist, or null if it does.
function playlistExclusion(album) {
  const title = album.title ?? '';
  if (SINGLE_OR_EP_RE.test(title)) return 'single or EP';
  if (GREATEST_HITS_RE.test(title)) return 'greatest hits';
  return null;
}

// What the last builds left out, for /api/discover/playlist-exclusions.
const handPickedExclusions = {};

async function computeGenreDecadeCharts() {
  const [albumRows, relistenRows, genreSeed, decadeSeed] = await Promise.all([
    fetchAllRows((from, to) => supabase
      .from('user_albums')
      .select('spotify_id, user_id, title, artist, year, artwork_url, rating, listened_at, genre_tags')
      .range(from, to)),
    fetchAllRows((from, to) => supabase
      .from('re_listens')
      .select('spotify_id, user_id, title, artist, year, artwork_url')
      .not('listened_at', 'is', null)
      .range(from, to)),
    fetchAllRows((from, to) => supabase
      .from('genre_albums')
      .select('genre_label, spotify_id, title, artist, artwork_url, year')
      .order('updated_at')
      .range(from, to)),
    fetchAllRows((from, to) => supabase
      .from('decade_albums')
      .select('decade_label, spotify_id, title, artist, artwork_url, year')
      .order('updated_at')
      .range(from, to)),
  ]);

  const entries = new Map();
  const getEntry = (r) => {
    const key = communityAlbumKey(r.title, r.artist);
    let e = entries.get(key);
    if (!e) {
      e = { reps: new Map(), baseUsers: new Set(), relistenUsers: new Set(),
            yearCounts: new Map(), genreCounts: new Map(), ratings: new Map() };
      entries.set(key, e);
    }
    return e;
  };

  for (const r of albumRows ?? []) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist) continue;
    const e = getEntry(r);
    tallyRepresentative(e.reps, r);
    tallyYear(e.yearCounts, r.year);
    if (r.listened_at) e.baseUsers.add(r.user_id);
    const g = Array.isArray(r.genre_tags) ? r.genre_tags[0] : null;
    if (g) e.genreCounts.set(g, (e.genreCounts.get(g) ?? 0) + 1);
    if (r.rating > 0) {
      // One vote per person: plain + deluxe ratings average to one.
      const u = e.ratings.get(r.user_id) ?? { sum: 0, n: 0 };
      u.sum += r.rating; u.n++;
      e.ratings.set(r.user_id, u);
    }
  }
  for (const r of relistenRows ?? []) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist) continue;
    const e = entries.get(communityAlbumKey(r.title, r.artist));
    if (e) e.relistenUsers.add(r.user_id); // a re-listen alone has no genre tags
  }

  // Fold "Album: Deluxe Subtitle" and "Album Deluxe" into "Album" when the
  // plain album is there too. baseTitle only strips bracketed editions, so
  // "Bewitched: The Goddess Edition" stayed its own album — rated only by
  // superfans, dated to the reissue, and topping New Classics.
  for (const [key, e] of [...entries]) {
    const sep = key.lastIndexOf('::');
    const title = key.slice(0, sep), artist = key.slice(sep);
    const noDeluxe = t => t.replace(/\s+deluxe(\s+(edition|version))?$/, '');
    const beforeColon = title.includes(': ') ? title.slice(0, title.indexOf(': ')) : title;
    const parents = [
      noDeluxe(title),
      beforeColon,
      noDeluxe(beforeColon), // "eternal sunshine deluxe: brighter days ahead"
    ];
    const parentKey = parents.map(t => t + artist).find(k => k !== key && entries.has(k));
    if (!parentKey) continue;
    const p = entries.get(parentKey);
    for (const [id, rep] of e.reps) {
      const pr = p.reps.get(id);
      if (pr) pr.count += rep.count; else p.reps.set(id, { ...rep });
    }
    for (const u of e.baseUsers) p.baseUsers.add(u);
    for (const u of e.relistenUsers) p.relistenUsers.add(u);
    for (const [y, n] of e.yearCounts) p.yearCounts.set(y, (p.yearCounts.get(y) ?? 0) + n);
    for (const [g, n] of e.genreCounts) p.genreCounts.set(g, (p.genreCounts.get(g) ?? 0) + n);
    for (const [u, v] of e.ratings) {
      const pu = p.ratings.get(u) ?? { sum: 0, n: 0 };
      pu.sum += v.sum; pu.n += v.n;
      p.ratings.set(u, pu);
    }
    entries.delete(key);
  }

  // Site-wide mean over albums with enough ratings, for the shrunk average.
  let meanSum = 0, meanCount = 0;
  for (const e of entries.values()) {
    if (e.ratings.size < CHART_MIN_RATINGS) continue;
    for (const u of e.ratings.values()) { meanSum += u.sum / u.n; meanCount++; }
  }
  const globalMean = meanCount > 0 ? meanSum / meanCount : 0;

  const scored = [];
  for (const [key, e] of entries) {
    if (e.reps.size === 0) continue;
    let total = 0, totalSq = 0;
    for (const u of e.ratings.values()) { const r = u.sum / u.n; total += r; totalSq += r * r; }
    const ratingCount = e.ratings.size;
    // Standard deviation of people's ratings (one vote each) — Most Divisive.
    const spread = ratingCount > 1
      ? Math.sqrt(Math.max(0, (totalSq - (total * total) / ratingCount) / (ratingCount - 1)))
      : 0;
    let genre = null, best = 0;
    for (const [g, n] of e.genreCounts) if (n > best) { genre = g; best = n; }
    const year = mostCommonYear(e.yearCounts);
    scored.push({
      key,
      genre,                                            // as tagged ("Latin")
      listKey: genre ? (CHART_GENRE_KEY[genre] ?? genre) : null, // genre list key ("Reggaeton")
      decade: year >= 1900 ? `${Math.floor(year / 10) * 10}s` : null,
      listeners: e.baseUsers.size + e.relistenUsers.size,
      ratingCount,
      spread,
      // 0 = not enough ratings to rank on (the app sorts those last).
      avgRating: ratingCount >= CHART_MIN_RATINGS
        ? Math.round(((total + globalMean * CHART_PRIOR_WEIGHT) / (ratingCount + CHART_PRIOR_WEIGHT)) * 100) / 100
        : 0,
      album: { ...pickRepresentative(e.reps), year },
    });
  }
  scored.sort((a, b) => b.listeners - a.listeners || b.avgRating - a.avgRating);

  const excluded = [];
  const isOut = (album, where) => {
    const reason = playlistExclusion(album);
    if (reason) excluded.push({ where, title: album.title, artist: album.artist, reason });
    return !!reason;
  };
  const byKey = new Map(scored.map(s => [s.key, s]));

  const toItem = (s) => ({
    ...s.album,
    genre: s.genre,
    listeners: s.listeners,
    ratingCount: s.ratingCount,
    avgRating: s.avgRating,
  });

  function build(labels, labelOf, seedRows, seedLabelField) {
    const lists = {};
    for (const label of labels) {
      const seen = new Set();
      const list = [];
      for (const s of scored) {
        if (list.length >= CHART_LIST_SIZE) break;
        if (s.listeners < CHART_MIN_LISTENERS) break; // sorted, so the rest are smaller
        if (labelOf(s) !== label) continue;
        if (isOut(s.album, label)) continue;
        seen.add(s.key);
        list.push(toItem(s));
      }
      // Hand-picked top-up — the most-listend of them first, so the ones
      // people actually play are the ones that make a nearly-full list.
      const seeds = seedRows
        .filter(r => r[seedLabelField] === label && r.spotify_id && r.title && r.artist)
        .map(r => ({ r, key: communityAlbumKey(r.title, r.artist) }))
        .map(x => ({ ...x, s: byKey.get(x.key) }))
        .sort((a, b) => (b.s?.listeners ?? 0) - (a.s?.listeners ?? 0));
      for (const { r, key, s } of seeds) {
        if (list.length >= CHART_LIST_SIZE) break;
        if (seen.has(key)) continue;
        seen.add(key);
        if (isOut({ id: r.spotify_id, title: r.title, artist: r.artist }, label)) continue;
        list.push({
          id: r.spotify_id,
          title: r.title,
          artist: r.artist,
          artworkUrl: r.artwork_url ?? '',
          year: r.year ?? 0,
          genre: s?.genre ?? null,
          listeners: s?.listeners ?? 0,
          ratingCount: s?.ratingCount ?? 0,
          avgRating: s?.avgRating ?? 0,
          handPicked: true,
        });
      }
      lists[label] = list;
    }
    return lists;
  }

  // genreData.js's genres only — genre_albums still holds rows for retired
  // labels (Soul, R&B, Rap, House) that no screen shows.
  const genreLabels = Object.keys(GENRE_ALBUMS);
  const top = (id, pred, by) => {
    const list = [];
    for (const s of scored.filter(pred).sort((a, b) => by(b) - by(a))) {
      if (list.length >= STAT_PLAYLIST_SIZE) break;
      if (!isOut(s.album, id)) list.push(toItem(s));
    }
    return list;
  };
  const newSince = new Date().getFullYear() - NEW_CLASSIC_YEARS;
  return {
    genres:  build(genreLabels, s => s.listKey, genreSeed, 'genre_label'),
    decades: build(DECADE_LABELS, s => s.decade, decadeSeed, 'decade_label'),
    excluded,
    featured: {
      'hidden-gems': top('hidden-gems',
        s => s.ratingCount >= CHART_MIN_RATINGS && s.listeners <= HIDDEN_GEM_MAX_LISTENERS,
        s => s.avgRating),
      'new-classics': top('new-classics',
        s => s.album.year >= newSince && s.ratingCount >= NEW_CLASSIC_MIN_RATINGS
          && !NOT_NEW_RE.test(s.album.title),
        s => s.avgRating),
      'most-divisive': top('most-divisive',
        s => s.ratingCount >= DIVISIVE_MIN_RATINGS && s.spread >= DIVISIVE_MIN_SPREAD,
        s => s.spread),
    },
  };
}

async function getGenreDecadeCharts() {
  const mem = cacheGet(GENRE_DECADE_CACHE_KEY);
  if (mem) return mem;
  // Up to a day old — cron rebuilds it every 3 h.
  const db = await getCached(GENRE_DECADE_CACHE_KEY, TTL_24H);
  if (db) { cacheSet(GENRE_DECADE_CACHE_KEY, db, TTL_1H); return db; }
  return warmChart(GENRE_DECADE_CACHE_KEY, computeGenreDecadeCharts);
}

// Featured playlists ranked from real logs rather than a hand-picked list.
const STAT_PLAYLIST_IDS = new Set(['hidden-gems', 'new-classics', 'most-divisive']);

// A stat-ranked playlist, topped up from its hand-picked list (if it has one)
// when there isn't enough data yet — same idea as the genre/decade lists.
async function getStatPlaylist(id) {
  const ranked = (await getGenreDecadeCharts()).featured?.[id] ?? [];
  if (ranked.length >= STAT_PLAYLIST_SIZE || !PLAYLIST_ALBUMS[id]) return ranked;
  const seen = new Set(ranked.map(a => communityAlbumKey(a.title, a.artist)));
  const topUp = (await getHandPickedPlaylist(id))
    .filter(a => a.artworkUrl && !seen.has(communityAlbumKey(a.title, a.artist)))
    .slice(0, STAT_PLAYLIST_SIZE - ranked.length)
    .map(a => ({ ...a, handPicked: true }));
  return [...ranked, ...topUp];
}

app.get('/api/discover/genre-charts', async (req, res) => {
  try {
    res.json((await getGenreDecadeCharts()).genres);
  } catch (err) {
    console.error('[/api/discover/genre-charts]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// What the album-only rule left out of the lists and playlists, and why —
// for checking it isn't dropping real albums.
app.get('/api/discover/playlist-exclusions', async (req, res) => {
  try {
    const charts = await getGenreDecadeCharts();
    res.json({ charts: charts.excluded ?? [], handPicked: handPickedExclusions });
  } catch (err) {
    console.error('[/api/discover/playlist-exclusions]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/discover/decade-charts', async (req, res) => {
  try {
    res.json((await getGenreDecadeCharts()).decades);
  } catch (err) {
    console.error('[/api/discover/decade-charts]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/discover/community-top-artists ───────────────────────────────────
// Discover's Top Artists: how widely an artist is heard on Listend, blended
// with how they're rated. It used to add up artist likes, Top 5 additions and
// every album log — one person logging a whole discography counted like a
// dozen listeners.
//
//   listeners — different people who logged an album, re-listen or song by
//               them, counted on a log scale (10 → 100 matters more than
//               500 → 590, so the biggest names don't lock the top forever).
//   rating    — those people's album ratings, one vote per person (their
//               average across the artist's albums), pulled toward the
//               site-wide mean by ARTIST_PRIOR_WEIGHT votes so a few 10/10
//               fans can't lift a niche artist.
//   score     = ln(1 + listeners) × rating
//
// No score is shown, so the rating comes straight from album logs rather than
// the per-artist Discography Score. Cached 1 h in-memory, 6 h in Supabase.

const ARTIST_PRIOR_WEIGHT = 10;
// v3: the blended ranking — a new key so the old likes/Top 5 list, cached for
// up to 6 h, wasn't served after the deploy.
const TOP_ARTISTS_KEY = 'discover:community-top-artists-v3';

app.get('/api/discover/community-top-artists', async (req, res) => {
  const CACHE_KEY = TOP_ARTISTS_KEY;

  // Image overrides run on the cached copies too, or a day-old row keeps
  // serving Apple's blank square.
  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(withArtistImages(mem));

  // Up to a day old — cron rebuilds it hourly; computing it reads every log.
  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_1H); return res.json(withArtistImages(db)); }

  try {
    res.json(withArtistImages(await refreshTopArtists()));
  } catch (err) {
    console.error('[/api/discover/community-top-artists]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

let topArtistsInflight = null;
function refreshTopArtists() {
  if (!topArtistsInflight) {
    topArtistsInflight = computeTopArtistsAllTime().finally(() => { topArtistsInflight = null; });
  }
  return topArtistsInflight;
}

async function computeTopArtistsAllTime() {
  const CACHE_KEY = TOP_ARTISTS_KEY;
  const [albumRows, relistenRows, songRows] = await Promise.all([
    fetchAllRows((from, to) => supabase.from('user_albums').select('user_id, spotify_id, artist, rating').not('listened_at', 'is', null).range(from, to)),
    fetchAllRows((from, to) => supabase.from('re_listens').select('user_id, spotify_id, artist').not('listened_at', 'is', null).range(from, to)),
    fetchAllRows((from, to) => supabase.from('song_reviews').select('user_id, album_id, artist').range(from, to)),
  ]);

  const byName = tallyArtistListeners(albumRows, relistenRows, songRows);
  for (const r of albumRows ?? []) {
    if (!(r.rating > 0)) continue;
    const e = byName.get(foldDiacritics(r.artist?.trim()));
    if (!e) continue;
    const u = e.ratings.get(r.user_id) ?? { sum: 0, n: 0 };
    u.sum += r.rating; u.n++;
    e.ratings.set(r.user_id, u);
  }

  let voteSum = 0, votes = 0;
  for (const e of byName.values()) for (const u of e.ratings.values()) { voteSum += u.sum / u.n; votes++; }
  const mean = votes > 0 ? voteSum / votes : 0;
  const score = e => {
    let sum = 0;
    for (const u of e.ratings.values()) sum += u.sum / u.n;
    return Math.log1p(e.users.size) * ((sum + mean * ARTIST_PRIOR_WEIGHT) / (e.ratings.size + ARTIST_PRIOR_WEIGHT));
  };

  const ranked = Array.from(byName.values())
    .map(e => ({ e, s: score(e) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 99)
    .map(x => x.e);

  // Apple lookups a few at a time — a cold cache is ~200 of them.
  const results = [];
  for (let i = 0; i < ranked.length; i += 8) {
    results.push(...await Promise.all(ranked.slice(i, i + 8).map(resolveLoggedArtist)));
  }

  const out = withArtistImages(results);
  cacheSet(CACHE_KEY, out, TTL_1H);
  await setCache(CACHE_KEY, out);
  return out;
}

// ── GET /api/discover/community-top-songs ─────────────────────────────────────
// All-time top songs from real Listend user data.
// Mirrors fetchTopSongsThisWeek() in lib/homeData.ts but with no date filter.
// Source: top5_changes category=songs (all-time Top 5 adds).
// Cached 1 h in-memory, 6 h in Supabase.

app.get('/api/discover/community-top-songs', async (req, res) => {
  const CACHE_KEY = 'discover:community-top-songs';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_6H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_1H); return res.json(db); }

  try {
    const data = await fetchAllRows((from, to) => supabase
      .from('top5_changes')
      .select('item_id, item_name, item_image_url')
      .eq('category', 'songs')
      .range(from, to));

    const counts = new Map();
    for (const r of (data ?? [])) {
      if (!r.item_id) continue;
      const e = counts.get(r.item_id);
      if (e) e.count++;
      else counts.set(r.item_id, {
        track: { id: r.item_id, title: r.item_name ?? '', artist: '', artworkUrl: r.item_image_url ?? '' },
        count: 1,
      });
    }

    const results = await attachSongArtists(
      Array.from(counts.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 75)
        .map(e => e.track)
    );

    cacheSet(CACHE_KEY, results, TTL_1H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/api/discover/community-top-songs]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Song charts from song logs ───────────────────────────────────────────────
// Most Listend Songs (Home, this week; Discover, all time) and Highest Rated
// Songs (Discover) — built on song_reviews the way the album charts are built
// on user_albums. They used to count Top 5 additions, which aren't listens.
//
// A song is grouped by song_key (title minus feat. credits + artist, same as the
// song page) and also across remasters and dated mixes of the same recording —
// "Oh! Darling (2019 Mix)" pools into "Oh! Darling". Mirrors the app's
// stripSameRecording in lib/songReviews.ts. One entry per person per song,
// their latest log; each song shows as its most-logged version.

const SAME_RECORDING_SONG_RE = /[([][^)\]]*\b(?:remaster(?:ed)?|anniversary|reissue|\d{4}\s+(?:stereo\s+)?(?:re)?mix(?:ed)?)\b[^)\]]*[)\]]/gi;
const SAME_RECORDING_DASH_RE = /\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|\d{4}\s+(?:stereo\s+)?(?:re)?mix)\b.*$/i;
const songChartKey = (title, artist) => {
  const t = (title ?? '')
    .replace(SAME_RECORDING_SONG_RE, '')
    .replace(SAME_RECORDING_DASH_RE, '')
    .replace(/\s*[([](feat|ft|with)\.?\s[^)\]]*[)\]]/gi, '');
  return `${foldDiacritics(t).replace(/\s+/g, ' ').trim()}|${foldDiacritics(artist ?? '').replace(/\s+/g, ' ').trim()}`;
};

// Like the album charts: a song needs this many ratings to be ranked, and its
// average is pulled toward the site-wide song mean by SONG_PRIOR_WEIGHT
// ratings' worth, so three 10s can't outrank forty ratings at 9.4.
const SONG_CHART_MIN_RATINGS = 5;
const SONG_PRIOR_WEIGHT = 5;
// One album's tracklist rated in a sitting can otherwise fill a chart.
const SONG_CHART_MAX_PER_ALBUM = 3;

async function fetchSongLogs(filter) {
  return fetchAllRows((from, to) => filter(supabase
    .from('song_reviews')
    .select('user_id, song_id, song_key, title, artist, album_id, album_title, artwork_url, duration_ms, rating, listened_at'))
    .range(from, to));
}

function rankSongs(rows, by, limit) {
  const songs = new Map();
  for (const r of rows ?? []) {
    if (!r.song_id || !r.user_id || !r.title || !r.artist) continue;
    const key = songChartKey(r.title, r.artist);
    let e = songs.get(key);
    if (!e) { e = { versions: new Map(), latest: new Map() }; songs.set(key, e); }
    const vKey = r.song_key ?? r.song_id;
    let v = e.versions.get(vKey);
    if (!v) { v = { row: r, users: new Set() }; e.versions.set(vKey, v); }
    v.users.add(r.user_id);
    // Show the album version when there is one, not the single.
    if (!v.row.album_id && r.album_id) v.row = r;
    const prev = e.latest.get(r.user_id);
    if (!prev || (r.listened_at ?? '') > (prev.listened_at ?? '')) e.latest.set(r.user_id, r);
  }

  const entries = [];
  for (const e of songs.values()) {
    let rep = null, most = -1;
    for (const v of e.versions.values()) if (v.users.size > most) { most = v.users.size; rep = v.row; }
    let sum = 0, rated = 0, lastAt = '';
    for (const l of e.latest.values()) {
      if (l.rating > 0) { sum += l.rating; rated++; }
      if ((l.listened_at ?? '') > lastAt) lastAt = l.listened_at ?? '';
    }
    entries.push({
      track: {
        id: rep.song_id,
        title: rep.title ?? '',
        artist: rep.artist ?? '',
        artworkUrl: rep.artwork_url ?? '',
        albumId: rep.album_id ?? undefined,
        albumTitle: rep.album_title ?? undefined,
        durationMs: rep.duration_ms ?? undefined,
      },
      album: `${foldDiacritics(rep.album_title ?? rep.song_id)}|${foldDiacritics(rep.artist ?? '')}`,
      listens: e.latest.size, sum, rated, lastAt,
    });
  }

  let ranked;
  if (by === 'rating') {
    const qualifying = entries.filter(e => e.rated >= SONG_CHART_MIN_RATINGS);
    const n = qualifying.reduce((a, e) => a + e.rated, 0);
    const mean = n > 0 ? qualifying.reduce((a, e) => a + e.sum, 0) / n : 0;
    const weighted = e => (e.sum + mean * SONG_PRIOR_WEIGHT) / (e.rated + SONG_PRIOR_WEIGHT);
    ranked = qualifying.sort((a, b) => weighted(b) - weighted(a) || b.rated - a.rated);
  } else {
    // Equal counts → the one logged most recently first.
    ranked = entries.sort((a, b) => b.listens - a.listens || b.lastAt.localeCompare(a.lastAt));
  }

  const perAlbum = new Map();
  const out = [];
  for (const e of ranked) {
    const n = perAlbum.get(e.album) ?? 0;
    if (n >= SONG_CHART_MAX_PER_ALBUM) continue;
    perAlbum.set(e.album, n + 1);
    out.push(e.track);
    if (out.length >= limit) break;
  }
  return out;
}

// ── GET /api/discover/community-most-listend-songs ───────────────────────────
// ── GET /api/discover/community-highest-rated-songs ──────────────────────────
// All-time song charts. Building them reads every song log (~30k rows, ~20 s),
// and Discover waits for all its sections, so a cold request stalled the whole
// tab. Both charts come from one read, refreshed by cron every 30 min; the
// routes answer from cache (up to a day old) and only compute if there's none.

const SONG_CHART_KEYS = {
  listens: 'discover:community-most-listend-songs',
  rating:  'discover:community-highest-rated-songs',
};
let songChartsInflight = null;

function refreshSongCharts() {
  if (!songChartsInflight) {
    songChartsInflight = (async () => {
      const rows = await fetchSongLogs(q => q.not('listened_at', 'is', null));
      const charts = { listens: rankSongs(rows, 'listens', 75), rating: rankSongs(rows, 'rating', 75) };
      for (const [by, key] of Object.entries(SONG_CHART_KEYS)) {
        cacheSet(key, charts[by], TTL_1H);
        await setCache(key, charts[by]);
      }
      return charts;
    })().finally(() => { songChartsInflight = null; });
  }
  return songChartsInflight;
}

for (const [path, by] of [
  ['/api/discover/community-most-listend-songs', 'listens'],
  ['/api/discover/community-highest-rated-songs', 'rating'],
]) {
  app.get(path, async (req, res) => {
    const CACHE_KEY = SONG_CHART_KEYS[by];
    const mem = cacheGet(CACHE_KEY);
    if (mem) return res.json(mem);
    const db = await getCached(CACHE_KEY, TTL_24H);
    if (db) { cacheSet(CACHE_KEY, db, TTL_30M); return res.json(db); }
    try {
      res.json((await refreshSongCharts())[by]);
    } catch (err) {
      console.error(`[${path}]`, err.message ?? err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });
}

// ── GET /api/home/this-week ──────────────────────────────────────────────────
// The four "This Week" home sections (top albums / songs / artists / popular
// reviews), computed server-side over a rolling 7-day window and cached, so the
// app no longer pulls ~2,000 raw rows per client and de-dupes them on-device
// every time the Home tab gains focus. Mirrors the four fetch*ThisWeek()
// functions that used to live in the app's lib/homeData.ts.
//
// The heavy aggregation is cached (10 min in-memory + Supabase). The only
// per-request work is subtracting the caller's own like from each popular
// review's likeCount — the app adds it back client-side from its own optimistic
// `likedReviews` set, so the cached payload must exclude it.

const HOME_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Listend is young and growing fast, so a raw "most logged this week" chart is
// mostly the classics every new user logs first (OK Computer, Graduation…).
// Lead with what's new instead: alternate blocks of 5 recent releases (this
// year's and last year's, so the new slots don't empty out on 1 January) with
// 5 from the overall chart. Each album shows once, and when the recent list
// runs out the overall chart fills the rest.
const NEW_RELEASE_BLOCK = 5;

function interleaveNewReleases(ranked, limit) {
  const thisYear = new Date().getUTCFullYear();
  const recent = ranked.filter(a => a.year >= thisYear - 1);
  const used = new Set();
  const out = [];
  let ri = 0, ai = 0;
  const takeBlock = (list, i) => {
    for (let n = 0; n < NEW_RELEASE_BLOCK && i < list.length && out.length < limit; i++) {
      if (used.has(list[i])) continue;
      used.add(list[i]);
      out.push(list[i]);
      n++;
    }
    return i;
  };
  while (out.length < limit && (ri < recent.length || ai < ranked.length)) {
    ri = takeBlock(recent, ri);
    ai = takeBlock(ranked, ai);
  }
  return out;
}

async function computeTopAlbumsThisWeek(since) {
  const [data, relistenData] = await Promise.all([
    fetchAllRows((from, to) => supabase
      .from('user_albums')
      .select('spotify_id, user_id, title, artist, year, artwork_url')
      .gte('listened_at', since)
      .range(from, to)),
    fetchAllRows((from, to) => supabase
      .from('re_listens')
      .select('spotify_id, user_id, title, artist, year, artwork_url')
      .gte('listened_at', since)
      .range(from, to)),
  ]);

  const entries = new Map();
  const getEntry = (r) => {
    const key = `${foldDiacritics(r.title)}::${foldDiacritics(r.artist)}`;
    let e = entries.get(key);
    if (!e) {
      e = { album: { id: r.spotify_id, title: r.title ?? '', artist: r.artist ?? '', year: 0, artworkUrl: r.artwork_url ?? '' }, baseUsers: new Set(), relistenUsers: new Set(), yearCounts: new Map() };
      entries.set(key, e);
    } else if (!e.album.artworkUrl && r.artwork_url) {
      e.album.artworkUrl = r.artwork_url;
    }
    tallyYear(e.yearCounts, r.year);
    return e;
  };

  for (const r of (data ?? [])) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist) continue;
    getEntry(r).baseUsers.add(r.user_id);
  }
  for (const r of (relistenData ?? [])) {
    if (!r.spotify_id || !r.user_id || !r.title || !r.artist) continue;
    getEntry(r).relistenUsers.add(r.user_id);
  }

  const ranked = Array.from(entries.values())
    .sort((a, b) => (b.baseUsers.size + b.relistenUsers.size) - (a.baseUsers.size + a.relistenUsers.size))
    .map(e => ({ ...e.album, year: mostCommonYear(e.yearCounts) }));
  return interleaveNewReleases(ranked, 51);
}

async function computeTopSongsThisWeek(since) {
  const rows = await fetchSongLogs(q => q.gte('listened_at', since));
  return rankSongs(rows, 'listens', 21);
}

// Most Listend Artists This Week: how many different people logged anything
// by the artist in the window — an album, a re-listen or a song — one per
// person however much they logged. It used to add up artist likes, Top 5
// additions and every album log, so one person logging a whole discography
// counted like a dozen listeners, and song logs didn't count at all.
//
// Logs only store the artist's name, so each ranked artist is identified
// through one of the albums people logged (Apple's album → artist link), not
// a name search — a search opened whichever same-named artist ranked first.
async function computeTopArtistsThisWeek(since) {
  const [albumRows, relistenRows, songRows] = await Promise.all([
    fetchAllRows((from, to) => supabase.from('user_albums').select('user_id, spotify_id, artist').gte('listened_at', since).range(from, to)),
    fetchAllRows((from, to) => supabase.from('re_listens').select('user_id, spotify_id, artist').gte('listened_at', since).range(from, to)),
    fetchAllRows((from, to) => supabase.from('song_reviews').select('user_id, album_id, artist').gte('listened_at', since).range(from, to)),
  ]);

  const ranked = Array.from(tallyArtistListeners(albumRows, relistenRows, songRows).values())
    .sort((a, b) => b.users.size - a.users.size)
    .slice(0, 21);
  return Promise.all(ranked.map(resolveLoggedArtist));
}

// Artist name → { name, users (distinct people who logged anything by them),
// albums (album id → log count, for identifying them), ratings (filled by the
// caller) } from album, re-listen and song logs.
function tallyArtistListeners(albumRows, relistenRows, songRows) {
  const byName = new Map();
  const add = (userId, artist, albumId) => {
    const name = artist?.trim();
    const key = foldDiacritics(name);
    if (!userId || !key) return;
    let e = byName.get(key);
    if (!e) { e = { name, users: new Set(), albums: new Map(), ratings: new Map() }; byName.set(key, e); }
    e.users.add(userId);
    if (albumId) e.albums.set(albumId, (e.albums.get(albumId) ?? 0) + 1);
  };
  for (const r of albumRows ?? [])    add(r.user_id, r.artist, r.spotify_id);
  for (const r of relistenRows ?? []) add(r.user_id, r.artist, r.spotify_id);
  for (const r of songRows ?? [])     add(r.user_id, r.artist, r.album_id);
  return byName;
}

// Logs only store the artist's name, so identify the artist through the album
// most people logged (Apple's album → artist link) rather than a name search,
// which opens whichever same-named artist ranks first. The search is only the
// fallback for an artist with no usable album.
async function resolveLoggedArtist(e) {
  // Logged one of our own albums by an artist of the same name: that artist
  // is in the manual catalogue because Apple doesn't carry them (Godspeed
  // You! Black Emperor), and the Apple artist of that name has no photo.
  const key = foldDiacritics(e.name);
  for (const id of e.albums.keys()) {
    const manual = String(id).startsWith('lst-') && manualAlbumById(id)?.artistId;
    const artist = manual && manualArtistById(manual);
    if (artist && foldDiacritics(artist.name) === key) {
      return { id: artist.id, name: e.name, genre: artist.genre ?? '', artworkUrl: artist.artworkUrl ?? '' };
    }
  }

  const albumId = [...e.albums.entries()]
    .filter(([id]) => !String(id).startsWith('lst-'))
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  let info = null;
  try {
    if (albumId) {
      const credit = pickAlbumArtist(await albumArtists(albumId), e.name);
      if (credit?.id) info = await artistInfo(credit.id);
    }
  } catch { /* fall through to the name search */ }
  if (!info) {
    try {
      const data = await amFetch(`/catalog/us/search?term=${encodeURIComponent(e.name)}&types=artists&limit=1`);
      const hit = data?.results?.artists?.data?.[0];
      if (hit?.id) info = { id: hit.id, artworkUrl: artistImageFor(hit.id, e.name, (hit.attributes?.artwork?.url ?? '').replace('{w}x{h}', '500x500')) };
    } catch { /* keep the bare name */ }
  }
  return {
    id: info?.id ?? `name:${foldDiacritics(e.name)}`,
    name: e.name,
    genre: '',
    artworkUrl: info?.artworkUrl ?? '',
  };
}

// Review like/comment target_ids come in two shapes: `{userId}_{spotifyId}` for
// an original log, and `relisten_{userId}_{spotifyId}_{listenedAt}` for a review
// written on a re-listen. Naively splitting on the first "_" turns the latter
// into userId "relisten", which Postgres rejects as a uuid (22P02) — one such
// like used to reject the whole `.in('user_id', …)` query, which threw and 500'd
// this entire endpoint. Anything that doesn't parse to a real uuid is dropped.
const REVIEW_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseReviewTargetId(targetId) {
  if (targetId.startsWith('relisten_')) {
    const rest       = targetId.slice('relisten_'.length);
    const userId     = rest.slice(0, 36);
    const tail       = rest.slice(37);
    const idx        = tail.indexOf('_');
    if (idx === -1) return null;
    const spotifyId  = tail.slice(0, idx);
    const listenedAt = tail.slice(idx + 1);
    if (!REVIEW_UUID_RE.test(userId) || !spotifyId || !listenedAt) return null;
    return { targetId, userId, spotifyId, listenedAt };
  }
  const idx = targetId.indexOf('_');
  if (idx === -1) return null;
  const userId    = targetId.slice(0, idx);
  const spotifyId = targetId.slice(idx + 1);
  if (!REVIEW_UUID_RE.test(userId) || !spotifyId) return null;
  return { targetId, userId, spotifyId, listenedAt: null };
}

// Popular Reviews only considers reviews written within this window.
const POPULAR_REVIEW_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
// Reviews rated this or lower (out of 10) are left out of Popular Reviews.
const POPULAR_REVIEW_LOW_RATING_MAX = 3;
// What one person commenting is worth next to one like. Comments are counted
// per *person*, not per message, and the author's own replies don't count, so a
// long back-and-forth between the reviewer and a friend adds 0.5, not 10+.
const POPULAR_REVIEW_COMMENTER_WEIGHT = 0.5;

// Popular = likes + distinct commenters *received* this week (see weight above;
// the author's own likes/comments never count), among reviews written in the
// last two weeks. Returned likeCount is the review's all-time total MINUS the
// caller's own like (subtracted per-request in the route, not here).

async function computePopularReviewsThisWeek(since) {
  const reviewCutoff = Date.now() - POPULAR_REVIEW_MAX_AGE_MS;
  const [likeRows, commentRows] = await Promise.all([
    fetchAllRows((from, to) => supabase.from('likes').select('target_id, user_id').eq('target_type', 'review').gte('created_at', since).range(from, to)),
    fetchAllRows((from, to) => supabase.from('review_comments').select('review_id, user_id').gte('created_at', since).range(from, to)),
  ]);

  // Who engaged, per review — the author is filtered out once we know who they are.
  const weeklyLikers = new Map();
  for (const l of (likeRows ?? [])) {
    if (!weeklyLikers.has(l.target_id)) weeklyLikers.set(l.target_id, new Set());
    weeklyLikers.get(l.target_id).add(l.user_id);
  }
  const weeklyCommenters = new Map();
  for (const c of (commentRows ?? [])) {
    if (!weeklyCommenters.has(c.review_id)) weeklyCommenters.set(c.review_id, new Set());
    weeklyCommenters.get(c.review_id).add(c.user_id);
  }
  const othersIn = (set, authorId) => set ? [...set].filter(u => u !== authorId).length : 0;

  const candidateIds = new Set([...weeklyLikers.keys(), ...weeklyCommenters.keys()]);
  if (candidateIds.size === 0) return [];

  const totalLikeRows = await fetchAllRowsIn([...candidateIds], (ids, from, to) => supabase
    .from('likes')
    .select('target_id')
    .eq('target_type', 'review')
    .in('target_id', ids)
    .range(from, to));

  const likeCounts = new Map();
  for (const l of (totalLikeRows ?? [])) likeCounts.set(l.target_id, (likeCounts.get(l.target_id) ?? 0) + 1);

  // Weekly comments decide ranking, but the card shows the all-time total —
  // same as likes. Showing only this week's comments made a review with older
  // comments read "0 comments" on the card, then "2" once opened.
  const totalCommentRows = await fetchAllRowsIn([...candidateIds], (ids, from, to) => supabase
    .from('review_comments')
    .select('review_id')
    .in('review_id', ids)
    .range(from, to));

  const totalCommentCounts = new Map();
  for (const c of (totalCommentRows ?? [])) totalCommentCounts.set(c.review_id, (totalCommentCounts.get(c.review_id) ?? 0) + 1);

  const pairs = Array.from(candidateIds)
    .map(parseReviewTargetId)
    .filter(Boolean);
  if (pairs.length === 0) return [];

  const userIds    = [...new Set(pairs.map(p => p.userId))];
  const spotifyIds = [...new Set(pairs.map(p => p.spotifyId))];

  // Chunked by user, so each user's re-listens land in one chunk and the
  // newest-first order the "latest re-listen" maps below rely on still holds.
  const [reviewRows, relistenRows, profiles] = await Promise.all([
    fetchAllRowsIn(userIds, (ids, from, to) => supabase
      .from('user_albums')
      .select('user_id, spotify_id, title, artist, year, artwork_url, rating, review, is_relistened, created_at')
      .in('user_id', ids)
      .in('spotify_id', spotifyIds)
      .range(from, to)),
    fetchAllRowsIn(userIds, (ids, from, to) => supabase
      .from('re_listens')
      .select('user_id, spotify_id, title, artist, year, artwork_url, rating, review, listened_at, created_at')
      .in('user_id', ids)
      .in('spotify_id', spotifyIds)
      .order('listened_at', { ascending: false })
      .range(from, to)),
    fetchAllRowsIn(userIds, (ids, from, to) => supabase.from('profiles').select('id, username, display_name, avatar_url, is_pro, is_private').in('id', ids).range(from, to)),
  ]);

  // Popular Reviews is one cached list shown to everyone, so a private
  // account's reviews never appear in it — not even to their followers.
  const privateUserIds = new Set((profiles ?? []).filter(p => p.is_private).map(p => p.id));

  const rowMap = new Map();
  for (const r of (reviewRows ?? [])) rowMap.set(`${r.user_id}_${r.spotify_id}`, r);

  const latestReListenRating = new Map();
  const latestReListenReview = new Map();
  const latestReListenReviewAt = new Map();
  // Also keyed by the exact re-listen target_id, so a like on one specific
  // re-listen review resolves to that re-listen's own rating/review.
  const reListenMap = new Map();
  for (const rl of (relistenRows ?? [])) {
    const key = `${rl.user_id}_${rl.spotify_id}`;
    if (!latestReListenRating.has(key) && rl.rating) latestReListenRating.set(key, rl.rating);
    if (!latestReListenReview.has(key) && rl.review) {
      latestReListenReview.set(key, rl.review);
      latestReListenReviewAt.set(key, rl.created_at);
    }
    reListenMap.set(`relisten_${key}_${rl.listened_at}`, rl);
  }
  const profileMap = new Map((profiles ?? []).map(p => [p.id, {
    username:  p.username ?? null,
    // What the app actually renders: the real "@handle", or their display name
    // when the account never picked one. Sent alongside username so older app
    // builds, which only read username, are unaffected.
    handle:    handleOrName(p.username, p.display_name, p.id),
    avatarUrl: p.avatar_url ?? null,
    isPro:     !!p.is_pro,
  }]));

  const reviews = [];
  for (const { targetId, userId, spotifyId, listenedAt } of pairs) {
    if (privateUserIds.has(userId)) continue;
    const weeklyScore = othersIn(weeklyLikers.get(targetId), userId)
      + POPULAR_REVIEW_COMMENTER_WEIGHT * othersIn(weeklyCommenters.get(targetId), userId);
    // Only the author engaged (e.g. replying in their own thread) — not popular.
    if (weeklyScore <= 0) continue;
    const baseKey = `${userId}_${spotifyId}`;
    const base    = rowMap.get(baseKey);
    const rl      = listenedAt ? reListenMap.get(targetId) : undefined;
    if (!base && !rl) continue;
    const review = listenedAt
      ? (rl?.review ?? '')
      : ((base.is_relistened ? latestReListenReview.get(baseKey) : undefined) ?? base.review ?? '');
    if (!review) continue;
    // Only reviews written in the last two weeks qualify, so a handful of old
    // reviews can't camp at the top just because they're the most seen.
    const writtenAt = listenedAt
      ? rl?.created_at
      : (base.is_relistened && latestReListenReview.has(baseKey) ? latestReListenReviewAt.get(baseKey) : base.created_at);
    if (!writtenAt || Date.parse(writtenAt) < reviewCutoff) continue;
    const rating = listenedAt
      ? (rl?.rating ?? 0)
      : ((base.is_relistened ? latestReListenRating.get(baseKey) : undefined) ?? base.rating ?? 0);
    // Home doesn't lead with takedowns: rated 1–3 is left out of this row (still
    // shown everywhere else). 0 means unrated, which still qualifies.
    if (rating >= 1 && rating <= POPULAR_REVIEW_LOW_RATING_MAX) continue;
    const r = base ?? rl;
    const prof = profileMap.get(userId);
    reviews.push({
      id: targetId,
      userId,
      username: prof?.username ?? 'user',
      handle: prof?.handle ?? 'User',
      avatarUrl: prof?.avatarUrl ?? null,
      isPro: prof?.isPro ?? false,
      albumTitle: r.title ?? '',
      albumArtist: r.artist ?? '',
      albumYear: String(r.year ?? ''),
      artworkUrl: r.artwork_url ?? '',
      rating,
      review,
      likeCount: likeCounts.get(targetId) ?? 0,
      commentCount: totalCommentCounts.get(targetId) ?? 0,
      weeklyScore,
      writtenAt,
    });
  }

  // Equal engagement → newer review first.
  reviews.sort((a, b) => (b.weeklyScore - a.weeklyScore) || (Date.parse(b.writtenAt) - Date.parse(a.writtenAt)));
  return reviews.slice(0, 30).map(({ weeklyScore, writtenAt, ...r }) => r);
}

async function computeHomeThisWeek() {
  const since = new Date(Date.now() - HOME_WEEK_MS).toISOString();
  const [albums, songs, artists, popularReviews] = await Promise.all([
    computeTopAlbumsThisWeek(since),
    computeTopSongsThisWeek(since),
    computeTopArtistsThisWeek(since),
    computePopularReviewsThisWeek(since),
  ]);
  return { albums, songs, artists, popularReviews };
}

app.get('/api/home/this-week', async (req, res) => {
  const CACHE_KEY = 'home:this-week';
  const rawUserId = typeof req.query.userId === 'string' ? req.query.userId : '';
  const userId = /^[0-9a-f-]{36}$/i.test(rawUserId) ? rawUserId : null;

  try {
    let base = cacheGet(CACHE_KEY);
    if (!base) {
      base = await getCached(CACHE_KEY, TTL_10M);
      if (base) cacheSet(CACHE_KEY, base, TTL_10M);
    }
    if (!base) {
      base = await computeHomeThisWeek();
      cacheSet(CACHE_KEY, base, TTL_10M);
      await setCache(CACHE_KEY, base);
    }
    // Overrides on the way out, so a cached payload can't serve a blank image.
    if (base?.artists) base = { ...base, artists: withArtistImages(base.artists) };

    let popularReviews = base.popularReviews ?? [];
    if (userId && popularReviews.length) {
      const ids = popularReviews.map(r => r.id);
      const { data: mine } = await supabase
        .from('likes')
        .select('target_id')
        .eq('target_type', 'review')
        .eq('user_id', userId)
        .in('target_id', ids);
      const mineSet = new Set((mine ?? []).map(l => l.target_id));
      if (mineSet.size) {
        popularReviews = popularReviews.map(r =>
          mineSet.has(r.id) ? { ...r, likeCount: Math.max(0, (r.likeCount ?? 0) - 1) } : r);
      }
    }

    res.json({ ...base, popularReviews });
  } catch (err) {
    console.error('[/api/home/this-week]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/album-reviews ────────────────────────────────────────────────────
// Every Listend review of one album, with reviewer profile, like and comment
// counts already joined. album-detail used to build this on the phone: every
// user_albums row for the title, then chunked profile / comment / like lookups
// over all of them — 3–4 round trips and ~8 requests each on Graduation (738
// logs) before a single review showed. One cached request instead.
//
// Matched by title + year like the app always has (never spotify_id — users'
// stored ids diverge), accepting year 0/null from old logs — and pooled across
// editions that are the same recording: the plain title, its remasters, dated
// new mixes, anniversary editions and reissues ("Abbey Road (Remastered)" +
// "(2019 Mix)" + "(Remastered 2009)"). Deluxe editions carry other tracks and
// stay separate. One entry per user, their latest log of any of them.
//
// Private accounts: their reviews only go to themselves and their followers
// (the service key skips RLS, so this is enforced here), but their ratings
// still count anonymously in `ratings` — same rule as album_community_ratings. The base list is shared across viewers and cached briefly;
// the caller's own liked flags are read fresh so their recent likes never show
// stale. Past a minute the cached list is still served at once while a fresh
// one is built in the background, so only the first viewer of an album in half
// an hour waits for the build.
const ALBUM_REVIEWS_FRESH_MS = 60 * 1000;
const ALBUM_REVIEWS_STALE_MS = 30 * 60 * 1000;
const ALBUM_REVIEWS_MAX_ENTRIES = 300;   // Graduation's list is ~250 KB
// 150 review ids ≈ 8.5 KB of URL — well under the ~16 KB gateway limit, and
// half the sequential round trips of the default 100.
const ALBUM_REVIEWS_CHUNK = 150;
// Chunks in flight at once per lookup — Graduation's 784 reviewers were six
// sequential round trips each for profiles, comments and likes.
const ALBUM_REVIEWS_CONCURRENCY = 3;

// key → data, fresh for a minute; up to half an hour old it's served at once
// while a rebuild runs in the background. allowStale: false waits for fresh.
function createAlbumCache(label) {
  const entries = new Map();   // key → { data, at }, oldest first
  const inflight = new Map();
  return (key, compute, { allowStale = true } = {}) => {
    const entry = entries.get(key);
    const age = entry ? Date.now() - entry.at : Infinity;
    if (age < ALBUM_REVIEWS_FRESH_MS) return Promise.resolve(entry.data);

    let build = inflight.get(key);
    if (!build) {
      build = compute()
        .then(data => {
          entries.delete(key);
          entries.set(key, { data, at: Date.now() });
          while (entries.size > ALBUM_REVIEWS_MAX_ENTRIES) entries.delete(entries.keys().next().value);
          return data;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, build);
    }
    if (allowStale && age < ALBUM_REVIEWS_STALE_MS) {
      build.catch(err => console.error(`[${label}] refresh failed:`, err.message ?? err));
      return Promise.resolve(entry.data);
    }
    return build;
  };
}

// Two stages, cached separately. The logs — one per person, with their
// rating — are a single query and all the Ratings section needs, so
// /api/album-ratings answers from them alone. The page's ratings used to wait
// on the whole review list, whose profile / comment / like joins and the
// caller's own likes more than doubled the time before any rating showed.
// The review list is built on the same logs, shared while in flight.
const albumLogsCache    = createAlbumCache('/api/album-ratings');
const albumReviewsCache = createAlbumCache('/api/album-reviews');
const albumCacheKey = (title, year, albumId) => `${sameRecordKey(title)}::${year}::${albumId}`;

function loadAlbumLogs(title, year, albumId, opts) {
  return albumLogsCache(albumCacheKey(title, year, albumId), () => computeAlbumLogs(title, year, albumId), opts);
}

function loadAlbumReviews(title, year, albumId) {
  return albumReviewsCache(albumCacheKey(title, year, albumId), async () =>
    // Fresh logs — a list rebuilt from stale ones would lag a whole cycle.
    buildAlbumReviews(await loadAlbumLogs(title, year, albumId, { allowStale: false })));
}

const sameRecordKey = title => foldDiacritics(stripContentTag(stripSameContentQualifier(title)));

// The year is the one the page was opened with — but callers don't always
// know the album's year: the song page passes the song's (a single released
// the year before), so Revenge opened as 2016 and hid all eleven 2017 logs.
// Whatever year people logged this exact catalog id under counts too, and is
// returned as `albumYear` so the page can correct itself.
async function computeAlbumLogs(title, year, albumId) {
  const core = stripContentTag(stripSameContentQualifier(title)) || title;
  const coreKey = sameRecordKey(core);
  // The plain title plus anything suffixed "(…" or "[…"; the exact match on
  // the stripped title below decides what really belongs.
  const patterns = [core, `${core} (%`, `${core} [%`];
  const titleRows = yearFilter => Promise.all(patterns.map(pattern => fetchAllRows((from, to) => {
    let q = supabase
      .from('user_albums')
      .select('user_id, title, rating, review, listened_at, spotify_id, year')
      .ilike('title', pattern)
      .not('listened_at', 'is', null);
    if (yearFilter) q = q.or(yearFilter);
    return q.order('listened_at', { ascending: false }).range(from, to);
  }))).then(batches => batches.flat());

  // Years this exact album was logged under (by catalog id), looked up
  // alongside the title query rather than before it — only a year the opened
  // one didn't cover needs a second query. Old logs without a year (0/null)
  // always count, as they always have.
  const [idRows, openedYearRows] = await Promise.all([
    albumId
      ? fetchAllRows((from, to) => supabase
          .from('user_albums').select('year').eq('spotify_id', albumId).not('listened_at', 'is', null).range(from, to))
      : [],
    titleRows(year > 0 ? `year.eq.${year},year.is.null,year.eq.0` : null),
  ]);
  const idYearCounts = new Map();
  for (const r of idRows) if (r.year > 0) idYearCounts.set(r.year, (idYearCounts.get(r.year) ?? 0) + 1);
  const albumYear = mostCommonYear(idYearCounts) || year;
  // An opened year nobody logged this id under is the caller's guess (the
  // song's year), so it's dropped — the same list the page used to get by
  // re-requesting with the corrected year, which cost a second cold build.
  const openedYearWrong = idYearCounts.size > 0 && !idYearCounts.has(year);
  const years = new Set(idYearCounts.keys());
  if (!openedYearWrong) years.add(year);
  const extraYears = year > 0 ? [...years].filter(y => y !== year) : [];
  const allRows = (extraYears.length
    ? openedYearRows.concat(await titleRows(`year.in.(${extraYears.join(',')})`))
    : openedYearRows
  ).filter(r => year <= 0 || !(r.year > 0) || years.has(r.year));

  const byRow = new Map();
  for (const r of allRows) {
    if (sameRecordKey(r.title) !== coreKey) continue;
    byRow.set(`${r.user_id}_${r.spotify_id}_${r.listened_at}`, r);
  }
  const logs = [...byRow.values()].sort((a, b) => Date.parse(b.listened_at) - Date.parse(a.listened_at));

  const seen = new Set();
  const rows = [];
  for (const r of logs) {
    if (seen.has(r.user_id)) continue;
    seen.add(r.user_id);
    rows.push(r);
  }
  return { rows, albumYear };
}

async function buildAlbumReviews({ rows, albumYear }) {
  if (rows.length === 0) return { reviews: [], likers: {}, albumYear };

  const userIds   = rows.map(r => r.user_id);
  const targetIds = rows.map(r => `${r.user_id}_${r.spotify_id}`);
  const [profiles, comments, likes] = await Promise.all([
    fetchAllRowsIn(userIds, (chunk, from, to) => supabase
      .from('profiles').select('id, username, display_name, avatar_url, is_pro, is_private').in('id', chunk).range(from, to),
      ALBUM_REVIEWS_CHUNK, ALBUM_REVIEWS_CONCURRENCY),
    fetchAllRowsIn(targetIds, (chunk, from, to) => supabase
      .from('review_comments').select('review_id').in('review_id', chunk).range(from, to),
      ALBUM_REVIEWS_CHUNK, ALBUM_REVIEWS_CONCURRENCY),
    fetchAllRowsIn(targetIds, (chunk, from, to) => supabase
      .from('likes').select('target_id, user_id').eq('target_type', 'review').in('target_id', chunk).range(from, to),
      ALBUM_REVIEWS_CHUNK, ALBUM_REVIEWS_CONCURRENCY),
  ]);

  const profileById = new Map(profiles.map(p => [p.id, p]));
  const commentCounts = new Map();
  for (const c of comments) commentCounts.set(c.review_id, (commentCounts.get(c.review_id) ?? 0) + 1);
  // Who liked each review, so a request can tell the caller's own like apart.
  const likers = {};
  for (const l of likes) (likers[l.target_id] ??= []).push(l.user_id);

  const reviews = rows.map(r => {
    const id = `${r.user_id}_${r.spotify_id}`;
    const p = profileById.get(r.user_id);
    return {
      id,
      userId:       r.user_id,
      username:     p?.username ?? r.user_id,
      displayName:  p?.display_name ?? null,
      avatarUrl:    p?.avatar_url ?? null,
      isPro:        !!p?.is_pro,
      isPrivate:    !!p?.is_private,
      rating:       r.rating ?? 0,
      text:         r.review || null,
      listenedAt:   r.listened_at,
      commentCount: commentCounts.get(id) ?? 0,
    };
  });
  return { reviews, likers, albumYear };
}

function albumQuery(req) {
  const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const year = Number.parseInt(req.query.year, 10) || 0;
  const albumId = typeof req.query.albumId === 'string' && /^[\w.-]{1,64}$/.test(req.query.albumId) ? req.query.albumId : '';
  const rawUserId = typeof req.query.userId === 'string' ? req.query.userId : '';
  const userId = /^[0-9a-f-]{36}$/i.test(rawUserId) ? rawUserId : null;
  return { title, year, albumId, userId };
}

// ── GET /api/album-ratings ────────────────────────────────────────────────────
// Just the pooled `ratings` and `albumYear` of /api/album-reviews (same
// matching, caller left out), from the logs alone — the page shows its Ratings
// section from this while the full review list is still being joined.
app.get('/api/album-ratings', async (req, res) => {
  const { title, year, albumId, userId } = albumQuery(req);
  if (!title || title.length > 300) return res.status(400).json({ error: 'title required' });

  try {
    const { rows, albumYear } = await loadAlbumLogs(title, year, albumId);
    const ratings = rows.filter(r => r.user_id !== userId && r.rating > 0).map(r => r.rating);
    res.json({ ratings, albumYear: albumYear || null });
  } catch (err) {
    console.error('[/api/album-ratings]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/album-reviews', async (req, res) => {
  const { title, year, albumId, userId } = albumQuery(req);
  // The caller's own review id (`{userId}_{albumId}`) — its like count is
  // returned separately, since the caller is left out of `reviews`.
  const ownTarget = userId && typeof req.query.ownTarget === 'string' && req.query.ownTarget.startsWith(`${userId}_`)
    ? req.query.ownTarget.slice(0, 120)
    : null;
  if (!title || title.length > 300) return res.status(400).json({ error: 'title required' });

  try {
    // The caller's own reads run alongside the shared list rather than after
    // it — in sequence they added half a second even to a cached album.
    const [base, myLikes, following] = await Promise.all([
      loadAlbumReviews(title, year, albumId),
      // The caller's liked reviews, read fresh — a like they just made must
      // not flip back for a minute because the shared list is cached.
      userId
        ? fetchAllRows((from, to) => supabase
            .from('likes').select('target_id').eq('user_id', userId).eq('target_type', 'review').range(from, to))
            .then(rows => new Set(rows.map(l => l.target_id)))
        : new Set(),
      // Whom the caller follows (accepted only — `follows` never holds
      // pending), for private reviewers' reviews.
      userId
        ? fetchAllRows((from, to) => supabase
            .from('follows').select('following_id').eq('follower_id', userId).range(from, to))
            .then(rows => new Set(rows.map(f => f.following_id)))
        : new Set(),
    ]);
    const likeState = id => {
      const others = (base.likers[id] ?? []).filter(u => u !== userId).length;
      const liked = myLikes.has(id);
      return { likeCount: others + (liked ? 1 : 0), liked };
    };

    const others = base.reviews.filter(r => r.userId !== userId);
    const reviews = others
      .filter(r => !r.isPrivate || following.has(r.userId))
      .map(({ isPrivate, ...r }) => ({ ...r, ...likeState(r.id) }));
    const ratings = others.filter(r => r.rating > 0).map(r => r.rating);

    let own = null;
    if (ownTarget) {
      if (base.likers[ownTarget] || base.reviews.some(r => r.id === ownTarget)) {
        own = { id: ownTarget, ...likeState(ownTarget) };
      } else {
        // Logged under a different album id than the shared list holds.
        const { count } = await supabase
          .from('likes').select('target_id', { count: 'exact', head: true })
          .eq('target_type', 'review').eq('target_id', ownTarget);
        own = { id: ownTarget, likeCount: count ?? 0, liked: myLikes.has(ownTarget) };
      }
    }

    res.json({ reviews, own, ratings, albumYear: base.albumYear || null });
  } catch (err) {
    console.error('[/api/album-reviews]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /discover/recommended ─────────────────────────────────────────────────

app.get('/discover/recommended', async (req, res) => {
  const CACHE_KEY = 'discover:recommended';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const data = await amFetch('/catalog/us/charts?types=albums&chart=most-played&limit=30');
    const results = (data.results?.albums?.[0]?.data ?? []).map(item => ({
      id: item.id,
      title: item.attributes?.name ?? '',
      artist: item.attributes?.artistName ?? '',
      year: parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
      artworkUrl: amArtwork(item.attributes?.artwork),
    }));
    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/recommended]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /discover/top-artists ─────────────────────────────────────────────────
// Hardcoded 48 all-time most popular artists searched via Apple Music catalog.

const TOP_ARTIST_NAMES = [
  'The Beatles', 'Michael Jackson', 'Taylor Swift', 'Elvis Presley', 'Queen',
  'Drake', 'Elton John', 'Madonna', 'The Weeknd', 'Led Zeppelin',
  'Bad Bunny', 'Pink Floyd', 'Eminem', 'Rihanna', 'Ed Sheeran',
  'AC/DC', 'Rolling Stones', 'Justin Bieber', 'Whitney Houston', 'Bruno Mars',
  'Eagles', 'Beyoncé', 'Coldplay', 'Kanye West', 'Billie Eilish',
  'Ariana Grande', 'Adele', 'Metallica', 'Post Malone', 'BTS',
  'Celine Dion', 'U2', 'Garth Brooks', 'Mariah Carey', 'Kendrick Lamar',
  'Maroon 5', 'Katy Perry', 'Bob Marley', 'Fleetwood Mac', 'David Bowie',
  'Lady Gaga', 'Harry Styles', 'Linkin Park', "Guns N' Roses",
  'SZA', 'Lana Del Rey', 'Nirvana', 'Travis Scott',
];

app.get('/discover/top-artists', async (req, res) => {
  const CACHE_KEY = 'discover:top-artists';

  // This list caches for a week, so the override runs on the cached copies —
  // otherwise a changed image waits days to appear here.
  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(withArtistImages(mem));

  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(withArtistImages(db)); }

  try {
    const results = [];
    const BATCH = 4, DELAY = 500;

    for (let i = 0; i < TOP_ARTIST_NAMES.length; i += BATCH) {
      const batch = TOP_ARTIST_NAMES.slice(i, i + BATCH);
      const fetched = await Promise.all(batch.map(async (name) => {
        try {
          const q = encodeURIComponent(name);
          const data = await amFetch(`/catalog/us/search?types=artists&term=${q}&limit=3`);
          const artists = data?.results?.artists?.data ?? [];
          const match = artists.find(a =>
            a.attributes?.name?.toLowerCase() === name.toLowerCase()
          ) ?? artists[0];
          if (!match) return null;
          return {
            id:         match.id,
            name:       match.attributes?.name ?? name,
            genre:      match.attributes?.genreNames?.[0] ?? '',
            artworkUrl: artistImageFor(match.id, match.attributes?.name ?? name, amArtwork(match.attributes?.artwork)),
          };
        } catch { return null; }
      }));
      results.push(...fetched.filter(Boolean));
      if (i + BATCH < TOP_ARTIST_NAMES.length) await new Promise(r => setTimeout(r, DELAY));
    }

    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/top-artists]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /discover/top-songs ───────────────────────────────────────────────────
// Hardcoded 48 critically-acclaimed / highest-streamed songs searched via AM.

const TOP_SONGS = [
  { artist: 'The Beatles',              title: 'A Day in the Life' },
  { artist: 'Queen',                    title: 'Bohemian Rhapsody' },
  { artist: 'The Weeknd',               title: 'Blinding Lights' },
  { artist: 'Michael Jackson',          title: 'Billie Jean' },
  { artist: 'Nirvana',                  title: 'Smells Like Teen Spirit' },
  { artist: 'Aretha Franklin',          title: 'Respect' },
  { artist: 'Taylor Swift',             title: 'All Too Well (10 Minute Version) (Taylor\'s Version)' },
  { artist: 'Bob Dylan',                title: 'Like a Rolling Stone' },
  { artist: 'Ed Sheeran',               title: 'Shape of You' },
  { artist: 'Prince',                   title: 'Purple Rain' },
  { artist: 'Fleetwood Mac',            title: 'Dreams' },
  { artist: 'Beyoncé',                  title: 'Formation' },
  { artist: 'Marvin Gaye',              title: "What's Going On" },
  { artist: 'Billie Eilish',            title: 'bad guy' },
  { artist: 'Eagles',                   title: 'Hotel California' },
  { artist: 'The Rolling Stones',       title: "(I Can't Get No) Satisfaction" },
  { artist: 'Adele',                    title: 'Rolling in the Deep' },
  { artist: 'David Bowie',              title: 'Life on Mars?' },
  { artist: 'Drake',                    title: 'One Dance' },
  { artist: 'Led Zeppelin',             title: 'Stairway to Heaven' },
  { artist: 'Kendrick Lamar',           title: 'Alright' },
  { artist: 'Whitney Houston',          title: 'I Will Always Love You' },
  { artist: 'Harry Styles',             title: 'As It Was' },
  { artist: 'Pink Floyd',               title: 'Wish You Were Here' },
  { artist: 'Amy Winehouse',            title: 'Back to Black' },
  { artist: 'Outkast',                  title: 'Hey Ya!' },
  { artist: 'Bruce Springsteen',        title: 'Born to Run' },
  { artist: 'SZA',                      title: 'Kill Bill' },
  { artist: 'The Beach Boys',           title: 'God Only Knows' },
  { artist: 'Eminem',                   title: 'Lose Yourself' },
  { artist: 'Lorde',                    title: 'Royals' },
  { artist: 'Stevie Wonder',            title: 'Superstition' },
  { artist: 'Radiohead',                title: 'Paranoid Android' },
  { artist: 'Bruno Mars',               title: 'Uptown Funk' },
  { artist: 'The Killers',              title: 'Mr. Brightside' },
  { artist: 'Kate Bush',                title: 'Running Up That Hill (A Deal with God)' },
  { artist: 'Frank Ocean',              title: 'Pyramids' },
  { artist: 'Coldplay',                 title: 'Viva La Vida' },
  { artist: 'Arctic Monkeys',           title: 'Do I Wanna Know?' },
  { artist: "Guns N' Roses",            title: 'Sweet Child O\' Mine' },
  { artist: 'Rihanna',                  title: 'Umbrella' },
  { artist: 'Oasis',                    title: 'Wonderwall' },
  { artist: 'ABBA',                     title: 'Dancing Queen' },
  { artist: 'Lady Gaga',                title: 'Bad Romance' },
  { artist: 'Hozier',                   title: 'Take Me To Church' },
  { artist: 'Lana Del Rey',             title: 'Video Games' },
  { artist: 'The Police',               title: 'Every Breath You Take' },
  { artist: 'Bob Marley & The Wailers', title: 'No Woman, No Cry' },
];

app.get('/discover/top-songs', async (req, res) => {
  const CACHE_KEY = 'discover:top-songs';

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const results = [];
    const BATCH = 4, DELAY = 500;

    for (let i = 0; i < TOP_SONGS.length; i += BATCH) {
      const batch = TOP_SONGS.slice(i, i + BATCH);
      const fetched = await Promise.all(batch.map(async ({ artist, title }) => {
        try {
          const q = encodeURIComponent(`${artist} ${title}`);
          const data = await amFetch(`/catalog/us/search?types=songs&term=${q}&limit=5`);
          const songs = data?.results?.songs?.data ?? [];
          const match = songs.find(s =>
            s.attributes?.name?.toLowerCase() === title.toLowerCase()
          ) ?? songs.find(s =>
            s.attributes?.name?.toLowerCase().includes(title.toLowerCase().slice(0, 10))
          ) ?? songs[0];
          if (!match) return null;
          return {
            id:          match.id,
            title:       match.attributes?.name ?? title,
            artist:      match.attributes?.artistName ?? artist,
            artworkUrl:  amArtwork(match.attributes?.artwork),
            releaseDate: match.attributes?.releaseDate ?? '',
          };
        } catch { return null; }
      }));
      results.push(...fetched.filter(Boolean));
      if (i + BATCH < TOP_SONGS.length) await new Promise(r => setTimeout(r, DELAY));
    }

    cacheSet(CACHE_KEY, results, TTL_6H);
    await setCache(CACHE_KEY, results);
    res.json(results);
  } catch (err) {
    console.error('[/discover/top-songs]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /lastfm/artist — ?artist=<name> ───────────────────────────────────────
// Switched from path params to query params to safely handle names with /&?# etc.

app.get('/lastfm/artist', [
  query('artist').trim().customSanitizer(stripHtml).isLength({ max: 200 }).withMessage('artist must be 200 characters or fewer'),
  validate,
], async (req, res) => {
  const artistName = (req.query.artist ?? '').trim();
  const bust = req.query.bust === '1';
  if (!artistName) return res.status(400).json({ error: 'artist query param required' });

  console.log(`[/lastfm/artist] artist="${artistName}" bust=${bust} LASTFM_API_KEY=${process.env.LASTFM_API_KEY ? 'set' : 'MISSING'}`);

  const CACHE_KEY = `lastfm_artist_${artistName.toLowerCase()}`;

  if (!bust) {
    const mem = cacheGet(CACHE_KEY);
    if (mem) { console.log(`[/lastfm/artist] cache hit (memory)`); return res.json(mem); }

    const db = await getCached(CACHE_KEY, TTL_7D);
    if (db) { console.log(`[/lastfm/artist] cache hit (db)`); cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }
  }

  try {
    const url =
      `http://ws.audioscrobbler.com/2.0/?method=artist.getinfo` +
      `&artist=${encodeURIComponent(artistName)}` +
      `&api_key=${process.env.LASTFM_API_KEY}` +
      `&format=json`;

    console.log(`[/lastfm/artist] fetching Last.fm for "${artistName}"`);
    const resp = await fetch(url);
    console.log(`[/lastfm/artist] Last.fm HTTP status: ${resp.status}`);
    if (!resp.ok) throw new Error(`Last.fm artist.getinfo → ${resp.status}`);
    const json = await resp.json();
    console.log(`[/lastfm/artist] Last.fm response keys:`, Object.keys(json));

    // Error 6 is "artist not found", an ordinary outcome for a band too small
    // for Last.fm (Prozac+, Genuflexión) rather than a failure. Answer with an
    // empty payload so the page simply has no bio, instead of a 500 the artist
    // screen prints in red across the artwork.
    if (json.error === 6) {
      console.log(`[/lastfm/artist] not on Last.fm — "${artistName}"`);
      const empty = { name: artistName, listeners: 0, bio: '', tags: [], similar: [] };
      cacheSet(CACHE_KEY, empty, TTL_6H);
      return res.json(empty);
    }
    if (json.error) throw new Error(`Last.fm error ${json.error}: ${json.message}`);

    const a = json.artist;

    // Fetch Apple Music images for each similar artist — allSettled so one failure doesn't break the list
    const similarRaw = a.similar?.artist ?? [];
    const imageResults = await Promise.allSettled(
      similarRaw.map(async (s, i) => {
        const q = encodeURIComponent(s.name);
        const sr = await amFetch(`/catalog/us/search?term=${q}&types=artists&limit=1`);
        const hit = sr.results?.artists?.data?.[0];
        if (i === 0) {
          console.log(`[/lastfm/artist] first similar artist Apple Music result (${s.name}):`, JSON.stringify(hit));
        }
        const imageUrl = artistImageFor(hit?.id, s.name, amArtwork(hit?.attributes?.artwork) || null);
        console.log(`[/lastfm/artist] similar artist "${s.name}" imageUrl: ${imageUrl}`);
        return { name: s.name, url: s.url, imageUrl };
      })
    );
    const similarWithImages = imageResults.map((r, i) => {
      if (r.status === 'fulfilled') return r.value;
      console.warn(`[/lastfm/artist] Apple Music image lookup failed for "${similarRaw[i]?.name}":`, r.reason?.message);
      return { name: similarRaw[i].name, url: similarRaw[i].url, imageUrl: null };
    });

    const payload = {
      name: a.name,
      listeners: parseInt(a.stats?.listeners ?? '0', 10),
      bio: a.bio?.summary ?? '',
      tags: (a.tags?.tag ?? []).map(t => t.name),
      similar: similarWithImages,
    };

    console.log(`[/lastfm/artist] success — ${payload.listeners} listeners, ${payload.tags.length} tags, ${payload.similar.length} similar`);
    cacheSet(CACHE_KEY, payload, TTL_6H);
    await setCache(CACHE_KEY, payload);
    res.json(payload);
  } catch (err) {
    console.error('[/lastfm/artist] ERROR:', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Internal server error' });
  }
});

// ── GET /lastfm/album — ?artist=<name>&album=<name> ──────────────────────────

app.get('/lastfm/album', [
  query('artist').trim().customSanitizer(stripHtml).isLength({ max: 200 }).withMessage('artist must be 200 characters or fewer'),
  query('album').trim().customSanitizer(stripHtml).isLength({ max: 200 }).withMessage('album must be 200 characters or fewer'),
  validate,
], async (req, res) => {
  const artistName = (req.query.artist ?? '').trim();
  const albumName  = (req.query.album  ?? '').trim();
  if (!artistName || !albumName) return res.status(400).json({ error: 'artist and album query params required' });

  console.log(`[/lastfm/album] artist="${artistName}" album="${albumName}" LASTFM_API_KEY=${process.env.LASTFM_API_KEY ? 'set' : 'MISSING'}`);

  const CACHE_KEY = `lastfm_album_${artistName.toLowerCase()}_${albumName.toLowerCase()}`;

  const mem = cacheGet(CACHE_KEY);
  if (mem) { console.log(`[/lastfm/album] cache hit (memory)`); return res.json(mem); }

  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { console.log(`[/lastfm/album] cache hit (db)`); cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const lfmUrl =
      `http://ws.audioscrobbler.com/2.0/?method=album.getinfo` +
      `&artist=${encodeURIComponent(artistName)}` +
      `&album=${encodeURIComponent(albumName)}` +
      `&api_key=${process.env.LASTFM_API_KEY}` +
      `&format=json`;

    // Fire Last.fm and Genius in parallel — no need to wait for Last.fm to
    // discover it has no wiki before starting the Genius request.
    console.log(`[/lastfm/album] fetching Last.fm + Genius in parallel for "${artistName} - ${albumName}"`);
    const [lfmResp, geniusDesc] = await Promise.all([
      fetch(lfmUrl),
      fetchGeniusAlbumDescription(artistName, albumName),
    ]);

    console.log(`[/lastfm/album] Last.fm HTTP status: ${lfmResp.status}`);
    if (!lfmResp.ok) throw new Error(`Last.fm album.getinfo → ${lfmResp.status}`);
    const json = await lfmResp.json();
    if (json.error === 6) {
      console.log(`[/lastfm/album] not on Last.fm — "${artistName} - ${albumName}"`);
      const empty = { name: albumName, artist: artistName, listeners: 0, description: geniusDesc || '', tags: [] };
      cacheSet(CACHE_KEY, empty, TTL_6H);
      return res.json(empty);
    }
    if (json.error) throw new Error(`Last.fm error ${json.error}: ${json.message}`);

    const al = json.album;
    const lfmDesc = al.wiki?.summary ?? al.wiki?.content ?? '';
    const payload = {
      name: al.name,
      artist: al.artist,
      listeners: parseInt(al.listeners ?? '0', 10),
      description: lfmDesc || geniusDesc || '',
      tags: (al.tags?.tag ?? []).map(t => t.name),
    };

    console.log(`[/lastfm/album] desc source=${lfmDesc ? 'lastfm' : geniusDesc ? 'genius' : 'none'} len=${payload.description.length} listeners=${payload.listeners} tags=${payload.tags.length}`);
    cacheSet(CACHE_KEY, payload, TTL_6H);
    await setCache(CACHE_KEY, payload);
    res.json(payload);
  } catch (err) {
    console.error('[/lastfm/album] ERROR:', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Internal server error' });
  }
});

// ── GET /album-tags — Apple Music + MusicBrainz genres ───────────────────────

const MAIN_GENRES = [
  'Hip-Hop / Rap', 'Pop', 'Rock', 'Latin', 'Afrobeats',
  'R&B / Soul', 'Electronic', 'Indie / Alternative', 'Metal',
  'Country', 'Jazz', 'Classical', 'Folk / Singer-Songwriter', 'Blues', 'Reggae',
];

// Maps lowercased keyword substrings → main genre (order matters: more specific first)
const TAG_MAP = [
  // Hip-Hop / Rap
  ['hip-hop/rap',         'Hip-Hop / Rap'],
  ['hip hop',             'Hip-Hop / Rap'],
  ['hip-hop',             'Hip-Hop / Rap'],
  ['trap',                'Hip-Hop / Rap'],
  ['drill',               'Hip-Hop / Rap'],
  ['grime',               'Hip-Hop / Rap'],
  ['rap',                 'Hip-Hop / Rap'],
  // R&B / Soul — before generic 'pop' / 'rock'
  ['r&b/soul',            'R&B / Soul'],
  ['r&b',                 'R&B / Soul'],
  ['neo-soul',            'R&B / Soul'],
  ['neo soul',            'R&B / Soul'],
  ['soul',                'R&B / Soul'],
  ['motown',              'R&B / Soul'],
  ['funk',                'R&B / Soul'],
  ['gospel',              'R&B / Soul'],
  // Metal — before 'rock'
  ['metalcore',           'Metal'],
  ['heavy metal',         'Metal'],
  ['death metal',         'Metal'],
  ['black metal',         'Metal'],
  ['thrash metal',        'Metal'],
  ['doom metal',          'Metal'],
  ['nu-metal',            'Metal'],
  ['nu metal',            'Metal'],
  ['prog metal',          'Metal'],
  ['progressive metal',   'Metal'],
  ['metal',               'Metal'],
  // Indie / Alternative — before 'rock' and 'pop'
  ['singer/songwriter',   'Folk / Singer-Songwriter'],
  ['indie folk',          'Folk / Singer-Songwriter'],
  ['folk rock',           'Folk / Singer-Songwriter'],
  ['indie pop',           'Indie / Alternative'],
  ['indie rock',          'Indie / Alternative'],
  ['alternative rock',    'Indie / Alternative'],
  ['post-punk',           'Indie / Alternative'],
  ['post-rock',           'Indie / Alternative'],
  ['shoegaze',            'Indie / Alternative'],
  ['dream pop',           'Indie / Alternative'],
  ['art rock',            'Indie / Alternative'],
  ['noise rock',          'Indie / Alternative'],
  ['math rock',           'Indie / Alternative'],
  ['emo',                 'Indie / Alternative'],
  ['lo-fi',               'Indie / Alternative'],
  ['alternative',         'Indie / Alternative'],
  ['indie',               'Indie / Alternative'],
  // Rock
  ['psychedelic rock',    'Rock'],
  ['garage rock',         'Rock'],
  ['classic rock',        'Rock'],
  ['hard rock',           'Rock'],
  ['soft rock',           'Rock'],
  ['grunge',              'Rock'],
  ['rock',                'Rock'],
  // Electronic. Dancehall first: it contains 'dance'.
  ['dancehall',           'Reggae'],
  ['drum and bass',       'Electronic'],
  ['electropop',          'Pop'],
  ['synth-pop',           'Pop'],
  ['synthpop',            'Pop'],
  ['electronica',         'Electronic'],
  ['electronic',          'Electronic'],
  ['techno',              'Electronic'],
  ['house',               'Electronic'],
  ['ambient',             'Electronic'],
  ['trance',              'Electronic'],
  ['dubstep',             'Electronic'],
  ['idm',                 'Electronic'],
  ['electro',             'Electronic'],
  ['edm',                 'Electronic'],
  ['dance',               'Electronic'],
  // Pop
  ['k-pop',               'Pop'],
  ['teen pop',            'Pop'],
  ['dance pop',           'Pop'],
  ['pop',                 'Pop'],
  // Folk / Singer-Songwriter
  ['singer-songwriter',   'Folk / Singer-Songwriter'],
  ['freak folk',          'Folk / Singer-Songwriter'],
  ['new folk',            'Folk / Singer-Songwriter'],
  ['acoustic',            'Folk / Singer-Songwriter'],
  ['folk',                'Folk / Singer-Songwriter'],
  // Country
  ['bluegrass',           'Country'],
  ['americana',           'Country'],
  ['outlaw country',      'Country'],
  ['country pop',         'Country'],
  ['country',             'Country'],
  // Jazz
  ['jazz fusion',         'Jazz'],
  ['smooth jazz',         'Jazz'],
  ['free jazz',           'Jazz'],
  ['big band',            'Jazz'],
  ['bebop',               'Jazz'],
  ['jazz',                'Jazz'],
  // Classical
  ['contemporary classical', 'Classical'],
  ['chamber music',       'Classical'],
  ['orchestral',          'Classical'],
  ['baroque',             'Classical'],
  ['opera',               'Classical'],
  ['classical',           'Classical'],
  // Latin. Reggaeton must stay ahead of 'reggae', which it contains.
  ['reggaeton',           'Latin'],
  ['latin pop',           'Latin'],
  ['bossa nova',          'Latin'],
  ['salsa',               'Latin'],
  ['bachata',             'Latin'],
  ['cumbia',              'Latin'],
  ['latin',               'Latin'],
  // Blues
  ['blues rock',          'Blues'],
  ['delta blues',         'Blues'],
  ['chicago blues',       'Blues'],
  ['electric blues',      'Blues'],
  ['blues',               'Blues'],
  // Afrobeats
  ['afrobeats',           'Afrobeats'],
  ['afrobeat',            'Afrobeats'],
  ['afropop',             'Afrobeats'],
  ['afro pop',            'Afrobeats'],
  ['highlife',            'Afrobeats'],
  // Reggae. Was filed under Latin, so Bob Marley showed as Latin.
  // (Dancehall sits above the Electronic group.)
  ['reggae',              'Reggae'],
];

function normalizeGenreTags(rawTags) {
  const seen = new Set();
  const result = [];
  for (const tag of rawTags) {
    const lower = tag.toLowerCase();
    for (const [keyword, main] of TAG_MAP) {
      if (lower.includes(keyword) && !seen.has(main)) {
        seen.add(main);
        result.push(main);
        break;
      }
    }
  }
  return result;
}

async function fetchAppleMusicGenres(amId) {
  if (!amId || manualAlbumById(amId)) return []; // an album we carry ourselves has no AM entry

  try {
    const data = await amFetch(`/catalog/${storefrontFor(amId)}/albums/${amId}`);
    return (data?.data?.[0]?.attributes?.genreNames ?? []).filter(g => g !== 'Music');
  } catch { return []; }
}

async function fetchMusicBrainzGenres(artist, album) {
  if (!artist || !album) return [];
  try {
    const searchResp = await fetch(
      `https://musicbrainz.org/ws/2/release-group?query=artist:%22${encodeURIComponent(artist)}%22%20AND%20release:%22${encodeURIComponent(album)}%22&limit=1&fmt=json`,
      { headers: { 'User-Agent': 'Listend/1.0 (contact@listend.app)' } }
    );
    if (!searchResp.ok) return [];
    const rgId = (await searchResp.json())['release-groups']?.[0]?.id;
    if (!rgId) return [];
    const detailResp = await fetch(
      `https://musicbrainz.org/ws/2/release-group/${rgId}?inc=genres&fmt=json`,
      { headers: { 'User-Agent': 'Listend/1.0 (contact@listend.app)' } }
    );
    if (!detailResp.ok) return [];
    return ((await detailResp.json()).genres ?? []).map(g => g.name);
  } catch { return []; }
}

app.get('/album-tags', [
  query('artist').trim().customSanitizer(stripHtml).isLength({ max: 200 }).withMessage('artist required'),
  query('album').trim().customSanitizer(stripHtml).isLength({ max: 200 }).withMessage('album required'),
  query('amId').optional().trim().customSanitizer(stripHtml).isLength({ max: 100 }),
  validate,
], async (req, res) => {
  const artistName = (req.query.artist ?? '').trim();
  const albumName  = (req.query.album  ?? '').trim();
  const amId       = (req.query.amId   ?? '').trim();
  if (!artistName || !albumName) return res.status(400).json({ error: 'artist and album required' });

  const CACHE_KEY = `album_tags_${artistName.toLowerCase()}_${albumName.toLowerCase()}`;
  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);
  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const [amGenres, mbGenres] = await Promise.all([
      fetchAppleMusicGenres(amId),
      fetchMusicBrainzGenres(artistName, albumName),
    ]);
    // Merge raw tags (AM first), then normalize to main genres
    const seen = new Set();
    const rawTags = [...amGenres, ...mbGenres].filter(g => {
      const key = g.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const tags = normalizeGenreTags(rawTags);
    const payload = { tags };
    cacheSet(CACHE_KEY, payload, TTL_6H);
    await setCache(CACHE_KEY, payload);
    res.json(payload);
  } catch (err) {
    console.error('[/album-tags] ERROR:', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Internal server error' });
  }
});

// ── Genius credits helper ─────────────────────────────────────────────────────
// Fetches and parses Genius credits for one track. Returns null on any failure.
// All raw fields are logged so Railway deploy logs show exactly what Genius returns.

const GENIUS_EXCLUDE = /publisher|published by|under exclusive license|distributor|distributed by|copyright|℗|record label|label|℗\s*&\s*©|rights reserved/i;

async function fetchSongCredits(artistName, trackName) {
  const query = `${artistName} ${trackName}`;
  console.log(`[genius] ── searching: "${query}"`);

  const searchResp = await fetch(
    `https://api.genius.com/search?q=${encodeURIComponent(query)}`,
    { headers: { Authorization: `Bearer ${process.env.GENIUS_ACCESS_TOKEN}` } }
  );
  console.log(`[genius] search HTTP ${searchResp.status} for "${query}"`);
  if (!searchResp.ok) return null;

  const searchJson = await searchResp.json();
  const hits = searchJson.response?.hits ?? [];
  console.log(`[genius] hits: ${hits.length} for "${query}"`);
  if (!hits.length) return null;

  const hit = hits[0];
  const songId = hit.result.id;
  console.log(`[genius] top hit: id=${songId} title="${hit.result.title}" artist="${hit.result.primary_artist?.name}"`);

  const songResp = await fetch(
    `https://api.genius.com/songs/${songId}?text_format=plain`,
    { headers: { Authorization: `Bearer ${process.env.GENIUS_ACCESS_TOKEN}` } }
  );
  console.log(`[genius] song detail HTTP ${songResp.status} for id=${songId}`);
  if (!songResp.ok) return null;

  const songJson = await songResp.json();
  const song = songJson.response?.song;
  if (!song) return null;

  // ── Raw fields — logged in full before any filtering ──────────────────────
  const rawCustomPerfs  = song.custom_performances ?? [];
  const rawProducers    = (song.producer_artists ?? []).map(a => a.name);
  const rawWriters      = (song.writer_artists   ?? []).map(a => a.name);

  console.log(`[genius] RAW custom_performances (${rawCustomPerfs.length} entries):`);
  rawCustomPerfs.forEach((p, i) =>
    console.log(`  [${i}] "${p.label}" → ${(p.artists ?? []).map(a => a.name).join(', ') || '(no artists)'}`)
  );
  console.log(`[genius] RAW producer_artists (${rawProducers.length}):`, rawProducers);
  console.log(`[genius] RAW writer_artists   (${rawWriters.length}):`,   rawWriters);

  // ── Filter to music-relevant roles only ───────────────────────────────────
  const credits = rawCustomPerfs
    .filter(p => Array.isArray(p.artists) && p.artists.length > 0)
    .filter(p => !GENIUS_EXCLUDE.test(p.label ?? ''))
    .map(p => ({ label: p.label, artists: p.artists.map(a => a.name).filter(Boolean) }))
    .filter(p => p.artists.length > 0);

  console.log(`[genius] FILTERED credits (${credits.length} roles):`);
  credits.forEach(c => console.log(`  "${c.label}" → ${c.artists.join(', ')}`));

  // ── Flat producers / writers ──────────────────────────────────────────────
  const perfProducers = credits.filter(p => /produced/i.test(p.label)).flatMap(p => p.artists);
  const producers = [...new Set([...perfProducers, ...rawProducers])].filter(Boolean);

  const perfWriters = credits.filter(p => /written|lyrics/i.test(p.label)).flatMap(p => p.artists);
  const writers = [...new Set([...perfWriters, ...rawWriters])].filter(Boolean);

  console.log(`[genius] producers (${producers.length}):`, producers);
  console.log(`[genius] writers   (${writers.length}):`,   writers);

  return {
    trackTitle: song.title ?? hit.result.title,
    artist:     song.primary_artist?.name ?? hit.result.primary_artist?.name ?? null,
    producers:  producers.length ? producers : null,
    writers:    writers.length   ? writers   : null,
    credits,
    // score = number of filtered roles; used to pick the richest result across tracks
    _score: credits.length,
  };
}

// ── Genius album description helper ──────────────────────────────────────────
// Searches Genius for the album, then fetches the album description.
// Returns a plain-text string or null on any failure / empty result.

async function fetchGeniusAlbumDescription(artistName, albumName) {
  try {
    if (!process.env.GENIUS_ACCESS_TOKEN) return null;
    const query = `${artistName} ${albumName}`;
    const searchResp = await fetch(
      `https://api.genius.com/search?q=${encodeURIComponent(query)}`,
      { headers: { Authorization: `Bearer ${process.env.GENIUS_ACCESS_TOKEN}` } }
    );
    if (!searchResp.ok) return null;
    const searchJson = await searchResp.json();
    const hits = searchJson.response?.hits ?? [];
    if (!hits.length) return null;

    // Prefer a hit that already has an album attached
    const albumHit = hits.find(h => h.result?.album?.id) ?? hits[0];
    const albumId = albumHit?.result?.album?.id;
    if (!albumId) return null;

    const albumResp = await fetch(
      `https://api.genius.com/albums/${albumId}?text_format=plain`,
      { headers: { Authorization: `Bearer ${process.env.GENIUS_ACCESS_TOKEN}` } }
    );
    if (!albumResp.ok) return null;
    const albumJson = await albumResp.json();
    const desc = albumJson.response?.album?.description?.plain;
    if (!desc || desc === '?' || desc.trim().length < 30) return null;
    return desc.trim();
  } catch {
    return null;
  }
}

// ── GET /genius/credits ───────────────────────────────────────────────────────
// ?artist=<name>&tracks=<t1>&tracks=<t2>&tracks=<t3>  (tracks repeated up to 3×)
// Tries each track in order, returns whichever has the most custom_performances
// data after filtering. Falls back to producer_artists/writer_artists if all
// tracks return empty custom_performances.

app.get('/genius/credits', [
  query('artist').trim().customSanitizer(stripHtml).isLength({ max: 200 }).withMessage('artist must be 200 characters or fewer'),
  query('tracks').optional().customSanitizer(v =>
    Array.isArray(v) ? v.map(t => stripHtml(t.trim())) : stripHtml(String(v ?? '').trim())
  ),
  query('track').optional().trim().customSanitizer(stripHtml).isLength({ max: 200 }),
  validate,
], async (req, res) => {
  const artistName = (req.query.artist ?? '').trim();

  // Accept both ?track= (legacy single) and ?tracks[]= / ?tracks= (multi)
  const rawTracks = req.query.tracks ?? req.query.track ?? '';
  const trackList = (Array.isArray(rawTracks) ? rawTracks : [rawTracks])
    .map(t => t.trim()).filter(Boolean).slice(0, 3);

  if (!artistName || !trackList.length) {
    return res.status(400).json({ error: 'artist and at least one tracks param required' });
  }

  console.log(`[/genius/credits] ══ START artist="${artistName}" tracks=${JSON.stringify(trackList)} token=${process.env.GENIUS_ACCESS_TOKEN ? 'set' : 'MISSING'}`);

  const CACHE_KEY = `genius_v4_${artistName.toLowerCase()}_${trackList[0].toLowerCase()}`;

  const mem = cacheGet(CACHE_KEY);
  if (mem) { console.log(`[/genius/credits] cache hit (memory)`); return res.json(mem); }

  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { console.log(`[/genius/credits] cache hit (db)`); cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    let best = null;

    for (const trackName of trackList) {
      console.log(`[/genius/credits] trying track "${trackName}" …`);
      const result = await fetchSongCredits(artistName, trackName);

      if (!result) {
        console.log(`[/genius/credits] no result for "${trackName}" — skipping`);
        continue;
      }

      console.log(`[/genius/credits] track "${trackName}" scored ${result._score} filtered roles`);

      if (!best || result._score > best._score) {
        best = result;
        console.log(`[/genius/credits] new best: "${trackName}" (score ${result._score})`);
      }

      // Stop early if we already have rich credits (≥3 roles)
      if (best._score >= 3) {
        console.log(`[/genius/credits] score ≥ 3 — stopping early`);
        break;
      }
    }

    if (!best) {
      console.log(`[/genius/credits] all tracks returned no data — returning empty`);
      const empty = { producers: null, writers: null, credits: [] };
      cacheSet(CACHE_KEY, empty, TTL_6H);
      await setCache(CACHE_KEY, empty);
      return res.json(empty);
    }

    console.log(`[/genius/credits] ══ FINAL using "${best.trackTitle}" score=${best._score}`);

    const { _score, trackTitle, ...payload } = best;

    cacheSet(CACHE_KEY, payload, TTL_6H);
    await setCache(CACHE_KEY, payload);
    res.json(payload);
  } catch (err) {
    console.error('[/genius/credits] ERROR:', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Internal server error' });
  }
});

// ── GET /catalog/album/:id/tracks ────────────────────────────────────────────
// Returns the full tracklist for an album.

// ── GET /catalog/track/:id ────────────────────────────────────────────────────
// Returns a single track's release date and basic info.

app.get(['/catalog/track/:id', '/spotify/track/:id'], [
  param('id').trim().matches(/^[a-zA-Z0-9_-]+$/).withMessage('invalid id').isLength({ max: 50 }),
  validate,
], async (req, res) => {
  const { id } = req.params;
  if (!id || id === 'undefined') {
    return res.status(400).json({ error: 'track id is required' });
  }
  const manualTrack = manualTrackById(id);
  if (manualTrack) {
    return res.json({
      id:          manualTrack.id,
      title:       manualTrack.title,
      artist:      manualTrack.album.artist,
      artworkUrl:  manualTrack.album.artworkUrl,
      albumId:     manualTrack.album.id,
      albumTitle:  manualTrack.album.title,
      releaseDate: String(manualTrack.album.year),
    });
  }

  const CACHE_KEY = `catalog_track_${id}`;

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    const data = await amFetch(`/catalog/${storefrontFor(id)}/songs/${id}`);
    const t = data.data?.[0];
    const payload = {
      id:          t?.id ?? id,
      title:       t?.attributes?.name ?? '',
      artist:      t?.attributes?.artistName ?? '',
      artworkUrl:  amArtwork(t?.attributes?.artwork),
      albumId:     t?.relationships?.albums?.data?.[0]?.id ?? '',
      albumTitle:  t?.attributes?.albumName ?? '',
      releaseDate: t?.attributes?.releaseDate ?? '',
    };
    cacheSet(CACHE_KEY, payload, TTL_6H);
    await setCache(CACHE_KEY, payload);
    res.json(payload);
  } catch (err) {
    console.error('[/catalog/track]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Pre-order albums list their unreleased tracks with no duration, so a
// tracklist cached before release day totals a few minutes (Quavo's
// QRÖMELIFE showed 8 min of 37) and stays stuck there for the cache TTL.
// Only a fully-timed tracklist is final: an incomplete one is held in memory
// for 10 minutes and never persisted, and one already in Supabase is ignored.
const tracksComplete = tracks => Array.isArray(tracks) && tracks.every(t => (t.durationMs ?? 0) > 0);

async function cacheAlbumTracks(key, tracks) {
  if (!tracksComplete(tracks)) { cacheSet(key, tracks, TTL_10M); return; }
  cacheSet(key, tracks, TTL_6H);
  await setCache(key, tracks);
}

// Albums whose catalog tracklist runs past the real record. Drake's explicit
// HABIBTI (FOMO) is the 15-track album followed by nine unlabelled repeats
// (16–24), and it's the only explicit edition Apple carries — the 15-track
// one is the clean release. Applied on every read, cached or fresh, so a
// tracklist cached before the cap existed is trimmed too.
const TRACKLIST_CAPS = {
  '6818209777': 15,
  // Black Sabbath's debut, UK edition: the seven tracks of the LP, without
  // the appended bonus Wicked World (the US edition's swap for Evil Woman).
  '1433910689': 7,
};

// Tracks Apple lists the album as having but won't serve. Genesis's Duke
// (2007 Remaster) counts 12 tracks yet returns only 2–12 in every storefront,
// so Behind the Lines couldn't be rated; the same recording is on Apple as
// track 20 of Platinum Collection, and song ratings key on title + artist, so
// that id stands in. Skipped if Apple ever restores the track number.
// Apple track number → the number it should show, applied before the
// additions above slot in around it. For an album Apple only has in a
// shorter edition whose order differs from the original.
const TRACKLIST_RENUMBER = {
  // Japan's Exorcising Ghosts: Apple has the 11-track CD; the original 1984
  // double LP has 16, five of them interleaved (added below).
  '724314377': { 2: 3, 3: 4, 4: 6, 5: 7, 6: 8, 7: 9, 8: 11, 9: 14, 10: 15, 11: 16 },
};

const TRACKLIST_ADDITIONS = {
  // The LP's five tracks the CD dropped, each from the Japan album Apple has
  // it on; the remix of Taking Islands in Africa is the one the LP used.
  '724314377': [
    { number: 2, id: '714888821', title: 'Swing', durationMs: 386667, featuredArtists: [] },
    { number: 5, id: '1308550493', title: 'A Foreign Place', durationMs: 190480, featuredArtists: [] },
    { number: 10, id: '714888866', title: 'Taking Islands In Africa (Steve Nye Remix)', durationMs: 297680, featuredArtists: [] },
    { number: 12, id: '714661714', title: 'Sons of Pioneers', durationMs: 429293, featuredArtists: [] },
    { number: 13, id: '724913376', title: 'Voices Raised In Welcome, Hands Held In Prayer', durationMs: 210133, featuredArtists: [] },
  ],
  '393789536': [
    { number: 1, id: '309747975', title: 'Behind the Lines', durationMs: 343200, featuredArtists: [] },
  ],
};

// Timings Apple's catalog API omits (durationInMillis absent, so 0:00 in the
// app) though iTunes has them. Ground Zero's Consume Red, one 57-minute track.
const TRACK_DURATION_FIXES = {
  '269238587': { 1: 3422493 },
};

// Releases the discography would drop as singles (one track, or Apple's
// "- Single" title) that belong on the artist page, and the tab they go in.
const FORCED_RELEASE_TAB = {
  '269238587': 'albums',          // Ground Zero — Consume Red (1996): one 57-minute piece
  '6794932634': 'epsAndMixtapes', // HEAD ON COLLISION — Head On Collision: their only release, 3 tracks
  '891864339': 'epsAndMixtapes',  // Mutiilation — Hail Satanas We Are the Black Legions (1994 demo, 3 tracks)
  '1555697650': 'live',           // Amy Winehouse — At The BBC (2021): BBC sessions and live sets; Apple flags it a compilation
};

const fixTracklist = (id, tracks) => {
  if (!Array.isArray(tracks)) return tracks;
  let out = TRACKLIST_CAPS[id] ? tracks.slice(0, TRACKLIST_CAPS[id]) : tracks;
  const renumber = TRACKLIST_RENUMBER[id];
  if (renumber) out = out.map(t => (renumber[t.number] ? { ...t, number: renumber[t.number] } : t));
  const durations = TRACK_DURATION_FIXES[id];
  if (durations) out = out.map(t => (!t.durationMs && durations[t.number] ? { ...t, durationMs: durations[t.number] } : t));
  const extra = (TRACKLIST_ADDITIONS[id] ?? []).filter(a => !out.some(t => t.number === a.number));
  if (extra.length) out = [...out, ...extra].sort((a, b) => a.number - b.number);
  return out;
};

// ── GET /catalog/album/:id/artist ─────────────────────────────────────────────
// The album's own artist, by catalog id. Tapping the artist on an album page
// used to search the name and open the first hit, so two artists who share a
// name (two "The Starchild"s) always landed on whichever Apple ranks first.
// `?name=` picks the matching credit on a multi-artist album.
app.get('/catalog/album/:id/artist', [
  param('id').trim().matches(/^[a-zA-Z0-9_-]+$/).withMessage('invalid id').isLength({ max: 50 }),
  query('name').optional().trim().isLength({ max: 200 }),
  validate,
], async (req, res) => {
  const { id } = req.params;
  const name = req.query.name ?? '';

  const manual = manualAlbumById(id);
  if (manual) {
    if (!manual.artistId) return res.status(404).json({ error: 'No artist for this album' });
    return res.json({ id: manual.artistId, name: manualArtistById(manual.artistId)?.name ?? manual.artist });
  }

  try {
    const artists = await albumArtists(id);
    if (!artists.length) return res.status(404).json({ error: 'No artist for this album' });
    res.json(pickAlbumArtist(artists, name));
  } catch (err) {
    console.error('[/catalog/album/artist]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// An album's credited artists ({ id, name }), cached like the route above.
async function albumArtists(id) {
  const CACHE_KEY = `catalog_album_artist_${id}`;
  const mem = cacheGet(CACHE_KEY);
  if (mem) return mem;
  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db?.length) { cacheSet(CACHE_KEY, db, TTL_6H); return db; }
  const data = await amFetch(`/catalog/${storefrontFor(id)}/albums/${id}/artists`);
  const artists = (data.data ?? []).map(a => ({ id: a.id, name: a.attributes?.name ?? '' }));
  if (artists.length) {
    cacheSet(CACHE_KEY, artists, TTL_6H);
    await setCache(CACHE_KEY, artists);
  }
  return artists;
}

function pickAlbumArtist(artists, name) {
  const want = normalizeKey(name);
  return artists.find(a => normalizeKey(a.name) === want) ?? artists[0];
}

app.get(['/catalog/album/:id/tracks', '/spotify/album/:id/tracks'], [
  param('id').trim().matches(/^[a-zA-Z0-9_-]+$/).withMessage('invalid id').isLength({ max: 50 }),
  validate,
], async (req, res) => {
  const { id } = req.params;

  const manual = manualAlbumById(id);
  if (manual) return res.json(manual.tracks.map(t => ({ ...t, featuredArtists: [] })));

  const CACHE_KEY = `catalog_album_tracks_${id}`;

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(fixTracklist(id, mem));

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (tracksComplete(db)) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(fixTracklist(id, db)); }

  try {
    const data = await amFetch(`/catalog/${storefrontFor(id)}/albums/${id}/tracks`);
    const tracks = (data.data ?? []).map((t, i) => ({
      number: t.attributes?.trackNumber ?? i + 1,
      id: t.id,
      title: t.attributes?.name ?? '',
      durationMs: t.attributes?.durationInMillis ?? 0,
      featuredArtists: [],
    }));
    await cacheAlbumTracks(CACHE_KEY, tracks);
    res.json(fixTracklist(id, tracks));
  } catch (err) {
    console.error('[/catalog/album/tracks]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// An artist's { id, name, artworkUrl } by catalog id, cached; null if Apple
// has no such artist.
async function artistInfo(id) {
  const CACHE_KEY = `am_artist_info_${id}`;
  const mem = cacheGet(CACHE_KEY);
  if (mem) return mem;
  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return db; }
  const data = await amFetch(`/catalog/us/artists/${id}`);
  const attr = data.data?.[0]?.attributes;
  if (!attr) return null;
  const info = {
    id,
    name: attr.name ?? '',
    artworkUrl: artistImageFor(id, attr.name, (attr.artwork?.url ?? '').replace('{w}x{h}', '500x500')) || null,
  };
  cacheSet(CACHE_KEY, info, TTL_6H);
  await setCache(CACHE_KEY, info);
  return info;
}

// ── GET /catalog/artist/:id ───────────────────────────────────────────────────
// An artist's name and picture by catalog id. The artist page gets only an id
// when opened from an album or song, and its own lookup for a picture ran only
// on the name-search path, so those pages showed the initial placeholder.

app.get('/catalog/artist/:id', [
  param('id').trim().matches(/^\d+$/).withMessage('invalid id').isLength({ max: 50 }),
  validate,
], async (req, res) => {
  try {
    const info = await artistInfo(req.params.id);
    if (!info) return res.status(404).json({ error: 'Artist not found' });
    res.json(info);
  } catch (err) {
    console.error('[/catalog/artist]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /catalog/artist/:id/top-tracks ────────────────────────────────────────
// Returns an artist's top songs via Apple Music's top-songs view.

app.get(['/catalog/artist/:id/top-tracks', '/spotify/artist/:id/top-tracks'], [
  param('id').trim().matches(/^[a-zA-Z0-9_-]+$/).withMessage('invalid id').isLength({ max: 50 }),
  validate,
], async (req, res) => {
  const { id } = req.params;
  const bust = req.query.bust === '1';
  console.log(`[/catalog/artist/top-tracks] ── START id="${id}" bust=${bust}`);

  if (!id || id === 'undefined') {
    return res.status(400).json({ error: 'artist id is required and must not be "undefined"' });
  }

  if (manualArtistById(id)) {
    const tracks = manualAlbumsByArtist(id)
      .flatMap(a => a.tracks.map(t => ({ ...t, album: a })))
      .slice(0, 5)
      .map((t, i) => {
        const totalSec = Math.round((t.durationMs ?? 0) / 1000);
        return {
          number:     i + 1,
          id:         t.id,
          title:      t.title,
          artworkUrl: t.album.artworkUrl,
          albumTitle: t.album.title,
          durationMs: t.durationMs || null,
          duration:   t.durationMs ? `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}` : null,
        };
      });
    return res.json(tracks);
  }

  const CACHE_KEY = `am_artist_top_tracks_${id}`;

  try {
    if (!bust) {
      const mem = cacheGet(CACHE_KEY);
      if (mem) { console.log('[/catalog/artist/top-tracks] cache hit (memory)'); return res.json(mem); }

      const db = await getCached(CACHE_KEY, TTL_24H);
      if (db) { console.log('[/catalog/artist/top-tracks] cache hit (db)'); cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }
    }

    // Fetch top songs directly from Apple Music — artwork and duration included
    console.log(`[/catalog/artist/top-tracks] fetching AM top-songs for artist id="${id}"`);
    const amData = await amFetch(`/catalog/us/artists/${id}?views=top-songs`);
    const rawSongs = amData.data?.[0]?.views?.['top-songs']?.data ?? [];
    console.log(`[/catalog/artist/top-tracks] AM returned ${rawSongs.length} songs`);

    const tracks = rawSongs.slice(0, 5).map((s, i) => {
      const attr = s.attributes ?? {};
      const ms = attr.durationInMillis ?? 0;
      const totalSec = Math.round(ms / 1000);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      const duration = ms ? `${mins}:${String(secs).padStart(2, '0')}` : null;
      return {
        number:     i + 1,
        id:         s.id ?? `${id}-${i}`,
        title:      attr.name ?? null,
        artworkUrl: amArtwork(attr.artwork) || null,
        albumTitle: attr.albumName ?? null,
        durationMs: ms || null,
        duration,
      };
    });

    console.log(`[/catalog/artist/top-tracks] success — ${tracks.length} tracks`);
    cacheSet(CACHE_KEY, tracks, TTL_6H);
    await setCache(CACHE_KEY, tracks);
    res.json(tracks);
  } catch (err) {
    const msg = err.message ?? String(err);
    console.error('[/catalog/artist/top-tracks] ERROR:', msg);
    console.error('[/catalog/artist/top-tracks] STACK:', err.stack);
    res.status(500).json({ error: msg });
  }
});

// Manual overrides for albums Apple's catalog API hasn't linked to the
// artist yet (e.g. a same-day release that isn't in the artist→albums
// relationship even though the album itself is fully live). Keyed by AM
// artist id. Removable once Apple's own relationship data catches up —
// the id-based dedup below means a duplicate from Apple is harmless either
// way.
const ARTIST_ALBUM_OVERRIDES = {
  '28169523': [ // Bloque — Hombre, Tierra y Alma isn't licensed for `us` (present on es)
    {
      id: '256078220', title: 'Hombre, Tierra y Alma',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/2f/d3/58/mzi.gvtugzgg.jpg/500x500bb.jpg',
      year: 1979, isSingle: false, isCompilation: false, trackCount: 7,
      url: 'https://music.apple.com/es/album/hombre-tierra-y-alma/256078220', type: 'album',
    },
  ],
  '1073702819': [ // Nimo — K¡K¡ isn't licensed for `us` (present on de)
    {
      id: '1440890163', title: 'K¡K¡',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/a1/a4/4a/a1a44a74-792d-bbe8-d0db-7c9e6e36a499/00602557584561.rgb.jpg/500x500bb.jpg',
      year: 2017, isSingle: false, isCompilation: false, trackCount: 32,
      url: 'https://music.apple.com/de/album/k-k/1440890163', type: 'album',
    },
  ],
  '321946239': [ // Haftbefehl — Russisch Roulette isn't licensed for `us` (present on de)
    {
      id: '1443215360', title: 'Russisch Roulette (Deluxe)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/eb/95/15/eb9515b2-1535-4e74-ea52-b5b4f12b3009/00602547098498.rgb.jpg/500x500bb.jpg',
      year: 2014, isSingle: false, isCompilation: false, trackCount: 29,
      url: 'https://music.apple.com/de/album/russisch-roulette-deluxe/1443215360', type: 'album',
    },
  ],
  '128050210': [ // Future
    {
      id: '6784327271', title: 'The Real Me',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/8e/a0/75/8ea0757a-6859-9c50-e92b-944979cc0d53/196874557198.jpg/500x500bb.jpg',
      year: 2026, isSingle: false, isCompilation: false, trackCount: 22,
      url: 'https://music.apple.com/us/album/the-real-me/6784327271', type: 'album',
    },
  ],
  '271256': [ // Drake — released 2026-10-01 but not yet linked under the artist
    {
      id: '6818209777', title: 'HABIBTI (FOMO)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/bb/45/62/bb4562a3-45a2-539c-b557-a18ea060a476/26UMGIM63616.rgb.jpg/500x500bb.jpg',
      year: 2026, isSingle: false, isCompilation: false, trackCount: 15,
      url: 'https://music.apple.com/us/album/habibti-fomo/6818209777', type: 'album',
    },
  ],
  '206711': [ // my bloody valentine — loveless + isn't anything aren't licensed
    // for the `us` storefront (present on `gb`/`ca`/etc.); ids listed in
    // pinned to `gb` above so tracks/durations/streaming-links still resolve.
    {
      id: '1556921230', title: 'loveless',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/4c/e1/51/4ce15131-7ac5-daf5-bf62-0202f27d691d/887830015998.png/500x500bb.jpg',
      year: 1991, isSingle: false, isCompilation: false, trackCount: 11,
      url: 'https://music.apple.com/gb/album/loveless/1556921230', type: 'album',
    },
    {
      id: '1556913225', title: "Isn't Anything",
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/ed/21/ad/ed21ad88-eead-909a-5303-e8d02fd2fed1/887830015868.png/500x500bb.jpg',
      year: 1988, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/gb/album/isnt-anything/1556913225', type: 'album',
    },
  ],
  '16542987': [ // Prozac+ — not licensed for `us`
    {
      id: '723408924', title: 'Acido Acida',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/3c/99/9f/3c999fc1-d20b-f883-ed2a-810a8e51ace3/00724349319752.jpg/500x500bb.jpg',
      year: 1998, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/it/album/acido-acida/723408924', type: 'album',
    },
    {
      id: '724235741', title: 'Testa Plastica',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/59/79/d6/5979d6fe-2f9b-6967-cd98-2be54fd96fdc/00724382380856.jpg/500x500bb.jpg',
      year: 1998, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/it/album/testa-plastica/724235741', type: 'album',
    },
    {
      id: '724904764', title: '3 Prozac+',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/0b/b0/0c/0bb00c6c-939f-243e-8651-249c13bce64b/00724352505159.jpg/500x500bb.jpg',
      year: 2000, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/it/album/3-prozac/724904764', type: 'album',
    },
    {
      id: '713867071', title: 'Miodio',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/a7/9b/7b/a79b7b94-a1af-442c-477a-27c2d0121bf1/00724353818357.jpg/500x500bb.jpg',
      year: 2002, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/it/album/miodio/713867071', type: 'album',
    },
    {
      id: '713485902', title: 'Prozac+: The Best',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/93/a8/e7/93a8e71b-73eb-e563-fc38-05b3f2ab54d2/00094638710653.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: true, trackCount: 22,
      url: 'https://music.apple.com/it/album/prozac-the-best/713485902', type: 'album',
    },
    {
      id: '713948896', title: 'The EMI Album Collection',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/25/6c/17/256c17c7-3ea4-5183-5c57-188d6aed67a3/05099908388155.jpg/500x500bb.jpg',
      year: 2011, isSingle: false, isCompilation: true, trackCount: 67,
      url: 'https://music.apple.com/it/album/the-emi-album-collection/713948896', type: 'album',
    },
    {
      id: '713582680', title: 'Essential',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/d8/c1/48/d8c14825-8a27-cad0-d740-3fec774f15ac/05099962411554.jpg/500x500bb.jpg',
      year: 2012, isSingle: false, isCompilation: true, trackCount: 12,
      url: 'https://music.apple.com/it/album/essential/713582680', type: 'album',
    },
  ],
  '34030106': [ // CCCP Fedeli Alla Linea — not licensed for `us`
    {
      id: '713209816', title: 'Affinità - Divergenze fra il compagno togliatti e noi del conseguimento della maggiore età (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/08/bc/21/08bc21fb-c73b-653a-5cee-ecf83da33bb4/05099950039555.jpg/500x500bb.jpg',
      year: 1986, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/it/album/affinit%C3%A0-divergenze-fra-il-compagno-togliatti-e-noi/713209816', type: 'album',
    },
    {
      id: '712924519', title: 'Socialismo e Barbarie (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/22/0c/a8/220ca8ba-a390-f0ff-dca2-9ab10356f7cc/05099950039852.jpg/500x500bb.jpg',
      year: 1987, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/it/album/socialismo-e-barbarie-remastered/712924519', type: 'album',
    },
    {
      id: '713235757', title: 'Canzoni, Preghiere e Danze del II Millennio - Sezione Europa (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/bd/32/17/bd321727-336c-ecfc-c12e-9e57770ff7f9/05099950040056.jpg/500x500bb.jpg',
      year: 1989, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/it/album/canzoni-preghiere-e-danze-del-ii-millennio-sezione/713235757', type: 'album',
    },
    {
      id: '713251486', title: 'Ecco I Miei Gioielli (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/c5/24/39/c52439d1-db17-9856-4ef5-e51453dd0a16/05099952228858.jpg/500x500bb.jpg',
      year: 1992, isSingle: false, isCompilation: true, trackCount: 14,
      url: 'https://music.apple.com/it/album/ecco-i-miei-gioielli-remastered/713251486', type: 'album',
    },
    {
      id: '713049015', title: 'Live In Punkow',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/22/be/e2/22bee282-2916-a50e-9d8a-4491e59d757b/05099922709257.jpg/500x500bb.jpg',
      year: 1996, isSingle: false, isCompilation: false, trackCount: 18,
      url: 'https://music.apple.com/it/album/live-in-punkow/713049015', type: 'album',
    },
    {
      id: '711918155', title: 'Ortodossia ii / Compagni, cittadini, fratelli, partigiani (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/3c/d8/69/3cd869bf-28f3-a2e4-8b29-f96eed611020/05099950039357.jpg/500x500bb.jpg',
      year: 2004, isSingle: false, isCompilation: false, trackCount: 8,
      url: 'https://music.apple.com/it/album/ortodossia-ii-compagni-cittadini-fratelli-partigiani/711918155', type: 'album',
    },
    {
      id: '713260107', title: 'Enjoy CCCP (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/d5/97/1f/d5971f81-ab39-e5a1-dc3c-9b85266a6cad/05099952228551.jpg/500x500bb.jpg',
      year: 2008, isSingle: false, isCompilation: true, trackCount: 24,
      url: 'https://music.apple.com/it/album/enjoy-cccp-remastered/713260107', type: 'album',
    },
    {
      id: '713278044', title: 'Essential (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/d5/05/e9/d505e9d4-e6f5-70eb-4347-6ee0debf21df/05099962411158.jpg/500x500bb.jpg',
      year: 2012, isSingle: false, isCompilation: true, trackCount: 12,
      url: 'https://music.apple.com/it/album/essential-remastered/713278044', type: 'album',
    },
  ],
  '78215262': [ // Tokio Hotel — not licensed for `us`
    {
      id: '1444397848', title: 'Durch den Monsun - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/45/92/35/459235a8-8e29-f8e8-dc60-9591779ccfd9/00602498735091.rgb.jpg/500x500bb.jpg',
      year: 2005, isSingle: false, isCompilation: false, trackCount: 5,
      url: 'https://music.apple.com/de/album/durch-den-monsun-ep/1444397848', type: 'album',
    },
    {
      id: '1444424549', title: 'Übers Ende der Welt - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/d0/28/d5/d028d5dd-d3c5-03c4-bb58-696e45e7ea6e/00602517230989.rgb.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 3,
      url: 'https://music.apple.com/de/album/%C3%BCbers-ende-der-welt-ep/1444424549', type: 'album',
    },
    {
      id: '1444330561', title: 'Spring nicht - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/12/2f/e7/122fe790-b350-16f7-4063-a1d6bdda7cd2/00602517323582.rgb.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 3,
      url: 'https://music.apple.com/de/album/spring-nicht-ep/1444330561', type: 'album',
    },
    {
      id: '1443261021', title: 'Zimmer 483',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/55/1a/f6/551af64c-1856-103c-8b43-64b2234156f4/07UMGIM00940.rgb.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/de/album/zimmer-483/1443261021', type: 'album',
    },
    {
      id: '1443332298', title: 'Room 483',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/c7/73/3c/c7733cf9-8538-7ca2-fa97-2393cb948b7a/07UMGIM07448.rgb.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/de/album/room-483/1443332298', type: 'album',
    },
    {
      id: '1445128553', title: 'Automatic - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/4e/3b/64/4e3b64a8-d833-ff79-5607-5e479b07e11f/00602527217550.rgb.jpg/500x500bb.jpg',
      year: 2009, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/de/album/automatic-ep/1445128553', type: 'album',
    },
    {
      id: '1445299099', title: 'Feel It All - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/d2/35/93/d2359392-fdc3-a212-f290-cd0450f44467/00602547299529.rgb.jpg/500x500bb.jpg',
      year: 2015, isSingle: false, isCompilation: false, trackCount: 5,
      url: 'https://music.apple.com/de/album/feel-it-all-ep/1445299099', type: 'album',
    },
  ],
  '625207': [ // Coolio — not licensed for `us`
    {
      id: '213411635', title: 'The Return of the Gangsta',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/eb/94/fc/eb94fca8-fb1c-fd19-8e73-f37a939fe783/8022745031714.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 18,
      url: 'https://music.apple.com/it/album/the-return-of-the-gangsta/213411635', type: 'album',
    },
    {
      id: '322794169', title: 'From the Bottom 2 the Top',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/60/e0/ba/mzi.dapzlwun.jpg/500x500bb.jpg',
      year: 2009, isSingle: false, isCompilation: false, trackCount: 11,
      url: 'https://music.apple.com/de/album/from-the-bottom-2-the-top/322794169', type: 'album',
    },
  ],
  '718829': [ // Primal Scream — not licensed for `us`
    {
      id: '1590338719', title: 'Demodelica',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/c8/2a/2b/c82a2be1-afcf-1fad-388e-febf6a8973c7/886449244751.jpg/500x500bb.jpg',
      year: 1991, isSingle: false, isCompilation: false, trackCount: 16,
      url: 'https://music.apple.com/it/album/demodelica/1590338719', type: 'album',
    },
    {
      id: '1568698448', title: 'Dixie Narco - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/fe/57/c7/fe57c77a-953b-76a8-56b0-d5523eeedd92/886449159321.jpg/500x500bb.jpg',
      year: 1992, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/it/album/dixie-narco-ep/1568698448', type: 'album',
    },
    {
      id: '207360599', title: 'Echo Dek',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/41/1a/99/mzi.hrpqyztj.jpg/500x500bb.jpg',
      year: 1997, isSingle: false, isCompilation: false, trackCount: 9,
      url: 'https://music.apple.com/it/album/echo-dek/207360599', type: 'album',
    },
    {
      id: '483578085', title: 'Live In Japan',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/96/e1/bf/mzi.yhoynqnv.jpg/500x500bb.jpg',
      year: 2003, isSingle: false, isCompilation: false, trackCount: 16,
      url: 'https://music.apple.com/it/album/live-in-japan/483578085', type: 'album',
    },
    {
      id: '207012507', title: 'Riot City Blues',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/3c/1b/71/3c1b711d-96ca-428c-854f-27cb3acd2674/828768316528.jpg/500x500bb.jpg',
      year: 2006, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/it/album/riot-city-blues/207012507', type: 'album',
    },
    {
      id: '1459271784', title: 'Maximum Rock \'n\' Roll: The Singles (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music113/v4/0b/87/19/0b871931-2469-b94a-c29f-a74ba2e7d417/886446721750.jpg/500x500bb.jpg',
      year: 2019, isSingle: false, isCompilation: true, trackCount: 31,
      url: 'https://music.apple.com/it/album/maximum-rock-n-roll-the-singles-remastered/1459271784', type: 'album',
    },
    {
      id: '1581970344', title: 'The Screamadelica 12" Singles',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/49/44/ca/4944ca04-25f7-124b-9c90-34dc0851cd99/886449244768.jpg/500x500bb.jpg',
      year: 2021, isSingle: false, isCompilation: true, trackCount: 22,
      url: 'https://music.apple.com/it/album/the-screamadelica-12-singles/1581970344', type: 'album',
    },
  ],
  '288995812': [ // Catapilla — not licensed for `us`
    {
      id: '1442531945', title: 'Catapilla',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/fa/57/f0/fa57f014-4f4e-3fe8-5408-ea419cceb0e9/00602517638532.rgb.jpg/500x500bb.jpg',
      year: 1971, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/gb/album/catapilla/1442531945', type: 'album',
    },
    {
      id: '1442531414', title: 'Changes',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/29/db/59/29db5966-8b9c-7df2-2751-f2c0c1c8a147/00602517638563.rgb.jpg/500x500bb.jpg',
      year: 1972, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/gb/album/changes/1442531414', type: 'album',
    },
  ],
  '50311': [ // LL COOL J — not licensed for `us`
    {
      id: '1443530975', title: 'Radio',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/5f/92/83/5f92835e-4c6f-dad1-1941-4934674611f2/00602537402625.rgb.jpg/500x500bb.jpg',
      year: 1985, isSingle: false, isCompilation: false, trackCount: 11,
      url: 'https://music.apple.com/it/album/radio/1443530975', type: 'album',
    },
    {
      id: '1440834457', title: 'Bigger and Deffer',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/ac/9a/4b/ac9a4b1c-2bf7-095e-4138-7cefb3837bbc/00602547742155.rgb.jpg/500x500bb.jpg',
      year: 1987, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/it/album/bigger-and-deffer/1440834457', type: 'album',
    },
    {
      id: '1443938253', title: 'Walking With a Panther',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/42/14/fa/4214fa69-0df2-fbbe-dab7-ebf1186dc92c/00731452735522.rgb.jpg/500x500bb.jpg',
      year: 1989, isSingle: false, isCompilation: false, trackCount: 18,
      url: 'https://music.apple.com/it/album/walking-with-a-panther/1443938253', type: 'album',
    },
    {
      id: '1443212742', title: 'Mama Said Knock You Out',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/74/82/a0/7482a0f8-52d7-d5d3-ea57-176ee6ec3f4c/00602547742278.rgb.jpg/500x500bb.jpg',
      year: 1990, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/it/album/mama-said-knock-you-out/1443212742', type: 'album',
    },
    {
      id: '1440911214', title: 'All World',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/99/7e/2b/997e2bf0-8401-dc80-8e66-a1070fd104dd/06UMGIM05536.rgb.jpg/500x500bb.jpg',
      year: 1996, isSingle: false, isCompilation: true, trackCount: 16,
      url: 'https://music.apple.com/it/album/all-world/1440911214', type: 'album',
    },
    {
      id: '1443266187', title: 'All World 2',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/95/d0/e3/95d0e329-fc3e-d6fb-0837-928a84f54b37/00602527191225.rgb.jpg/500x500bb.jpg',
      year: 2009, isSingle: false, isCompilation: true, trackCount: 17,
      url: 'https://music.apple.com/it/album/all-world-2/1443266187', type: 'album',
    },
    {
      id: '1339115756', title: 'Austin City Limits - Live',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/6c/ac/07/6cac0707-d573-73f8-f63f-f3c975fb446e/Cover.jpg/500x500bb.jpg',
      year: 2018, isSingle: false, isCompilation: false, trackCount: 19,
      url: 'https://music.apple.com/it/album/austin-city-limits-live/1339115756', type: 'album',
    },
  ],
  '529228640': [ // SpaceGhostPurrp — Apple has these on `us` but doesn't list them under him
    {
      id: '925087164', title: 'Nasa Gang (Remastered)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music5/v4/c3/46/4c/c3464c1c-0b0d-c9e4-4d8b-c9d0362e9260/859713369702_cover.tif/500x500bb.jpg',
      year: 2014, isSingle: false, isCompilation: false, isMixtape: true, trackCount: 10,
      url: 'https://music.apple.com/us/album/nasa-gang-remastered/925087164', type: 'album',
    },
    {
      id: '877748547', title: 'IntoXXXicated',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/41/99/7d/41997d14-61fb-61db-a59e-0d26e05010f1/859712603159_cover.tif/500x500bb.jpg',
      year: 2014, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/us/album/intoxxxicated/877748547', type: 'album',
    },
  ],
  '291924': [ // Donell Jones — Apple has The Lost Files on `us` but doesn't list it under him
    {
      id: '340509255', title: 'The Lost Files',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/45/59/55/mzi.ipzzmvpy.jpg/500x500bb.jpg',
      year: 2009, isSingle: false, isCompilation: false, trackCount: 11,
      url: 'https://music.apple.com/us/album/the-lost-files/340509255', type: 'album',
    },
  ],
  '2413279': [ // Kayah — not licensed for `us`
    {
      id: '339040577', title: 'Kayah & Bregović',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/eb/b3/78/ebb37829-4ce8-9595-81cd-9d059a69495d/dj.oulafnin.jpg/500x500bb.jpg',
      year: 1999, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/pl/album/kayah-bregovi%C4%87/339040577', type: 'album',
    },
    {
      id: '1046879822', title: 'Stereo Typ',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/7e/b9/95/7eb99564-896f-d6b0-f547-8ecb79090cfa/886445509236.jpg/500x500bb.jpg',
      year: 2004, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/pl/album/stereo-typ/1046879822', type: 'album',
    },
  ],
  '41908023': [ // Subsonica — not licensed for `us`
    {
      id: '716686233', title: 'Microchip emozionale',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/51/20/a3/5120a358-399b-f08b-8586-ead60a26284d/05099963542554.jpg/500x500bb.jpg',
      year: 2001, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/it/album/microchip-emozionale/716686233', type: 'album',
    },
    {
      id: '715981025', title: 'Amorematico',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/b5/82/63/b58263ba-977b-6752-2078-ea8c92ce05ab/05099963542653.jpg/500x500bb.jpg',
      year: 2002, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/it/album/amorematico/715981025', type: 'album',
    },
    {
      id: '715817377', title: 'Terrestre',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/05/45/33/0545332d-3b90-e170-29c7-065fe6054ed4/05099963542752.jpg/500x500bb.jpg',
      year: 2005, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/it/album/terrestre/715817377', type: 'album',
    },
    {
      id: '715526200', title: 'L\'eclissi',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/62/fa/2d/62fa2d7b-16ef-2f40-aa95-b9dc199fcd63/05099963542851.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/it/album/leclissi/715526200', type: 'album',
    },
    {
      id: '888396571', title: 'Eden (Deluxe Edition)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/7d/36/d7/7d36d7a2-95a7-ce79-6462-c34579706a0d/05099994172256.jpg/500x500bb.jpg',
      year: 2011, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/it/album/eden-deluxe-edition/888396571', type: 'album',
    },
    {
      id: '716071359', title: 'Subsonica',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/7a/61/0e/7a610ea9-1d8e-577d-938b-dd79b8980311/05099963542455.jpg/500x500bb.jpg',
      year: 2012, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/it/album/subsonica/716071359', type: 'album',
    },
    {
      id: '1443308060', title: 'The Platinum Collection',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/80/44/13/804413fb-b245-1f9d-2549-24737e8dbdb5/00602547902573.rgb.jpg/500x500bb.jpg',
      year: 2016, isSingle: false, isCompilation: true, trackCount: 48,
      url: 'https://music.apple.com/it/album/the-platinum-collection/1443308060', type: 'album',
    },
  ],
  '74493141': [ // Tatsuro Yamashita — not licensed for `us`
    {
      id: '275800353', title: 'ずっと一緒さ - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/46/1b/f7/mzi.jntexrwt.jpg/500x500bb.jpg',
      year: 2008, isSingle: false, isCompilation: false, trackCount: 5,
      url: 'https://music.apple.com/jp/album/%E3%81%9A%E3%81%A3%E3%81%A8%E4%B8%80%E7%B7%92%E3%81%95-ep/275800353', type: 'album',
    },
    {
      id: '458558845', title: 'Ray Of Hope',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/72/25/c4/mzi.zmsjmery.jpg/500x500bb.jpg',
      year: 2008, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/jp/album/ray-of-hope/458558845', type: 'album',
    },
    {
      id: '1300669892', title: 'Christmas Eve (30th Anniversary Edition) - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/b9/e6/bd/b9e6bd41-c0ab-7647-f4ca-816e26aa3012/825646350612.jpg/500x500bb.jpg',
      year: 2013, isSingle: false, isCompilation: false, trackCount: 5,
      url: 'https://music.apple.com/jp/album/christmas-eve-30th-anniversary-edition-ep/1300669892', type: 'album',
    },
    {
      id: '1272184934', title: 'Reborn',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/85/07/a9/8507a950-19f5-ac0c-5698-25058188c172/190295750121.jpg/500x500bb.jpg',
      year: 2017, isSingle: false, isCompilation: false, trackCount: 7,
      isMixtape: true,   // a maxi-single (versions, karaoke, live B-sides) that runs 37 min
      url: 'https://music.apple.com/jp/album/reborn/1272184934', type: 'album',
    },
    {
      id: '1641424361', title: 'SOFTLY',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/b7/30/7e/b7307ec7-cbd3-b6df-b43c-05dc5c76e1d5/5054197322037.jpg/500x500bb.jpg',
      year: 2022, isSingle: false, isCompilation: false, trackCount: 15,
      url: 'https://music.apple.com/jp/album/softly/1641424361', type: 'album',
    },
    {
      id: '1692931100', title: 'Sync Of Summer - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/b6/4e/f4/b64ef4c1-f577-d521-79ef-171868ff502c/5054197727184.jpg/500x500bb.jpg',
      year: 2023, isSingle: false, isCompilation: false, trackCount: 6,
      url: 'https://music.apple.com/jp/album/sync-of-summer-ep/1692931100', type: 'album',
    },
  ],
  '17393256': [ // Lole y Manuel — not licensed for `us`
    {
      id: '1278656663', title: 'Al Alba con Alegría',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/9b/6b/65/9b6b65f6-fbcc-a262-2db4-2ac3f2caa4a6/5099703233421.jpg/500x500bb.jpg',
      year: 1992, isSingle: false, isCompilation: false, trackCount: 8,
      url: 'https://music.apple.com/es/album/al-alba-con-alegr%C3%ADa/1278656663', type: 'album',
    },
  ],
  '496692': [ // Ride — not licensed for `us`
    {
      id: '1621584649', title: '4 EPs',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/98/8d/17/988d17ff-5d27-5465-8aa4-54b2239e3a77/5055036255745_cover.jpg/500x500bb.jpg',
      year: 1990, isSingle: false, isCompilation: true, trackCount: 16,
      url: 'https://music.apple.com/gb/album/4-eps/1621584649', type: 'album',
    },
    {
      id: '1621525281', title: 'Nowhere',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/8a/ee/be/8aeebebb-cdc8-c004-2313-57e0403777d2/5055036255721_cover.jpg/500x500bb.jpg',
      year: 1990, isSingle: false, isCompilation: false, trackCount: 8,
      url: 'https://music.apple.com/gb/album/nowhere/1621525281', type: 'album',
    },
    {
      id: '1621531296', title: 'Going Blank Again',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/79/b0/b8/79b0b8f4-e81e-b743-87a8-317f35c90c72/5055036255738_cover.jpg/500x500bb.jpg',
      year: 1992, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/gb/album/going-blank-again/1621531296', type: 'album',
    },
    {
      id: '884012274', title: 'Waves: Radio 1 Sessions 90-94',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/87/77/76/87777614-13f5-764a-91eb-2fb426208016/Ride_-_Waves_packshot.jpg/500x500bb.jpg',
      year: 2003, isSingle: false, isCompilation: false, trackCount: 17,
      isLive: true,   // BBC Radio 1 sessions; LIVE_RE matches "session", not "Sessions"
      url: 'https://music.apple.com/gb/album/waves-radio-1-sessions-90-94/884012274', type: 'album',
    },
  ],
  '727602508': [ // Uomini di Mare — Apple has this on `us` but doesn't list it under them
    {
      id: '1796468607', title: 'Lato & Fabri Fibra',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/dd/08/c1/dd08c1e6-5396-13c5-9504-11b5dd4cd73e/5021732603449.jpg/500x500bb.jpg',
      year: 2004, isSingle: false, isCompilation: false, trackCount: 10,
      isMixtape: true,   // an EP (MusicBrainz): five songs plus their instrumentals, 33 min
      url: 'https://music.apple.com/us/album/lato-fabri-fibra/1796468607', type: 'album',
    },
  ],
  '1168275': [ // Little Richard — jp-only, and credited to Takanaka there
    {
      id: '715890826', title: 'Little Richard meet Takanaka',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/4c/1b/a5/4c1ba518-cdb0-32ef-f9d6-40a9e5ccc6b1/00094631372353.jpg/500x500bb.jpg',
      year: 1992, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/jp/album/little-richard-meet-takanaka/715890826', type: 'album',
    },
  ],
  '79237992': [ // The Opposites — not licensed for `us`
    {
      id: '1442498983', title: 'Begin 20',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/e5/ea/06/e5ea06e7-24ec-6a8a-dfb8-e01d9e6ec55e/00602517769250.rgb.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 20,
      url: 'https://music.apple.com/nl/album/begin-20/1442498983', type: 'album',
    },
    {
      id: '1443322400', title: 'Succes / Ik Ben Twan',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/20/d1/12/20d11244-0d36-f5db-fb22-ea266f79acbd/00602527365855.rgb.jpg/500x500bb.jpg',
      year: 2010, isSingle: false, isCompilation: false, trackCount: 33,
      url: 'https://music.apple.com/nl/album/succes-ik-ben-twan/1443322400', type: 'album',
    },
  ],
  '582639038': [ // Courteeners — not licensed for `us`
    {
      id: '890940637', title: 'Concrete Love (Deluxe Version)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/d5/b9/bc/d5b9bc0f-c024-03b9-9ae3-0243f1f1d67e/cover.jpg/500x500bb.jpg',
      year: 2014, isSingle: false, isCompilation: false, trackCount: 34,
      url: 'https://music.apple.com/gb/album/concrete-love-deluxe-version/890940637', type: 'album',
    },
  ],
  '487384': [ // Duran Duran — the debut as first released
    {
      // `us` carries only the 1983 US reissue (697655289), which swapped To
      // the Shore for Is There Something I Should Know?; gb has the original.
      id: '699707771', title: 'Duran Duran',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/86/e7/e3/86e7e307-a6f0-b8ef-2fd4-f61386d4b7ea/5099950030354.jpg/500x500bb.jpg',
      year: 1981, isSingle: false, isCompilation: false, trackCount: 9,
      url: 'https://music.apple.com/gb/album/duran-duran/699707771', type: 'album',
      replaces: ['697655289'],
    },
  ],
  '566519': [ // The Cure — not licensed for `us`
    {
      id: '1444133380', title: 'Boys Don\'t Cry',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/33/20/75/3320757e-c24d-3d35-f22e-961f244beeb6/00042281501128.rgb.jpg/500x500bb.jpg',
      year: 1980, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/it/album/boys-dont-cry/1444133380', type: 'album',
    },
    {
      id: '1443914840', title: 'Concert - The Cure Live',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/34/8c/18/348c18c5-cf80-478f-262c-2d2690054be5/00042282368225.rgb.jpg/500x500bb.jpg',
      year: 1984, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/it/album/concert-the-cure-live/1443914840', type: 'album',
    },
  ],
  '2730151': [ // Pixies — not licensed for `us`
    {
      id: '1852632212', title: 'Demos',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/47/1e/56/471e5675-4a6d-fb85-17ea-3fc1666afa26/118787.jpg/500x500bb.jpg',
      year: 1987, isSingle: false, isCompilation: false, trackCount: 9,
      url: 'https://music.apple.com/it/album/demos/1852632212', type: 'album',
    },
  ],
  '290133928': [ // Warfaze — hide the duplicate artist's copy of the debut
    {
      // Already on this page from Apple; listed here only so its \`replaces\`
      // drops 1457601621, the same 1991 album under a second Warfaze artist.
      id: '1738823879', title: 'Warfaze',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/82/23/15/822315b2-67f5-0ab3-3e1c-c65ddde48cb6/46a02d27-bbbf-4497-87de-8e3f671bfd8d.jpg/500x500bb.jpg',
      year: 1991, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/us/album/warfaze/1738823879', type: 'album',
      replaces: ['1457601621'],
    },
  ],
  '679661890': [ // FKA twigs — hide the alternate-tracklist EUSEXUA
    {
      // Already on this page from Apple; listed here only so its \`replaces\`
      // drops 1852333140 (see 'fkatwigs::eusexua' in CANONICAL_ALBUM_OVERRIDES).
      id: '1767658574', title: 'EUSEXUA',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/ae/c8/24/aec824cf-8748-fb40-12c8-b7fb69a5ffe3/075679634382.jpg/500x500bb.jpg',
      year: 2025, isSingle: false, isCompilation: false, trackCount: 11,
      url: 'https://music.apple.com/us/album/eusexua/1767658574', type: 'album',
      replaces: ['1852333140'],
    },
  ],
  '32616928': [ // Ground Zero — Apple has Consume Red on `us` but doesn't list it under them
    {
      id: '269238587', title: 'Consume Red',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/93/4e/07/mzi.odzgzmqh.jpg/500x500bb.jpg',
      year: 1996, isSingle: false, isCompilation: false, trackCount: 1,
      url: 'https://music.apple.com/us/album/consume-red/269238587', type: 'album',
    },
  ],
  '602382713': [ // KAYTRANADA — not licensed for `us`
    {
      id: '1834599129', title: 'Kaytra to Do',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/6f/52/40/6f524027-2f43-d1d9-e275-8bacdb784771/4018939239664.png/500x500bb.jpg',
      year: 2013, isSingle: false, isCompilation: false, trackCount: 8,
      url: 'https://music.apple.com/it/album/kaytra-to-do/1834599129', type: 'album',
    },
  ],
  '419123938': [ // Oslo Ess — not licensed for `us`
    {
      id: '1678602629', title: 'Frie radikaler',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/72/d5/be/72d5be43-3d35-29d6-e36a-e904cfc485b7/196589660572.jpg/500x500bb.jpg',
      year: 2018, isSingle: false, isCompilation: false, trackCount: 9,
      url: 'https://music.apple.com/no/album/frie-radikaler/1678602629', type: 'album',
    },
    {
      id: '1678602741', title: 'Det blir bra når det kommer folk (Live Akustisk)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/d9/2a/e6/d92ae635-42bb-0caa-bdb6-96564768ec4c/196589660411.jpg/500x500bb.jpg',
      year: 2018, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/no/album/det-blir-bra-n%C3%A5r-det-kommer-folk-live-akustisk/1678602741', type: 'album',
    },
    {
      id: '1678594519', title: 'Pønk, rock og harde kår',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/f2/36/c3/f236c3bf-9865-1434-871f-9b4258e310a5/196589660381.jpg/500x500bb.jpg',
      year: 2021, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/no/album/p%C3%B8nk-rock-og-harde-k%C3%A5r/1678594519', type: 'album',
    },
  ],
  '92451897': [ // Charlie Brown Jr. — not licensed for `us`
    {
      id: '1442604017', title: 'Preço Curto, Prazo Longo',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/2f/6e/07/2f6e07b5-26bd-ae6e-c452-e8a9d07a5823/17UM1IM42754.rgb.jpg/500x500bb.jpg',
      year: 1999, isSingle: false, isCompilation: false, trackCount: 25,
      url: 'https://music.apple.com/br/album/pre%C3%A7o-curto-prazo-longo/1442604017', type: 'album',
    },
    {
      id: '1442597460', title: 'Acústico (Ao Vivo)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e7/3a/40/e73a4096-c33a-bb38-c1ae-68ea834ee8f4/17UM1IM42476.rgb.jpg/500x500bb.jpg',
      year: 2003, isSingle: false, isCompilation: false, trackCount: 20,
      url: 'https://music.apple.com/br/album/ac%C3%BAstico-ao-vivo/1442597460', type: 'album',
    },
    {
      id: '1470538350', title: 'Ritmo, Ritual e Responsa',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/f2/ad/2e/f2ad2eeb-342f-04c3-efa4-eefbf2d9af87/19UMGIM03811.rgb.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 21,
      url: 'https://music.apple.com/br/album/ritmo-ritual-e-responsa/1470538350', type: 'album',
    },
    {
      id: '713797057', title: 'De 1997 a 2007',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/0d/ea/95/0dea95e0-f5b2-f4cf-3c98-9c1173cbda75/14ULAIM00455.rgb.jpg/500x500bb.jpg',
      year: 2008, isSingle: false, isCompilation: true, trackCount: 28,
      url: 'https://music.apple.com/br/album/de-1997-a-2007/713797057', type: 'album',
    },
    {
      id: '1442385847', title: 'Papo Reto',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/3f/90/60/3f90600f-fa0f-3db0-f563-748a452f3ca3/17UM1IM44318.rgb.jpg/500x500bb.jpg',
      year: 2011, isSingle: false, isCompilation: true, trackCount: 16,
      url: 'https://music.apple.com/br/album/papo-reto/1442385847', type: 'album',
    },
    {
      id: '1442673813', title: 'A Arte de Charlie Brown Jr.',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/06/16/3c/06163c07-6c58-5ce5-2743-be5be74284c9/15UMGIM53809.rgb.jpg/500x500bb.jpg',
      year: 2015, isSingle: false, isCompilation: true, trackCount: 20,
      url: 'https://music.apple.com/br/album/a-arte-de-charlie-brown-jr/1442673813', type: 'album',
    },
  ],
  '3541817': [ // The Shirelles — not licensed for `us`
    {
      id: '1763620272', title: 'Baby It\'s You',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/81/a7/39/81a739ad-d568-85c6-a801-56421bab5758/4582239497661_cover.jpg/500x500bb.jpg',
      year: 1962, isSingle: false, isCompilation: false, trackCount: 17,
      url: 'https://music.apple.com/jp/album/baby-its-you/1763620272', type: 'album',
    },
  ],
  '527745898': [ // Mutiilation — newer records Apple files under a second Mutiilation (1448488016)
    {
      id: '1448489583', title: 'The Lost Tapes',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/6d/6e/0c/6d6e0c76-d059-dff4-bd4d-ed305de25a58/cover.jpg/500x500bb.jpg',
      year: 2018, isSingle: false, isCompilation: false, trackCount: 6,
      url: 'https://music.apple.com/us/album/the-lost-tapes/1448489583', type: 'album',
    },
    {
      id: '1731898355', title: 'Black Metal Cult',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/ff/fa/37/fffa37ef-ec0d-1d3b-7783-083907431d35/cover.jpg/500x500bb.jpg',
      year: 2024, isSingle: false, isCompilation: false, trackCount: 6,
      url: 'https://music.apple.com/us/album/black-metal-cult/1731898355', type: 'album',
    },
    {
      id: '1842129883', title: 'Pandemonium of Egregores',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/d9/95/b0/d995b0d2-d98b-2011-9ab0-2af1ce14b74a/cover.jpg/500x500bb.jpg',
      year: 2025, isSingle: false, isCompilation: false, trackCount: 5,
      url: 'https://music.apple.com/us/album/pandemonium-of-egregores/1842129883', type: 'album',
    },
  ],
  '63367127': [ // De Jeugd van Tegenwoordig — not licensed for `us`
    {
      id: '1444274415', title: 'Watskeburt - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/a6/78/8a/a6788a0b-63d4-8954-64d9-768338f397be/00602527396149.rgb.jpg/500x500bb.jpg',
      year: 2005, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/nl/album/watskeburt-ep/1444274415', type: 'album',
    },
    {
      id: '1444400541', title: 'Buma in me zak - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/63/11/bf/6311bfdd-8c2a-6cef-7c16-109127684397/00602517900547.rgb.jpg/500x500bb.jpg',
      year: 2008, isSingle: false, isCompilation: false, trackCount: 3,
      url: 'https://music.apple.com/nl/album/buma-in-me-zak-ep/1444400541', type: 'album',
    },
    {
      id: '1442642360', title: 'Manon',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/c0/97/30/c0973064-090c-7b88-2c37-dae6b8a48f74/00602547593542.rgb.jpg/500x500bb.jpg',
      year: 2015, isSingle: false, isCompilation: false, trackCount: 12,
      url: 'https://music.apple.com/nl/album/manon/1442642360', type: 'album',
    },
    {
      id: '1440897609', title: 'Luek',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/27/89/55/27895588-7136-38cc-af5a-702287f23649/00602567425366.rgb.jpg/500x500bb.jpg',
      year: 2018, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/nl/album/luek/1440897609', type: 'album',
    },
  ],
  '165907': [ // Black Sabbath — the debut as released in the UK
    {
      // \`us\` carries only the US edition (787645011): five tracks, two of
      // them medleys, with Wicked World in place of Evil Woman. gb has the UK
      // running order. Titled "Black Sabbath" here, not Apple's "(Remastered)",
      // so logs and community reviews keep matching the album's title.
      id: '1433910689', title: 'Black Sabbath',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/a6/fe/ba/a6feba14-8ba0-045f-0996-d11d4e9ba1d0/5414939680571.jpg/500x500bb.jpg',
      year: 1970, isSingle: false, isCompilation: false, trackCount: 7,
      url: 'https://music.apple.com/gb/album/black-sabbath-remastered/1433910689', type: 'album',
      replaces: ['787645011'],
    },
  ],
  '285749359': [ // Sniff 'n' the Tears — not licensed for `us`
    {
      id: '1621365197', title: 'Fickle Heart (Plus Two Bonus Cuts)',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/0c/b4/21/0cb42133-331c-1076-6be8-4513912530d7/29667831482.jpg/500x500bb.jpg',
      year: 1978, isSingle: false, isCompilation: false, trackCount: 13,
      url: 'https://music.apple.com/it/album/fickle-heart-plus-two-bonus-cuts/1621365197', type: 'album',
    },
    {
      id: '1621398780', title: 'The Game\'s Up',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/db/ed/00/dbed007d-7139-a8ba-e1c5-3d24922242c0/29667831581.jpg/500x500bb.jpg',
      year: 1980, isSingle: false, isCompilation: false, trackCount: 9,
      url: 'https://music.apple.com/it/album/the-games-up/1621398780', type: 'album',
    },
  ],
  '469647548': [ // Cro — not licensed for `us`
    {
      id: '1579322186', title: 'trip',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/89/44/47/894447b8-a219-b329-37ec-d44003f2e946/20UMGIM88246.rgb.jpg/500x500bb.jpg',
      year: 2021, isSingle: false, isCompilation: false, trackCount: 32,
      url: 'https://music.apple.com/de/album/trip/1579322186', type: 'album',
    },
    {
      id: '1445887603', title: 'Horst & Monika (Special Version) [feat. Cro] - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/4c/7f/74/4c7f744a-fef4-6d7d-2a74-08156e981709/00602537159512.rgb.jpg/500x500bb.jpg',
      year: 2012, isSingle: false, isCompilation: false, trackCount: 6,
      url: 'https://music.apple.com/de/album/horst-monika-special-version-feat-cro-ep/1445887603', type: 'album',
    },
  ],
  '6474908': [ // Centaur — Apple has In Streams but doesn't list it under them
    {
      id: '470365934', title: 'In Streams',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/44/14/e1/mzi.dqyzxcwn.jpg/500x500bb.jpg',
      year: 2002, isSingle: false, isCompilation: false, trackCount: 8,
      url: 'https://music.apple.com/us/album/in-streams/470365934', type: 'album',
    },
  ],
  '24836656': [ // Invisible — Apple has the album but doesn't list it under the artist
    {
      id: '401686454', title: 'El Jardin de los Presentes',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/44/f2/db/mzi.guvztiab.jpg/500x500bb.jpg',
      year: 1976, isSingle: false, isCompilation: false, trackCount: 8,
      url: 'https://music.apple.com/us/album/el-jardin-de-los-presentes/401686454', type: 'album',
    },
  ],
  '74566445': [ // 高中正義 (Masayoshi Takanaka) — jp-only releases
    {
      id: '1444174484', title: '虹伝説 -The Rainbow Goblins-',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/a2/33/3b/a2333b15-c21e-7979-cfd0-5e42c2fa362d/00602498911693.rgb.jpg/500x500bb.jpg',
      year: 1981, isSingle: false, isCompilation: false, trackCount: 14,
      url: 'https://music.apple.com/jp/album/%E8%99%B9%E4%BC%9D%E8%AA%AC-the-rainbow-goblins/1444174484', type: 'album',
    },
    {
      id: '910928809', title: 'SUPER STUDIO LIVE!',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music5/v4/4b/61/be/4b61beb4-d52e-6f62-387e-fdf3fb3f6e36/SUPER_STUDIO_LIVE_mid.jpg/500x500bb.jpg',
      year: 1980, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/jp/album/super-studio-live/910928809', type: 'album',
    },
    {
      id: '1793109857', title: '夏道',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/db/9f/d4/db9fd471-7d57-cb46-4007-1cdaa24c0f40/199066487341.jpg/500x500bb.jpg',
      year: 2009, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/jp/album/%E5%A4%8F%E9%81%93/1793109857', type: 'album',
    },
    {
      id: '715890826', title: 'Little Richard meet Takanaka',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/4c/1b/a5/4c1ba518-cdb0-32ef-f9d6-40a9e5ccc6b1/00094631372353.jpg/500x500bb.jpg',
      year: 1992, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/jp/album/little-richard-meet-takanaka/715890826', type: 'album',
    },
  ],
  '24329193': [ // Verdena — Italian releases Apple never licensed for `us`.
    // Il suicidio dei samurai is the 2004 original; `us` carries only the 2024
    // remaster, which the discography's base-title dedup drops in its favour.
    {
      id: '1442395552', title: 'Wow',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/36/60/e4/3660e4dd-deec-01e5-06a0-ef5fef98a0f7/00602527613536.rgb.jpg/500x500bb.jpg',
      year: 2011, isSingle: false, isCompilation: false, trackCount: 27,
      url: 'https://music.apple.com/it/album/wow/1442395552', type: 'album',
    },
    {
      id: '1443998256', title: 'Il suicidio dei samurai',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/3b/89/63/3b8963c0-9cce-03f6-14e9-bb95139fbb62/00602498159446.rgb.jpg/500x500bb.jpg',
      year: 2004, isSingle: false, isCompilation: false, trackCount: 11,
      url: 'https://music.apple.com/it/album/il-suicidio-dei-samurai/1443998256', type: 'album',
    },
    {
      id: '1445115972', title: 'Valvonauta - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/26/6f/06/266f0624-448b-83c9-5def-62174f80906e/00602527483245.rgb.jpg/500x500bb.jpg',
      year: 1999, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/it/album/valvonauta-ep/1445115972', type: 'album',
    },
    {
      id: '1443377495', title: 'Viba - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/da/24/40/da24404d-90cc-aed6-8858-47d38c7fc438/00602527483252.rgb.jpg/500x500bb.jpg',
      year: 2000, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/it/album/viba-ep/1443377495', type: 'album',
    },
    {
      id: '1442490156', title: 'Spaceman - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/fd/f1/d7/fdf1d78a-42ca-2b6c-abf9-6f92d970a9bb/00602527483269.rgb.jpg/500x500bb.jpg',
      year: 2001, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/it/album/spaceman-ep/1442490156', type: 'album',
    },
    {
      id: '1445119582', title: 'Miami safari - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/62/ec/89/62ec89c9-3c88-a05b-c7ba-f91075c2cc37/00731458897927.rgb.jpg/500x500bb.jpg',
      year: 2002, isSingle: false, isCompilation: false, trackCount: 5,
      url: 'https://music.apple.com/it/album/miami-safari-ep/1445119582', type: 'album',
    },
    {
      id: '1445134816', title: 'Luna - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/e0/37/02/e03702dd-d905-140e-1646-98d71052f2fa/00602498159460.rgb.jpg/500x500bb.jpg',
      year: 2004, isSingle: false, isCompilation: false, trackCount: 5,
      url: 'https://music.apple.com/it/album/luna-ep/1445134816', type: 'album',
    },
    {
      id: '1443332712', title: 'Canos - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/9c/14/b3/9c14b339-53a4-f094-90ea-4ab04b8ba091/00602517390287.rgb.jpg/500x500bb.jpg',
      year: 2007, isSingle: false, isCompilation: false, trackCount: 6,
      url: 'https://music.apple.com/it/album/canos-ep/1443332712', type: 'album',
    },
    {
      id: '1444586649', title: 'Split - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/37/7d/ef/377defa0-e34c-1941-b909-254ce2b2f734/00602557116946.rgb.jpg/500x500bb.jpg',
      year: 2016, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/it/album/split-ep/1444586649', type: 'album',
    },
  ],
  '137080341': [ // Fabri Fibra — neither is licensed for `us` (both present on it)
    {
      id: '1440767333', title: 'Turbe giovanili',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/6f/66/ee/6f66ee1b-fd42-1397-d222-f284115c8b5a/00602527404899.rgb.jpg/500x500bb.jpg',
      year: 2002, isSingle: false, isCompilation: false, trackCount: 19,
      url: 'https://music.apple.com/it/album/turbe-giovanili/1440767333', type: 'album',
    },
    {
      id: '1445125411', title: 'Applausi Per Fibra - EP',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/2b/8e/98/2b8e9884-c957-42f0-b7a8-ce4ff3c84597/00602498780053.rgb.jpg/500x500bb.jpg',
      year: 2006, isSingle: false, isCompilation: false, trackCount: 4,
      url: 'https://music.apple.com/it/album/applausi-per-fibra-ep/1445125411', type: 'album',
    },
    {
      id: '1442532919', title: 'Chi Vuole Essere Fabri Fibra ?',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/ad/1e/08/ad1e085d-b976-9a79-7a0a-b5e715bd2854/00602527028484.rgb.jpg/500x500bb.jpg',
      year: 2009, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/it/album/chi-vuole-essere-fabri-fibra/1442532919', type: 'album',
    },
  ],
  '117436': [ // Jorge Ben Jor — Força Bruta isn't licensed for `us` (present on gb)
    {
      id: '1402139880', title: 'Força Bruta',
      artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/bf/13/b2/bf13b2eb-a141-f0d2-4a8f-76448b17163e/18UMGIM38575.rgb.jpg/500x500bb.jpg',
      year: 1970, isSingle: false, isCompilation: false, trackCount: 10,
      url: 'https://music.apple.com/gb/album/forca-bruta-feat-trio-mocoto/1402139880', type: 'album',
    },
  ],
};

// Apple releases an ARTIST_ALBUM_OVERRIDES entry stands in for (`replaces`):
// left in, the same record would show twice on the artist page and in search,
// and logging could land on the wrong edition. Duran Duran's debut is the
// case — `us` has only the US reissue, the original comes from gb.
const REPLACED_ALBUM_IDS = new Set(
  Object.values(ARTIST_ALBUM_OVERRIDES).flat().flatMap(o => o.replaces ?? []),
);

// Track count below which a release might be an EP — but only might. Anything
// this thin gets its run time checked before being called one.
const FEW_TRACKS = 6;
// A thin release at least this long is an album, not an EP. Classic prog LPs run
// 41-52 minutes over five tracks; EPs of the same track count are typically
// 15-20. Nothing in between is common enough to be worth agonising over.
const EP_MAX_RUN_MS = 25 * 60 * 1000;

// Apple sets isCompilation on some plain studio albums — Destruction's whole
// Nuclear Blast run (Day of Reckoning, Spiritual Genocide, Under Attack) — which
// then sit in Collections and drop out of the "X of Y albums" count and the
// artist rating. The flag can't just be ignored: Apple sets it on real best-ofs
// too (Anthrax's Attack of the Killer B's). MusicBrainz tells the two apart, so
// the discography asks it about the few flagged releases whose title doesn't
// already say what they are. Answers are cached for 30 days; on any failure the
// release keeps Apple's flag, so an outage leaves the tabs as they were.
const MB_TYPE_TTL = 30 * 24 * 60 * 60 * 1000;
const MB_LOOKUPS_PER_BUILD = 8;
const MB_HEADERS = { 'User-Agent': 'Listend/1.0 (contact@listend.app)' };

// MusicBrainz allows one request a second per client and answers 503 past it.
let mbQueue = Promise.resolve();
const mbThrottled = fn => {
  const run = mbQueue.then(fn);
  mbQueue = run.catch(() => {}).then(() => new Promise(r => setTimeout(r, 1100)));
  return run;
};

// true: a plain studio album. false: a compilation, live record, etc., or not
// on MusicBrainz. null: couldn't ask, or `budget.left` (network lookups this
// caller still allows) ran out before an uncached answer — either way
// `budget.incomplete` is set, so the caller knows to retry soon.
async function mbIsPlainAlbum(artistName, title, budget) {
  const cleanTitle = title.replace(VARIANT_SUFFIX_RE, '').trim() || title;
  const key = `mb_plain_album_${searchKey(artistName)}_${searchKey(cleanTitle)}`;
  const mem = cacheGet(key);
  if (mem) return mem.plain;
  const db = await getCached(key, MB_TYPE_TTL);
  if (db) { cacheSet(key, db, TTL_6H); return db.plain; }
  if (budget.left <= 0) { budget.incomplete = true; return null; }
  budget.left--;

  const lucene = s => s.replace(/["\\]/g, ' ');
  const query = `artist:"${lucene(artistName)}" AND releasegroup:"${lucene(cleanTitle)}"`;
  try {
    const resp = await mbThrottled(() => fetch(
      `https://musicbrainz.org/ws/2/release-group?query=${encodeURIComponent(query)}&limit=5&fmt=json`,
      { headers: MB_HEADERS, signal: AbortSignal.timeout(5000) },
    ));
    if (!resp.ok) { budget.incomplete = true; return null; }
    const groups = (await resp.json())['release-groups'] ?? [];
    const match = groups.find(g =>
      searchKey(g.title) === searchKey(cleanTitle) &&
      (g['artist-credit'] ?? []).some(c => searchKey(c.name) === searchKey(artistName)));
    const entry = { plain: !!match && match['primary-type'] === 'Album' && (match['secondary-types'] ?? []).length === 0 };
    cacheSet(key, entry, TTL_6H);
    await setCache(key, entry).catch(() => {});
    return entry.plain;
  } catch { budget.incomplete = true; return null; }
}

// Total run time for a handful of albums, in one batched Apple Music call.
// Returns a Map of id → milliseconds, omitting anything it can't resolve; every
// caller treats a missing entry as "unknown" and falls back to track count, so a
// failure here degrades to the old behaviour rather than breaking the tabs.
async function resolveShortRunTimes(items) {
  const ids = items.map(i => i.id).filter(id => /^\d+$/.test(id));
  if (ids.length === 0) return new Map();

  // Ask each album's own storefront: a pinned record isn't on `us`, so asking
  // there drops it and it files by track count — Catapilla's 1971 LP, four
  // tracks and 41 minutes, landed under EPs.
  const byStorefront = new Map();
  for (const id of ids) {
    const sf = storefrontFor(id);
    if (!byStorefront.has(sf)) byStorefront.set(sf, []);
    byStorefront.get(sf).push(id);
  }

  const runTimes = new Map();
  // Apple caps ids per request; these lists are tiny, but chunk anyway.
  for (const [sf, sfIds] of byStorefront) for (let i = 0; i < sfIds.length; i += 25) {
    const chunk = sfIds.slice(i, i + 25);
    try {
      const data = await amFetch(`/catalog/${sf}/albums?ids=${chunk.join(',')}&include=tracks`);
      for (const album of (data.data ?? [])) {
        const tracks = album.relationships?.tracks?.data ?? [];
        if (tracks.length === 0) continue;
        const total = tracks.reduce((ms, t) => ms + (t.attributes?.durationInMillis ?? 0), 0);
        if (total > 0) runTimes.set(album.id, total);
      }
    } catch (err) {
      console.warn('[artist-discography] run-time lookup failed, falling back to track count:', err.message ?? err);
    }
  }
  return runTimes;
}

// ── Artist discography ────────────────────────────────────────────────────────
// Builds the grouped discography { albums, epsAndMixtapes, collections, live }
// for an Apple Music artist ID. Extracted out of the route below so the artist
// rating endpoint can reuse the exact same bucketing — the rating has to be
// built from the same albums/EPs the Discography tabs show, not from a second
// opinion that drifts the moment either side is tweaked.

async function buildArtistDiscography(id, bust = false) {
  if (!id || id === 'undefined') {
    const err = new Error('artist id is required and must not be "undefined"');
    err.status = 400;
    throw err;
  }

  const CACHE_KEY = `catalog_artist_albums_${id}`;

  if (!bust) {
    const mem = cacheGet(CACHE_KEY);
    if (mem) { console.log('[artist-discography] cache hit (memory)'); return mem; }

    const db = await getCached(CACHE_KEY, TTL_24H);
    if (db) { console.log('[artist-discography] cache hit (db)'); cacheSet(CACHE_KEY, db, TTL_6H); return db; }
  }

  const toItem = item => {
    const attrs = item.attributes ?? {};
    return {
      id:            item.id,
      title:         attrs.name ?? '',
      artworkUrl:    amArtwork(attrs.artwork),
      year:          parseInt(attrs.releaseDate?.slice(0, 4) ?? '0', 10),
      isSingle:      attrs.isSingle      ?? null,
      isCompilation: attrs.isCompilation ?? null,
      trackCount:    attrs.trackCount    ?? null,
      url:           attrs.url           ?? '',
      type:          (attrs.albumType ?? '').toLowerCase() || 'unknown',
    };
  };

  // Allowlist: these titles always go into EPs & Mixtapes regardless of other flags
  const TITLE_ALLOWLIST = [
    'members only, vol.',
    'a ghetto christmas carol',
  ];
  const inAllowlist = title => TITLE_ALLOWLIST.some(t => title.toLowerCase().includes(t));

  // Expanded editions whose title doesn't say "deluxe". Left to the album
  // rules they land in Albums, where the base-title dedup folds them into the
  // original and they vanish from the profile entirely.
  const COLLECTION_TITLES = [
    'habibti (fomo)',   // Drake's expanded HABIBTI
    // The scrapped 1993 sessions of the album, not an edition of it.
    'give out but don\'t give up (the original memphis recordings)',   // Primal Scream
    // The Stone Roses' singles and B-sides, which Apple doesn't flag.
    'turns into stone',
    'the stone roses: turns into stone',
  ];
  const inCollectionTitles = title => COLLECTION_TITLES.includes(title.toLowerCase());

  // Studio albums Apple flags isCompilation, which would file them under
  // Collections — and leave the album's own expanded edition alone in Albums.
  const NOT_COMPILATION_TITLES = [
    'give out but don\'t give up',   // Primal Scream, 1994
    'evil heat',                     // Primal Scream, 2002
  ];
  const isFalseCompilation = title => NOT_COMPILATION_TITLES.includes(title.toLowerCase());

  // "dal vivo" / "en vivo" / "ao vivo": Italian, Spanish and Portuguese for
  // live — Subsonica's Una nave in una foresta dal vivo sat under Albums.
  // iTunes Festival releases are all concert recordings, but the title never
  // says "live" — Amy Winehouse's iTunes Festival: London 2007 sat under Albums.
  const LIVE_RE       = /\b(live|concert|tour|session|performance)\b|\b(dal|en|ao)\s+vivo\b|apple(?:\s+music)?\s+presents|itunes\s+festival|chopnotslop|chopped\s+not\s+slopped/i;
  const COLLECTION_RE = /\b(greatest\s+hits?|highlights?|collection|deluxe)\b|best\s+of\b/i;
  // The dotted spelling needs its own alternative: \bep\b does not match "E.P.".
  // It used to land in EPs anyway via the track-count rule, so the gap only
  // showed once run time started promoting thin releases to albums — e.g.
  // Godspeed's `The "Pretty Little Lightning Paw" E.P.`, four long tracks.
  const EP_MIX_RE     = /\b(ep|mixtape|acoustic|acapella|a\s+cappella|remixes?|instrumental|karaoke)\b|\be\.\s?p\./i;

  // Titles that match LIVE_RE by accident (word is part of the title, not a descriptor)
  const LIVE_FALSE_POSITIVES = [
    'live.love.a$ap',
    'long.live.a$ap',
    'live a little',   // Elvis — Live a Little, Love a Little
    'live at the sand trap',   // Dos Gringos — studio album; written on deployment in Iraq
    'magical mystery tour',    // The Beatles — studio album
  ];
  const isLiveFalsePositive = title => LIVE_FALSE_POSITIVES.some(t => title.toLowerCase().includes(t));

  // Returns which tab bucket an item belongs to. `shortRunTimes` maps an id to
  // its total run time for the few releases thin enough that track count alone
  // can't tell an EP from an album; see resolveShortRunTimes below.
  const categorize = (item, shortRunTimes) => {
    const t = item.title;
    if (FORCED_RELEASE_TAB[item.id]) return FORCED_RELEASE_TAB[item.id];
    if (item.isLive) return 'live';   // a concert whose title doesn't say so
    if (LIVE_RE.test(t) && !isLiveFalsePositive(t)) return 'live';
    if (inAllowlist(t)) return 'epsAndMixtapes';
    // A mixtape belongs with the EPs however long it runs — Exmilitary and
    // nostalgia, ULTRA are 49 and 42 minutes, so the clock calls them albums.
    if (item.isMixtape) return 'epsAndMixtapes';
    if ((item.isCompilation === true && !isFalseCompilation(t)) || COLLECTION_RE.test(t) || inCollectionTitles(t)) return 'collections';
    if (EP_MIX_RE.test(t)) return 'epsAndMixtapes';
    if (item.url && item.url.toLowerCase().includes('/single/')) return 'epsAndMixtapes';
    // Albums Listend carries itself know their own run time (Apple has no entry
    // to ask about), so the clock decides for them at any track count.
    if (item.runMs != null) return item.runMs >= EP_MAX_RUN_MS ? 'albums' : 'epsAndMixtapes';
    if (item.trackCount !== null && item.trackCount < FEW_TRACKS) {
      // Track count on its own files every prog record as an EP: Wish You Were
      // Here, Animals and Atom Heart Mother are five tracks each and 41-52
      // minutes long. An EP is short in time, not in track count, so ask the
      // clock when we have it and only fall back to the count when we don't.
      const runMs = shortRunTimes?.get(item.id);
      if (runMs == null) return 'epsAndMixtapes';
      return runMs >= EP_MAX_RUN_MS ? 'albums' : 'epsAndMixtapes';
    }
    return 'albums';
  };

  let allItems = [];
  // A manual artist has no Apple Music entry; their albums arrive via the
  // manual-album merge below, so skip straight past the catalog pagination.
  let nextPath = manualArtistById(id) ? null : `/catalog/us/artists/${id}/albums?limit=25`;
  let page = 0;
  const PAGE_CAP = 5;
  const artistNames = [];   // for the MusicBrainz check below
  while (nextPath && page < PAGE_CAP) {
    console.log(`[/catalog/artist/albums] fetching page ${page + 1}/${PAGE_CAP}: ${nextPath}`);
    try {
      const data = await amFetch(nextPath);
      if (page === 0 && data.data?.length) {
        data.data.slice(0, 3).forEach((item, i) => {
          const a = item.attributes ?? {};
          console.log(`[/catalog/artist/albums] item[${i}] attrs: name="${a.name}" isSingle=${a.isSingle} isCompilation=${a.isCompilation} trackCount=${a.trackCount} albumType="${a.albumType}" url="${a.url}"`);
        });
      }
      allItems = allItems.concat((data.data ?? []).map(toItem));
      for (const item of data.data ?? []) if (item.attributes?.artistName) artistNames.push(item.attributes.artistName);
      nextPath = data.next ? data.next.replace('/v1', '') : null;
    } catch (pageErr) {
      console.warn(`[/catalog/artist/albums] page ${page + 1} failed, stopping pagination:`, pageErr.message);
      nextPath = null;
    }
    page++;
  }

  allItems = allItems.filter(a => !REPLACED_ALBUM_IDS.has(a.id));
  const overrides = [
    ...(ARTIST_ALBUM_OVERRIDES[id] ?? []),
    ...manualAlbumsByArtist(id).map(manualAlbumAsArtistItem),
  ].filter(o => !allItems.some(a => a.id === o.id));
  if (overrides.length > 0) {
    console.log(`[/catalog/artist/albums] merging ${overrides.length} manual override(s):`, overrides.map(o => o.title));
    allItems = allItems.concat(overrides);
  }

  console.log(`[/catalog/artist/albums] ALL titles fetched (${allItems.length}):`, allItems.map(i => `"${i.title}" isSingle=${i.isSingle} isCompilation=${i.isCompilation} trackCount=${i.trackCount}`));

  // Global singles exclusion — runs before tab categorisation
  const isSingleRelease = item =>
    !FORCED_RELEASE_TAB[item.id] && (
      item.isSingle === true ||
      item.trackCount === 1 ||
      /\s*-\s*single\b/i.test(item.title));
  const nonSingles = allItems.filter(item => !isSingleRelease(item));
  console.log(`[/catalog/artist/albums] ${allItems.length} total → ${nonSingles.length} after singles exclusion`);

  // Releases Apple flags as compilations although their title doesn't say so —
  // ask MusicBrainz whether each is really a studio album (see mbIsPlainAlbum).
  // The artist's own name is the one most of their releases carry; a feature
  // credit like "Anthrax & Public Enemy" never outnumbers it. Network lookups
  // are capped per build so a cold page stays quick; the rest are answered on
  // later builds as the cache fills.
  const mbBudget = { left: MB_LOOKUPS_PER_BUILD, incomplete: false };
  const artistName = Object.entries(artistNames.reduce((n, a) => ({ ...n, [a]: (n[a] ?? 0) + 1 }), {}))
    .sort((x, y) => y[1] - x[1])[0]?.[0];
  if (artistName) {
    for (const item of nonSingles) {
      if (item.isCompilation !== true || !/^\d+$/.test(item.id)) continue;
      const t = item.title;
      if (COLLECTION_RE.test(t) || inCollectionTitles(t) || isFalseCompilation(t)) continue;
      if (LIVE_RE.test(t) && !isLiveFalsePositive(t)) continue;
      if (await mbIsPlainAlbum(artistName, t, mbBudget) === true) {
        console.log(`[artist-discography] "${t}": Apple says compilation, MusicBrainz says studio album`);
        item.isCompilation = false;
      }
    }
  }

  // Total run time for the handful of releases that are thin on tracks but might
  // still be albums. Only these are looked up, in one batched call, so a typical
  // artist costs nothing extra and the result is cached with the discography.
  const shortRunTimes = await resolveShortRunTimes(
    nonSingles.filter(item =>
      item.trackCount !== null &&
      item.trackCount < FEW_TRACKS &&
      categorize(item, null) === 'epsAndMixtapes' &&
      !inAllowlist(item.title) &&
      !EP_MIX_RE.test(item.title)),
  );

  // Bucket items into 4 tab categories
  const buckets = { albums: [], epsAndMixtapes: [], collections: [], live: [] };
  for (const item of nonSingles) buckets[categorize(item, shortRunTimes)].push(item);

  // An album `us` carries only as a deluxe edition — Pantera's Far Beyond
  // Driven, Anthrax's Sound of White Noise — went to Collections on the word
  // "deluxe" alone, leaving it out of Albums and the "X of Y albums" count. With
  // no plain edition in Albums to stand for it, it takes the album's place.
  // Only when the edition suffix is what matched: "Greatest Hits (Deluxe)"
  // stays put.
  // An EP's deluxe has its plain edition under EPs, not Albums — Joji's In
  // Tongues (Deluxe) against "In Tongues - EP" — so count those too.
  const editionBase = title => baseTitle(title).replace(/\s*-\s*(ep|single)$/, '');
  const albumBases = new Set([...buckets.albums, ...buckets.epsAndMixtapes].map(item => editionBase(item.title)));
  buckets.collections = buckets.collections.filter(item => {
    const t = item.title;
    const editionOnly =
      item.isCompilation !== true && !inCollectionTitles(t) &&
      !COLLECTION_RE.test(t.replace(VARIANT_SUFFIX_RE, ''));
    if (!editionOnly || albumBases.has(editionBase(t))) return true;
    console.log(`[artist-discography] "${t}": only edition of the album, filing under Albums`);
    buckets.albums.push(item);
    albumBases.add(editionBase(t));
    return false;
  });

  // Deduplicate each bucket: same title (case-insensitive) + same year → keep higher trackCount
  const dedupBucket = items => {
    const map = new Map();
    for (const item of items) {
      const key = `${item.title.toLowerCase()}::${item.year}`;
      const existing = map.get(key);
      if (!existing || (item.trackCount ?? 0) > (existing.trackCount ?? 0)) map.set(key, item);
    }
    return [...map.values()];
  };

  // Base-title dedup (strips parenthetical suffixes across years), run on every
  // bucket rather than albums alone: Kanye's Collections tab carried both
  // "Watch the Throne (Deluxe)" and "Watch the Throne (Deluxe Version)",
  // identical 16-track 2011 editions that the title+year dedup can't see.
  // A plain edition of a nicknamed album folds into it when the nickname is the
  // only one on that base: Apple's "The Beatles (Remastered)" is the White
  // Album. Weezer has six nicknames on one base, so none of them absorb it.
  const NICKNAME_KEY_RE = /\s+\([^()]*\balbum\)$/;
  const nicknamesByPlain = new Map();
  for (const item of nonSingles) {
    const key = baseTitle(item.title);
    if (!NICKNAME_KEY_RE.test(key)) continue;
    const plain = key.replace(NICKNAME_KEY_RE, '');
    nicknamesByPlain.set(plain, (nicknamesByPlain.get(plain) ?? new Set()).add(key));
  }
  // "The Stone Roses: Turns Into Stone" is "Turns Into Stone" with the band's
  // name in front, so the artist prefix is dropped before grouping.
  const artistPrefix = artistName ? `${artistName.toLowerCase()}: ` : null;
  const groupKey = title => {
    let key = baseTitle(title);
    if (artistPrefix && key.startsWith(artistPrefix) && key.length > artistPrefix.length) key = key.slice(artistPrefix.length);
    const nicks = nicknamesByPlain.get(key);
    return nicks?.size === 1 ? [...nicks][0] : key;
  };

  // With no plain-titled edition, a plain remaster stands for the album, not
  // whichever box set has the most tracks: The Stone Roses showed as the
  // 56-track 20th Anniversary Collectors Edition, cover and all, while the
  // 12-track "(Remastered 2009)" everyone logs was folded away.
  const isPlainRemaster = title => {
    const suffix = title.match(VARIANT_SUFFIX_RE)?.[0] ?? '';
    return /remaster/i.test(suffix) && !/anniversary|deluxe|collector|expanded|bonus|super|box|special|legacy/i.test(suffix);
  };

  const dedupByBaseTitle = items => {
    const byBase = new Map();
    // A record Listend carries itself (manualAlbums.js) was added on purpose and
    // is never another edition of an Apple album — Elis Regina's 1980 "Elis"
    // was folding into one of her five other self-titled LPs and vanishing.
    const carried = [];
    for (const item of items) {
      if (String(item.id).startsWith('lst-')) { carried.push(item); continue; }
      const key = groupKey(item.title);
      const existing = byBase.get(key);
      if (!existing) { byBase.set(key, item); continue; }
      const itemHasSuffix     = /[\(\[]/.test(item.title);
      const existingHasSuffix = /[\(\[]/.test(existing.title);
      if (!itemHasSuffix && existingHasSuffix) { byBase.set(key, item); continue; }
      if (itemHasSuffix && !existingHasSuffix) continue;
      const itemPlainRemaster     = isPlainRemaster(item.title);
      const existingPlainRemaster = isPlainRemaster(existing.title);
      if (itemPlainRemaster && !existingPlainRemaster) { byBase.set(key, item); continue; }
      if (!itemPlainRemaster && existingPlainRemaster) continue;
      if ((item.trackCount ?? 0) > (existing.trackCount ?? 0)) { byBase.set(key, item); continue; }
      if ((item.trackCount ?? 0) < (existing.trackCount ?? 0)) continue;
      if (item.year < existing.year) { byBase.set(key, item); continue; }
      if (item.year > existing.year) continue;
      // Same record twice over, so keep the tidier title — "(Deluxe)" over
      // "(Deluxe Version)" — instead of whichever Apple happened to list first.
      if (item.title.length < existing.title.length) byBase.set(key, item);
    }
    return [...byBase.values(), ...carried];
  };

  const grouped = {
    albums:         dedupBucket(dedupByBaseTitle(buckets.albums)),
    epsAndMixtapes: dedupBucket(dedupByBaseTitle(buckets.epsAndMixtapes)),
    collections:    dedupBucket(dedupByBaseTitle(buckets.collections)),
    live:           dedupBucket(dedupByBaseTitle(buckets.live)),
  };

  console.log(`[artist-discography] success — albums:${grouped.albums.length} eps:${grouped.epsAndMixtapes.length} collections:${grouped.collections.length} live:${grouped.live.length}`);
  // A MusicBrainz answer missing (503s are common) would otherwise pin a
  // studio album in Collections for the day; keep this build briefly instead.
  if (mbBudget.incomplete) {
    console.log('[artist-discography] MusicBrainz check incomplete — caching for 10 min only');
    cacheSet(CACHE_KEY, grouped, TTL_10M);
    return grouped;
  }
  cacheSet(CACHE_KEY, grouped, TTL_6H);
  await setCache(CACHE_KEY, grouped);
  return grouped;
}

// ── GET /catalog/artist/:id/albums ────────────────────────────────────────────
// Returns discography grouped by type: { albums, epsAndMixtapes, collections, live }.

app.get(['/catalog/artist/:id/albums', '/spotify/artist/:id/albums'], [
  param('id').trim().matches(/^[a-zA-Z0-9_-]+$/).withMessage('invalid id').isLength({ max: 50 }),
  validate,
], async (req, res) => {
  const { id } = req.params;
  const bust = req.query.bust === '1';
  console.log(`[/catalog/artist/albums] ── START id="${id}" bust=${bust}`);

  try {
    res.json(await buildArtistDiscography(id, bust));
  } catch (err) {
    const msg = err.message ?? String(err);
    console.error('[/catalog/artist/albums] ERROR:', msg);
    console.error('[/catalog/artist/albums] STACK:', err.stack);
    res.status(err.status ?? 500).json({ error: msg });
  }
});

// ── Artist rating ─────────────────────────────────────────────────────────────
// One score for an artist's body of work, derived from the ratings Listend
// users gave their individual albums.
//
// Statistically the same shape as /api/discover/community-top-rated: a raw
// average lets a barely-rated record swing an artist wildly — three 10s on an
// obscure EP shouldn't outrank a catalogue with hundreds of ratings behind it —
// so every average here is pulled toward the site-wide mean in proportion to
// how little evidence backs it.
//
// Only studio albums and EPs/mixtapes count. Compilations and live records are
// deliberately excluded: greatest-hits packages rate absurdly high and live
// albums low, and neither says much about the artist's actual work.

// An album must have this many ratings of its own before it contributes.
// Deliberately the same number as MIN_RATINGS_TO_SHOW in app/album-detail.tsx:
// that screen hides an album's average until 5 people have rated it, so without
// a matching floor here the artist score publishes an average built entirely
// out of figures the app refuses to show one screen over — and at one or two
// ratings an album, close to exposing individual people's scores.
const ARTIST_RATING_MIN_ALBUM_RATINGS = 5;

// Gate — below this the score is withheld rather than shown shakily. Two albums
// is enough: artists with short catalogues (Frank Ocean has two studio albums
// and 150+ ratings) were being hidden despite more evidence behind them than
// artists with three thinly-rated ones.
//
// There is no separate total-ratings floor. Two qualifying albums already carry
// at least 2 x ARTIST_RATING_MIN_ALBUM_RATINGS ratings between them, so any such
// floor at or below that could never reject anything on its own.
const ARTIST_RATING_MIN_ALBUMS = 2;

// Shrinkage strength, in "ratings of an average release" — at 10, an artist
// scraping past the gate sits halfway between their own average and the mean.
const ARTIST_RATING_PRIOR = 10;

// Every rated album in the app, keyed by folded base-title + artist, so an
// artist's releases can be looked up without re-scanning user_albums on each
// request. Cached 30 min like the other community aggregates — with a small
// user base a handful of new ratings visibly moves an average.
const ALBUM_RATING_INDEX_KEY = 'community:album-rating-index';

async function getAlbumRatingIndex() {
  const mem = cacheGet(ALBUM_RATING_INDEX_KEY);
  if (mem) return mem;

  const cached = await getCached(ALBUM_RATING_INDEX_KEY, TTL_30M);
  if (cached) { cacheSet(ALBUM_RATING_INDEX_KEY, cached, TTL_30M); return cached; }

  // maxPages is raised well above fetchAllRows' default of 20: that caps at
  // 20k rows, and there are already 27k+ rated rows, so the default silently
  // dropped about a quarter of every artist's ratings.
  const rows = await fetchAllRows((from, to) => supabase
    .from('user_albums')
    .select('title, artist, rating')
    .not('rating', 'is', null)
    .gt('rating', 0)
    .range(from, to), 1000, 200);

  // Null prototype so an album literally titled "__proto__" can't collide with
  // Object.prototype. Survives the JSON round-trip through api_cache as a plain
  // object, which is why every read below goes through hasOwnProperty.
  const totals = Object.create(null);
  let sum = 0;
  let count = 0;
  for (const r of (rows ?? [])) {
    if (!r.title || !r.artist) continue;
    const key = `${foldDiacritics(baseTitle(r.title))}::${foldDiacritics(r.artist)}`;
    const e = totals[key] ?? (totals[key] = { total: 0, count: 0 });
    e.total += r.rating;
    e.count++;
    sum += r.rating;
    count++;
  }

  const index = { totals, globalMean: count > 0 ? sum / count : 0, ratingCount: count };
  console.log(`[artist-rating] built album rating index — ${count} ratings across ${Object.keys(totals).length} albums, mean ${index.globalMean.toFixed(2)}`);
  cacheSet(ALBUM_RATING_INDEX_KEY, index, TTL_30M);
  await setCache(ALBUM_RATING_INDEX_KEY, index);
  return index;
}

// ── GET /api/artist/:id/rating?name=<artist name> ─────────────────────────────
// The artist name is needed because user_albums stores artist as free text —
// matching is done on title+artist, the same join album-detail and the Discover
// community lists use, not on catalog IDs (which fragment across reissues).
//
// Only memory-cached per artist: the expensive part is the shared rating index,
// which is db-cached, and writing one api_cache row per artist would bloat it.

app.get('/api/artist/:id/rating', [
  param('id').trim().matches(/^[a-zA-Z0-9_-]+$/).withMessage('invalid id').isLength({ max: 50 }),
  query('name').trim().notEmpty().withMessage('name is required').isLength({ max: 200 }),
  validate,
], async (req, res) => {
  const { id } = req.params;
  const name = req.query.name;
  const artistKey = foldDiacritics(name);
  const CACHE_KEY = `artist_rating_${id}_${artistKey}`;

  const mem = cacheGet(CACHE_KEY);
  if (mem) return res.json(mem);

  try {
    const [disc, index] = await Promise.all([
      buildArtistDiscography(id),
      getAlbumRatingIndex(),
    ]);

    const releases = [...(disc.albums ?? []), ...(disc.epsAndMixtapes ?? [])];
    const rated = [];
    let ratedAlbumCount = 0;
    const seen = new Set();
    for (const release of releases) {
      const key = `${foldDiacritics(baseTitle(release.title))}::${artistKey}`;
      // A standard and a deluxe edition are one album, and one album gets one
      // entry — otherwise a record reissued three times counts three times.
      if (seen.has(key)) continue;
      seen.add(key);
      if (!Object.prototype.hasOwnProperty.call(index.totals, key)) continue;
      const entry = index.totals[key];
      ratedAlbumCount++;
      if (entry.count < ARTIST_RATING_MIN_ALBUM_RATINGS) continue;
      rated.push(entry);
    }

    const ratingCount = rated.reduce((n, e) => n + e.count, 0);
    const eligible = rated.length >= ARTIST_RATING_MIN_ALBUMS;

    let score = null;
    if (eligible) {
      // Pool every rating across the artist's releases, then shrink the result
      // toward the site-wide mean on total evidence.
      //
      // This deliberately weights each release by how many people rated it,
      // rather than giving every album an equal vote. Equal votes sound fairer
      // but punish deep catalogues: The Beatles' 13 ratings-weighted albums
      // average 8.1, yet letting Yellow Submarine (13 ratings) count as much as
      // Abbey Road (104) dragged them to 7.7 — and Pink Floyd lost a full point
      // the same way. Weighting by ratings tracks what the community actually
      // listened to and thought, which is what the number claims to say.
      const total = rated.reduce((sum, e) => sum + e.total, 0);
      const shrunk =
        (total + index.globalMean * ARTIST_RATING_PRIOR) /
        (ratingCount + ARTIST_RATING_PRIOR);
      score = Math.round(shrunk * 10) / 10;
    }

    const payload = {
      score,
      eligible,
      // albumCount/ratingCount describe what actually fed the score, so they
      // only ever cover albums past the per-album floor. ratedAlbumCount counts
      // every release with any ratings at all — the client needs it to tell
      // "nobody has touched this artist" apart from "rated, but not enough yet".
      albumCount: rated.length,
      ratingCount,
      ratedAlbumCount,
      minAlbums: ARTIST_RATING_MIN_ALBUMS,
      minAlbumRatings: ARTIST_RATING_MIN_ALBUM_RATINGS,
    };
    console.log(`[artist-rating] id="${id}" name="${name}" → score=${score} albums=${rated.length}/${ratedAlbumCount} ratings=${ratingCount}`);
    cacheSet(CACHE_KEY, payload, TTL_30M);
    res.json(payload);
  } catch (err) {
    console.error('[/api/artist/rating]', err.message ?? err);
    res.status(err.status ?? 500).json({ error: 'Internal server error' });
  }
});

// ── GET /catalog/recommendations — ?trackIds=id1&trackIds=id2&excludeAlbumId=id ─
// Uses Apple Music search on each seed track ID to find related albums.
// Returns [] silently on failure so the frontend simply hides the section.

app.get(['/catalog/recommendations', '/spotify/recommendations'], [
  query('trackIds').optional().customSanitizer(v =>
    (Array.isArray(v) ? v : [v]).map(s => String(s ?? '').trim()).filter(s => /^[a-zA-Z0-9_-]+$/.test(s)).slice(0, 2)
  ),
  query('excludeAlbumId').optional().trim().matches(/^[a-zA-Z0-9_-]*$/).isLength({ max: 50 }),
  validate,
], async (req, res) => {
  const rawIds = req.query.trackIds ?? [];
  const trackIds = (Array.isArray(rawIds) ? rawIds : [rawIds]).filter(Boolean).slice(0, 2);
  const excludeAlbumId = (req.query.excludeAlbumId ?? '').trim();

  if (!trackIds.length) return res.status(400).json({ error: 'trackIds required' });

  const CACHE_KEY = `catalog_recs_${trackIds.join('_')}_excl_${excludeAlbumId}`;

  const mem = cacheGet(CACHE_KEY);
  if (mem) { console.log('[/catalog/recommendations] cache hit (memory)'); return res.json(mem); }

  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { console.log('[/catalog/recommendations] cache hit (db)'); cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  try {
    // Resolve each seed track ID to a title via Apple Music, then search for related albums
    const seen = new Set([excludeAlbumId].filter(Boolean));
    const albums = [];

    for (const trackId of trackIds) {
      try {
        // Tracks of a manually-carried album have no Apple Music song to look
        // up, but their title + artist still make a usable search seed.
        const manualTrack = manualTrackById(trackId);
        let term;
        if (manualTrack) {
          term = encodeURIComponent(`${manualTrack.title} ${manualTrack.album.artist}`);
        } else {
          const songData = await amFetch(`/catalog/${storefrontFor(trackId)}/songs/${trackId}`);
          const song = songData.data?.[0];
          if (!song) continue;
          term = encodeURIComponent(`${song.attributes?.name ?? ''} ${song.attributes?.artistName ?? ''}`);
        }
        const searchData = await amFetch(`/catalog/us/search?term=${term}&types=albums&limit=6`);
        for (const item of (searchData.results?.albums?.data ?? [])) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          albums.push({
            id:         item.id,
            title:      item.attributes?.name ?? '',
            artist:     item.attributes?.artistName ?? '',
            artworkUrl: amArtwork(item.attributes?.artwork),
            year:       parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
          });
        }
      } catch (e) {
        console.warn(`[/catalog/recommendations] lookup failed for trackId=${trackId}:`, e.message);
      }
    }

    const result = albums.slice(0, 8);
    console.log(`[/catalog/recommendations] returning ${result.length} albums`);
    cacheSet(CACHE_KEY, result, TTL_6H);
    await setCache(CACHE_KEY, result);
    res.json(result);
  } catch (err) {
    console.warn('[/catalog/recommendations] failed:', err.message ?? err);
    res.json([]);
  }
});

// ── Album durations ───────────────────────────────────────────────────────────
// Total runtime of one album, from the manual catalog or the (cached) Apple
// Music tracklist. null = unknown (not on AM, lookup failed, or 0 length).
async function resolveAlbumDurationMs(id) {
  const manual = manualAlbumById(id);
  if (manual) {
    const manualMs = manual.tracks.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
    return manualMs > 0 ? manualMs : null;
  }

  const CACHE_KEY = `catalog_album_tracks_${id}`;
  let tracks = cacheGet(CACHE_KEY);
  if (!tracks) {
    const db = await getCached(CACHE_KEY, TTL_24H);
    if (tracksComplete(db)) tracks = db;
  }
  if (!tracks) {
    try {
      const data = await amFetch(`/catalog/${storefrontFor(id)}/albums/${id}/tracks`);
      tracks = (data.data ?? []).map((t, i) => ({
        number: t.attributes?.trackNumber ?? i + 1,
        id: t.id,
        title: t.attributes?.name ?? '',
        durationMs: t.attributes?.durationInMillis ?? 0,
        featuredArtists: [],
      }));
      await cacheAlbumTracks(CACHE_KEY, tracks);
    } catch (err) {
      console.warn(`[album-durations] failed for ${id}:`, err.message ?? err);
      return null;
    }
  }
  const totalMs = (fixTracklist(id, tracks) ?? []).reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
  return totalMs > 0 ? totalMs : null;
}

// ── GET /api/album-durations?ids=id1,id2,... ─────────────────────────────────
// Batch endpoint: returns total duration in ms for each album ID.
// Reuses the existing per-album tracks cache so repeated calls are cheap.

app.get('/api/album-durations', [
  query('ids').optional().trim().isLength({ max: 2000 }).withMessage('ids too long'),
  validate,
], async (req, res) => {
  const raw = req.query.ids ?? '';
  const ids = String(raw).split(',').map(s => s.trim()).filter(s => /^[a-zA-Z0-9_-]+$/.test(s));
  if (ids.length === 0) return res.json({});

  const result = {};
  await Promise.all(ids.map(async (id) => {
    const ms = await resolveAlbumDurationMs(id);
    if (ms) result[id] = ms;
  }));
  res.json(result);
});

// ── GET /api/album-genres?ids=id1,id2,... ────────────────────────────────────
// Batch genre lookup for lists that don't store genre_tags (Want to Listen).
// Apple lists an album's primary genre first, so normalizing genreNames gives
// the same first main genre /album-tags does for logged albums — without its
// per-album MusicBrainz call, so a whole list costs one Apple request per 100.

app.get('/api/album-genres', [
  query('ids').optional().trim().isLength({ max: 2000 }).withMessage('ids too long'),
  validate,
], async (req, res) => {
  const raw = String(req.query.ids ?? '');
  // Numeric = Apple Music. Manual (lst-) and legacy Spotify ids have no catalog entry.
  const ids = [...new Set(raw.split(',').map(s => s.trim()).filter(s => /^\d+$/.test(s)))];
  const result = {};
  const byStorefront = new Map();
  for (const id of ids) {
    const hit = cacheGet(`album_genres_${id}`);
    if (hit) { if (hit.length > 0) result[id] = hit; continue; }
    const sf = storefrontFor(id);
    if (!byStorefront.has(sf)) byStorefront.set(sf, []);
    byStorefront.get(sf).push(id);
  }

  await Promise.all(Array.from(byStorefront.entries()).map(async ([sf, sfIds]) => {
    for (let i = 0; i < sfIds.length; i += 100) {
      const chunk = sfIds.slice(i, i + 100);
      try {
        const data = await amFetch(`/catalog/${sf}/albums?ids=${chunk.join(',')}`);
        for (const album of (data?.data ?? [])) {
          const tags = normalizeGenreTags((album?.attributes?.genreNames ?? []).filter(g => g !== 'Music'));
          cacheSet(`album_genres_${album.id}`, tags, TTL_6H);
          if (tags.length > 0) result[album.id] = tags;
        }
      } catch (err) {
        console.error('[album-genres]', sf, err.message ?? err);
      }
    }
  }));

  res.json(result);
});

// ── Duration backfill ─────────────────────────────────────────────────────────
// user_albums.duration_ms used to be saved only when the owner opened the
// album page or sorted by duration, so ~46% of rows were null and Listening
// Hours read far too low (a 1163-album library showed 239h, really ~900h).
// This fills every null row: one lookup per distinct album, then one UPDATE
// covering every user who logged it. Runs once on boot and on demand; ids
// that can't resolve (old Spotify ids, albums gone from AM) stay null and are
// simply retried next run. Throttled like the populate routes — AM rate limit,
// and the Supabase Micro instance doesn't like bursts.
let durationBackfillRunning = false;

async function backfillAlbumDurations() {
  if (durationBackfillRunning) return { skipped: 'already running' };
  durationBackfillRunning = true;
  const started = Date.now();
  let resolved = 0, rowsTried = 0, failed = 0;
  try {
    const ids = new Set();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('user_albums')
        .select('spotify_id')
        .is('duration_ms', null)
        .order('spotify_id')
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) {
        // Numeric = Apple Music, lst- = manual catalog. Anything else is a
        // legacy Spotify id AM can't answer for.
        if (r.spotify_id && (/^\d+$/.test(r.spotify_id) || r.spotify_id.startsWith('lst-'))) ids.add(r.spotify_id);
      }
      if ((data ?? []).length < 1000) break;
    }
    const list = [...ids];
    console.log(`[duration-backfill] ${list.length} albums with null duration_ms`);

    const BATCH = 4, DELAY = 500;
    for (let i = 0; i < list.length; i += BATCH) {
      await Promise.all(list.slice(i, i + BATCH).map(async (id) => {
        const ms = await resolveAlbumDurationMs(id);
        if (!ms) { failed++; return; }
        const { error } = await supabase
          .from('user_albums')
          .update({ duration_ms: ms })
          .eq('spotify_id', id)
          .is('duration_ms', null);
        if (error) { failed++; console.warn(`[duration-backfill] update ${id}:`, error.message); return; }
        resolved++;
      }));
      rowsTried = i + BATCH;
      if (rowsTried % 400 === 0) console.log(`[duration-backfill] ${Math.min(rowsTried, list.length)}/${list.length} (resolved ${resolved})`);
      if (i + BATCH < list.length) await new Promise(r => setTimeout(r, DELAY));
    }
    const summary = { albums: list.length, resolved, failed, seconds: Math.round((Date.now() - started) / 1000) };
    console.log('[duration-backfill] done', summary);
    return summary;
  } catch (err) {
    console.error('[duration-backfill] aborted:', err.message ?? err);
    return { error: err.message ?? String(err), resolved, failed };
  } finally {
    durationBackfillRunning = false;
  }
}

app.get('/api/admin/backfill-durations', requireAdmin, (req, res) => {
  if (durationBackfillRunning) return res.json({ status: 'already running' });
  backfillAlbumDurations();
  res.json({ status: 'started' });
});

// ── PATCH /api/re-listens ─────────────────────────────────────────────────────
// Updates rating + review on the most recent re_listens row for the authed user.
// Uses the service-role client so it bypasses RLS.

app.patch('/api/re-listens', [
  requireAuth,
  body('spotify_id').trim().notEmpty().isLength({ max: 100 }),
  body('rating').isInt({ min: 0, max: 10 }),
  body('review').optional({ nullable: true }).trim().customSanitizer(stripHtml).isLength({ max: 5000 }),
  validate,
], async (req, res) => {
  const userId  = req.user.id;
  const { spotify_id, rating, review } = req.body;
  const trimmed = typeof review === 'string' ? review.trim() || null : null;

  // Find the most recent re-listen row first so we only edit that one.
  const { data: latest, error: selErr } = await supabase
    .from('re_listens')
    .select('listened_at')
    .eq('user_id', userId)
    .eq('spotify_id', spotify_id)
    .order('listened_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (selErr) return res.status(500).json({ error: selErr.message });
  if (!latest) return res.status(404).json({ error: 'No re-listen row found' });

  const { error } = await supabase
    .from('re_listens')
    .update({ rating, review: trimmed })
    .eq('user_id', userId)
    .eq('spotify_id', spotify_id)
    .eq('listened_at', latest.listened_at);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// ── POST /api/flip-pool-artworks ──────────────────────────────────────────────
// Batch artwork lookup for the Flip a Record pool.
// Body: [{id, title, artist}]  →  returns {[id]: artworkUrl}
// Checks Supabase search cache first; only hits Apple Music for cache misses.

app.post('/api/flip-pool-artworks', [
  body('*.title').optional().trim().customSanitizer(stripHtml).isLength({ max: 200 }),
  body('*.artist').optional().trim().customSanitizer(stripHtml).isLength({ max: 200 }),
  body('*.id').optional().trim().isLength({ max: 50 }),
  validate,
], async (req, res) => {
  const albums = req.body;
  if (!Array.isArray(albums)) return res.status(400).json({ error: 'expected array' });

  const result = {};
  const uncached = [];

  // First pass: serve from cache
  for (const album of albums) {
    const key = `search:album:${(album.title + ' ' + album.artist).trim().toLowerCase()}`;
    const mem = cacheGet(key);
    if (mem?.[0]?.artworkUrl) { result[album.id] = mem[0].artworkUrl; continue; }
    const db = await getCached(key, TTL_24H);
    if (db?.[0]?.artworkUrl) { cacheSet(key, db, TTL_10M); result[album.id] = db[0].artworkUrl; continue; }
    uncached.push(album);
  }

  // Second pass: fetch uncached with concurrency limit of 5
  const CONCURRENCY = 5;
  for (let i = 0; i < uncached.length; i += CONCURRENCY) {
    await Promise.all(uncached.slice(i, i + CONCURRENCY).map(async (album) => {
      const key = `search:album:${(album.title + ' ' + album.artist).trim().toLowerCase()}`;
      try {
        const q    = encodeURIComponent(`${album.title} ${album.artist}`);
        const url  = `https://api.music.apple.com/v1/catalog/us/search?term=${q}&types=albums&limit=5`;
        const resp = await fetch(url, { headers: { Authorization: `Bearer ${generateAppleToken()}` } });
        if (!resp.ok) return;
        const data  = await resp.json();
        const toUrl = raw => (raw?.url ?? '').replace('{w}x{h}', '500x500');
        const items = (data.results?.albums?.data ?? []).map(item => ({
          id: item.id,
          title: item.attributes?.name ?? '',
          artist: item.attributes?.artistName ?? '',
          year: parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
          artworkUrl: toUrl(item.attributes?.artwork),
        }));
        cacheSet(key, items, TTL_10M);
        await setCache(key, items);
        if (items[0]?.artworkUrl) result[album.id] = items[0].artworkUrl;
      } catch { /* skip individual failures */ }
    }));
  }

  res.json(result);
});

// ── GET /refresh ──────────────────────────────────────────────────────────────

app.get('/refresh', requireAdmin, async (req, res) => {
  try {
    await runRefresh();
    cacheClear('home', 'genres', 'decades',
               'discover:new-releases', 'discover:popular', 'discover:coming-soon',
               'discover:classics', 'discover:top-rated', 'discover:recommended');
    console.log('[/refresh] Cache cleared after refresh.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/refresh]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Refresh failed' });
  }
});

// ── GET /api/admin/refresh-home-artists ───────────────────────────────────────

app.get('/api/admin/refresh-home-artists', requireAdmin, async (req, res) => {
  try {
    const artists = await refreshHomeArtists();
    cacheClear('home');
    await deleteCache('home');
    console.log('[/api/admin/refresh-home-artists] done, both caches cleared.');
    res.json({ success: true, count: artists.length, artists });
  } catch (err) {
    console.error('[/api/admin/refresh-home-artists]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Refresh failed' });
  }
});

// ── GET /api/admin/purge-home-cache ──────────────────────────────────────────

app.get('/api/admin/purge-home-cache', requireAdmin, async (req, res) => {
  try {
    cacheClear('home');
    await deleteCache('home');
    console.log('[/api/admin/purge-home-cache] done.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/api/admin/purge-home-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/purge-artist-album-cache ───────────────────────────────────

app.get('/api/admin/purge-artist-album-cache', requireAdmin, async (req, res) => {
  try {
    for (const key of memCache.keys()) {
      if (key.startsWith('catalog_artist_albums_')) memCache.delete(key);
    }
    await deleteCachePrefix('catalog_artist_albums_');
    console.log('[/api/admin/purge-artist-album-cache] done.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/api/admin/purge-artist-album-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/purge-discover-cache ──────────────────────────────────────

app.get('/api/admin/purge-discover-cache', requireAdmin, async (req, res) => {
  try {
    const keys = ['discover:new-releases', 'discover:popular', 'discover:coming-soon',
                  'discover:classics', 'discover:top-rated', 'discover:recommended',
                  'discover:community-popular', 'discover:community-top-rated',
                  'discover:community-top-artists-v3', 'discover:community-top-songs',
                  'discover:community-most-listend-songs', 'discover:community-highest-rated-songs',
                  'discover:genre-decade-charts:v5'];
    cacheClear(...keys);
    await Promise.all(keys.map(k => deleteCache(k)));
    console.log('[/api/admin/purge-discover-cache] done.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/api/admin/purge-discover-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/purge-artist-rating-cache ──────────────────────────────────

app.get('/api/admin/purge-artist-rating-cache', requireAdmin, async (req, res) => {
  try {
    // The per-artist payloads are memory-only and keyed by artist, so they have
    // to be swept by prefix; the shared index lives in both layers.
    let swept = 0;
    for (const key of [...memCache.keys()]) {
      if (key.startsWith('artist_rating_')) { memCache.delete(key); swept++; }
    }
    cacheClear(ALBUM_RATING_INDEX_KEY);
    await deleteCache(ALBUM_RATING_INDEX_KEY);
    console.log(`[/api/admin/purge-artist-rating-cache] done — index + ${swept} artist payload(s).`);
    res.json({ success: true, purgedArtists: swept });
  } catch (err) {
    console.error('[/api/admin/purge-artist-rating-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/purge-search-cache ─────────────────────────────────────────

app.get('/api/admin/purge-search-cache', requireAdmin, async (req, res) => {
  try {
    for (const key of memCache.keys()) {
      if (key.startsWith('search:') || key.startsWith('search2:') || key.startsWith('search3:') || key.startsWith('search4:')) memCache.delete(key);
    }
    await deleteCachePrefix('search:');
    await deleteCachePrefix('search2:');
    await deleteCachePrefix('search3:');
    await deleteCachePrefix('search4:');
    console.log('[/api/admin/purge-search-cache] done.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/api/admin/purge-search-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/check-merge-conflict ───────────────────────────────────────
// Read-only diagnostic: checks whether merging two spotify_ids in user_albums
// would hit a conflict (the same user already having a row under both ids).
// Pass ?idA=...&idB=... — no writes, safe to run any time.

app.get('/api/admin/check-merge-conflict', requireAdmin, [
  query('idA').trim().matches(/^[a-zA-Z0-9_-]+$/).isLength({ max: 50 }),
  query('idB').trim().matches(/^[a-zA-Z0-9_-]+$/).isLength({ max: 50 }),
  validate,
], async (req, res) => {
  try {
    const { idA, idB } = req.query;

    const [{ data: rowsA, error: errA }, { data: rowsB, error: errB }] = await Promise.all([
      supabase.from('user_albums').select('user_id, rating, review, listened_at').eq('spotify_id', idA),
      supabase.from('user_albums').select('user_id, rating, review, listened_at').eq('spotify_id', idB),
    ]);
    if (errA) throw errA;
    if (errB) throw errB;

    const usersA = new Map((rowsA ?? []).map(r => [r.user_id, r]));
    const usersB = new Map((rowsB ?? []).map(r => [r.user_id, r]));
    const overlapUserIds = [...usersA.keys()].filter(u => usersB.has(u));

    // Same check for likes/comments composite target ids, since those would
    // also need re-pointing during an actual merge.
    const targetsA = (rowsA ?? []).map(r => `${r.user_id}_${idA}`);
    const targetsB = (rowsB ?? []).map(r => `${r.user_id}_${idB}`);
    const [
      { data: likesA }, { data: likesB },
      { data: commentsA }, { data: commentsB },
      { data: reListensA }, { data: reListensB },
      { data: wantA }, { data: wantB },
    ] = await Promise.all([
      supabase.from('likes').select('id, user_id').eq('target_type', 'review').in('target_id', targetsA),
      supabase.from('likes').select('id, user_id').eq('target_type', 'review').in('target_id', targetsB),
      supabase.from('review_comments').select('id, user_id').in('review_id', targetsA),
      supabase.from('review_comments').select('id, user_id').in('review_id', targetsB),
      supabase.from('re_listens').select('id, user_id, rating, listened_at').eq('spotify_id', idA),
      supabase.from('re_listens').select('id, user_id, rating, listened_at').eq('spotify_id', idB),
      supabase.from('want_to_listen').select('id, user_id').eq('spotify_id', idA),
      supabase.from('want_to_listen').select('id, user_id').eq('spotify_id', idB),
    ]);

    const reListenOverlap = (reListensA ?? []).filter(a => (reListensB ?? []).some(b => b.user_id === a.user_id));
    const wantOverlap     = (wantA ?? []).filter(a => (wantB ?? []).some(b => b.user_id === a.user_id));

    res.json({
      idA,
      idB,
      countA: rowsA?.length ?? 0,
      countB: rowsB?.length ?? 0,
      overlapUserCount: overlapUserIds.length,
      overlapDetails: overlapUserIds.map(u => ({ user_id: u, rowA: usersA.get(u), rowB: usersB.get(u) })),
      likesOnA: likesA?.length ?? 0,
      likesOnB: likesB?.length ?? 0,
      commentsOnA: commentsA?.length ?? 0,
      commentsOnB: commentsB?.length ?? 0,
      reListensOnA: reListensA?.length ?? 0,
      reListensOnB: reListensB?.length ?? 0,
      reListenOverlapCount: reListenOverlap.length,
      wantToListenOnA: wantA?.length ?? 0,
      wantToListenOnB: wantB?.length ?? 0,
      wantToListenOverlapCount: wantOverlap.length,
    });
  } catch (err) {
    console.error('[/api/admin/check-merge-conflict]', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Check failed' });
  }
});

// ── GET /api/admin/merge-albums ───────────────────────────────────────────────
// Merges every user_albums row under idA into idB (the canonical id). For any
// user who already has a row under both, keeps their existing idB row as-is
// and deletes the idA duplicate. Everyone else's idA row gets re-pointed to
// idB directly (spotify_id + display fields updated to match). Run
// check-merge-conflict first — this assumes ratings already match for any
// overlapping users; it does not attempt to reconcile differing ratings.

app.get('/api/admin/merge-albums', requireAdmin, [
  query('idA').trim().matches(/^[a-zA-Z0-9_-]+$/).isLength({ max: 50 }),
  query('idB').trim().matches(/^[a-zA-Z0-9_-]+$/).isLength({ max: 50 }),
  validate,
], async (req, res) => {
  try {
    const { idA, idB } = req.query;

    const { data: canonicalRow, error: canErr } = await supabase
      .from('user_albums')
      .select('title, artist, artwork_url, year')
      .eq('spotify_id', idB)
      .limit(1)
      .maybeSingle();
    if (canErr) throw canErr;
    if (!canonicalRow) return res.status(400).json({ error: `No existing user_albums row found for idB=${idB}` });

    const [{ data: rowsA, error: errA }, { data: rowsB, error: errB }] = await Promise.all([
      supabase.from('user_albums').select('user_id').eq('spotify_id', idA),
      supabase.from('user_albums').select('user_id').eq('spotify_id', idB),
    ]);
    if (errA) throw errA;
    if (errB) throw errB;

    const usersB = new Set((rowsB ?? []).map(r => r.user_id));
    const overlapUsers = (rowsA ?? []).filter(r => usersB.has(r.user_id)).map(r => r.user_id);
    const uniqueAUsers = (rowsA ?? []).filter(r => !usersB.has(r.user_id)).map(r => r.user_id);

    if (overlapUsers.length > 0) {
      const { error } = await supabase.from('user_albums').delete()
        .eq('spotify_id', idA).in('user_id', overlapUsers);
      if (error) throw error;
    }

    if (uniqueAUsers.length > 0) {
      const { error } = await supabase.from('user_albums').update({
        spotify_id:  idB,
        title:       canonicalRow.title,
        artist:      canonicalRow.artist,
        artwork_url: canonicalRow.artwork_url,
        year:        canonicalRow.year,
      }).eq('spotify_id', idA).in('user_id', uniqueAUsers);
      if (error) throw error;
    }

    console.log(`[/api/admin/merge-albums] merged idA=${idA} into idB=${idB}: ${overlapUsers.length} duplicates removed, ${uniqueAUsers.length} rows re-pointed`);
    res.json({ ok: true, idA, idB, duplicatesRemoved: overlapUsers.length, rowsRepointed: uniqueAUsers.length });
  } catch (err) {
    console.error('[/api/admin/merge-albums]', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Merge failed' });
  }
});

// ── GET /api/admin/purge-featured-playlist-cache ──────────────────────────────

app.get('/api/admin/purge-featured-playlist-cache', requireAdmin, async (req, res) => {
  try {
    const keys = ['featured-playlists:meta:v13', ...FEATURED_PLAYLIST_META.map(m => `featured-playlist:v12:${m.id}`)];
    cacheClear(...keys);
    await Promise.all(keys.map(k => deleteCache(k)));
    console.log('[/api/admin/purge-featured-playlist-cache] done.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/api/admin/purge-featured-playlist-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/purge-album-tags-cache ─────────────────────────────────────
// Run after changing TAG_MAP. Album tags are cached in memory (6h) and in
// api_cache (7d); clearing only the DB rows left a memory copy that kept
// serving Latin for reggae albums.

app.get('/api/admin/purge-album-tags-cache', requireAdmin, async (req, res) => {
  try {
    for (const key of memCache.keys()) {
      if (key.startsWith('album_tags_') || key.startsWith('album_genres_')) memCache.delete(key);
    }
    await deleteCachePrefix('album_tags_');
    console.log('[/api/admin/purge-album-tags-cache] done.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/api/admin/purge-album-tags-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/purge-lastfm-cache ─────────────────────────────────────────

app.get('/api/admin/purge-lastfm-cache', requireAdmin, async (req, res) => {
  try {
    // Clear all lastfm_artist_* keys from in-memory cache
    for (const key of memCache.keys()) {
      if (key.startsWith('lastfm_artist_')) memCache.delete(key);
    }
    // Clear from Supabase api_cache
    await deleteCachePrefix('lastfm_artist_');
    console.log('[/api/admin/purge-lastfm-cache] done.');
    res.json({ success: true });
  } catch (err) {
    console.error('[/api/admin/purge-lastfm-cache]', err.message ?? err);
    res.status(500).json({ success: false, error: err.message ?? 'Purge failed' });
  }
});

// ── GET /api/admin/populate-genres ───────────────────────────────────────────
// Searches AM for every album in GENRE_ALBUMS, then replaces genre_albums rows.
// Run once after deploying a new genre list. Takes ~60–90 s for 576 albums.

app.get('/api/admin/populate-genres', requireAdmin, async (req, res) => {
  const BATCH = 4;   // smaller batches to stay under AM rate limit
  const DELAY = 500; // ms between batches

  const populated = [];
  const errors    = [];

  try {
    // Wipe existing rows for the genres we're about to insert.
    const genreNames = Object.keys(GENRE_ALBUMS);
    const { error: delErr } = await supabase.from('genre_albums').delete().in('genre_label', genreNames);
    if (delErr) throw delErr;

    for (const [genre, albums] of Object.entries(GENRE_ALBUMS)) {
      for (let i = 0; i < albums.length; i += BATCH) {
        const batch = albums.slice(i, i + BATCH);

        await Promise.all(batch.map(async ({ artist, title }) => {
          try {
            // Resolve via the shared canonical resolver instead of an
            // independent search, so this list lands on the same album ID
            // as any other list/logging that's already resolved it.
            const resolved = await resolveCanonicalAlbum({ title, artist });

            if (!resolved?.id) {
              errors.push({ genre, artist, title, error: 'not found in AM catalog' });
              return;
            }

            // ignoreDuplicates handles the case where two search queries resolve
            // to the same AM album ID within the same genre — just keep the first.
            const { error: insertErr } = await supabase.from('genre_albums').upsert({
              genre_label: genre,
              spotify_id:  resolved.id,
              title:       resolved.title,
              artist:      resolved.artist,
              artwork_url: resolved.artworkUrl,
              year:        resolved.year,
            }, { onConflict: 'genre_label,spotify_id', ignoreDuplicates: true });

            if (insertErr) {
              errors.push({ genre, artist, title, error: insertErr.message });
            } else {
              populated.push({ genre, title: resolved.title, artist: resolved.artist, id: resolved.id });
            }
          } catch (e) {
            errors.push({ genre, artist, title, error: e.message });
          }
        }));

        if (i + BATCH < albums.length) {
          await new Promise(r => setTimeout(r, DELAY));
        }
      }

      console.log(`[populate-genres] ${genre}: done (${albums.length} albums)`);
    }

    // Bust the genres cache so the next client request fetches fresh data.
    cacheClear('genres');
    await deleteCache('genres');
    cacheClear(GENRE_DECADE_CACHE_KEY);
    await deleteCache(GENRE_DECADE_CACHE_KEY);

    console.log(`[populate-genres] complete — ${populated.length} inserted, ${errors.length} errors`);
    res.json({ ok: true, inserted: populated.length, errors: errors.length, errorDetails: errors });
  } catch (err) {
    console.error('[populate-genres] fatal:', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── GET /api/admin/populate-new-releases ─────────────────────────────────────
// Searches AM for every album in NEW_RELEASE_ALBUMS, then replaces
// new_release_albums rows. position = index in the list, preserving display
// order. Run once after editing the list.

app.get('/api/admin/populate-new-releases', requireAdmin, async (req, res) => {
  const BATCH = 4;
  const DELAY = 500;

  const populated = [];
  const errors    = [];

  try {
    const { error: delErr } = await supabase.from('new_release_albums').delete().gte('position', 0);
    if (delErr) throw delErr;

    for (let i = 0; i < NEW_RELEASE_ALBUMS.length; i += BATCH) {
      const batch = NEW_RELEASE_ALBUMS.slice(i, i + BATCH).map((album, j) => ({ ...album, position: i + j }));

      await Promise.all(batch.map(async ({ artist, title, position }) => {
        try {
          const resolved = await resolveCanonicalAlbum({ title, artist });

          if (!resolved?.id) {
            errors.push({ position, artist, title, error: 'not found in AM catalog' });
            return;
          }

          const { error: insertErr } = await supabase.from('new_release_albums').upsert({
            position,
            spotify_id:  resolved.id,
            title:       resolved.title,
            artist:      resolved.artist,
            artwork_url: resolved.artworkUrl,
            year:        resolved.year,
          }, { onConflict: 'position' });

          if (insertErr) {
            errors.push({ position, artist, title, error: insertErr.message });
          } else {
            populated.push({ position, title: resolved.title, artist: resolved.artist, id: resolved.id });
          }
        } catch (e) {
          errors.push({ position, artist, title, error: e.message });
        }
      }));

      if (i + BATCH < NEW_RELEASE_ALBUMS.length) {
        await new Promise(r => setTimeout(r, DELAY));
      }
    }

    cacheClear('discover:new-releases');
    await deleteCache('discover:new-releases');

    console.log(`[populate-new-releases] complete — ${populated.length} inserted, ${errors.length} errors`);
    res.json({ ok: true, inserted: populated.length, errors: errors.length, errorDetails: errors });
  } catch (err) {
    console.error('[populate-new-releases] fatal:', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── GET /api/admin/repin-canonical-album ──────────────────────────────────────
// Clears a poisoned canonical_albums row and re-resolves it against Apple
// Music. Needed whenever the resolver's matching rules improve: the old wrong
// answer is cached under normalized_key and would otherwise be returned
// forever, since the cache is checked before the search runs.
// Also reports how many user_albums rows are still logged under the old ID, so
// you can see whether any real user data needs moving across.
// Usage: ?artist=Blood%2C%20Sweat%20%26%20Tears&title=Blood%2C%20Sweat%20%26%20Tears

app.get('/api/admin/repin-canonical-album', requireAdmin, async (req, res) => {
  const { artist, title } = req.query;
  if (!artist || !title) {
    return res.status(400).json({ error: 'artist and title are both required' });
  }

  try {
    const normalizedKey = `${normalizeKey(artist)}::${normalizeKey(title)}`;

    const { data: before } = await supabase
      .from('canonical_albums')
      .select('canonical_id, title, artist, year')
      .eq('normalized_key', normalizedKey)
      .maybeSingle();

    const { error: delErr } = await supabase
      .from('canonical_albums')
      .delete()
      .eq('normalized_key', normalizedKey);
    if (delErr) throw delErr;

    const resolved = await resolveCanonicalAlbum({ title, artist });
    if (!resolved?.id) {
      return res.status(404).json({ error: 'Could not resolve the album in the AM catalog' });
    }

    // Rows still pointing at the old ID are left alone — moving user reviews
    // between albums is a separate, deliberate call, not a side effect of
    // re-pinning.
    let staleLogs = null;
    if (before?.canonical_id && before.canonical_id !== resolved.id) {
      const { count } = await supabase
        .from('user_albums')
        .select('*', { count: 'exact', head: true })
        .eq('spotify_id', before.canonical_id);
      staleLogs = count ?? 0;
    }

    res.json({
      ok: true,
      normalizedKey,
      before: before ?? null,
      after: resolved,
      changed: before?.canonical_id !== resolved.id,
      staleLogsOnOldId: staleLogs,
    });
  } catch (err) {
    console.error('[/api/admin/repin-canonical-album]', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── GET /api/admin/fix-genre-album ────────────────────────────────────────────
// One-off fix for a bad genre_albums row caused by a stale canonical_albums
// cache entry. Deletes the wrong genre_albums row (matched by genre+badTitle+
// badArtist), clears the poisoned canonical_albums cache entry for the correct
// artist/title so it re-resolves against AM instead of returning the same bad
// match, then inserts the freshly-resolved correct album.
// Usage: ?genre=Hip-Hop%20%2F%20Rap&badTitle=Agony&badArtist=Take%20Care&artist=Drake&title=Take%20Care

app.get('/api/admin/fix-genre-album', requireAdmin, async (req, res) => {
  const { genre, badTitle, badArtist, artist, title } = req.query;
  if (!genre || !badTitle || !badArtist || !artist || !title) {
    return res.status(400).json({ error: 'genre, badTitle, badArtist, artist, title are all required' });
  }

  try {
    const { error: delGenreErr } = await supabase
      .from('genre_albums')
      .delete()
      .eq('genre_label', genre)
      .ilike('title', badTitle)
      .ilike('artist', badArtist);
    if (delGenreErr) throw delGenreErr;

    const normalizedKey = `${normalizeKey(artist)}::${normalizeKey(title)}`;
    const { error: delCanonicalErr } = await supabase
      .from('canonical_albums')
      .delete()
      .eq('normalized_key', normalizedKey);
    if (delCanonicalErr) throw delCanonicalErr;

    const resolved = await resolveCanonicalAlbum({ title, artist });
    if (!resolved?.id) {
      return res.status(404).json({ error: 'Could not resolve the correct album in the AM catalog' });
    }

    const { error: insertErr } = await supabase.from('genre_albums').upsert({
      genre_label: genre,
      spotify_id:  resolved.id,
      title:       resolved.title,
      artist:      resolved.artist,
      artwork_url: resolved.artworkUrl,
      year:        resolved.year,
    }, { onConflict: 'genre_label,spotify_id', ignoreDuplicates: true });
    if (insertErr) throw insertErr;

    cacheClear('genres');
    await deleteCache('genres');
    cacheClear(GENRE_DECADE_CACHE_KEY);
    await deleteCache(GENRE_DECADE_CACHE_KEY);

    res.json({ ok: true, resolved });
  } catch (err) {
    console.error('[/api/admin/fix-genre-album]', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── GET /api/admin/fix-decade-album ───────────────────────────────────────────
// fix-genre-album for decade_albums: deletes the wrong row, clears the
// poisoned canonical_albums entry and inserts the freshly-resolved album.
// Usage: ?decade=1970s&badTitle=One%20Love%20(Original%20Motion%20Picture%20Soundtrack)&badArtist=Bob%20Marley%20%26%20The%20Wailers&artist=Bob%20Marley&title=Rastaman%20Vibration

app.get('/api/admin/fix-decade-album', requireAdmin, async (req, res) => {
  const { decade, badTitle, badArtist, artist, title } = req.query;
  if (!decade || !badTitle || !badArtist || !artist || !title) {
    return res.status(400).json({ error: 'decade, badTitle, badArtist, artist, title are all required' });
  }

  try {
    const { error: delDecadeErr } = await supabase
      .from('decade_albums')
      .delete()
      .eq('decade_label', decade)
      .ilike('title', badTitle)
      .ilike('artist', badArtist);
    if (delDecadeErr) throw delDecadeErr;

    const normalizedKey = `${normalizeKey(artist)}::${normalizeKey(title)}`;
    const { error: delCanonicalErr } = await supabase
      .from('canonical_albums')
      .delete()
      .eq('normalized_key', normalizedKey);
    if (delCanonicalErr) throw delCanonicalErr;

    const resolved = await resolveCanonicalAlbum({ title, artist });
    if (!resolved?.id) {
      return res.status(404).json({ error: 'Could not resolve the correct album in the AM catalog' });
    }

    const { error: insertErr } = await supabase.from('decade_albums').upsert({
      decade_label: decade,
      spotify_id:   resolved.id,
      title:        resolved.title,
      artist:       resolved.artist,
      artwork_url:  resolved.artworkUrl,
      year:         resolved.year,
    }, { onConflict: 'decade_label,spotify_id', ignoreDuplicates: true });
    if (insertErr) throw insertErr;

    cacheClear('decades');
    await deleteCache('decades');
    cacheClear(GENRE_DECADE_CACHE_KEY);
    await deleteCache(GENRE_DECADE_CACHE_KEY);

    res.json({ ok: true, resolved });
  } catch (err) {
    console.error('[/api/admin/fix-decade-album]', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── GET /api/admin/fix-liked-artist-ids ───────────────────────────────────────
// artist-detail.tsx falls back to storing the artist's raw NAME as artist_id
// in liked_artists whenever the real AM catalog ID hadn't resolved yet (or
// failed to resolve) at the moment someone tapped the heart — permanently,
// since nothing ever retried it. Real AM artist IDs are always numeric, so
// any non-numeric artist_id is one of these broken rows. Resolves each
// distinct bad name once via AM search, then repoints every row sharing it.
// If a user already separately has a correctly-liked row for that same real
// artist, updating would violate the (user_id, artist_id) uniqueness — in
// that case the duplicate bad row is just deleted instead of updated.

app.get('/api/admin/fix-liked-artist-ids', requireAdmin, async (req, res) => {
  const fixed  = [];
  const errors = [];

  try {
    const rows = await fetchAllRows((from, to) => supabase
      .from('liked_artists')
      .select('user_id, artist_id, name')
      .range(from, to));

    const badRows = rows.filter(r => r.artist_id && !/^\d+$/.test(r.artist_id));
    const byBadId = new Map();
    for (const r of badRows) {
      if (!byBadId.has(r.artist_id)) byBadId.set(r.artist_id, { name: r.name, userIds: new Set() });
      byBadId.get(r.artist_id).userIds.add(r.user_id);
    }

    for (const [badId, { name, userIds }] of byBadId) {
      try {
        const url = `https://api.music.apple.com/v1/catalog/us/search?term=${encodeURIComponent(name)}&types=artists&limit=1`;
        const resp = await fetch(url, { headers: { Authorization: `Bearer ${generateAppleToken()}` } });
        if (!resp.ok) throw new Error(`Apple Music search → ${resp.status}`);
        const data = await resp.json();
        const hit = data.results?.artists?.data?.[0];
        if (!hit?.id) {
          errors.push({ badId, name, error: 'not found in AM catalog' });
          continue;
        }

        const realId = hit.id;
        const artworkUrl = artistImageFor(hit.id, hit.attributes?.name, (hit.attributes?.artwork?.url ?? '').replace('{w}x{h}', '500x500'));

        // Per-user, not bulk by badId — if one user already separately has a
        // correctly-liked row for the real artist, only THAT user's duplicate
        // bad row should be dropped, not everyone else's who share this badId.
        for (const uid of userIds) {
          const { error: updateErr } = await supabase
            .from('liked_artists')
            .update({ artist_id: realId, artwork_url: artworkUrl })
            .eq('user_id', uid)
            .eq('artist_id', badId);

          if (updateErr) {
            const { error: delErr } = await supabase.from('liked_artists').delete().eq('user_id', uid).eq('artist_id', badId);
            if (delErr) errors.push({ badId, name, userId: uid, error: delErr.message });
          }
        }
        fixed.push({ badId, realId, name, userCount: userIds.size });
      } catch (err) {
        errors.push({ badId, name, error: err.message ?? String(err) });
      }
    }

    res.json({ ok: true, fixed: fixed.length, errors: errors.length, fixedDetails: fixed, errorDetails: errors });
  } catch (err) {
    console.error('[/api/admin/fix-liked-artist-ids]', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── GET /api/admin/fix-flip-placeholder-ids ───────────────────────────────────
// Flip a Record logs a fake `flip-XXXX` spotify_id with no artwork whenever
// the on-the-fly AM search at log time failed for any reason (network blip,
// timeout, etc.) — permanently, since nothing ever retried it after the fact.
// Since flip-XXXX is a shared static pool ID, every row with the same fake ID
// is the same real album regardless of which user logged it, so this can be
// fixed in bulk: resolve each distinct fake ID once via title+artist, then
// repoint every row (across all users, in both user_albums and re_listens)
// that shares that fake ID to the real catalog ID + artwork.

app.get('/api/admin/fix-flip-placeholder-ids', requireAdmin, async (req, res) => {
  const fixed  = [];
  const errors = [];

  try {
    const [{ data: albumRows, error: e1 }, { data: relistenRows, error: e2 }] = await Promise.all([
      supabase.from('user_albums').select('spotify_id, title, artist').ilike('spotify_id', 'flip-%'),
      supabase.from('re_listens').select('spotify_id, title, artist').ilike('spotify_id', 'flip-%'),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;

    const byFakeId = new Map();
    for (const r of [...(albumRows ?? []), ...(relistenRows ?? [])]) {
      if (!byFakeId.has(r.spotify_id)) byFakeId.set(r.spotify_id, { title: r.title, artist: r.artist });
    }

    for (const [fakeId, { title, artist }] of byFakeId) {
      try {
        const resolved = await resolveCanonicalAlbum({ title, artist });
        if (!resolved?.id) {
          errors.push({ fakeId, title, artist, error: 'not found in AM catalog' });
          continue;
        }

        const updates = { spotify_id: resolved.id, artwork_url: resolved.artworkUrl, year: resolved.year };

        const [{ error: uaErr }, { error: rlErr }] = await Promise.all([
          supabase.from('user_albums').update(updates).eq('spotify_id', fakeId),
          supabase.from('re_listens').update(updates).eq('spotify_id', fakeId),
        ]);
        if (uaErr) errors.push({ fakeId, title, artist, table: 'user_albums', error: uaErr.message });
        if (rlErr) errors.push({ fakeId, title, artist, table: 're_listens', error: rlErr.message });
        if (!uaErr || !rlErr) fixed.push({ fakeId, resolvedId: resolved.id, title: resolved.title, artist: resolved.artist });
      } catch (err) {
        errors.push({ fakeId, title, artist, error: err.message ?? String(err) });
      }
    }

    res.json({ ok: true, fixed: fixed.length, errors: errors.length, fixedDetails: fixed, errorDetails: errors });
  } catch (err) {
    console.error('[/api/admin/fix-flip-placeholder-ids]', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── GET /api/admin/populate-decades ──────────────────────────────────────────
// Searches AM for every album in DECADE_ALBUMS, then replaces decade_albums rows.
// Run once after deploying a new decade list. Takes ~90–120 s for 384 albums.

app.get('/api/admin/populate-decades', requireAdmin, async (req, res) => {
  const BATCH = 4;
  const DELAY = 500;

  const populated = [];
  const errors    = [];

  try {
    const decadeNames = Object.keys(DECADE_ALBUMS);
    const { error: delErr } = await supabase.from('decade_albums').delete().in('decade_label', decadeNames);
    if (delErr) throw delErr;

    for (const [decade, albums] of Object.entries(DECADE_ALBUMS)) {
      for (let i = 0; i < albums.length; i += BATCH) {
        const batch = albums.slice(i, i + BATCH);

        await Promise.all(batch.map(async ({ artist, title }) => {
          try {
            // Resolve via the shared canonical resolver instead of an
            // independent search, so this list lands on the same album ID
            // as any other list/logging that's already resolved it.
            const resolved = await resolveCanonicalAlbum({ title, artist });

            if (!resolved?.id) {
              errors.push({ decade, artist, title, error: 'not found in AM catalog' });
              return;
            }

            const { error: insertErr } = await supabase.from('decade_albums').upsert({
              decade_label: decade,
              spotify_id:   resolved.id,
              title:        resolved.title,
              artist:       resolved.artist,
              artwork_url:  resolved.artworkUrl,
              year:         resolved.year,
            }, { onConflict: 'decade_label,spotify_id', ignoreDuplicates: true });

            if (insertErr) {
              errors.push({ decade, artist, title, error: insertErr.message });
            } else {
              populated.push({ decade, title: resolved.title, artist: resolved.artist, id: resolved.id });
            }
          } catch (e) {
            errors.push({ decade, artist, title, error: e.message });
          }
        }));

        if (i + BATCH < albums.length) {
          await new Promise(r => setTimeout(r, DELAY));
        }
      }

      console.log(`[populate-decades] ${decade}: done (${albums.length} albums)`);
    }

    cacheClear('decades');
    await deleteCache('decades');
    cacheClear(GENRE_DECADE_CACHE_KEY);
    await deleteCache(GENRE_DECADE_CACHE_KEY);

    console.log(`[populate-decades] complete — ${populated.length} inserted, ${errors.length} errors`);
    res.json({ ok: true, inserted: populated.length, errors: errors.length, errorDetails: errors });
  } catch (err) {
    console.error('[populate-decades] fatal:', err.message ?? err);
    res.status(500).json({ ok: false, error: err.message ?? 'Failed' });
  }
});

// ── Cron: refresh every 6 hours ───────────────────────────────────────────────

cron.schedule('0 */6 * * *', () => {
  console.log('[cron] Triggering scheduled refresh...');
  runRefresh().then(() => {
    cacheClear('home', 'genres', 'decades',
               'discover:new-releases', 'discover:popular', 'discover:coming-soon',
               'discover:classics', 'discover:top-rated', 'discover:recommended');
    console.log('[cron] Cache cleared after refresh.');
  });
});

// Every 10 min — keep the home "This Week" aggregation warm so no user request
// ever pays the full ~2,000-row compute. Matches the endpoint's 10-min TTL.
cron.schedule('*/10 * * * *', async () => {
  try {
    const payload = await computeHomeThisWeek();
    cacheSet('home:this-week', payload, TTL_10M);
    await setCache('home:this-week', payload);
  } catch (err) {
    console.error('[cron:home-this-week]', err.message ?? err);
  }
});

// Discover's all-time charts read every log, so they're rebuilt here rather
// than by whoever opens Discover after the cache runs out.
cron.schedule('*/30 * * * *', () => {
  refreshSongCharts().catch(err => console.error('[cron:song-charts]', err.message ?? err));
});
cron.schedule('15 * * * *', () => {
  refreshTopArtists().catch(err => console.error('[cron:top-artists]', err.message ?? err));
});
// Genre + decade lists and the stat-ranked featured playlists (all-time,
// slow-moving) — every 3 h, and once shortly after boot if the cache is cold.
setTimeout(() => {
  getGenreDecadeCharts().catch(err => console.error('[boot:genre-decade-charts]', err.message ?? err));
}, 15_000);
cron.schedule('25 */3 * * *', () => {
  warmChart(GENRE_DECADE_CACHE_KEY, computeGenreDecadeCharts).catch(err => console.error('[cron:genre-decade-charts]', err.message ?? err));
});
cron.schedule('5,35 * * * *', () => {
  warmChart('discover:community-popular', computeCommunityPopular).catch(err => console.error('[cron:community-popular]', err.message ?? err));
  warmChart('discover:community-top-rated', computeCommunityTopRated).catch(err => console.error('[cron:community-top-rated]', err.message ?? err));
});

// Weekly Monday 6 am — bust coming-soon so it re-fetches fresh pre-adds for the new week.
cron.schedule('0 6 * * 1', async () => {
  console.log('[cron:weekly] Refreshing coming-soon cache...');
  cacheClear('discover:coming-soon');
  await deleteCache('discover:coming-soon');
  console.log('[cron:weekly] coming-soon cache cleared — will re-fetch on next request.');
});

// Daily 4:30 am, plus once shortly after boot — delete api_cache rows too old for
// any TTL to serve (see pruneExpiredCache). The guard stops a slow run and the
// next trigger from overlapping.
let cachePruneRunning = false;
async function runCachePrune() {
  if (cachePruneRunning) return;
  cachePruneRunning = true;
  try {
    const deleted = await pruneExpiredCache();
    console.log(`[cron:cache-prune] Deleted ${deleted} expired api_cache rows.`);
  } finally {
    cachePruneRunning = false;
  }
}
cron.schedule('30 4 * * *', runCachePrune);
setTimeout(runCachePrune, 2 * 60 * 1000);

// Daily 6 pm UK — "come back" pushes for accounts quiet for a week (see
// reengagement.js). Off unless REENGAGEMENT_ENABLED=true in Railway, so the
// first real send is a deliberate switch-on after a dry run.
cron.schedule('0 18 * * *', () => {
  // Fridays belong to Release Friday (12:00): no come-back push on top of it.
  const isFriday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Europe/London' }).format(new Date()) === 'Fri';
  const releaseFridayOn = process.env.RELEASE_FRIDAY_ENABLED === 'true';
  if (process.env.REENGAGEMENT_ENABLED === 'true' && !(isFriday && releaseFridayOn)) {
    runReengagement({ channel: 'push' }).catch(err => console.error('[cron:reengagement]', err.message ?? err));
  }
  // Emails for quiet accounts with no push token — separate switch.
  if (process.env.REENGAGEMENT_EMAILS_ENABLED === 'true') {
    runReengagement({ channel: 'email' }).catch(err => console.error('[cron:reengagement-email]', err.message ?? err));
  }
}, { timezone: 'Europe/London' });

// POST /api/admin/reengagement  { channel?: 'push'|'email', dryRun?: bool, limit?: int, userId?: uuid, ignoreCaps?: bool }
// dryRun:true (the default) returns counts per message kind and a sample
// without sending. userId + ignoreCaps:true sends to just that account.
app.post('/api/admin/reengagement', requireAdmin, [
  body('channel').optional().isIn(['push', 'email']),
  body('dryRun').optional().isBoolean(),
  body('limit').optional().isInt({ min: 1, max: 5000 }),
  body('userId').optional().isUUID(),
  body('ignoreCaps').optional().isBoolean(),
  validate,
], async (req, res) => {
  try {
    const { channel = 'push', dryRun = true, limit, userId = null, ignoreCaps = false } = req.body ?? {};
    // A real send to everyone goes through the cron's own switch, not this route.
    if (!dryRun && !userId) return res.status(400).json({ error: 'Real sends need a userId; the cron handles the rest.' });
    res.json(await runReengagement({ channel, dryRun, limit, userId, ignoreCaps }));
  } catch (err) {
    console.error('[admin/reengagement]', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Failed' });
  }
});

// Fridays 12 pm UK — Release Friday: this week's new releases, artists each
// person likes named first (releaseFriday.js). Off unless
// RELEASE_FRIDAY_ENABLED=true in Railway.
cron.schedule('0 12 * * 5', () => {
  if (process.env.RELEASE_FRIDAY_ENABLED !== 'true') return;
  runReleaseFriday().catch(err => console.error('[cron:release-friday]', err.message ?? err));
}, { timezone: 'Europe/London' });

// POST /api/admin/release-friday  { dryRun?: bool, userId?: uuid }
// dryRun:true (the default) shows this week's new albums, how many people
// would get it and sample messages. userId + dryRun:false sends to just that
// account without using up the week.
app.post('/api/admin/release-friday', requireAdmin, [
  body('dryRun').optional().isBoolean(),
  body('userId').optional().isUUID(),
  body('resend').optional().isBoolean(),
  body('skip').optional().isInt({ min: 0, max: 100000 }).toInt(),
  validate,
], async (req, res) => {
  try {
    // resend:true + dryRun:false re-sends today's push to everyone after a
    // send that failed part-way (the cron already claimed today).
    // skip:N (with resend) leaves out the first N people already reached.
    const { dryRun = true, userId = null, resend = false, skip = 0 } = req.body ?? {};
    if (!dryRun && !userId && !resend) return res.status(400).json({ error: 'Real sends need a userId (or resend:true); the cron handles the rest.' });
    res.json(await runReleaseFriday({ dryRun, userId, resend, skip: resend ? skip : 0 }));
  } catch (err) {
    console.error('[admin/release-friday]', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Failed' });
  }
});

// ── POST /api/upload-avatar ───────────────────────────────────────────────────
// Accepts { user_id, image_base64 }, uploads to the 'avatars' bucket using the
// service-role key (bypasses RLS), returns { url }.

app.post('/api/upload-avatar', requireAuth, [
  body('user_id').trim().isUUID().withMessage('user_id must be a valid UUID'),
  validate,
], async (req, res) => {
  const { user_id, image_base64 } = req.body;
  if (!user_id || !image_base64) {
    return res.status(400).json({ error: 'Missing user_id or image_base64' });
  }
  if (req.user.id !== user_id) return res.status(403).json({ error: 'Forbidden' });

  const path   = `${user_id}/avatar.jpg`;
  const buffer = Buffer.from(image_base64, 'base64');
  console.log(`[upload-avatar] user_id=${user_id} path=${path} bytes=${buffer.length}`);

  const { error } = await supabase.storage
    .from('avatars')
    .upload(path, buffer, { contentType: 'image/jpeg', upsert: true });

  if (error) {
    console.error('[upload-avatar] storage error:', error);
    return res.status(500).json({ error: error.message });
  }

  const { data } = supabase.storage.from('avatars').getPublicUrl(path);
  const url = `${data.publicUrl}?t=${Date.now()}`;
  console.log(`[upload-avatar] success → ${url}`);
  return res.json({ url });
});

// ── POST /api/upload-cover ────────────────────────────────────────────────────
// Accepts { user_id, image_base64 }, uploads to the 'cover photos' bucket using
// the service-role key, returns { url }.

app.post('/api/upload-cover', requireAuth, [
  body('user_id').trim().isUUID().withMessage('user_id must be a valid UUID'),
  validate,
], async (req, res) => {
  const { user_id, image_base64 } = req.body;
  if (!user_id || !image_base64) {
    return res.status(400).json({ error: 'Missing user_id or image_base64' });
  }
  if (req.user.id !== user_id) return res.status(403).json({ error: 'Forbidden' });

  const path   = `${user_id}/cover.jpg`;
  const buffer = Buffer.from(image_base64, 'base64');
  console.log(`[upload-cover] user_id=${user_id} path=${path} bytes=${buffer.length}`);

  const { error } = await supabase.storage
    .from('cover photos')
    .upload(path, buffer, { contentType: 'image/jpeg', upsert: true });

  if (error) {
    console.error('[upload-cover] storage error:', error);
    return res.status(500).json({ error: error.message });
  }

  const { data } = supabase.storage.from('cover photos').getPublicUrl(path);
  const url = `${data.publicUrl}?t=${Date.now()}`;
  console.log(`[upload-cover] success → ${url}`);
  return res.json({ url });
});

// ── POST /api/delete-cover ────────────────────────────────────────────────────
// Accepts { user_id }, removes the user's cover.jpg from the 'cover photos'
// bucket using the service-role key (bypasses RLS).

app.post('/api/delete-cover', requireAuth, [
  body('user_id').trim().isUUID().withMessage('user_id must be a valid UUID'),
  validate,
], async (req, res) => {
  const { user_id } = req.body;
  if (!user_id) {
    return res.status(400).json({ error: 'Missing user_id' });
  }
  if (req.user.id !== user_id) return res.status(403).json({ error: 'Forbidden' });

  const path = `${user_id}/cover.jpg`;
  console.log(`[delete-cover] user_id=${user_id} path=${path}`);

  const { error } = await supabase.storage
    .from('cover photos')
    .remove([path]);

  if (error) {
    console.error('[delete-cover] storage error:', error);
    return res.status(500).json({ error: error.message });
  }

  console.log(`[delete-cover] success → ${path} removed`);
  return res.json({ success: true });
});

// ── Push tokens ───────────────────────────────────────────────────────────────
// A device's Expo push token belongs to whoever is signed in on it right now.
// Registering claims the token: any row tying it to a different account (left
// behind when someone signed out, or switched accounts on the same phone) is
// deleted, otherwise that old account's notifications keep landing on this
// device. Runs server-side because RLS won't let a client delete other users'
// rows.

app.post('/api/push-token', requireAuth, [
  body('token').trim().isString().isLength({ min: 10, max: 200 }).withMessage('token is required'),
  body('platform').optional().trim().isIn(['ios', 'android', 'web']),
  validate,
], async (req, res) => {
  const { token, platform } = req.body;
  const userId = req.user.id;

  const { error: claimErr } = await supabase
    .from('push_tokens')
    .delete()
    .eq('token', token)
    .neq('user_id', userId);
  if (claimErr) {
    console.error('[push-token] claim error:', claimErr.message);
    return res.status(500).json({ error: claimErr.message });
  }

  const { error } = await supabase
    .from('push_tokens')
    .upsert({ user_id: userId, token, platform: platform ?? null }, { onConflict: 'user_id,token' });
  if (error) {
    console.error('[push-token] upsert error:', error.message);
    return res.status(500).json({ error: error.message });
  }

  return res.json({ success: true });
});

// Called on sign-out so the device stops receiving the account's pushes.
app.post('/api/push-token/remove', requireAuth, [
  body('token').trim().isString().isLength({ min: 10, max: 200 }).withMessage('token is required'),
  validate,
], async (req, res) => {
  const { error } = await supabase
    .from('push_tokens')
    .delete()
    .eq('token', req.body.token)
    .eq('user_id', req.user.id);
  if (error) {
    console.error('[push-token/remove] error:', error.message);
    return res.status(500).json({ error: error.message });
  }
  return res.json({ success: true });
});

// ── Featured Playlists ────────────────────────────────────────────────────────

// Search Apple Music for a single album by artist + title. Returns a CatalogAlbum-compatible object.
// Delegates to the shared canonical resolver so featured playlists agree with
// every other list/logging flow on the same album, instead of independently
// landing on a different catalog entry (e.g. an unrequested remaster).
async function searchAMAlbum(artist, title) {
  const resolved = await resolveCanonicalAlbum({ title, artist });
  if (resolved.id) return resolved;
  return { id: `fp-${artist}-${title}`.replace(/\s+/g, '-').toLowerCase(), title, artist, year: 0, artworkUrl: '' };
}

// Deduplicate an album array by Apple Music ID, keeping first occurrence.
function dedupeAlbums(albums) {
  const seen = new Set();
  return albums.filter(a => {
    if (!a || seen.has(a.id)) return false;
    seen.add(a.id);
    return true;
  });
}

// Fetch with limited concurrency to avoid Apple Music rate limiting.
async function fetchConcurrent(items, fn, limit = 5) {
  const results = [];
  for (let i = 0; i < items.length; i += limit) {
    const batch = items.slice(i, i + limit);
    results.push(...await Promise.all(batch.map(fn)));
    if (i + limit < items.length) await new Promise(r => setTimeout(r, 250));
  }
  return results;
}


// A hand-picked featured playlist resolved against Apple Music (or the
// classics by catalog id). Uncached — callers cache under featured-playlist:v6.
// Hand-picked playlists hold this many; reserves (RESERVE_ALBUMS) refill
// whatever the albums-only rule or a failed Apple match takes out.
const HAND_PICKED_SIZE = 48;

async function resolveFeaturedPlaylist(id) {
  const albums = await resolveFeaturedPlaylistRaw(id);
  let kept = [];
  const out = [];
  for (const a of albums) {
    const reason = playlistExclusion(a);
    if (reason) out.push({ where: id, title: a.title, artist: a.artist, reason });
    else kept.push(a);
  }
  // With reserves to spare, an album Apple couldn't match (no artwork) goes
  // before a reserve does; then cut back to the playlist's size.
  if (kept.length > HAND_PICKED_SIZE) {
    const unmatched = kept.filter(a => !a.artworkUrl).length;
    if (unmatched > 0) kept = kept.filter(a => a.artworkUrl).concat(kept.filter(a => !a.artworkUrl));
    kept = kept.slice(0, HAND_PICKED_SIZE);
  }
  handPickedExclusions[id] = out;
  if (out.length) console.log(`[featured-playlist:${id}] left out:`, out.map(o => `${o.artist} – ${o.title} (${o.reason})`).join('; '));
  return kept;
}

async function resolveFeaturedPlaylistRaw(id) {
  if (id === 'all-time-classics') {
    const resp = await fetch(`https://api.music.apple.com/v1/catalog/us/albums?ids=${CLASSIC_IDS}`, {
      headers: { Authorization: `Bearer ${generateAppleToken()}` },
    });
    if (!resp.ok) throw new Error(`AM albums → ${resp.status}`);
    const data = await resp.json();
    return dedupeAlbums((data.data ?? []).map(item => ({
      id: item.id,
      title: item.attributes?.name ?? '',
      artist: item.attributes?.artistName ?? '',
      year: parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
      artworkUrl: amArtwork(item.attributes?.artwork),
    })));
  }
  const list = [...(PLAYLIST_ALBUMS[id] ?? []), ...(RESERVE_ALBUMS[id] ?? [])];
  let albums = dedupeAlbums(await fetchConcurrent(list, ({ artist, title }) => searchAMAlbum(artist, title)));

  // Sequential fallback pass for any albums that still have no artwork
  const missing = albums.filter(a => !a.artworkUrl);
  if (missing.length > 0) {
    console.log(`[featured-playlist:${id}] retrying ${missing.length} albums without artwork sequentially`);
    const retried = new Map();
    for (const a of missing) {
      const fresh = await searchAMAlbum(a.artist, a.title);
      if (fresh.artworkUrl) retried.set(a.id, fresh);
      await new Promise(r => setTimeout(r, 300));
    }
    if (retried.size > 0) albums = albums.map(a => retried.has(a.id) ? retried.get(a.id) : a);
  }
  return albums;
}

// The hand-picked list, from cache when the startup pre-warm (or a request)
// already resolved it.
async function getHandPickedPlaylist(id) {
  const CACHE_KEY = `featured-playlist:v12:${id}`;
  const mem = cacheGet(CACHE_KEY);
  if (mem) return mem;
  const db = await getCached(CACHE_KEY, TTL_24H);
  if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return db; }
  const albums = await resolveFeaturedPlaylist(id);
  cacheSet(CACHE_KEY, albums, TTL_6H);
  await setCache(CACHE_KEY, albums);
  return albums;
}

// GET /api/featured-playlists — every featured playlist's metadata + 4 artwork URLs
app.get('/api/featured-playlists', async (req, res) => {
  const CACHE_KEY = 'featured-playlists:meta:v13';
  try {
    const mem = cacheGet(CACHE_KEY);
    if (mem) return res.json(mem);
    const db = await getCached(CACHE_KEY, TTL_24H);
    if (db) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

    const result = await Promise.all(
      FEATURED_PLAYLIST_META.map(async meta => {
        if (STAT_PLAYLIST_IDS.has(meta.id)) {
          const albums = await getStatPlaylist(meta.id);
          return { ...meta, albumCount: albums.length, artworkUrls: albums.slice(0, 4).map(a => a.artworkUrl ?? '') };
        }
        // Resolved (and cached) by the startup pre-warm — and counted after
        // singles and greatest hits are left out, so the card says what opens.
        const albums = await getHandPickedPlaylist(meta.id);
        return { ...meta, albumCount: albums.length, artworkUrls: albums.slice(0, 4).map(a => a.artworkUrl ?? '') };
      }),
    );

    cacheSet(CACHE_KEY, result, TTL_6H);
    await setCache(CACHE_KEY, result);
    res.json(result);
  } catch (err) {
    console.error('[/api/featured-playlists] error:', err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Internal server error' });
  }
});

// GET /api/featured-playlists/:id — returns full album list for one playlist
app.get('/api/featured-playlists/:id', [
  param('id').matches(/^[a-z0-9-]+$/).withMessage('Invalid playlist id'),
  validate,
], async (req, res) => {
  const { id } = req.params;
  const CACHE_KEY = `featured-playlist:v12:${id}`;
  try {
    if (STAT_PLAYLIST_IDS.has(id)) return res.json(await getStatPlaylist(id));
    const mem = cacheGet(CACHE_KEY);
    if (mem) {
      // Serve from memory cache but evict if artwork is missing so next request re-fetches
      const missingCount = mem.filter(a => !a.artworkUrl).length;
      if (missingCount > 0) {
        cacheClear(CACHE_KEY);
        deleteCache(CACHE_KEY).catch(() => {});
      } else {
        return res.json(mem);
      }
    }
    const db = await getCached(CACHE_KEY, TTL_24H);
    if (db) {
      const missingCount = db.filter(a => !a.artworkUrl).length;
      if (missingCount === 0) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }
      // Cached data has missing artwork — fall through to re-fetch fresh
      console.log(`[featured-playlist:${id}] ${missingCount} albums missing artwork in cache, re-fetching`);
    }

    if (id !== 'all-time-classics' && !PLAYLIST_ALBUMS[id]) return res.status(404).json({ error: 'Playlist not found' });
    const albums = await resolveFeaturedPlaylist(id);
    cacheSet(CACHE_KEY, albums, TTL_6H);
    await setCache(CACHE_KEY, albums);
    res.json(albums);
  } catch (err) {
    console.error(`[/api/featured-playlists/${req.params.id}] error:`, err.message ?? err);
    res.status(500).json({ error: err.message ?? 'Internal server error' });
  }
});

// ── GET /apple-token ──────────────────────────────────────────────────────────

app.get('/apple-token', requireAuth, (req, res) => {
  res.json({ token: generateAppleToken() });
});

// ── DELETE /api/user/delete-account ───────────────────────────────────────────
// Deletes all user data then removes the auth user.
// Requires a valid Supabase JWT (requireAuth sets req.user).

app.delete('/api/user/delete-account', requireAuth, async (req, res) => {
  const userId = req.user.id;

  // playlist_albums has no user_id column — remove them via the user's
  // playlists first (before the playlists rows themselves are deleted).
  const { data: userPlaylists, error: plReadErr } = await supabase
    .from('playlists').select('id').eq('user_id', userId);
  if (plReadErr) {
    console.error('[delete-account] failed reading playlists:', plReadErr.message);
    return res.status(500).json({ error: 'Failed to delete data from playlists' });
  }
  const playlistIds = (userPlaylists ?? []).map((p) => p.id);
  if (playlistIds.length) {
    const { error: paErr } = await supabase
      .from('playlist_albums').delete().in('playlist_id', playlistIds);
    if (paErr) {
      console.error('[delete-account] failed on playlist_albums:', paErr.message);
      return res.status(500).json({ error: 'Failed to delete data from playlist_albums' });
    }
  }

  // Each table paired with the column that references this user. Tables use
  // different column names, so they can't share a single `user_id` assumption.
  const deletions = [
    { table: 'top5_changes',    col: 'user_id' },
    { table: 'want_to_listen',  col: 'user_id' },
    { table: 're_listens',      col: 'user_id' },
    { table: 'flip_records',    col: 'user_id' },
    { table: 'review_comments', col: 'user_id' },
    { table: 'liked_artists',   col: 'user_id' },
    { table: 'content_reports', col: 'reported_user' },
    { table: 'content_reports', col: 'reporter_id' },
    { table: 'notifications',   col: 'user_id' },
    { table: 'notifications',   col: 'actor_id' },
    { table: 'messages',        col: 'sender_id' },
    { table: 'messages',        col: 'receiver_id' },
    { table: 'follows',         col: 'follower_id' },
    { table: 'follows',         col: 'following_id' },
    { table: 'likes',           col: 'user_id' },
    { table: 'likes',           col: 'target_owner_id' },
    { table: 'playlists',       col: 'user_id' },
    { table: 'user_albums',     col: 'user_id' },
    { table: 'profiles',        col: 'id' },
  ];

  for (const { table, col } of deletions) {
    const { error } = await supabase.from(table).delete().eq(col, userId);
    if (error) {
      console.error(`[delete-account] failed on ${table}.${col}:`, error.message);
      return res.status(500).json({ error: `Failed to delete data from ${table}` });
    }
  }

  // Delete the auth user — requires service role key
  const { error: authErr } = await supabase.auth.admin.deleteUser(userId);
  if (authErr) {
    console.error('[delete-account] auth.admin.deleteUser failed:', authErr.message);
    return res.status(500).json({ error: 'Failed to delete auth user' });
  }

  console.log(`[delete-account] user ${userId} fully deleted`);
  return res.json({ success: true });
});

// ── GET /api/albums/streaming-links ──────────────────────────────────────────
// Returns Amazon Music direct link via Odesli. Cached 7 days.

// Odesli (song.link) shut its public API in Oct 2026 — every call now 401s
// with PUBLIC_API_ACCESS_DEPRECATED, and the app hid Amazon Music whenever
// this route had no link. There's no other public way to resolve an exact
// Amazon album, so link to an Amazon Music search for "title artist" — the
// same approach the app already takes for Spotify and YouTube Music. Exact
// links Odesli resolved earlier are still served from cache.
const amazonMusicSearchUrl = (title, artist) =>
  `https://music.amazon.com/search/${encodeURIComponent(`${title} ${artist}`.trim())}`;

app.get('/api/albums/streaming-links', [
  query('appleId').trim().matches(/^[a-zA-Z0-9_-]+$/).withMessage('invalid appleId').isLength({ max: 50 }),
  validate,
], async (req, res) => {
  const { appleId } = req.query;
  const CACHE_KEY = `streaming_links:${appleId}`;

  const mem = cacheGet(CACHE_KEY);
  if (mem?.amazonMusic) return res.json(mem);

  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db?.amazonMusic) { cacheSet(CACHE_KEY, db, TTL_6H); return res.json(db); }

  const manual = manualAlbumById(appleId);
  if (manual) return res.json({ amazonMusic: amazonMusicSearchUrl(manual.title, manual.artist) });

  try {
    const data = await amFetch(`/catalog/${storefrontFor(appleId)}/albums/${appleId}`);
    const attrs = data.data?.[0]?.attributes;
    if (!attrs?.name) return res.json({ amazonMusic: null });

    const payload = { amazonMusic: amazonMusicSearchUrl(attrs.name, attrs.artistName ?? '') };
    cacheSet(CACHE_KEY, payload, TTL_6H);
    await setCache(CACHE_KEY, payload);
    res.json(payload);
  } catch (err) {
    console.error('[/api/albums/streaming-links]', err.message ?? err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /api/stats/artist-countries ──────────────────────────────────────────
// Looks up the country of origin for each artist via MusicBrainz.
// Results cached per artist — first load may be slow, repeat visits instant.

async function fetchArtistCountry(artistName) {
  const CACHE_KEY = `artist_country_${artistName.toLowerCase().replace(/\s+/g, '_')}`;
  const mem = cacheGet(CACHE_KEY);
  if (mem !== undefined) return (mem && mem.country) ? mem.country : null;
  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { cacheSet(CACHE_KEY, db, TTL_7D); return db.country ?? null; }

  try {
    const resp = await fetch(
      `https://musicbrainz.org/ws/2/artist?query=artist:%22${encodeURIComponent(artistName)}%22&limit=1&fmt=json`,
      { headers: { 'User-Agent': 'Listend/1.0 (contact@listend.app)' } }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const country = data.artists?.[0]?.country ?? null;
    const payload = { country };
    cacheSet(CACHE_KEY, payload, TTL_7D);
    await setCache(CACHE_KEY, payload);
    return country;
  } catch { return null; }
}

app.get('/api/stats/artist-countries', requireAuth, [
  query('artists').trim().isLength({ max: 2000 }),
  validate,
], async (req, res) => {
  const raw = (req.query.artists ?? '').trim();
  if (!raw) return res.json({ countries: [], total: 0 });

  const artists = [...new Set(
    raw.split(',').map(a => a.trim()).filter(Boolean)
  )].slice(0, 100);

  // Process in batches of 5 with 1s between batches to stay within MB rate limit.
  // Cached artists resolve instantly so batching only applies to fresh lookups.
  const BATCH = 5;
  const countries = new Set();
  for (let i = 0; i < artists.length; i += BATCH) {
    const batch = artists.slice(i, i + BATCH);
    const results = await Promise.all(batch.map(fetchArtistCountry));
    results.forEach(c => { if (c) countries.add(c); });
    if (i + BATCH < artists.length) await new Promise(r => setTimeout(r, 1000));
  }

  res.json({ countries: [...countries], total: countries.size });
});

// ── GET /api/stats/artist-images ──────────────────────────────────────────────
// Fetches Apple Music artist images for a list of artist names.
// Results cached per artist for 7 days.

async function fetchArtistImage(artistName) {
  const CACHE_KEY = `artist_img_${artistName.toLowerCase().replace(/\s+/g, '_')}`;
  const mem = cacheGet(CACHE_KEY);
  if (mem !== undefined) return mem || null;
  const db = await getCached(CACHE_KEY, TTL_7D);
  if (db) { cacheSet(CACHE_KEY, db, TTL_7D); return db; }

  try {
    const q = encodeURIComponent(artistName);
    const data = await amFetch(`/catalog/us/search?types=artists&term=${q}&limit=5`);
    const artists = data?.results?.artists?.data ?? [];
    // Prefer exact name match with artwork; fall back to any result with artwork
    const nameLower = artistName.toLowerCase();
    const exactWithArt = artists.find(a => a.attributes?.name?.toLowerCase() === nameLower && a.attributes?.artwork?.url);
    const anyWithArt   = artists.find(a => a.attributes?.artwork?.url);
    const match        = exactWithArt ?? anyWithArt ?? artists[0];
    const url = artistImageFor(match?.id, artistName, match ? amArtwork(match.attributes?.artwork) : null);
    cacheSet(CACHE_KEY, url, TTL_7D);
    if (url) await setCache(CACHE_KEY, url);
    return url;
  } catch { cacheSet(CACHE_KEY, null, TTL_7D); return null; }
}

app.get('/api/stats/artist-images', requireAuth, [
  query('artists').trim().isLength({ max: 2000 }),
  validate,
], async (req, res) => {
  const raw = (req.query.artists ?? '').trim();
  if (!raw) return res.json({ images: {} });
  const artistList = [...new Set(raw.split(',').map(a => a.trim()).filter(Boolean))].slice(0, 20);

  const pairs = await Promise.all(artistList.map(async name => [name, await fetchArtistImage(name)]));
  const images = {};
  for (const [name, url] of pairs) { if (url) images[name] = url; }
  res.json({ images });
});

// ── Push notification webhook (called by Supabase Database Webhook on notifications INSERT) ───

const PUSH_TITLES = {
  follow:        'New follower',
  follow_request:  'Follow request',
  follow_accepted: 'Follow request accepted',
  message:       'New message',
  like_review:   'Someone liked your review',
  like_playlist: 'Someone liked your playlist',
  like_comment:  'Someone liked your comment',
  like_reply:    'Someone liked your reply',
  like_message:  'Someone liked your message',
  comment:       'New comment',
  comment_reply: 'New reply',
};

const PUSH_BODIES = {
  follow:        name => `${name} started following you`,
  follow_request:  name => `${name} requested to follow you`,
  follow_accepted: name => `${name} accepted your follow request`,
  message:       name => `${name} sent you a message`,
  like_review:   name => `${name} liked your review`,
  like_playlist: name => `${name} liked your playlist`,
  like_comment:  name => `${name} liked your comment`,
  like_reply:    name => `${name} liked your reply`,
  like_message:  name => `${name} liked your message`,
  comment:       name => `${name} commented on your review`,
  comment_reply: name => `${name} replied to your comment`,
};

app.post('/api/webhook/notification', async (req, res) => {
  // Supabase sends the webhook secret in a header so only it can call this
  if (req.headers['x-webhook-secret'] !== process.env.WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const row = req.body?.record;
    if (!row) return res.json({ ok: true });

    const { user_id, type, actor_id, target_id, comment_id } = row;
    if (!user_id || !type || !actor_id) return res.json({ ok: true });
    // /api/friend-activity sends its own push (with the album in it) right
    // after writing these rows — pushing here too would double it.
    if (type === 'friend_activity') return res.json({ ok: true });

    // Look up actor's display name
    const { data: actor } = await supabase
      .from('profiles')
      .select('display_name, username')
      .eq('id', actor_id)
      .single();

    const name = actor?.display_name || actor?.username || 'Someone';
    // claim_inviter() writes follow / follow_request rows with the invite
    // wording in `detail` — say that rather than a plain "new follower".
    const fromInvite = (type === 'follow' || type === 'follow_request') && row.detail?.includes('your invite');
    const title = fromInvite ? 'Your invite worked' : (PUSH_TITLES[type] ?? 'New notification');
    const body  = fromInvite ? `${name} ${row.detail}` : (PUSH_BODIES[type] ?? (() => name))(name);

    await sendPush(user_id, title, body, { type, actorId: actor_id, targetId: target_id, commentId: comment_id });
    res.json({ ok: true });
  } catch (err) {
    console.error('[webhook/notification]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Friend activity pushes ────────────────────────────────────────────────────
// The app calls this after a log, re-listen, or a first rating/review on an
// already-logged album. Followers who rang the bell on the actor's profile get
// a push if it matches the bell's options (reviews / ratings / every listen) —
// see supabase/add-friend-activity-notifications.sql + add-friend-activity-bell-options.sql.

// Re-listening is a new listen, so it may push again after a day; anything
// else on the same album stays quiet for a month.
const FRIEND_ACTIVITY_REPEAT_AFTER = { log: '30 days', update: '30 days', relisten: '1 day' };
const FRIEND_ACTIVITY_MAX_PER_HOUR = 10;   // per recipient, across all friends
const friendActivitySent = new Map();      // recipientId → send timestamps (ms)

function underFriendActivityCap(recipientId, now) {
  const recent = (friendActivitySent.get(recipientId) ?? []).filter(t => now - t < 60 * 60 * 1000);
  if (recent.length >= FRIEND_ACTIVITY_MAX_PER_HOUR) {
    friendActivitySent.set(recipientId, recent);
    return false;
  }
  recent.push(now);
  friendActivitySent.set(recipientId, recent);
  return true;
}

app.post('/api/friend-activity', [
  requireAuth,
  body('spotify_id').trim().notEmpty().isLength({ max: 100 }),
  body('event').isIn(['log', 'update', 'relisten']),
  validate,
], async (req, res) => {
  const actorId = req.user.id;
  const { spotify_id, event } = req.body;

  try {
    // Read the saved row rather than trusting the client for what to announce.
    const { data: album } = await supabase
      .from('user_albums')
      .select('title, artist, rating, review')
      .eq('user_id', actorId)
      .eq('spotify_id', spotify_id)
      .maybeSingle();
    if (!album?.title) return res.json({ sent: 0 });

    let { rating, review } = album;
    if (event === 'relisten') {
      const { data: latest } = await supabase
        .from('re_listens')
        .select('rating, review')
        .eq('user_id', actorId)
        .eq('spotify_id', spotify_id)
        .order('listened_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!latest) return res.json({ sent: 0 });
      ({ rating, review } = latest);
    }

    const rated    = rating > 0;
    const reviewed = !!review;
    const { data: recipients, error: recErr } = await supabase
      .rpc('friend_activity_recipients', { p_actor: actorId, p_rated: rated, p_reviewed: reviewed });
    if (recErr) throw recErr;
    if (!recipients?.length) return res.json({ sent: 0 });

    // Dedupe per album *and* level reached, so a bare log that only "every
    // listen" bells heard about doesn't swallow the push ratings/review bells
    // want when the rating or review lands later.
    const level = reviewed ? 'review' : rated ? 'rating' : 'listen';
    const { data: claimed, error: claimErr } = await supabase.rpc('claim_friend_activity_push', {
      p_actor:        actorId,
      p_spotify_id:   `${spotify_id}:${level}`,
      p_repeat_after: FRIEND_ACTIVITY_REPEAT_AFTER[event],
    });
    if (claimErr) throw claimErr;
    if (!claimed) return res.json({ sent: 0 });

    const { data: actor } = await supabase
      .from('profiles')
      .select('display_name, username')
      .eq('id', actorId)
      .single();
    const name = actor?.display_name || actor?.username || 'A friend';

    const albumLabel = `${album.title} by ${album.artist}`;
    const score      = rated ? ` · ${rating}/10` : '';
    const verb       = reviewed ? 'reviewed' : rated ? 'rated' : event === 'relisten' ? 're-listened to' : 'listened to';
    const pushBody   = review
      ? `${albumLabel}${score}\n“${review.length > 120 ? `${review.slice(0, 117).trimEnd()}…` : review}”`
      : `${albumLabel}${score}`;

    const targetId  = `${actorId}_${spotify_id}`;
    const recipientIds = recipients
      .map(r => (typeof r === 'string' ? r : r.friend_activity_recipients))
      .filter(Boolean);

    // In the Notifications list for everyone, even past the hourly push cap.
    // Before add-friend-activity-in-app.sql runs this insert fails on the type
    // check — log it and still send the pushes.
    const { error: rowsErr } = await supabase.from('notifications').insert(recipientIds.map(id => ({
      user_id:   id,
      type:      'friend_activity',
      actor_id:  actorId,
      target_id: targetId,
      detail:    `${verb} ${album.title}${score}`,
    })));
    if (rowsErr) console.error('[friend-activity] notifications insert:', rowsErr.message);

    const now  = Date.now();
    const sendTo = recipientIds.filter(id => underFriendActivityCap(id, now));

    await Promise.allSettled(sendTo.map(id => sendPush(id, `${name} ${verb}`, pushBody, {
      type:     'friend_activity',
      actorId,
      targetId,
    })));

    res.json({ sent: sendTo.length });
  } catch (err) {
    console.error('[friend-activity]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Start ─────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`Listend server listening on port ${PORT}`);

  // Write artist image overrides into the rows that store their own copy.
  syncArtistImageOverrides().catch(err =>
    console.warn('[artist-images] sync failed:', err.message ?? err));

  // Fill missing album durations (see backfillAlbumDurations). Delayed so it
  // doesn't compete with boot-time seeding; idempotent, so every deploy just
  // retries whatever couldn't resolve last time.
  setTimeout(() => { backfillAlbumDurations(); }, 60_000);

  // Listend log counts feed search ranking; refreshed every 6h.
  setTimeout(() => { loadListendPopularity(); }, 30_000);
  setInterval(() => { loadListendPopularity(); }, 6 * 60 * 60 * 1000);

  // Seed any genres in genreData.js that aren't yet in the DB.
  // Runs once on startup — safe to redeploy, upsert is idempotent.
  (async () => {
    try {
      const { data } = await supabase.from('genre_albums').select('genre_label').limit(1000);
      const seeded = new Set((data ?? []).map(r => r.genre_label));
      const missing = Object.keys(GENRE_ALBUMS).filter(g => !seeded.has(g));
      if (missing.length === 0) return;

      console.log('[startup] seeding missing genres:', missing);
      for (const genre of missing) {
        const albums = GENRE_ALBUMS[genre];
        for (let i = 0; i < albums.length; i += 4) {
          const batch = albums.slice(i, i + 4);
          await Promise.all(batch.map(async ({ artist, title }) => {
            try {
              const q    = encodeURIComponent(`${artist} ${title}`);
              const res  = await amFetch(`/catalog/us/search?term=${q}&types=albums&limit=1`);
              const item = res.results?.albums?.data?.[0];
              if (!item) return;
              await supabase.from('genre_albums').upsert({
                genre_label: genre,
                spotify_id:  item.id,
                title:       item.attributes?.name ?? title,
                artist:      item.attributes?.artistName ?? artist,
                artwork_url: amArtwork(item.attributes?.artwork),
                year:        parseInt(item.attributes?.releaseDate?.slice(0, 4) ?? '0', 10),
              }, { onConflict: 'genre_label,spotify_id', ignoreDuplicates: true });
            } catch (e) {
              console.error(`[startup] seed error ${genre} — ${artist} ${title}:`, e.message);
            }
          }));
          await new Promise(r => setTimeout(r, 500));
        }
        console.log(`[startup] seeded: ${genre}`);
      }
      cacheClear('genres');
      await deleteCache('genres');
      cacheClear(GENRE_DECADE_CACHE_KEY);
      await deleteCache(GENRE_DECADE_CACHE_KEY);
      console.log('[startup] genre seed complete');
    } catch (e) {
      console.error('[startup] genre seed failed:', e.message);
    }
  })();

  // Pre-warm featured playlist caches so first user load is instant.
  (async () => {
    try {
      const ids = FEATURED_PLAYLIST_META.map(m => m.id);
      for (const id of ids) {
        const CACHE_KEY = `featured-playlist:v12:${id}`;
        const mem = cacheGet(CACHE_KEY);
        if (mem && mem.every(a => a.artworkUrl)) continue;
        const db = await getCached(CACHE_KEY, TTL_24H);
        if (db && db.every(a => a.artworkUrl)) { cacheSet(CACHE_KEY, db, TTL_6H); continue; }

        console.log(`[startup] pre-warming playlist: ${id}`);
        if (id !== 'all-time-classics' && !PLAYLIST_ALBUMS[id]) continue; // stat-ranked
        const albums = await resolveFeaturedPlaylist(id);
        cacheSet(CACHE_KEY, albums, TTL_6H);
        await setCache(CACHE_KEY, albums);
        console.log(`[startup] cached playlist: ${id} (${albums.length} albums, ${albums.filter(a => a.artworkUrl).length} with artwork)`);
        await new Promise(r => setTimeout(r, 500));
      }
      console.log('[startup] featured playlist pre-warm complete');
    } catch (e) {
      console.error('[startup] featured playlist pre-warm failed:', e.message);
    }
  })();
});
