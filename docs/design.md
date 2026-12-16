# Chickenfoot: design

**Goal:** a good-looking Chickenfoot that friends can play on their own phones at the same table, or solo against the computer. Based on prism's setup: a single page, a tiny room server, and polling.

## Rules (engine.js)
- Double-nine set (55 tiles; see below for double-12). Deal per player: 2→20, 3→14, 4→11, 5→9, 6→7 (University Games sheet). Knobs are in `RULES`.
- Round r starts with the double (set−r)-(set−r). Its holder sets it in the middle. If nobody holds it, players draw in turn until it turns up. The next seat leads.
- Six tiles go on the starting double first (three toes each side). After that, any open end can be played. A double is laid crosswise and becomes a chickenfoot: its three toes must be covered before anyone plays elsewhere.
- No play: draw one. If the drawn tile fits, it must be played; otherwise pass. The round is blocked when the boneyard is empty and nobody can play.
- Score = pips left in hand, with the 0-0 counting 50. 1, 5 or 10 rounds. Lowest total wins.
- Board geometry: tiles are 1×2 units. Each placed tile and open end records `from`, the tile it hangs off. Placement tries every bend in 10° steps with the tile joined to its end. It scores each spot that doesn't overlap: carrying on straight is cheapest, sharp turns cost more, coming within 0.14 of a line it isn't joined to costs a lot, and so does leaving an open end (three for a chickenfoot) with less than 4 tiles of clear room ahead. A gap is only used when no joined spot fits, because a floating tile is harder to read than a tight one. The steps go out to 8 units rather than overlap. Chickenfoot toes splay ±50° from 0.95 units apart. Over 264 simulated rounds (all modes, 2-8 players): overlaps 6 → 0; tiles left with a gap 5.0% → 4.5% of line tiles. Tried and dropped: a stronger push away from other lines cut near-touching tiles by 75% but raised gaps to 6.8%.
- Tried and dropped: making long lines curl toward the centre to keep the table small. It bent toes backwards and barely shrank the board.
- Elastic lines (`lib/elastic.js`, page only; menu "Lines: elastic / fixed", key `b`, elastic by default). The engine still picks which end a tile joins; the page lays each line out as a chain of hinged joints. Joints prefer straight and stay near where they were. When a line crowds another, or an open end has little room ahead (including two ends heading at each other), joints up the chain bend a little each, so the whole leg swings away in a curve. Tiles glide to their new spots. The layout depends only on the order tiles were played, so a phone that reloads replays it exactly (tested). Fallbacks for a tile stuck in a pocket: retry from its next-best bends, then a small gap (1 tile in 2,257). Over 40 simulated rounds: near-touching lines 19 → 1, overlaps 0, about 3 ms per play (worst about 0.5 s, when a retry runs).

## Sets and Mexican Train
- `TILES` holds the double-12 set (91 tiles). Ids 0–54 are the double-9 set in its original order, so older saved games and rooms still decode; `tilesFor(set)` picks a game's tiles. `G.set` (9 or 12) and `G.rules` ('cf' or 'mt') default to 9 / Chickenfoot when missing.
- Double-12 deals 15 (2–4 players), 12 (5–6) or 10 (7–8), and allows up to 8 seats. Rounds: 1 / half / full = 1/5/10 or 1/7/13, counting down from the top double.
- Mexican Train: the starting double is a hub with n+1 trains around it (seat 0's at the top, the Mexican train last). Ends carry `owner` (a seat, or -1 for the Mexican train), and `G.open[s]` marks open trains. A player may use their own train, the Mexican train and open trains. Passing opens your train; playing on it closes it. A double leaves one `dbl` end that must be covered before anything else, and the same player goes again. A round is blocked only when no tile fits any end, whoever owns it, because passing opens trains.
- The table draws a dot in the owner's colour just past each train's end, a bigger ringed disc for an open train, and a gold star for the Mexican train. With 7–8 players, chips get compact on phones.

## Computer players
- Easy: random legal move. Medium: dump the biggest tile. Hard: tries each move in about 24 quick simulated finishes of the round (others' hands guessed from the unseen tiles), then keeps the best. It scores 8–40% fewer points than medium, at about 10 ms per move.

## Online (handler.js)
- The server owns the game state in `cf_rooms` (code, JSON, ver, updated). Writes are optimistic (`WHERE ver = ?`, retried).
- Each phone gets `viewOf(G, seat)`: its own hand, tile counts for the others, and every hand once the round ends.
- Computer seats and forced draws and passes are advanced by polls, one step per `STEP_MS` (900 ms).
- Clients send `v=<ver>`, and an unchanged room answers `{same:1}`. Polling runs every 650 ms while others play, 2.5 s on your own turn, and not at all while hidden. Screen wake lock is on during online games.
- Joining: the lobby shows a domino with a QR code on the top half and the room code on the bottom. Scanning it opens `/#CODE`. A phone that knows the player's name joins straight away; otherwise a join card asks only for a name. People can also type the code or use Share link. A room link opened in a tab already on the site follows the new code (`hashchange`).
- QR (`lib/qr.js`): no dependencies; byte mode, versions 1–6, error-correction level M or H. The lobby uses level H, which survives about 30% damage. That leaves room for the chicken foot in the middle (about 7% of the area), with pip-style round dots and rounded corner markers. Dots under 0.48 of a module stopped jsQR decoding them, so 0.48 is the default.
- Lobby: the host adds computers and picks rounds. Anyone can rename themselves (saved on Enter or tapping away, through `join` with their token). The lobby doesn't redraw while someone is typing their name. A guest leaving the lobby frees their seat; leaving mid-game closes the room.
- Presence: every poll is a keep-alive. The server notes each person's last check-in in `cf_seen`, a separate table so check-ins don't bump the room version, writing at most every 3 s. Each poll returns `seen`, the milliseconds since each person last polled. Over 10 s and their chip dims with OFFLINE (also shown in the lobby), and others get "X lost connection" / "X is back". A phone whose own polls fail three times shows "Reconnecting…". A locked phone or a backgrounded tab stops polling, so it reads as offline too.
- Stand-ins: the host sees "Sam is offline · Let the computer play" for anyone offline mid-game. `takeover` (host only, refused with `still_here` if they've checked in within 10 s) makes that seat a medium computer, and its chip reads COMPUTER. The player's next poll hands the seat back ("Welcome back"). Stand-ins don't vote on rematches, and a stand-in still in place for a rematch carries over as a computer.
- Rematch: a vote; the new game deals once every person agrees (computer players don't vote).
- Chat: `say` keeps the last 40 lines. On wide screens with a mouse it's a collapsible side panel. On phones it's a 💬 button that opens a bottom sheet, and new messages pop up over the table for 6 s while chat is closed. Unread messages put a dot on the button.

## Page
- Canvas 2D. Tile sprites (white, colored drilled pips, brass pin) are rendered once at 168×336 with mipmaps. A shadow and an edge sliver are drawn per tile with light from the top left, so the lighting stays fixed as tiles rotate.
- The camera fits the whole board and glides slowly toward the fit. When the fit would make tiles narrower than 30 px, your turn frames just the ends you can play on, or where the picked-up tile can go. Pinch or double-tap to zoom, drag to pan, and double-tap again to see everything. Frames render only while something moves.
- Landing page: the title over a live table where four hens play slowly, with three equal buttons: Host a game, Join a game, Play here. On phones Host goes full width. Shared `#CODE` links and games in progress skip it. The menu has a link back to it. The credit reads "by chadworthman.com · github" (also at the bottom of How to play), and the page metadata names the author.
- Text inputs are at least 16 px so iPhones don't zoom in on focus; the name box is 19 px and 52 px tall.
- Tap a tile, then a glowing spot (it plays automatically when there's only one spot), or drag it there. Double-tap a tile to play it at the legal spot nearest the centre. Each other player's newest tile has a halo in their color. Chickenfoot and spinner doubles get an amber ring.
- Themes: felt, blue, wine, oak, slate (`t`). Sound is synthesised (`m`).

## Hosting
- https://chickenfoot.space.fast/ is connected to the public GitHub repo `chadworthman/chickenfoot-spacefast`. Pushes to `main` build and go live; previews are off. The root directory is `site/`, set with `sf git update --space chickenfoot --root-directory site`. As with prism, connecting from the dashboard had left it at the repo root.
- Gotchas: in a functions Space, top-level `.js` files and anything the handler imports are kept server-only, and symlinks aren't published. That's why the page loads `lib/engine.js` and the server imports its exact copy, `engine-server.js`.
- If a push hasn't gone live within a couple of minutes, Spacefast may have missed GitHub's notification (this happened once). Fix: `sf git sync --space chickenfoot`, then `sf git build --space chickenfoot`.
- Spacefast adds a `twitter:title` tag and its SDK script to the served `index.html`, so the live file won't match the repo byte for byte.
- Manual publish: `sf publish site --space chickenfoot`. Roll back: `sf promote <version> --space chickenfoot`.
