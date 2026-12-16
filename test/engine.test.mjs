import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../site/lib/engine.js';

function seeded(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const seats = (n, lv) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, kind: 'cpu', level: Array.isArray(lv) ? lv[i] : lv }));
function playOut(G, rng) {
  let steps = 0;
  while (G.phase !== 'over') {
    if (G.phase === 'roundOver') { E.nextRound(G, rng); continue; }
    assert.ok(E.autoStep(G, rng), 'cpu always acts');
    if (++steps > 20000) throw new Error('stuck');
  }
}

test('55 tiles, deal sizes, spinner', () => {
  assert.equal(E.tilesFor(9).length, 55);
  for (const n of [2, 3, 4, 5, 6]) {
    const G = E.newGame(seats(n, 1), 1, seeded(n));
    const inHands = G.hands.flat().length, all = new Set([...G.hands.flat(), ...G.bone, G.placed[0].t]);
    assert.equal(all.size, 55);
    assert.equal(inHands + G.bone.length + 1, 55);
    assert.equal(E.name(G.placed[0].t), '9-9');
    assert.equal(G.ends.length, 6);
  }
});

test('spinner toes then chickenfoot toes are forced', () => {
  const G = E.newGame(seats(4, 1), 1, seeded(7));
  while (E.spokes(G)) { for (const m of E.legalMoves(G, G.turn)) assert.equal(G.ends[m.e].kind, 'spoke'); E.autoStep(G, seeded(1)); }
  assert.equal(G.placed.length, 7);
});

test('full games terminate for every player count and level; tiles conserved; no overlaps', () => {
  let overlaps = 0, placedTotal = 0;
  for (let i = 0; i < 100; i++) {
    const n = 2 + (i % 5), rng = seeded(i + 1);
    const G = E.newGame(seats(n, i < 10 ? [0, 1, 2, 1, 2, 0].slice(0, n) : [0, 1, 0, 1, 0, 1].slice(0, n)), 10, rng);
    playOut(G, rng);
    assert.equal(G.scores[0].length, 10);
    const all = new Set([...G.hands.flat(), ...G.bone, ...G.placed.map(p => p.t)]);
    assert.equal(all.size, 55);
    placedTotal += G.placed.length;
  }
  assert.ok(placedTotal > 0);
});

test('hard beats easy on average', () => {
  const tot = [0, 0];
  for (let i = 0; i < 60; i++) {
    const rng = seeded(1000 + i), G = E.newGame(seats(2, i % 2 ? [0, 2] : [2, 0]), 1, rng);
    playOut(G, rng);
    const t = E.totals(G);
    tot[0] += i % 2 ? t[1] : t[0]; tot[1] += i % 2 ? t[0] : t[1];
  }
  console.log('hard total', tot[0], 'easy total', tot[1]);
  assert.ok(tot[0] < tot[1]);
});

test('91 tiles; ids 0-54 are the original double-9 order', () => {
  assert.equal(E.TILES.length, 91);
  const old = []; for (let a = 0; a <= 9; a++) for (let b = a; b <= 9; b++) old.push([a, b]);
  assert.deepEqual(E.TILES.slice(0, 55), old);
  assert.equal(new Set(E.TILES.map(t => t.join())).size, 91);
  assert.equal(E.tilesFor(9).length, 55); assert.equal(E.tilesFor(12).length, 91);
});

test('double-12 deals and starts with 12-12', () => {
  const sizes = { 2: 15, 3: 15, 4: 15, 5: 12, 6: 12, 7: 10, 8: 10 };
  for (const rules of ['cf', 'mt']) for (let n = 2; n <= 8; n++) {
    const G = E.newGame(seats(n, 1), 13, seeded(n), { set: 12, rules });
    assert.equal(G.rounds, 13);
    assert.equal(new Set([...G.hands.flat(), ...G.bone, G.placed[0].t]).size, 91);
    assert.equal(G.hands.flat().length + G.bone.length + 1, 91);
    if (G.found == null) G.hands.forEach((h, s) => assert.equal(h.length, sizes[n] - (s === G.starter ? 1 : 0)));
    assert.equal(E.name(G.placed[0].t), '12-12');
  }
  assert.equal(E.maxPlayers(9), 6); assert.equal(E.maxPlayers(12), 8);
  assert.equal(E.newGame(seats(2, 1), 99, seeded(1)).rounds, 10);
});

test('old saved state without set/rules still plays out', () => {
  const rng = seeded(42), G = E.newGame(seats(3, 1), 2, rng);
  delete G.set; delete G.rules;
  playOut(G, rng);
  assert.equal(G.scores[0].length, 2);
});

test('both sets and both rules: full games terminate, tiles conserved', () => {
  for (let i = 0; i < 40; i++) { // a hard player in the first 8 games; the rest are quicker easy/medium tables
    const set = i % 2 ? 12 : 9, rules = i % 4 < 2 ? 'cf' : 'mt', n = 2 + (i % (E.maxPlayers(set) - 1)), rounds = i < 8 ? 2 : set + 1;
    const lv = i < 8 ? [2, 1, 0, 1, 0, 1, 0, 1] : [0, 1, 0, 1, 0, 1, 0, 1];
    const rng = seeded(500 + i), G = E.newGame(seats(n, lv.slice(0, n)), rounds, rng, { set, rules });
    playOut(G, rng);
    assert.equal(G.scores[0].length, rounds);
    const all = new Set([...G.hands.flat(), ...G.bone, ...G.placed.map(p => p.t)]);
    assert.equal(all.size, set === 12 ? 91 : 55);
  }
});

// Mexican Train
const mtGame = (n, seed = 3) => E.newGame(seats(n, 1), 1, seeded(seed), { rules: 'mt' });
test('mt start: a train per seat plus the Mexican train', () => {
  const G = mtGame(4);
  assert.equal(G.ends.length, 5);
  assert.deepEqual(G.ends.map(e => e.owner).sort(), [-1, 0, 1, 2, 3]);
  assert.ok(G.ends.every(e => e.kind === 'train' && e.v === 9));
  assert.deepEqual(G.open, [false, false, false, false]);
});

test('mt legal ends: own train, Mexican train and open trains only', () => {
  const G = mtGame(4), s = G.turn;
  const owners = () => E.activeEnds(G, s).map(i => G.ends[i].owner).sort();
  assert.deepEqual(owners(), [-1, s].sort());
  const o = (s + 1) % 4; G.open[o] = true;
  assert.deepEqual(owners(), [-1, s, o].sort());
});

test('mt pass opens your train; playing on it closes it', () => {
  const G = mtGame(3), s = G.turn;
  G.bone = []; G.hands[s] = [E.idOf(0, 1)]; // nothing fits a 9
  G.hands.forEach((h, i) => { if (i !== s) G.hands[i] = [E.idOf(9, 3)]; });
  assert.equal(E.needs(G), 'pass');
  E.pass(G, s);
  assert.equal(G.open[s], true);
  G.turn = s; G.hands[s] = [E.idOf(9, 5), E.idOf(1, 2)];
  const own = G.ends.findIndex(e => e.owner === s);
  E.play(G, s, E.idOf(9, 5), own);
  assert.equal(G.open[s], false);
});

test('mt double: same player goes again and it must be covered first', () => {
  const G = mtGame(3), s = G.turn;
  G.hands[s] = [E.idOf(9, 4), E.idOf(4, 4), E.idOf(4, 2), E.idOf(9, 1)];
  E.play(G, s, E.idOf(9, 4), G.ends.findIndex(e => e.owner === s));
  assert.notEqual(G.turn, s);
  G.turn = s;
  const own = G.ends.findIndex(e => e.owner === s);
  E.play(G, s, E.idOf(4, 4), own);
  assert.equal(G.turn, s, 'double earns another go');
  const moves = E.legalMoves(G, s);
  assert.ok(moves.length && moves.every(m => G.ends[m.e].kind === 'dbl'));
  assert.deepEqual(moves.map(m => m.t), [E.idOf(4, 2)]);
  E.play(G, s, E.idOf(4, 2), moves[0].e);
  assert.ok(!G.ends.some(e => e.kind === 'dbl'));
  assert.notEqual(G.turn, s);
});

test('mt double as the last tile ends the round', () => {
  const G = mtGame(2), s = G.turn;
  G.hands[s] = [E.idOf(9, 3), E.idOf(3, 3)];
  E.play(G, s, E.idOf(9, 3), G.ends.findIndex(e => e.owner === s));
  G.turn = s;
  E.play(G, s, E.idOf(3, 3), G.ends.findIndex(e => e.owner === s));
  assert.notEqual(G.phase, 'play');
  assert.equal(G.out, s);
});

test('mt uncovered double, empty boneyard: player passes, train opens, next player must cover', () => {
  const G = mtGame(3), s = G.turn, nx = (s + 1) % 3;
  G.bone = [];
  G.hands[s] = [E.idOf(9, 6), E.idOf(6, 6), E.idOf(0, 0)];
  E.play(G, s, E.idOf(9, 6), G.ends.findIndex(e => e.owner === s));
  G.turn = s;
  E.play(G, s, E.idOf(6, 6), G.ends.findIndex(e => e.owner === s));
  G.hands[nx] = [E.idOf(6, 2), E.idOf(9, 8)];
  assert.equal(E.needs(G), 'pass');
  E.pass(G, s);
  assert.equal(G.open[s], true);
  assert.equal(G.turn, nx);
  assert.deepEqual(E.legalMoves(G, nx).map(m => m.t), [E.idOf(6, 2)]);
});

test('mt hard beats easy on average', () => {
  const tot = [0, 0];
  for (let i = 0; i < 40; i++) {
    const rng = seeded(2000 + i), G = E.newGame(seats(2, i % 2 ? [0, 2] : [2, 0]), 1, rng, { rules: 'mt' });
    playOut(G, rng);
    const t = E.totals(G);
    tot[0] += i % 2 ? t[1] : t[0]; tot[1] += i % 2 ? t[0] : t[1];
  }
  console.log('mt hard total', tot[0], 'easy total', tot[1]);
  assert.ok(tot[0] < tot[1]);
});

test('viewOf hides other hands during play', () => {
  const G = E.newGame(seats(3, 1), 1, seeded(3));
  const v = E.viewOf(G, 1);
  assert.equal(v.hands, null);
  assert.deepEqual(v.hand, G.hands[1]);
  assert.ok(!JSON.stringify(v).includes('"bone":['));
});

test('server copy of the engine matches lib/engine.js (run node dev.mjs to sync)', async () => {
  const { readFileSync } = await import('node:fs');
  assert.equal(readFileSync(new URL('../site/engine-server.js', import.meta.url), 'utf8'), readFileSync(new URL('../site/lib/engine.js', import.meta.url), 'utf8'));
});

test('board layout: no overlapping tiles in full games, double-9 and double-12', () => {
  const d = t => [Math.cos(t), Math.sin(t)];
  const overlap = (a, b) => { // separating-axis test on 2x1 tiles, with a hair of tolerance for tiles that touch
    const ua = d(a.ang), ub = d(b.ang), dx = b.cx - a.cx, dy = b.cy - a.cy;
    const r = (u, lx, ly) => 0.97 * Math.abs(u[0] * lx + u[1] * ly) + 0.47 * Math.abs(-u[1] * lx + u[0] * ly);
    return [ua, [-ua[1], ua[0]], ub, [-ub[1], ub[0]]].every(([lx, ly]) => Math.abs(dx * lx + dy * ly) <= r(ua, lx, ly) + r(ub, lx, ly));
  };
  let bad = 0, boards = 0;
  for (const [set, n] of [[9, 2], [9, 4], [9, 6], [12, 2], [12, 4], [12, 6], [12, 8]]) for (let i = 0; i < 6; i++) {
    const rng = seeded(500 + i * 31 + n), G = E.newGame(seats(n, 1), 3, rng, { set, rules: 'cf' });
    const check = () => { const P = G.placed; boards++; for (let a = 0; a < P.length; a++) for (let b = 0; b < a; b++) if (overlap(P[a], P[b])) bad++; };
    for (let s = 0; G.phase !== 'over' && s < 20000; s++) {
      if (G.phase === 'roundOver') { check(); E.nextRound(G, rng); continue; }
      E.autoStep(G, rng);
    }
    check();
  }
  assert.ok(boards >= 100);
  assert.equal(bad, 0);
});
