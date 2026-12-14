# Double-12 set and Mexican Train rules

**Why:** bigger groups need more tiles (double-12 lets up to 8 play), and Mexican Train is the other domino game people at the table know.

## Goals
- Two new choices before a game: **Set** (double-9 / double-12) and **Rules** (Chickenfoot / Mexican Train). Any set works with any rules. Solo setup and online lobby (host picks).
- Up to 6 players with double-9, 8 with double-12.
- Rounds: 1 / half / full. Full is set+1 rounds (10 for double-9, 13 for double-12), starting doubles counting down to 0-0. Half is 5 / 7.
- Mexican Train plays fully, with computer players at all three levels.

## Non-goals
- No house-rule toggles (first-turn multi-play, scoring variants). 0-0 still scores 50.
- No change to Chickenfoot rules beyond the bigger set.

## Anti-goals
- Breaking games in progress: saved local games and live rooms must keep working (old state has no `set`/`rules`; default 9 / Chickenfoot).
- Cluttering setup: two small segmented controls, same style as Rounds.

## Approaches
1. **One engine, rules flag on the game state** (picked): `G.set`, `G.rules`, and `legalMoves`/`play`/`pass` branch on `G.rules`. The page, server, computer players and hard-level search all go through the same functions, so most code carries over.
2. Separate Mexican Train engine module: cleaner split, but duplicates round flow, scoring, AI and geometry, and the page/server would need to pick an engine everywhere.
3. Rules as a plugin object: overkill for two rule sets.

## Design
**Tiles.** `TILES` grows to 91. Ids 0–54 stay exactly the current double-9 order; tiles with a 10–12 are appended after, so old saved state still decodes. A game uses the tiles whose higher value ≤ `G.set`.

**Deal.** Double-9: current table (both rules). Double-12: 2–4 → 15, 5–6 → 12, 7–8 → 10.

**Mexican Train state.**
- The starting double lies in the middle (the hub). Trains radiate from it: one per player plus the Mexican train, spread evenly around a circle wide enough to fit them.
- Each end has `owner` (seat, or -1 for the Mexican train). `G.open[s]` marks a train open to everyone.
- Legal ends for seat s: an uncovered double if there is one (forced); otherwise s's own train, the Mexican train, and any open train.
- Playing a double: laid crosswise, one end continues straight out from it, and the same player plays again. While it's uncovered only it can be played. If they can't cover it: draw; still can't → pass.
- Passing (no play after drawing, or empty boneyard) opens your train. Playing on your own train closes it.
- Round end, blocked rounds and scoring are unchanged.

**Computer players.** Easy and medium work as-is through `legalMoves`. Hard's simulations copy `rules`, `set` and `open` into the sim state. The medium/hard heuristic's per-value counts size to the set.

**Page.**
- Setup gets Set and Rules segments. The player picker goes to 8 with double-12; switching to double-9 trims back to 6. Rounds labels follow the set.
- The table draws a small marker in the owner's colour at the end of each open train, plus a distinct marker on the Mexican train.
- The status line covers Mexican Train ("Cover the 7-7", "Your train is open").
- How to play gains a short Mexican Train section.

**Server.** `setup` accepts `set` and `rules`. The room cap is 6 or 8 by set. Dropping to double-9 trims extra computer seats (and refuses if 7+ people have joined). More computer names for up to 7 computer seats.

**Tests.** 91 tiles with ids 0–54 unchanged. Double-12 deals and its 12-12 start. Mexican Train legality (own / Mexican / open only), pass opens a train, own play closes it, double forces a cover and grants another turn. Full games terminate for both rules × both sets × all player counts with tiles conserved. Hard beats easy in Mexican Train.

## Left to the builder
Exact hub radius and marker artwork, 8-seat colours, and wording of status lines and How to play.
