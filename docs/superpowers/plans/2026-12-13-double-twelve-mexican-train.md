# Double-12 and Mexican Train Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a Set choice (double-9 / double-12) and a Rules choice (Chickenfoot / Mexican Train) for local and online games.

**Architecture:** one engine (`site/lib/engine.js`) with `G.set` and `G.rules` on the game state. `legalMoves`, `play`, `pass`, `startRound` and the computer players branch on them. The page and the server pass the options through and render or validate them.

**Tech Stack:** plain JS ES modules, Canvas 2D, Node built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-13-double-twelve-mexican-train-design.md`

## Global Constraints
- Tile ids 0–54 stay exactly the current double-9 order. Ids 55–90 add the tiles with a 10, 11 or 12.
- Old state without `set`/`rules`/`open` behaves as `set: 9`, `rules: 'cf'`.
- Double-12 deal: 2–4 players → 15, 5–6 → 12, 7–8 → 10. Double-9 keeps `{2:20,3:14,4:11,5:9,6:7}` for both rules.
- Max players: 6 (double-9), 8 (double-12). Rounds: 1 / half / full = 1 / 5 / 10 (double-9) and 1 / 7 / 13 (double-12).
- `site/engine-server.js` must be a byte copy of `site/lib/engine.js` (`cp` after each engine change).
- No new dependencies. Run `node --test test/` to check.

## Review Focus
- Saved local game from before this change (no `set`/`rules`) resumes. Test: `newGame` state with those fields deleted still plays out.
- Mexican Train double played as the final tile in hand: the round ends rather than granting another turn. Test in Task 2.
- Mexican Train double played, player can't cover it and the boneyard is empty: they pass, their train opens, and the next player must cover it. Test in Task 2.
- Online host switches double-12 → double-9 with 7+ seats: computer seats are trimmed to fit, or refused with `too_many_players` if people alone exceed 6. Test in Task 3.
- 8 players on a phone: the chips wrap without sideways scrolling, and seat colours stay distinct. Manual check in Task 4.

---

### Task 1: Engine — set size (double-12)

**Files:** Modify `site/lib/engine.js`, `test/engine.test.mjs`; copy to `site/engine-server.js`.

**Interfaces — Produces:**
- `TILES` has 91 entries. `tilesFor(set) -> number[]` gives the ids with max ≤ set.
- `newGame(seats, rounds, rng, opts = {set: 9, rules: 'cf'})` stores `G.set` and `G.rules`. Rounds are clamped to 1..set+1.
- `RULES.deal` becomes `{9: {...}, 12: {2:15,3:15,4:15,5:12,6:12,7:10,8:10}}`. `dealFor(set, n)`.
- `maxPlayers(set) -> 6 | 8`.
- Round r starts with double `(G.set ?? 9) - r`.
- The `unseen` per-value counts in `cpuMove` are sized `(G.set ?? 9) + 1`. `searchMove` builds the unseen pool from `tilesFor(set)` and copies `set`, `rules` and `open` into the sim state.
- `viewOf` adds `set`, `rules` and `open`.

- [ ] Tests: `91 tiles, first 55 unchanged` (ids 0–54 equal a regenerated double-9 list); `double-12 deals and starts with 12-12` for n=2..8 (tiles conserved = 91, hand sizes per table, `name(placed[0].t) === '12-12'`); `old state without set/rules plays out`; extend the full-game test to `set: 12` with 13 rounds for n up to 8.
- [ ] Run and confirm the new tests fail; implement; run `node --test test/` and confirm all pass; `cp` the engine to `site/engine-server.js`; commit.

### Task 2: Engine — Mexican Train rules

**Files:** Modify `site/lib/engine.js`, `test/engine.test.mjs`; copy to `site/engine-server.js`.

**Interfaces — Produces:**
- MT ends: `{x, y, th, v, kind: 'train' | 'dbl', owner}`, where owner is a seat or -1 for the Mexican train. `G.open: boolean[]`.
- `startRound` for MT: the hub is the starting double at the origin. There are n+1 trains with angles `2πk/(n+1)` starting at radius `max(1.35, (n+1)*1.15/(2π))`. Owners are 0..n-1, then -1. All `kind: 'train'`, and `G.open` is all false.
- `activeEnds(G, s)` takes the seat. CF ignores `s`. MT: the `dbl` ends if any exist; otherwise ends with owner === s, owner === -1, or `G.open[owner]`.
- `play` in MT: the new end keeps `owner`. A double makes a single straight continuation end of `kind: 'dbl'`, and the turn stays with s (`G.drew = false`) unless the hand is empty. Covering a `dbl` gives `kind: 'train'`. Playing on your own train sets `G.open[s] = false`.
- `pass` in MT sets `G.open[s] = true`.
- `cpuMove` level ≥ 2 heuristic: skip the CF toe-forecast branch when `rules === 'mt'` (search covers hard).
- Page `myMoves` switches to `E.activeEnds(V, V.me)`.

- [ ] Tests: `mt start has n+1 trains`; `mt legal ends: own, mexican, open only`; `mt pass opens train, own play closes it`; `mt double forces a cover and grants another turn`; `mt double as last tile ends round`; `mt uncovered double with empty boneyard passes to next player who must cover`; `mt full games terminate both sets, tiles conserved`; `mt hard beats easy`.
- [ ] Run and confirm they fail; implement; run all tests; `cp`; commit.

### Task 3: Server — set and rules in the lobby

**Files:** Modify `site/handler.js`, `test/handler.test.mjs`.

**Interfaces — Consumes:** `E.maxPlayers(set)`, `newGame(..., {set, rules})`. **Produces:** `setup {set?, rules?}`. `room.set` (default 9) and `room.rules` (default 'cf') are in `view()`. `CPU_NAMES` gets 7 names: `Henny, Clucky, Nugget, Pecky, Drumstick, Wishbone, Feathers`.

- [ ] Tests: setup to 12/mt, start, `room.v.rules === 'mt'`, `set === 12`; 8 seats allowed with set 12, a 7th join refused at set 9; switching to 9 trims computers; `too_many_players` when people > 6; rounds clamp to set+1.
- [ ] Implement; run tests; commit.

### Task 4: Page — setup, drawing, status, help

**Files:** Modify `site/index.html`, `README.md`, `docs/design.md`.

- Pips for 10–12: a 3×4 grid (10 = 12 minus the two middle-column inner rows, 11 = 12 minus one middle). Colours: 10 `#0f9e96`, 11 `#5a6b7d`, 12 `#d9661c`.
- `SEATC` gets 2 more colours (`#3fd6e0` cyan, `#c9773a` copper), and `seatColor` wraps at 8. `CPU_NAMES` matches the server.
- Setup: Set and Rules segments; players 2..maxPlayers(set); `S.kinds` length 8; round labels per set; `newGame(..., {set: S.set, rules: S.rules})`.
- Lobby: Set and Rules segments for the host (read-only text for guests); the `n/6` cap follows the set.
- MT drawing: a seat-coloured marker at each open train's end, and a neutral star marker on the Mexican-train end. An amber ring goes on the uncovered double (`kind: 'dbl'`) rather than the CF chickenfoot/spinner logic.
- MT status: `Cover the 7-7` while a dbl end exists; `Your train is open` when `open[me]`.
- The next-round label uses `(set - 1 - round)`. How to play gets a Mexican Train list when `rules === 'mt'`, or a short section after the Chickenfoot list.
- [ ] Manual check: `node dev.mjs`. A local MT game with 8 computers on double-12 plays to the end (fast). An online room in two tabs. Phone width 390 px: no sideways scroll.
- [ ] Update the docs; commit.
