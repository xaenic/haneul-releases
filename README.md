# Haneul releases

Public downloads for the Haneul Android app: K-dramas, C-dramas, Thai, Japanese and Asian movies.

- **App**: get the latest APK from [Releases](https://github.com/xaenic/haneul-releases/releases).
  Installed copies update themselves: Haneul checks `app/latest.json` and offers the update.
- **Sources**: `sources/` holds the JavaScript source Haneul uses for its catalog and episodes.
  The app downloads new and fixed sources from `sources/index.json` without an app update.

Each source runs in a sandbox inside the app: plain JavaScript plus a small `miru` object
(HTTP requests, HTML parsing, a cache). No file or Java access.
