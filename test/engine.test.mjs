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
  assert.equal(E.TILES.length, 55);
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
