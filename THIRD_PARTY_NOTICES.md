# Artwork and dependency licenses

## Original artwork

All bundled office/character PNGs, the atlas, and the icon are original artwork
created programmatically for Elevator Robot LLC by `scripts/art.py`. They are
covered by this repository's MIT license, including commercial use and modification.
There are no purchased, scraped, noncommercial, or remotely loaded assets.
No external editor, generative-image service, or font file is required.

Kenney Tiny Town was evaluated on 2026-12-03:
<https://kenney.nl/assets/tiny-town>, CC0
<https://creativecommons.org/publicdomain/zero/1.0/>.
Its outdoor tile vocabulary does not supply the required office furniture and
customizable seated characters; none of its assets are redistributed. The
complete office set was therefore drawn in a single original palette instead
of mixing unrelated packs.

## Runtime libraries

- Phaser 3, Richard Davey / Photon Storm Ltd: MIT.
  <https://github.com/phaserjs/phaser/blob/v3.90.0/license.txt>
- Mattermost public plugin SDK: Apache-2.0; transitive notices are included in
  `dist/GO-LICENSES.txt` by the release validation process.
- React is supplied by Mattermost (MIT); development copies are not bundled.
- EventEmitter3 (included by Phaser): MIT.

JavaScript distribution retains esbuild's linked legal-comment files. Full npm
and Go dependency inventories/versions can be reproduced from package-lock.json,
go.mod, and go.sum. Development tools are not installed on the Mattermost server.
