// Western movies and TV for Haneul.
// Catalog: Cinemeta, Stremio's public catalog API (posters, backgrounds, seasons and episodes).
// Streams and subtitles: vidly.pro's player, the same requests its web player makes; more servers
// from vidrift (multi-audio), DeVideoSRC (German) and Frembed (French), read with plain requests.
//
// Ids: Cinemeta titles are IMDb titles, so an id is the IMDb number plus an offset that keeps it
// clear of KissKH's ids: movies from 1,000,000,000 and series from 1,500,000,000.

var META = "https://v3-cinemeta.strem.io";
var PLAYER = "https://vidly.pro";
var MOVIE_BASE = 1000000000, SERIES_BASE = 1500000000;

function json(url, headers) {
  var text = miru.get(url, headers || { "Accept": "application/json" });
  return JSON.parse(text);
}

function imdbNumber(tt) { var m = /tt(\d+)/.exec(tt || ""); return m ? parseInt(m[1], 10) : null; }
function toId(type, tt) { var n = imdbNumber(tt); return n == null ? null : (type === "series" ? SERIES_BASE : MOVIE_BASE) + n; }
function fromId(id) {
  id = parseInt(id, 10);
  var series = id >= SERIES_BASE;
  var n = id - (series ? SERIES_BASE : MOVIE_BASE);
  var tt = "tt" + (n < 1000000 ? ("0000000" + n).slice(-7) : String(n));
  return { type: series ? "series" : "movie", tt: tt };
}

function year(text) { var m = /(\d{4})/.exec(text || ""); return m ? parseInt(m[1], 10) : null; }

/** Cinemeta's background is wide (16:9), which is what Haneul's cards show. */
function wide(m) {
  return m.background || (m.id ? "https://images.metahub.space/background/medium/" + m.id + "/img" : null) || m.poster || null;
}

function status(m) {
  if (m.type !== "series") return "FINISHED";
  var info = String(m.releaseInfo || "");
  if (/[–-]\s*$/.test(info)) return "RELEASING";
  return /[–-]\s*\d{4}/.test(info) ? "FINISHED" : null;
}

function episodesOf(m) {
  return (m.videos || []).filter(function (v) { return v.season > 0 && (v.episode || v.number) > 0; })
    .sort(function (a, b) { return a.season - b.season || (a.episode || a.number) - (b.episode || b.number); });
}

/** A Cinemeta item shaped like the app's Media. */
function media(m) {
  var id = toId(m.type, m.imdb_id || m.id);
  if (!id) return null;
  var eps = m.type === "series" ? episodesOf(m).length : 1;
  var rating = parseFloat(m.imdbRating);
  return {
    id: id,
    title: { english: m.name },
    coverImage: { extraLarge: wide(m) },
    bannerImage: wide(m),
    format: m.type === "series" ? "TV" : "MOVIE",
    status: status(m),
    episodes: eps > 0 ? eps : null,
    countryOfOrigin: "US",
    seasonYear: year(m.releaseInfo) || year(m.released),
    description: m.description || null,
    genres: m.genres || m.genre || [],
    averageScore: isNaN(rating) ? null : Math.round(rating * 10),
    type: "ANIME",
    synonyms: []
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

/** Cinemeta lacks TMDB ids for some titles; Wikidata links IMDb ids to them. Cached. */
function tmdbFromWikidata(tt, series) {
  if (!/^tt\d+$/.test(tt || "")) return null;
  var key = "wikidata:" + tt;
  var cached = miru.cacheGet(key);
  if (cached) return cached === "none" ? null : cached;
  var found = null;
  try {
    var prop = series ? "P4983" : "P4947";
    var q = 'SELECT ?v WHERE { ?i wdt:P345 "' + tt + '" ; wdt:' + prop + ' ?v } LIMIT 1';
    var r = JSON.parse(miru.get("https://query.wikidata.org/sparql?format=json&query=" + miru.encode(q), { "Accept": "application/sparql-results+json" }));
    var b = (r.results && r.results.bindings) || [];
    if (b.length) found = b[0].v.value;
  } catch (e) { found = null; }
  miru.cacheSet(key, found || "none");
  return found;
}

/** Best first: English (or unlabelled) before other dubs, then by resolution; Auto counts as 1080p. */
function rank(streams) {
  function height(s) {
    var m = /(\d{3,4})p/i.exec(s.server);
    if (m) return parseInt(m[1], 10);
    return /auto/i.test(s.server) || s.isHls ? 1080 : 0;
  }
  function foreign(s) {
    var lang = s.server.split("·")[0];
    return /hindi|portuguese|spanish|ukrainian|french|german|italian|russian|turkish|arabic|latam/i.test(lang) &&
      !/english/i.test(lang) ? 1 : 0;
  }
  var seen = {};
  return streams.map(function (s, i) { return { s: s, i: i }; })
    .filter(function (x) { if (seen[x.s.url]) return false; seen[x.s.url] = true; return true; })
    .sort(function (a, b) {
      return foreign(a.s) - foreign(b.s) || height(b.s) - height(a.s) || a.i - b.i;
    })
    .map(function (x) { return x.s; });
}

/** "More like this": popular titles of the same kind sharing the first genre (cached lists). */
function similar(m, selfId) {
  var genres = m.genres || m.genre || [];
  if (!genres.length) return [];
  try {
    var kind = m.type === "series" ? "series" : "movie";
    var others = list(catalog(kind, "top", { genre: genres[0] }, 1)).filter(function (x) { return x.id !== selfId; });
    // Titles sharing more of the genres first; Cinemeta's popularity order breaks ties.
    function shared(x) { return (x.genres || []).filter(function (g) { return genres.indexOf(g) >= 0; }).length; }
    return others.map(function (x, i) { return { x: x, i: i, s: shared(x) }; })
      .sort(function (a, b) { return b.s - a.s || a.i - b.i; })
      .slice(0, 20).map(function (o) { return o.x; });
  } catch (e) { return []; }
}

/**
 * Most servers want vidly as the referrer; some CDNs refuse any request that names it (429).
 * Copies from the file hosts behind DeVideoSRC and Frembed want their own player as the referrer
 * (dropcdn answers 403 without one), so those pass it as [referer].
 */
function headersFor(url, referer) {
  if (referer) return { "Referer": referer, "Origin": referer.replace(/\/$/, ""), "User-Agent": miru.browserUA };
  if (/hakunaymatata\.com|darkbright6\.top|z3hv8kd\.site/i.test(url)) return { "User-Agent": miru.browserUA };
  return { "Referer": PLAYER + "/", "Origin": PLAYER, "User-Agent": miru.browserUA };
}

function origin(url) { var m = /^(https?:\/\/[^\/]+)/i.exec(url || ""); return m ? m[1] : ""; }

function list(metas) { return (metas || []).map(media).filter(function (x) { return x; }); }

/** Cinemeta catalog: kind movie|series, list top|imdbRating|year, with an optional genre and page. */
function catalog(kind, listId, extra, page) {
  var parts = [];
  if (extra.genre) parts.push("genre=" + miru.encode(extra.genre));
  if (extra.search) parts.push("search=" + miru.encode(extra.search));
  if (page > 1) parts.push("skip=" + (page - 1) * 50);
  var url = META + "/catalog/" + kind + "/" + listId + (parts.length ? "/" + parts.join("&") : "") + ".json";
  var cached = miru.cacheGet(url);
  var metas = cached ? JSON.parse(cached) : json(url).metas || [];
  if (!cached) miru.cacheSet(url, JSON.stringify(metas));
  return metas;
}

function meta(id) {
  var key = fromId(id);
  var url = META + "/meta/" + key.type + "/" + key.tt + ".json";
  var cached = miru.cacheGet(url);
  if (cached) return JSON.parse(cached);
  var m = json(url).meta;
  if (!m) throw new Error("This title isn't in the catalog.");
  miru.cacheSet(url, JSON.stringify(m));
  return m;
}

// ---- vidly.pro --------------------------------------------------------------------------------

/** base64url to bytes (Rhino has no atob). */
function bytes(text) {
  var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  text = text.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  var out = [], buffer = 0, bits = 0;
  for (var i = 0; i < text.length; i++) {
    var v = abc.indexOf(text.charAt(i));
    if (v < 0) continue;
    buffer = (buffer << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buffer >> bits) & 255); }
  }
  return out;
}

function utf8(b) {
  var s = "", i = 0;
  while (i < b.length) {
    var c = b[i++];
    if (c < 128) s += String.fromCharCode(c);
    else if (c < 224) s += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63));
    else if (c < 240) s += String.fromCharCode(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
    else {
      var cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
      cp -= 0x10000; s += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 1023));
    }
  }
  return s;
}

var imul = Math.imul || function (a, b) {
  var ah = (a >>> 16) & 0xffff, al = a & 0xffff, bh = (b >>> 16) & 0xffff, bl = b & 0xffff;
  return ((al * bl) + (((ah * bl + al * bh) << 16) >>> 0)) | 0;
};

/**
 * vidly's player answers /api/sources with "v1." + base64url(nonce[12] + data). The data is XORed
 * with a small generator seeded from a fixed string and the nonce (its own player code does this).
 */
function decode(payload) {
  if (String(payload).indexOf("v1.") !== 0) throw new Error("Unexpected answer from the player.");
  var all = bytes(String(payload).slice(3));
  var nonce = all.slice(0, 12), data = all.slice(12);
  var key = "vY7#qL2!mZ9@wK4$", seed = [];
  for (var n = 0; n < 4; n++) {
    var h = (0x811c9dc5 ^ (0x9e3779b9 * n)) >>> 0;
    for (var i = 0; i < key.length; i++) h = imul(h ^ key.charCodeAt(i), 0x1000193) >>> 0;
    for (var j = 0; j < nonce.length; j++) h = imul(h ^ nonce[j], 0x1000193) >>> 0;
    seed.push(h);
  }
  var a = seed[0], b = seed[1], c = seed[2], d = seed[3], r = 0;
  for (var t = 0; t < data.length; t++) {
    if ((t & 3) === 0) {
      c >>>= 0; d >>>= 0;
      var e = (a >>>= 0) + (b >>>= 0) | 0;
      a = b ^ b >>> 9; b = c + (c << 3) | 0;
      c = (c = c << 21 | c >>> 11) + (e = e + (d = d + 1 | 0) | 0) | 0;
      r = e >>> 0;
    }
    data[t] ^= r >>> (t & 3) * 8 & 255;
  }
  return JSON.parse(utf8(data));
}

function headers(referer) {
  return { "User-Agent": miru.browserUA, "Referer": referer, "Accept": "*/*" };
}

/** The watch page carries a short-lived token the sources request needs. */
function token(page) {
  var html = miru.get(page, headers(PLAYER + "/"));
  var m = /\\?"token\\?"\s*:\s*\\?"([A-Za-z0-9._-]+)/.exec(html);
  if (!m) throw new Error("The player page changed; the source needs an update.");
  return m[1];
}

function query(params) {
  var out = [];
  for (var k in params) if (params[k] !== null && params[k] !== undefined && params[k] !== "") out.push(k + "=" + miru.encode(String(params[k])));
  return out.join("&");
}

/** English first, then a few common languages; at most one track per language label group. */
function pickSubtitles(list) {
  var order = ["en", "es", "fr", "pt", "de", "it", "id", "ms", "tl", "fil", "ko", "zh", "ja", "ar", "hi", "th", "vi"];
  var seen = {}, out = [];
  (list || []).forEach(function (s) {
    if (!s || !s.url) return;
    var lang = String(s.lang || "").toLowerCase();
    var rank = order.indexOf(lang);
    if (rank < 0) return;
    var group = s.group || s.label || lang;
    seen[group] = (seen[group] || 0) + 1;
    if (seen[group] > (lang === "en" ? 2 : 1)) return;
    out.push({ url: s.url, lang: lang, label: s.label || group, rank: rank });
  });
  out.sort(function (x, y) { return x.rank - y.rank; });
  return out.slice(0, 14).map(function (s, i) { return { url: s.url, lang: s.lang, label: s.label, isDefault: i === 0 && s.lang === "en" }; });
}

// ---- more servers: the embed players streambert lists, where plain requests reach the video ----

/**
 * vidrift (embed.vidrift.net) writes its "BigBang" copy straight into the player page: one HLS
 * playlist with several dubbed audio tracks and subtitles. The page only answers a request that
 * says it is loading a frame, as a browser does for an iframe. Its other servers need a session
 * cookie and are left out.
 */
function vidrift(tmdb, series, se) {
  var page = "https://embed.vidrift.net/embed/" + (series ? "tv/" + tmdb + "/" + se[0] + "/" + se[1] : "movie/" + tmdb);
  var html = miru.get(page, { "User-Agent": miru.browserUA, "Accept": "text/html", "Sec-Fetch-Dest": "iframe", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "cross-site" });
  var meta = objectAfter(html, "embedMeta = ");
  if (!meta || !meta.bigbangUrl) return [];
  var subs = pickSubtitles((meta.bigbangSubtitles || []).map(function (s) {
    var label = String(s.label || s.lang || "").replace(/\s*·.*$/, "");
    return { url: s.url, lang: String(s.lang || "").split("-")[0], label: label, group: label };
  }));
  var out = [{ server: "BigBang · Multi-audio", url: meta.bigbangUrl, isHls: true, headers: headersFor(meta.bigbangUrl), tracks: subs }];
  if (meta.bigbangFallback && meta.bigbangFallback !== meta.bigbangUrl)
    out.push({ server: "BigBang 2 · Multi-audio", url: meta.bigbangFallback, isHls: true, headers: headersFor(meta.bigbangFallback), tracks: subs });
  return out;
}

/** The JSON object that follows [marker] in a page (strings may hold braces). */
function objectAfter(text, marker) {
  var at = text.indexOf(marker);
  if (at < 0) return null;
  var start = text.indexOf("{", at), depth = 0, quoted = false;
  for (var i = start; i >= 0 && i < text.length; i++) {
    var ch = text.charAt(i);
    if (quoted) { if (ch === "\\") i++; else if (ch === '"') quoted = false; continue; }
    if (ch === '"') quoted = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try { return JSON.parse(text.slice(start, i + 1)); } catch (e) { return null; }
    }
  }
  return null;
}

/**
 * Pages packed with Dean Edwards' packer ("eval(function(p,a,c,k,e,d)..."), a public word-table
 * compression that tools such as yt-dlp read back the same way. Returns every unpacked script.
 */
function unpackAll(html) {
  var re = /\}\('((?:[^'\\]|\\[\s\S])*)',\s*(\d+),\s*(\d+),\s*'((?:[^'\\]|\\[\s\S])*)'\.split\('\|'\)/g, m, out = [];
  while ((m = re.exec(html))) {
    var p = m[1], a = parseInt(m[2], 10), c = parseInt(m[3], 10), k = m[4].split("|");
    var word = function (n) { return (n < a ? "" : word(Math.floor(n / a))) + ((n = n % a) > 35 ? String.fromCharCode(n + 29) : n.toString(36)); };
    var dict = {};
    while (c--) dict[word(c)] = k[c] || word(c);
    out.push(p.replace(/\b\w+\b/g, function (w) { return dict.hasOwnProperty(w) ? dict[w] : w; }).replace(/\\'/g, "'"));
  }
  return out;
}

/** The video link inside a packed file-host page: an HLS playlist (dropload, supervideo, uqload) or mixdrop's MP4. */
function packedVideo(html) {
  var scripts = unpackAll(html);
  for (var i = 0; i < scripts.length; i++) {
    var hls = /file\s*:\s*"(https?:\/\/[^"]+\.m3u8[^"]*)"/.exec(scripts[i]);
    if (hls) return { url: hls[1], isHls: true };
    var mp4 = /MDCore\.wurl\s*=\s*"([^"]+)"/.exec(scripts[i]);
    if (mp4) return { url: mp4[1].indexOf("//") === 0 ? "https:" + mp4[1] : mp4[1], isHls: false };
  }
  return null;
}

/** Reads one file-host page and returns a stream, or null. */
function fileHost(embed, referer, label) {
  var html = miru.get(embed, { "User-Agent": miru.browserUA, "Referer": referer });
  var v = packedVideo(html);
  if (!v) return null;
  return { server: label, url: v.url, isHls: v.isHls, headers: headersFor(v.url, origin(embed) + "/"), tracks: [] };
}

var HOST_NAMES = { "dropload.io": "Dropload", "supervideo.tv": "SuperVideo", "mixdrop.ag": "Mixdrop", "uqload": "Uqload" };

/**
 * DeVideoSRC (German dubs, by IMDb id): its page carries a signed token, /api/resolve turns it into
 * file-host players. Dropload, SuperVideo and Mixdrop read plainly; DoodStream shows a Turnstile
 * check and is left out.
 */
function devideosrc(tt, series, se, deadline) {
  if (!/^tt\d+$/.test(tt || "")) return [];
  var base = "https://devideosrc.co";
  var page = base + (series ? "/custom/serial/" + tt + "/" + se[0] + "/" + se[1] : "/custom/movie/" + tt);
  var html = miru.get(page, { "User-Agent": miru.browserUA });
  function attr(name) { var m = new RegExp('data-' + name + '="([^"]*)"').exec(html); return m ? m[1] : null; }
  var tokenValue = attr("resolve-token");
  if (!tokenValue) return [];
  var body = JSON.stringify({ type: attr("type"), id: attr("id"), season: attr("season"), episode: attr("episode"), mode: attr("mode") || "custom", token: tokenValue });
  var answer = JSON.parse(miru.post(base + (attr("resolve-endpoint") || "/api/resolve"), body, { "User-Agent": miru.browserUA, "Referer": page, "Origin": base }));
  var out = [];
  (answer.sources || []).forEach(function (s) {
    var name = HOST_NAMES[s.name];
    if (!name || !s.url || Date.now() > deadline) return;
    try { var st = fileHost(s.url, base + "/", "German · " + name); if (st) out.push(st); } catch (e) { /* next */ }
  });
  return out;
}

/**
 * Frembed (French dubs, by TMDB id): /api/films or /api/series lists file-host players; each entry
 * redirects to the player page. Uqload reads plainly; Voe and Netu hide the link in obfuscated
 * script and DoodStream shows a Turnstile check, so those are left out.
 */
function frembed(tmdb, series, se, deadline) {
  var base = "https://frembed.blog";
  var page = series ? base + "/series?id=" + tmdb + "&sa=" + se[0] + "&epi=" + se[1] : base + "/films?id=" + tmdb;
  var api = series ? base + "/api/series?id=" + tmdb + "&sa=" + se[0] + "&epi=" + se[1] + "&idType=tmdb" : base + "/api/films?id=" + tmdb + "&idType=tmdb";
  var info = JSON.parse(miru.get(api, { "User-Agent": miru.browserUA, "Referer": page, "Accept": "application/json" }));
  var out = [];
  (info.links || []).forEach(function (l) {
    var slug = l && l.host && l.host.slug;
    if (!HOST_NAMES[slug] || !l.url || Date.now() > deadline) return;
    try {
      var embed = miru.finalUrl(base + l.url, { "User-Agent": miru.browserUA, "Referer": page });
      if (embed.indexOf(base) === 0) return;
      var st = fileHost(embed, base + "/", "French · " + HOST_NAMES[slug]);
      if (st) out.push(st);
    } catch (e) { /* next */ }
  });
  return out;
}

var source = {
  /** Rows for the home screen. */
  home: function () {
    function row(title, fn) { try { var items = fn(); return items.length ? { title: title, items: items } : null; } catch (e) { return null; } }
    return [
      row("Popular movies", function () { return list(catalog("movie", "top", {}, 1)); }),
      row("Popular series", function () { return list(catalog("series", "top", {}, 1)); }),
      row("Top rated movies", function () { return list(catalog("movie", "imdbRating", {}, 1)); }),
      row("Action movies", function () { return list(catalog("movie", "top", { genre: "Action" }, 1)); }),
      row("Comedy", function () { return list(catalog("movie", "top", { genre: "Comedy" }, 1)); }),
      row("Crime series", function () { return list(catalog("series", "top", { genre: "Crime" }, 1)); }),
      row("Horror", function () { return list(catalog("movie", "top", { genre: "Horror" }, 1)); })
    ].filter(function (r) { return r; });
  },

  /** filters: { query, page, kind (movie|series, both when empty), genre, order (1 popular, 4 top rated) } */
  browse: function (f) {
    f = f || {};
    var page = f.page || 1;
    var kinds = f.kind ? [f.kind] : ["movie", "series"];
    var listId = f.order === 4 ? "imdbRating" : "top";
    if (f.query) {
      if (page > 1) return { items: [], hasNext: false };
      var found = [];
      kinds.forEach(function (k) { try { found = found.concat(list(catalog(k, "top", { search: f.query }, 1))); } catch (e) {} });
      return { items: found, hasNext: false };
    }
    var items = [];
    var full = false;
    kinds.forEach(function (k) {
      var metas = catalog(k, listId, { genre: f.genre }, page);
      if (metas.length >= 50) full = true;
      items = items.concat(list(metas));
    });
    return { items: items, hasNext: full };
  },

  details: function (id) {
    var m = meta(id);
    var out = media(m);
    out.extra = extraOf(m);
    out.recommendations = { nodes: similar(m, out.id).map(function (x) { return { mediaRecommendation: x }; }) };
    return out;
  },

  search: function (q) {
    return this.browse({ query: q }).items.map(function (x) { return { id: String(x.id), title: x.title.english }; });
  },

  /** Movies are one episode; series run on across seasons (S1 E1 is 1), with titles and pictures. */
  episodes: function (id) {
    var m = meta(id);
    if (m.type !== "series") return [{ id: "movie", number: 1, title: m.name }];
    return episodesOf(m).map(function (v, i) {
      var ep = v.episode || v.number;
      return {
        id: v.season + ":" + ep,
        number: i + 1,
        title: "S" + v.season + " E" + ep + (v.name || v.title ? " · " + (v.name || v.title) : ""),
        thumbnail: v.thumbnail || null
      };
    });
  },

  streams: function (id, ep) {
    var m = meta(id);
    var tmdb = m.moviedb_id || tmdbFromWikidata(m.imdb_id || m.id, m.type === "series");
    if (!tmdb) throw new Error("This title isn't available to stream yet.");
    var series = m.type === "series";
    var se = series ? String(ep.id).split(":") : null;
    var tt = m.imdb_id || (/^tt\d+$/.test(m.id || "") ? m.id : null);
    var page = series ? PLAYER + "/watch/tv/" + tmdb + "/" + se[0] + "/" + se[1] : PLAYER + "/watch/movie/" + tmdb;
    var base = { kind: series ? "tv" : "movie", tmdb: tmdb, s: series ? se[0] : null, e: series ? se[1] : null };
    var started = Date.now();
    var out = [], subs = [], t = null, first = null;
    function more(fn) { try { out = out.concat(fn() || []); } catch (e) { /* that player is down */ } }

    try { t = token(page); } catch (e) { /* vidly is down: the other players can still answer */ }

    if (t) try {
      var sub = JSON.parse(miru.get(PLAYER + "/api/subtitles?" + query({ kind: base.kind, tmdb: tmdb, s: base.s, e: base.e }), headers(page)));
      subs = pickSubtitles(sub.subtitles);
    } catch (e) { /* plays without subtitles */ }

    function ask(provider) {
      var params = { kind: base.kind, provider: provider || "", t: t, tmdb: tmdb, s: base.s, e: base.e };
      return decode(miru.get(PLAYER + "/api/sources?" + query(params), headers(page)));
    }

    function add(answer) {
      (answer.streams || []).forEach(function (s) {
        if (!s || !s.url || s.manualOnly) return;
        out.push({
          server: (s.label || (answer.provider && answer.provider.label) || "Server") + (s.quality ? " " + s.quality : ""),
          url: s.url,
          isHls: s.type === "hls" || /\.m3u8/i.test(s.url),
          headers: headersFor(s.url),
          tracks: subs
        });
      });
    }

    if (t) try { first = ask(""); add(first); } catch (e) { first = null; }
    // vidrift's multi-audio copy: one request, so it comes before vidly's slower servers.
    more(function () { return vidrift(tmdb, series, se); });
    // Every other vidly server too (within ~9 s), so the best copy can go first and a dead one doesn't stop playback.
    var others = first ? (first.servers || []).filter(function (s) { return !first.provider || s.id !== first.provider.id; }) : [];
    for (var i = 0; i < others.length && out.length < 24 && Date.now() - started < 9000; i++) {
      try { add(ask(others[i].id)); } catch (e) { /* next */ }
    }
    // German and French dubs from DeVideoSRC and Frembed, within ~20 s in all.
    more(function () { return devideosrc(tt, series, se, Math.min(Date.now() + 6000, started + 16000)); });
    more(function () { return frembed(tmdb, series, se, Math.min(Date.now() + 6000, started + 20000)); });
    if (!out.length) throw new Error("No server has this one yet.");
    // The best ten, plus up to four dubs so the German and French copies stay reachable.
    var ranked = rank(out);
    var dubbed = /^(german|french) ·/i;
    var best = ranked.filter(function (s) { return !dubbed.test(s.server); }).slice(0, 10);
    return best.concat(ranked.filter(function (s) { return dubbed.test(s.server); }).slice(0, 4));
  }
};
