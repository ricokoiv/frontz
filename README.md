![The name Frontz in white over the dark streets of Tallinn's old town](resources/frontz/meta.jpg)

# Frontz

Frontz is a modified version of OpenFrontIO
(https://github.com/openfrontio/OpenFrontIO), changed since December 2026.
It starts from OpenFrontIO's commit
52759d1a865d47c39d2a80965a5d89aafe2d3c41.
OpenFrontIO's later changes have been reviewed up to its commit
1eb73bf9f9582828b1f293466a63c660fc289860 (1 January 2027); none were needed.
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
  resources/maps/, resources/frontz/ and map-generator/assets/maps/ (maps/ and
  frontz/ under the site's assets/) are made from that data and are available
  under the Open Database License too
  (https://opendatacommons.org/licenses/odbl/1-0/).
- Interface icons: Keyline Icons (https://keylineicons.com), MIT License, © 2026
  Keyline Icons.
- The typeface Mona Sans and the libraries used keep their own licences. The
  site's licences.txt has all of them in full.
- Not included here, and not covered by these licences: the typefaces Clash
  Display and Satoshi, which the page loads from Fontshare
  (https://www.fontshare.com), and the radio stations, which stream from their
  own broadcasters.

The Urlas Room name belongs to Urlas Room and is not covered by these licences.
Leave it out of your own version.

Nothing from OpenFront's proprietary/ folder is used or included. LICENSING.md is
OpenFront's own account of its licences.

## Build it

With Node.js 24:

    npm ci
    npm run dev     # play it on http://localhost:9100
    npm run build   # the site to publish, in dist/
    npm test

The site asks a small Worker how often each player wants a login to the relay
below. Cloudflare Pages needs it to be there before it takes the site:

    npx wrangler deploy -c limit/wrangler.jsonc

Friends whose networks block direct connections need a TURN relay. On Cloudflare
Pages, make a TURN key under Realtime > TURN Server and give the project its two
values, then deploy again. Without them, the game only connects directly.

    npx wrangler pages secret put TURN_KEY_ID
    npx wrangler pages secret put TURN_KEY_API_TOKEN

A new city: add it to scripts/frontz/cities.ts, then `npm run cities -- <key>`
and `npm run gen-maps -- --maps=<id>`.
