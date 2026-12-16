import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../site/lib/engine.js';
import { elastic, ghost } from '../site/lib/elastic.js';

function seeded(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const seats = n => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, kind: 'cpu', level: 1 }));
const dir = th => [Math.cos(th), Math.sin(th)];
function sep(a, b) {
  const dx = b.cx - a.cx, dy = b.cy - a.cy, ua = dir(a.ang), ub = dir(b.ang); let best = -1e9;
  for (const [lx, ly] of [ua, [-ua[1], ua[0]], ub, [-ub[1], ub[0]]]) {
    const r = u => Math.abs(u[0] * lx + u[1] * ly) + .5 * Math.abs(-u[1] * lx + u[0] * ly);
    best = Math.max(best, Math.abs(dx * lx + dy * ly) - r(ua) - r(ub));
  }
  return best;
}

test('elastic boards: no overlaps; watching tile by tile matches replaying from scratch', () => {
  for (let g = 0; g < 6; g++) {
    const rules = g % 2 ? 'mt' : 'cf', set = g < 3 ? 9 : 12, rng = seeded(g + 3);
    const G = E.newGame(seats(3 + g % 3), 1, rng, { set, rules });
    let st = null, live = null;
    while (G.phase === 'play') if (E.autoStep(G, rng) === 'play') { live = elastic(G, st); st = live.state; }
    const P = live.placed;
    for (let i = 1; i < P.length; i++) for (let j = 0; j < i; j++) {
      if (P[i].from === j || (P[i].from === P[j].from && j > 0)) continue;
      assert.ok(sep(P[i], P[j]) > -0.02, `game ${g}: tiles ${i} and ${j} overlap`);
    }
    const fresh = elastic(G, null);
    fresh.placed.forEach((p, i) => assert.ok(Math.hypot(p.cx - P[i].cx, p.cy - P[i].cy) < 1e-9, `game ${g}: tile ${i} differs on replay`));
  }
});

test('the glowing spot is where the tile lands', () => {
  const rng = seeded(42), G = E.newGame(seats(4), 1, rng);
  let st = null;
  for (let k = 0; k < 40 && G.phase === 'play'; k++) {
    const lay = elastic(G, st); st = lay.state;
    const m = E.needs(G) === 'play' && E.cpuMove(G, G.turn, 1, rng);
    if (!m) { E.autoStep(G, rng); continue; }
    const spot = ghost(lay, m.e, m.t);
    E.play(G, G.turn, m.t, m.e);
    const st2 = structuredClone(st), after = elastic(G, st2), n = G.placed.length - 1;
    // Before the board relaxes, the new tile starts exactly on its spot; relaxing then moves it only a little.
    assert.ok(Math.hypot(after.placed[n].cx - spot.cx, after.placed[n].cy - spot.cy) < 1.5, `tile ${n} lands near its spot`);
    st = after.state;
  }
});
