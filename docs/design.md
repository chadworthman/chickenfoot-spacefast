# Chickenfoot: design

**Goal:** a good-looking Chickenfoot that friends can play on their own phones at the same table, or solo against the computer. Based on prism's setup: a single page, a tiny room server, and polling.

## Rules (engine.js)
- Double-nine set (55 tiles). Deal per player: 2→20, 3→14, 4→11, 5→9, 6→7 (University Games sheet). Knobs are in `RULES`.
- Round r starts with the double (9−r)-(9−r). Its holder sets it in the middle. If nobody holds it, players draw in turn until it turns up. The next seat leads.
- Six tiles go on the starting double first (three toes each side). After that, any open end can be played. A double is laid crosswise and becomes a chickenfoot: its three toes must be covered before anyone plays elsewhere.
- No play: draw one. If the drawn tile fits, it must be played; otherwise pass. The round is blocked when the boneyard is empty and nobody can play.
- Score = pips left in hand, with the 0-0 counting 50. 1, 5 or 10 rounds. Lowest total wins.
- Board geometry: tiles are 1×2 units. A line carries on straight. If the next tile would overlap something, the line bends by 20°, then steps out a short gap, then bends 40°; sharp turns come last so open ends stay easy to read. Chickenfoot toes splay ±50° from 0.95 units apart. In 200 simulated rounds there were no overlaps; 0.4% of placements turn more than 40°, and 2% leave a gap.
- Tried and dropped: making long lines curl toward the centre to keep the table small. It bent toes backwards and barely shrank the board.

## Computer players
- Easy: random legal move. Medium: dump the biggest tile. Hard: tries each move in about 24 quick simulated finishes of the round (others' hands guessed from the unseen tiles), then keeps the best. It scores 8–40% fewer points than medium, at about 10 ms per move.

## Online (handler.js)
- The server owns the game state in `cf_rooms` (code, JSON, ver, updated). Writes are optimistic (`WHERE ver = ?`, retried).
- Each phone gets `viewOf(G, seat)`: its own hand, tile counts for the others, and every hand once the round ends.
- Computer seats and forced draws and passes are advanced by polls, one step per `STEP_MS` (900 ms).
- Clients send `v=<ver>`, and an unchanged room answers `{same:1}`. Polling runs every 650 ms while others play, 2.5 s on your own turn, and not at all while hidden. Screen wake lock is on during online games.
- Joining is via `/#CODE` or by typing the code. The host adds computers and picks rounds. A guest leaving the lobby frees their seat; leaving mid-game closes the room.
- Presence: every poll is a keep-alive. The server notes each person's last check-in in `cf_seen`, a separate table so check-ins don't bump the room version, writing at most every 3 s. Each poll returns `seen`, the milliseconds since each person last polled. Over 10 s and their chip dims with OFFLINE (also shown in the lobby), and others get "X lost connection" / "X is back". A phone whose own polls fail three times shows "Reconnecting…". A locked phone or a backgrounded tab stops polling, so it reads as offline too.
- Rematch: a vote; the new game deals once every person agrees (computer players don't vote).
- Chat: `say` keeps the last 40 lines. It shows as a collapsible side panel on wide screens with a fine pointer.

## Page
- Canvas 2D. Tile sprites (white, colored drilled pips, brass pin) are rendered once at 168×336 with mipmaps. A shadow and an edge sliver are drawn per tile with light from the top left, so the lighting stays fixed as tiles rotate.
- The camera fits the whole board and glides slowly toward the fit. When that would make tiles too small to read, your turn frames just the ends you can play on, or where the picked-up tile can go. Pinch or double-tap to zoom, drag to pan, and double-tap again to see everything. Frames render only while something moves.
- Landing page: the title over a live table where four hens play slowly. Shared `#CODE` links and games in progress skip it. The menu has a link back to it.
- Tap a tile, then a glowing spot (it plays automatically when there's only one spot), or drag it there. Double-tap a tile to play it at the legal spot nearest the centre. Each other player's newest tile has a halo in their color. Chickenfoot and spinner doubles get an amber ring.
- Themes: felt, blue, wine, oak, slate (`t`). Sound is synthesised (`m`).

## Hosting
- https://chickenfoot.space.fast/ is connected to the public GitHub repo `chadworthman/chickenfoot-spacefast`. Pushes to `main` build and go live; previews are off. The root directory is `site/`, set with `sf git update --space chickenfoot --root-directory site`. As with prism, connecting from the dashboard had left it at the repo root.
- Gotchas: in a functions Space, top-level `.js` files and anything the handler imports are kept server-only, and symlinks aren't published. That's why the page loads `lib/engine.js` and the server imports its exact copy, `engine-server.js`.
- Manual publish: `sf publish site --space chickenfoot`. Roll back: `sf promote <version> --space chickenfoot`.
