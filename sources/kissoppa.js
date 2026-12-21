// KissOppa (kisskh.org): Asian dramas with public, inline episode playlists.
var SITE = "https://kisskh.org";

function showPath(url) {
  var path = String(url || "");
  if (path.indexOf(SITE + "/") === 0) path = path.slice(SITE.length);
  return /^\/tvshows\/(?:[\w-]|%[0-9a-f]{2})+\/$/i.test(path) ? path : null;
}

function playlist(id) {
  var path = showPath(id);
  if (!path) return [];
  var page = miru.get(SITE + path);
  var scripts = miru.select(page, "#info .wp-content script");
  for (var i = 0; i < scripts.length; i++) {
    var list = /\b(?:var|let|const)\s+playlists\s*=\s*\[([\s\S]*?)\]\s*;/.exec(scripts[i].html);
    if (!list) continue;
    // Preserve the site's playlist positions when individual files are unavailable.
    return (list[1].match(/\{[^{}]*\}/g) || []).map(function (entry) {
      var file = /\bfile\s*:\s*(["'])(https:\/\/[^\s"'<>]+?\.(?:mp4|m3u8)(?:\?[^\s"'<>]*)?)\1/i.exec(entry);
      return file ? file[2] : null;
    });
  }
  return [];
}

var source = {
  search: function (q) {
    var page = miru.get(SITE + "/?s=" + miru.encode(q));
    var posters = {};
    miru.select(page, ".search-page .result-item .thumbnail a[href]").forEach(function (item) {
      var id = showPath(item.attrs.href);
      if (!id) return;
      var image = miru.select(item.html, "img[src]")[0];
      if (image) posters[id] = image.attrs.src;
    });
    return miru.select(page, ".search-page .result-item .title a[href]").map(function (item) {
      var id = showPath(item.attrs.href);
      var title = item.text.replace(/^\[\d+(?:\s+[^\]]+)?\]\s*[-–]?\s*/, "")
        .replace(/\s+English Subtitle Full Movie Free Watch And Download Eng Sub$/i, "").trim();
      if (!id || !title) return null;
      var count = /^\[(\d+)\s+END\]/i.exec(item.text);
      return { id: id, title: title, image: posters[id] || null, count: count ? Number(count[1]) : null };
    }).filter(function (item) { return item; });
  },

  episodes: function (id) {
    return playlist(id).map(function (url, i) {
      return url ? { id: String(i + 1), number: i + 1 } : null;
    }).filter(function (item) { return item; });
  },

  streams: function (id, ep) {
    var number = String(ep.id);
    if (!/^[1-9]\d*$/.test(number)) return [];
    var url = playlist(id)[Number(number) - 1];
    return url ? [{
      server: "KissOppa",
      url: url,
      isHls: /\.m3u8(?:\?|$)/i.test(url),
      headers: { "Referer": SITE + showPath(id) }
    }] : [];
  }
};
