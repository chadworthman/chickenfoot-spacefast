# Chickenfoot

Chickenfoot or Mexican Train dominoes, with a double-9 set (2–6 players) or double-12 (2–8): on one device against the computer (easy / medium / hard) or pass-and-play, or on everyone's own phone around a table with a 4-letter room code. Join by scanning a chicken-foot QR code on a domino. Table chat, rematch votes, and a marker when someone's phone disconnects.

Play: https://chickenfoot.space.fast/

![Landing page: the title over a live table of computer players](docs/screenshots/landing.jpg)

| Your turn on a phone | Hosting: scan the domino to join | End of a round |
|---|---|---|
| ![Phone game: a tile picked up, glowing spots show where it can go](docs/screenshots/phone-game.jpg) | ![Room lobby with a chicken-foot QR code on a domino](docs/screenshots/phone-lobby.jpg) | ![Round results with leftover tiles and scores](docs/screenshots/phone-scores.jpg) |

![Online game on a desktop with the table chat open](docs/screenshots/online-desktop.jpg)

## Files
- `site/index.html` — the page (canvas table, tiles, rack, cards). No build step.
- `site/lib/engine.js` — the rules, board geometry and computer players. Edit this one.
- `site/engine-server.js` — an exact copy of it for the server. Spacefast hides any file the handler imports, so the page needs its own copy. `node dev.mjs` re-syncs it on every save, and a test fails if they differ.
- `site/handler.js` — online room server (Spacefast Functions + MySQL). The server deals and keeps hands private.
- `site/lib/qr.js` — a dependency-free QR generator; the lobby's chicken-foot QR code on a domino.
- `site/sf.jsonc` — Spacefast config. `site/manifest.webmanifest`, `site/icon.svg`, `site/icons/` and `site/og.jpg` provide the home-screen app and the share preview.
- `dev.mjs` — local dev server: static files + the room server on in-memory SQLite.
- `test/` — `node --test test/`.
- `docs/design.md` — rules and how things work.

## Run locally
```sh
node dev.mjs          # http://localhost:8790 — open two tabs to play online against yourself
```

## Publish
Pushes to `main` on GitHub (`chadworthman/chickenfoot-spacefast`) deploy `site/` automatically. Other branches don't deploy, so use one to try things. To publish from this machine instead:
```sh
sf publish site --space chickenfoot
```
Before pushing, run `node dev.mjs` once (or `cp site/lib/engine.js site/engine-server.js`) so the server's copy of the engine matches. `node --test test/` checks it.
