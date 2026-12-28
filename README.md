# Frontz

Frontz is a modified version of OpenFrontIO
(https://github.com/openfrontio/OpenFrontIO), changed since December 2026.
It starts from OpenFrontIO's commit
52759d1a865d47c39d2a80965a5d89aafe2d3c41.
Only the parts of OpenFrontIO that Frontz uses are here: its engine (packages/),
a few client files (src/client) and its map generator (scripts/gen-maps).
It is not affiliated with or endorsed by OpenFront.

What changed: a new client with its own look (src/frontz), maps of real cities
(scripts/frontz), new moves in the engine, and matches between friends whose
browsers connect directly.

© OpenFront and Contributors, and the makers of Frontz.

## Licences

- Code: GNU Affero General Public License, version 3, with OpenFront's
  additional terms at its end. You may use, change and share it under those
  terms. The source of the version you are playing is at
  https://github.com/ricokoiv/frontz.
- Texts and other files under resources/ that come from OpenFront: Creative
  Commons BY-SA 4.0, © OpenFront (https://creativecommons.org/licenses/by-sa/4.0/).
  Some texts were changed or added for Frontz, under the same licence.
- City maps: contain data © OpenStreetMap contributors, available under the Open
  Database License (https://www.openstreetmap.org/copyright). The files under
  maps/ and frontz/ are made from that data and are available under the Open
  Database License too (https://opendatacommons.org/licenses/odbl/1-0/).
- Interface icons: Keyline Icons (https://keylineicons.com), MIT License, © 2026
  Keyline Icons.
- The typeface Mona Sans and the libraries used keep their own licences. The
  site's licences.txt has all of them in full.

The Urlas Room name and logo (src/frontz/urlas-room.svg) belong to Urlas Room and
are not covered by these licences. Leave them out of your own version.

Nothing from OpenFront's proprietary/ folder is used or included. LICENSING.md is
OpenFront's own account of its licences.

## Build it

With Node.js 24:

    npm ci
    npm run dev     # play it on http://localhost:9100
    npm run build   # the site to publish, in dist/
    npm test

A new city: add it to scripts/frontz/cities.ts, then `npm run cities -- <key>`
and `npm run gen-maps -- --maps=<id>`.
