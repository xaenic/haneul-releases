# Haneul releases

Public downloads for the Haneul Android app: K-dramas, C-dramas, Thai, Japanese and Asian movies.

- **App**: get the latest APK from [Releases](https://github.com/xaenic/haneul-releases/releases).
  Installed copies update themselves: Haneul checks `app/latest.json` and offers the update.
- **Sources**: `sources/` holds the JavaScript source Haneul uses for its catalog and episodes.
  The app downloads new and fixed sources from `sources/index.json` without an app update.

Each source runs in a sandbox inside the app: plain JavaScript plus a small `miru` object
(HTTP requests, HTML parsing, a cache). No file or Java access.

## Disclaimer

Haneul does not host, upload, store or own any of the videos, images or other media it shows.
All content is found on and streamed from third-party websites that are not affiliated with
this project, and no media files are kept in this repository or on any server of ours.
All titles, artwork, logos and trademarks belong to their respective owners. Metadata comes
from public services (such as AniList, Cinemeta and Wikidata).

Haneul is a free, non-commercial project for personal and educational use. Please support the
official releases and streaming services where you can. If you are a rights holder and want
something removed, contact the website that hosts it; this project has no control over
third-party content.
