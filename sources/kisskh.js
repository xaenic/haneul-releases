// KissKH (kisskh.co and its mirrors): Asian dramas and movies. A JSON API serves the catalog,
// episodes, HLS streams and subtitles. Streams and subtitles need a "kkey" token, made by the
// site's own common.js (included at the end, unchanged) from the episode id and app constants
// found in the site's episode page (appVer, platformVer, viGuid for video, subGuid for subtitles).
var HOSTS = ["https://kisskh.ovh", "https://kisskh.id", "https://kisskh.co"];
var APP_VER = "2.8.10", PLATFORM_VER = 4830201, APP = "kisskh";
var VIDEO_GUID = "62f176f3bb1b5b8e70e39932ad34a0c7", SUB_GUID = "VgV52sWhwvBSf8BsM3BRY9weWiiCbtGp";
// KissKH's country filter values, and the codes the app shows.
var COUNTRIES = { "South Korea": "KR", "China": "CN", "Chinese": "CN", "Japan": "JP", "Japanese": "JP", "Thailand": "TH",
  "Taiwan": "TW", "Hong Kong": "HK", "Philippines": "PH", "Philippine": "PH", "United States": "US" };

function host() { return miru.cacheGet("kisskh.host") || HOSTS[0]; }

// GET an API path, moving to the next mirror when one is down (kisskh.co is blocked on some networks).
function api(path) {
  var first = host(), order = [first].concat(HOSTS.filter(function (h) { return h !== first; }));
  var last = null;
  for (var i = 0; i < order.length; i++) {
    try {
      var text = miru.get(order[i] + "/api/" + path, { "Accept": "application/json", "Referer": order[i] + "/" });
      if (text.charAt(0) === "<") throw new Error("not JSON");
      if (order[i] !== first) miru.cacheSet("kisskh.host", order[i]);
      return JSON.parse(text);
    } catch (e) { if (!last) last = e; }
  }
  // The first mirror's error is the telling one (later ones are often blocked by the network).
  throw new Error("KissKH didn't answer" + (last ? " (" + String(last.message || last).split("\n")[0] + ")" : ""));
}

function year(text) { var m = /(\d{4})/.exec(text || ""); return m ? parseInt(m[1], 10) : null; }
function cleanTitle(t) { return String(t || "").replace(/\s*\(\d{4}\)\s*$/, "").trim(); }
function image(url) { return url ? String(url).replace(/^http:\/\//, "https://") : null; }

/** A list item or a detail record, shaped like the app's Media. */
function media(d) {
  var movie = d.type === "Movie" || (d.episodesCount === 1 && /movie/i.test(d.label || ""));
  var status = { "Ongoing": "RELEASING", "Completed": "FINISHED", "Upcoming": "NOT_YET_RELEASED" }[d.status] ||
    (/coming soon/i.test(d.label || "") ? "NOT_YET_RELEASED" : null);
  return {
    id: d.id,
    title: { english: cleanTitle(d.title) },
    coverImage: { extraLarge: image(d.thumbnail) },
    bannerImage: image(d.thumbnail),
    format: d.type ? (movie ? "MOVIE" : "TV") : null,
    status: status,
    episodes: d.episodesCount || null,
    countryOfOrigin: COUNTRIES[d.country] || null,
    seasonYear: year(d.releaseDate) || year(d.title),
    description: d.description || null,
    genres: [],
    type: "ANIME",
    synonyms: d.label && d.label.trim() ? [d.label.trim()] : []
  };
}

/** Cast, crew, ratings and more from a Cinemeta record, for the details page. */
function extraOf(m) {
  if (!m) return null;
  function arr(v) { return !v ? [] : (Array.isArray(v) ? v : String(v).split(/,\s*/)); }
  var trailer = (m.trailers || []).filter(function (t) { return t && t.source; })[0];
  return {
    cast: arr(m.cast).slice(0, 16),
    directors: arr(m.director).slice(0, 4),
    writers: arr(m.writer).slice(0, 4),
    imdbRating: m.imdbRating || null,
    runtime: m.runtime || null,
    released: m.released ? String(m.released).slice(0, 10) : null,
    releaseInfo: m.releaseInfo || null,
    awards: m.awards || null,
    country: m.country || null,
    trailer: trailer ? trailer.source : null,
    logo: m.logo || null,
    imdbId: m.imdb_id || (/^tt\d+$/.test(m.id || "") ? m.id : null)
  };
}

function norm(t) { return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }

/** The same title on Cinemeta (exact name, year within one), or null. Cached. */
function cinemeta(title, yr, movie) {
  var kind = movie ? "movie" : "series";
  var key = "cinemeta:" + kind + ":" + norm(title) + ":" + (yr || "");
  var cached = miru.cacheGet(key);
  if (cached) return cached === "none" ? null : JSON.parse(cached);
  var found = null;
  try {
    var base = "https://v3-cinemeta.strem.io";
    var metas = JSON.parse(miru.get(base + "/catalog/" + kind + "/top/search=" + miru.encode(title) + ".json", { "Accept": "application/json" })).metas || [];
    var want = norm(title);
    var hit = metas.filter(function (x) {
      var y = year(x.releaseInfo);
      return norm(x.name) === want && (!yr || !y || Math.abs(y - yr) <= 1);
    })[0];
    if (hit) found = JSON.parse(miru.get(base + "/meta/" + kind + "/" + hit.id + ".json", { "Accept": "application/json" })).meta || null;
  } catch (e) { found = null; }
  miru.cacheSet(key, found ? JSON.stringify(found) : "none");
  return found;
}

function list(items) { return (items || []).filter(function (d) { return d && d.id; }).map(media); }

/** KissKH's country filter numbers, by the codes the app shows. */
var COUNTRY_FILTER = { KR: 2, CN: 1, JP: 3, HK: 4, TH: 5, TW: 7, PH: 8 };

/** "More like this": popular titles of the same type from the same country. */
function similar(m) {
  try {
    var country = COUNTRY_FILTER[m.countryOfOrigin] || 0;
    return browseList({ type: m.format === "MOVIE" ? 2 : 1, country: country, order: 1 }).items
      .filter(function (x) { return x.id !== m.id; }).slice(0, 20);
  } catch (e) { return []; }
}

// filters: { page, type (0 all, 1 TV, 2 movie), country (0 all, 2 Korea, 1 China, 3 Japan, 5 Thailand, 7 Taiwan, 4 HK, 8 Philippines),
//            status (0 all, 1 ongoing, 2 completed, 3 upcoming), order (1 popular, 2 last update, 3 release date) }
function browseList(f) {
  var q = "DramaList/List?page=" + (f.page || 1) + "&type=" + (f.type || 0) + "&sub=0&country=" + (f.country || 0) +
    "&status=" + (f.status || 0) + "&order=" + (f.order || 1) + "&pageSize=30";
  var r = api(q);
  var items = list(r.data);
  return { items: items, hasNext: (r.page || 1) * (r.pageSize || 30) < (r.totalCount || 0) };
}

/**
 * KissKH serves some subtitles with every cue line AES-CBC encrypted and base64 encoded. The
 * file extension says which key the site uses (its a1/a2/a3 functions): .txt, .txt1, and any
 * other non-srt/vtt name. The app decrypts each line with the key and iv given here.
 */
function subCipher(url) {
  var ext = String(url).split(/[?#]/)[0].split(".").pop().toLowerCase();
  if (ext === "srt" || ext === "vtt") return null;
  if (ext === "txt") return { key: "8056483646328763", iv: "6852612370185273" };
  if (ext === "txt1") return { key: "AmSmZVcH93UQUezi", iv: "ReBKWW8cqdjPEnF6" };
  return { key: "sWODXX04QRTkHdlZ", iv: "8pwhapJeC4hrS9hO" };
}

var source = {
  /** Rows for the home screen. */
  home: function () {
    function row(title, fn) { try { var items = fn(); return items.length ? { title: title, items: items } : null; } catch (e) { return null; } }
    return [
      row("Trending now", function () { return list(api("DramaList/MostView?ispc=false&c=1")); }),
      row("New episodes", function () { return list(api("DramaList/LastUpdate?ispc=false")); }),
      row("Popular K-dramas", function () { return browseList({ type: 1, country: 2, order: 1 }).items; }),
      row("Chinese dramas", function () { return browseList({ type: 1, country: 1, order: 1 }).items; }),
      row("Asian movies", function () { return browseList({ type: 2, order: 1 }).items; }),
      row("Thai dramas", function () { return browseList({ type: 1, country: 5, order: 1 }).items; }),
      row("Japanese dramas", function () { return browseList({ type: 1, country: 3, order: 1 }).items; }),
      row("Coming soon", function () { return list(api("DramaList/Upcoming?ispc=false")); })
    ].filter(function (r) { return r; });
  },

  browse: function (f) {
    if (f && f.query) return { items: list(api("DramaList/Search?q=" + miru.encode(f.query) + "&type=" + (f.type || 0))), hasNext: false };
    return browseList(f || {});
  },

  details: function (id) {
    var d = api("DramaList/Drama/" + id + "?isq=false");
    var m = media(d);
    m.episodes = d.episodesCount || (d.episodes || []).length || null;
    var cm = cinemeta(m.title.english, m.seasonYear, m.format === "MOVIE");
    if (cm) {
      m.extra = extraOf(cm);
      if (!m.genres.length) m.genres = cm.genres || cm.genre || [];
      var rating = parseFloat(cm.imdbRating);
      if (!isNaN(rating)) m.averageScore = Math.round(rating * 10);
      if (!m.description && cm.description) m.description = cm.description;
    }
    m.recommendations = { nodes: similar(m).map(function (x) { return { mediaRecommendation: x }; }) };
    return m;
  },

  search: function (q) {
    return (api("DramaList/Search?q=" + miru.encode(q) + "&type=0") || []).map(function (d) {
      return { id: String(d.id), title: cleanTitle(d.title), image: image(d.thumbnail), count: d.episodesCount };
    });
  },

  episodes: function (id) {
    var d = api("DramaList/Drama/" + id + "?isq=false");
    return (d.episodes || []).map(function (e) { return { id: String(e.id), number: e.number }; })
      .sort(function (a, b) { return a.number - b.number; });
  },

  streams: function (id, ep) {
    var epId = parseInt(ep.id, 10);
    var v = api("DramaList/Episode/" + epId + ".png?err=false&ts=&time=&kkey=" + kkey(epId, VIDEO_GUID));
    var subs = [];
    try {
      subs = (api("Sub/" + epId + "?kkey=" + kkey(epId, SUB_GUID)) || []).map(function (s) {
        var track = { url: s.src, lang: s.land || "en", label: s.label || s.land || "Subtitles", isDefault: !!s["default"] };
        var cipher = subCipher(s.src);
        if (cipher) track.cipher = cipher;
        return track;
      }).filter(function (s) { return !!s.url; });
    } catch (e) { /* plays without subtitles */ }
    subs.sort(function (a, b) { return (b.lang === "en") - (a.lang === "en"); });
    var out = [];
    var url = v.Video || v.Video_tmp;
    if (url) out.push({ server: "KissKH", url: url, isHls: /\.m3u8/i.test(url), headers: { "Referer": host() + "/", "Origin": host() }, tracks: subs });
    if (!out.length) throw new Error("KissKH has no video for this episode yet.");
    return out;
  }
};

function kkey(episodeId, guid) { return _0x54b991(episodeId, null, APP_VER, guid, PLATFORM_VER, APP, APP, APP, APP, APP, APP); }

// ---- kisskh common.js; only const/let became var: Rhino keeps a const's first value inside loops ----
function setMediaSession(title,artist,album,artwork){"mediaSession"in window.navigator&&(window.navigator.mediaSession.metadata=new window.MediaMetadata({title:title,artist:artist,album:album,artwork:[{src:artwork,sizes:"96x96",type:"image/png"},{src:artwork,sizes:"128x128",type:"image/png"},{src:artwork,sizes:"192x192",type:"image/png"},{src:artwork,sizes:"256x256",type:"image/png"},{src:artwork,sizes:"384x384",type:"image/png"},{src:artwork,sizes:"512x512",type:"image/png"}]}))}
(function(_0x2a0650,_0x28a91e){var _0xd45308=_0x3a8d,_0x4955cd=_0x2a0650();while(!![]){try{var _0x2eca83=parseInt(_0xd45308(0x10a))/0x1*(parseInt(_0xd45308(0x113))/0x2)+-parseInt(_0xd45308(0x10d))/0x3*(parseInt(_0xd45308(0x116))/0x4)+-parseInt(_0xd45308(0x10c))/0x5*(-parseInt(_0xd45308(0x11b))/0x6)+parseInt(_0xd45308(0x123))/0x7+parseInt(_0xd45308(0x11a))/0x8+parseInt(_0xd45308(0x125))/0x9+-parseInt(_0xd45308(0x11d))/0xa;if(_0x2eca83===_0x28a91e)break;else _0x4955cd['push'](_0x4955cd['shift']());}catch(_0x1d75b5){_0x4955cd['push'](_0x4955cd['shift']());}}}(_0x54b9,0x20892));function _0x3a8d(_0x526f3f,_0x5658cb){var _0x54b945=_0x54b9();return _0x3a8d=function(_0x3a8df2,_0x3afa42){_0x3a8df2=_0x3a8df2-0x10a;var _0x2ea32b=_0x54b945[_0x3a8df2];return _0x2ea32b;},_0x3a8d(_0x526f3f,_0x5658cb);}function _0x54b9(){var _0x1d5de3=['join','1766601DKvkfN','39aXORCP','toUpperCase','87280owbbkp','6AzawBg','fromCharCode','toString','splice','mg3c3b04ba','substr','9634ttJadP','length','referrer','499416bEetdB','platform','appCodeName','navigator','359664FzBQCJ','12yJxJzi','userAgent','1065160icGOUk','toLowerCase','document','push','charCodeAt','undefined','178276lBUtOp'];_0x54b9=function(){return _0x1d5de3;};return _0x54b9();}var _0x54b991=(function(){function _0x1b25b9(_0x3378d3){var _0xb4c3=_0x3a8d,_0x186fc8=_0x3378d3[_0xb4c3(0x114)],_0x5ac8cf=[];for(var _0x2ccc5f=0x0;_0x2ccc5f<_0x186fc8;_0x2ccc5f++)_0x5ac8cf[_0x2ccc5f>>>0x2]|=(0xff&_0x3378d3[_0xb4c3(0x121)](_0x2ccc5f))<<0x18-_0x2ccc5f%0x4*0x8;return[_0x5ac8cf,_0x186fc8];}function _0x1c779c(_0x3ff981,_0x459037){var _0x32cb7c=_0x3a8d,_0x220b47=[];for(var _0x44ccb3=0x0;_0x44ccb3<_0x459037;_0x44ccb3++){_0x220b47[_0x32cb7c(0x120)]((_0x3ff981[_0x44ccb3>>>0x2]>>>0x18-_0x44ccb3%0x4*0x8&0xff)[_0x32cb7c(0x10f)](0x10)['padStart'](0x2,'0'));}return _0x220b47[_0x32cb7c(0x124)]('');}function _0x12af79(_0x4dcec4){var _0x3c28b6=_0x3a8d;return(_0x4dcec4||'')[_0x3c28b6(0x112)](0x0,0x30);}function _0x70dbf4(_0x524c4a){var _0x1d3496=_0x3a8d;var _0x109c6f=0x0;var _0x5ebb16=_0x524c4a[_0x1d3496(0x114)];for(var _0x419dc5=0x0;_0x419dc5<_0x5ebb16;_0x419dc5++)_0x109c6f=(_0x109c6f<<0x5)-_0x109c6f+_0x524c4a[_0x1d3496(0x121)](_0x419dc5);return _0x109c6f;}function _0x29e11d(_0x4440b3){var _0x25677b=_0x3a8d,_0x384f5f=0x10-_0x4440b3[_0x25677b(0x114)]%0x10;for(var _0x120ea8=0x0;_0x120ea8<_0x384f5f;++_0x120ea8)_0x4440b3+=String[_0x25677b(0x10e)](_0x384f5f);return _0x4440b3;}function _0xaf4f42(_0x1493a6){var _0x3815a4=_0x3a8d,_0x5c4ece=_0x1493a6[_0x3815a4(0x114)];for(var _0x3835b2=0x0;_0x3835b2<_0x5c4ece;_0x3835b2+=0x4)_0x3505d7(_0x1493a6,_0x3835b2);}var _0x6b7b62=[[0x4f6bdaa3,-0x61d07350,0x7f5e722d,-0x61210cec,0x536620a8,-0x32b653e8,-0x4de821cb,0x2cc92d21,-0x73412227,0x41f771c1,-0xc1f500c,-0x20d67d2b,0x2dadde47,0x6c5aaf86,-0x6045ff8e,0x409382a7,-0x6417db2,-0x6a1bd238,0xa5e2dba,0x4acdaf1d,0x54c72698,-0x3edcf4b0,-0x3482d916,-0x7e4f7609,-0x6c9fb16c,0x524345c4,-0x66c19cd2,0x188eead9,-0x351884c7,-0x675bc103,0x19a5dd3,0x1914b70a,-0x4fb1e313,0x28ea2210,0x29707fc3,0x3064c8c9,-0x17593e17,-0x3fb31c07,-0x16c363c6,-0x26a7ab0d,-0x4b793324,0x74ca2f25,-0x62094ce1,0x44aee7ec]];(function(){var _0x52fed1=_0x3a8d;var _0x43be17=[],_0x42a74d=[],_0xb4bd43=[],_0x25f5e6=[],_0x5d5f77=[],_0x2de806=[];for(var _0x21abca=0x0;_0x21abca<0x100;_0x21abca++)_0x2de806[_0x21abca]=_0x21abca<0x80?_0x21abca<<0x1:_0x21abca<<0x1^0x11b;var _0x2119ec=0x0,_0x1a0508=0x0;for(var _0x11eabb=0x0;_0x11eabb<0x100;_0x11eabb++){var _0x5034cc=_0x1a0508^_0x1a0508<<0x1^_0x1a0508<<0x2^_0x1a0508<<0x3^_0x1a0508<<0x4;_0x5034cc=_0x5034cc>>>0x8^0xff&_0x5034cc^0x63,_0x43be17[_0x2119ec]=_0x5034cc;var _0x580af8=_0x2de806[_0x2119ec],_0x354320=_0x2de806[_0x2de806[_0x580af8]],_0x410b1f=0x101*_0x2de806[_0x5034cc]^0x1010100*_0x5034cc;_0x42a74d[_0x2119ec]=_0x410b1f<<0x18|_0x410b1f>>>0x8,_0xb4bd43[_0x2119ec]=_0x410b1f<<0x10|_0x410b1f>>>0x10,_0x25f5e6[_0x2119ec]=_0x410b1f<<0x8|_0x410b1f>>>0x18,_0x5d5f77[_0x2119ec]=_0x410b1f,_0x2119ec?(_0x2119ec=_0x580af8^_0x2de806[_0x2de806[_0x2de806[_0x354320^_0x580af8]]],_0x1a0508^=_0x2de806[_0x2de806[_0x1a0508]]):_0x2119ec=_0x1a0508=0x1;}_0x6b7b62['push'](_0x42a74d),_0x6b7b62[_0x52fed1(0x120)](_0xb4bd43),_0x6b7b62[_0x52fed1(0x120)](_0x25f5e6),_0x6b7b62['push'](_0x5d5f77),_0x6b7b62[_0x52fed1(0x120)](_0x43be17);}());function _0x3505d7(_0x13a508,_0x5baaa1){var [_0x458390,_0x32aa26,_0x53dadc,_0x4810d1,_0x3c0f1b,_0x128bff]=_0x6b7b62;var _0x21ba3f;_0x5baaa1===0x0?_0x21ba3f=[0x1504af3,0x56e619cf,0x2e42bba6,-0x73c08f07]:_0x21ba3f=_0x13a508['slice'](_0x5baaa1-0x4,_0x5baaa1);for(var _0x5b9637=0x0;_0x5b9637<0x4;_0x5b9637++)_0x13a508[_0x5baaa1+_0x5b9637]^=_0x21ba3f[_0x5b9637];for(var _0x116405=0xa,_0x4d3231=_0x13a508[_0x5baaa1]^_0x458390[0x0],_0x1f3a4f=_0x13a508[_0x5baaa1+0x1]^_0x458390[0x1],_0x598b52=_0x13a508[_0x5baaa1+0x2]^_0x458390[0x2],_0x2265d4=_0x13a508[_0x5baaa1+0x3]^_0x458390[0x3],_0xcb5ec5=0x4,_0x5e2dc7=0x1;_0x5e2dc7<_0x116405;_0x5e2dc7++){var _0x34de78=_0x32aa26[_0x4d3231>>>0x18]^_0x53dadc[_0x1f3a4f>>>0x10&0xff]^_0x4810d1[_0x598b52>>>0x8&0xff]^_0x3c0f1b[0xff&_0x2265d4]^_0x458390[_0xcb5ec5++],_0x42d7a0=_0x32aa26[_0x1f3a4f>>>0x18]^_0x53dadc[_0x598b52>>>0x10&0xff]^_0x4810d1[_0x2265d4>>>0x8&0xff]^_0x3c0f1b[0xff&_0x4d3231]^_0x458390[_0xcb5ec5++],_0x4a8c71=_0x32aa26[_0x598b52>>>0x18]^_0x53dadc[_0x2265d4>>>0x10&0xff]^_0x4810d1[_0x4d3231>>>0x8&0xff]^_0x3c0f1b[0xff&_0x1f3a4f]^_0x458390[_0xcb5ec5++];_0x2265d4=_0x32aa26[_0x2265d4>>>0x18]^_0x53dadc[_0x4d3231>>>0x10&0xff]^_0x4810d1[_0x1f3a4f>>>0x8&0xff]^_0x3c0f1b[0xff&_0x598b52]^_0x458390[_0xcb5ec5++],_0x4d3231=_0x34de78,_0x1f3a4f=_0x42d7a0,_0x598b52=_0x4a8c71;}_0x34de78=(_0x128bff[_0x4d3231>>>0x18]<<0x18|_0x128bff[_0x1f3a4f>>>0x10&0xff]<<0x10|_0x128bff[_0x598b52>>>0x8&0xff]<<0x8|_0x128bff[0xff&_0x2265d4])^_0x458390[_0xcb5ec5++],_0x42d7a0=(_0x128bff[_0x1f3a4f>>>0x18]<<0x18|_0x128bff[_0x598b52>>>0x10&0xff]<<0x10|_0x128bff[_0x2265d4>>>0x8&0xff]<<0x8|_0x128bff[0xff&_0x4d3231])^_0x458390[_0xcb5ec5++],_0x4a8c71=(_0x128bff[_0x598b52>>>0x18]<<0x18|_0x128bff[_0x2265d4>>>0x10&0xff]<<0x10|_0x128bff[_0x4d3231>>>0x8&0xff]<<0x8|_0x128bff[0xff&_0x1f3a4f])^_0x458390[_0xcb5ec5++],_0x2265d4=(_0x128bff[_0x2265d4>>>0x18]<<0x18|_0x128bff[_0x4d3231>>>0x10&0xff]<<0x10|_0x128bff[_0x1f3a4f>>>0x8&0xff]<<0x8|_0x128bff[0xff&_0x598b52])^_0x458390[_0xcb5ec5++],_0x13a508[_0x5baaa1]=_0x34de78,_0x13a508[_0x5baaa1+0x1]=_0x42d7a0,_0x13a508[_0x5baaa1+0x2]=_0x4a8c71,_0x13a508[_0x5baaa1+0x3]=_0x2265d4;}return function(_0x3be93d,_0x3e48ea,_0xbf2c16,_0x576527,_0x454b79,_0x361753,_0x3cdffa,_0x2fa7de,_0xdaf7bd,_0x59e242,_0x5674ce){var _0x5acc2f=_0x3a8d;if(typeof _0x361753===_0x5acc2f(0x122))_0x361753=window[_0x5acc2f(0x11f)]['URL'];if(typeof _0x3cdffa===_0x5acc2f(0x122))_0x3cdffa=window[_0x5acc2f(0x119)][_0x5acc2f(0x11c)];if(typeof _0x2fa7de===_0x5acc2f(0x122))_0x2fa7de=window[_0x5acc2f(0x11f)][_0x5acc2f(0x115)];if(typeof _0xdaf7bd===_0x5acc2f(0x122))_0xdaf7bd=window[_0x5acc2f(0x119)][_0x5acc2f(0x118)];if(typeof _0x59e242===_0x5acc2f(0x122))_0x59e242=window[_0x5acc2f(0x119)]['appName'];if(typeof _0x5674ce===_0x5acc2f(0x122))_0x5674ce=window[_0x5acc2f(0x119)][_0x5acc2f(0x117)];var _0x5989e7=['',_0x3be93d,_0x3e48ea,_0x5acc2f(0x111),_0xbf2c16,_0x576527,_0x454b79,_0x12af79(_0x361753),_0x12af79(_0x3cdffa[_0x5acc2f(0x11e)]()),_0x12af79(_0x2fa7de),_0xdaf7bd,_0x59e242,_0x5674ce,'00',''];_0x5989e7[_0x5acc2f(0x110)](0x1,0x0,_0x70dbf4(_0x5989e7[_0x5acc2f(0x124)]('|')));var _0x278f64=_0x29e11d(_0x5989e7[_0x5acc2f(0x124)]('|')),[_0x3db385,_0x2f9d88]=_0x1b25b9(_0x278f64);return _0xaf4f42(_0x3db385),_0x1c779c(_0x3db385,_0x2f9d88)[_0x5acc2f(0x10b)]();};}());

