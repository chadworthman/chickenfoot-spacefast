// Elastic board: a display-only layout. The engine decides which end each tile joins; here every line is a chain
// of hinged joints. Each joint prefers to stay straight, but when a line (or the room ahead of an open end) runs
// into another line, the joints up the chain bend a little each, so the whole leg swings away in a smooth curve.
// Deterministic: the layout depends only on the order tiles were played, so every phone sees the same board.
import * as E from './engine.js';

const dir = th => [Math.cos(th), Math.sin(th)];
export const EL = {
  straight: 6,     // cost per rad² of bend at a joint
  still: 2,        // cost per rad² of moving a joint from where it was (keeps the board calm between turns)
  clear: 0.3,      // wanted gap between lines that aren't joined
  crowd: 40,       // cost per unit² short of that gap
  hit: 60,         // extra cost per unit of overlap
  look: 4,         // tiles of room wanted ahead of each open end
  room: 14,        // weight of the room ahead (nearer probes count more)
  maxBend: 1.05,   // ±60°
  passes: 40,
  budget: 1200,    // most layouts tried per tile played (keeps a play under ~40 ms on a full double-12 board)
};

// Where a tile's children can join, in its own frame (x along its long axis th): [along, across, turn].
function localSlots(G, i, t) {
  const p = G.placed[i], dbl = E.isDouble(p.t);
  if (i === 0) {
    if (G.rules === 'mt') { const k = G.n + 1, r = Math.max(1.35, k * 1.15 / (2 * Math.PI)); return Array.from({ length: k }, (_, j) => { const th = -Math.PI / 2 + 2 * Math.PI * j / k; return [Math.cos(th) * r, Math.sin(th) * r, th]; }); }
    return [0, Math.PI].flatMap(th => [-1, 0, 1].map(k => toeLocal(th, k)));
  }
  if (dbl) return G.rules === 'mt' ? [toeLocal(0, 0)] : [-1, 0, 1].map(k => toeLocal(0, k));
  return [[1.04, 0, 0]];
}
function toeLocal(th, k) {
  const [dx, dy] = dir(th), px = -dy, py = dx, tk = th + k * E.RULES.toeAngle, [kx, ky] = dir(tk);
  return [dx * 0.5 + px * k * E.TOE.spread + kx * E.TOE.gap, dy * 0.5 + py * k * E.TOE.spread + ky * E.TOE.gap, tk];
}
const toLocal = (q, x, y) => { const c = Math.cos(q.th), s = Math.sin(q.th), dx = x - q.cx, dy = y - q.cy; return [dx * c + dy * s, -dx * s + dy * c]; };
const toWorld = (q, a, l) => { const c = Math.cos(q.th), s = Math.sin(q.th); return [q.cx + a * c - l * s, q.cy + a * s + l * c]; };

// Match each child tile and open end of a parent to one of its slots, nearest first (from the engine's own geometry).
function assignSlots(G, slotOf, endSlot) {
  const byParent = new Map();
  const add = (par, item) => { if (!byParent.has(par)) byParent.set(par, []); byParent.get(par).push(item); };
  G.placed.forEach((p, i) => { if (i > 0 && slotOf[i] == null) { const [dx, dy] = dir(p.th), back = E.isDouble(p.t) ? 0.5 : 1; add(p.from, { tile: i, x: p.cx - dx * back, y: p.cy - dy * back, th: p.th }); } });
  G.ends.forEach((e, j) => add(e.from, { end: j, x: e.x, y: e.y }));
  for (const [par, items] of byParent) {
    const q = G.placed[par], slots = localSlots(G, par), used = new Set();
    G.placed.forEach((p, i) => { if (i > 0 && p.from === par && slotOf[i] != null) used.add(slotOf[i]); });
    const pairs = [];
    // A tile may have been pushed out along its own direction (a gap), so it matches the slot whose ray it sits on.
    items.forEach((it, a) => {
      const [lx, ly] = toLocal(q, it.x, it.y);
      slots.forEach((s, b) => {
        let ex = lx - s[0], ey = ly - s[1];
        if (it.tile != null) { const [ux, uy] = dir(it.th - q.th), along = ex * ux + ey * uy; if (along > 0) { ex -= ux * along; ey -= uy * along; } }
        pairs.push([Math.hypot(ex, ey), a, b]);
      });
    });
    pairs.sort((u, v) => u[0] - v[0]);
    const done = new Set();
    for (const [, a, b] of pairs) {
      if (done.has(a) || used.has(b)) continue;
      done.add(a); used.add(b);
      const it = items[a]; if (it.tile != null) slotOf[it.tile] = b; else endSlot[it.end] = b;
    }
  }
}

// Lay every tile out from its parent's slot and its own bend. A bent tile is nudged out so its inner corner
// meets the parent's face rather than digging into it.
function build(G, S, bends) {
  const out = [{ ...G.placed[0] }];
  for (let i = 1; i < G.placed.length; i++) {
    const p = G.placed[i], q = out[p.from], [a, l, dth] = S.slots[p.from][S.slotOf[i]], [sx, sy] = toWorld(q, a, l);
    const b = bends[i], sth = q.th + dth, th = sth + b, dbl = E.isDouble(p.t), h = (dbl ? 1 : 0.5) * Math.abs(Math.sin(b));
    const [ux, uy] = dir(sth), [dx, dy] = dir(th), f = dbl ? 0.5 : 1, gap = S.push[i] || 0;
    out.push({ ...p, cx: sx + ux * (h + gap) + dx * f, cy: sy + uy * (h + gap) + dy * f, th, ang: dbl ? th + Math.PI / 2 : th });
  }
  return out;
}
// Open ends (each knows its tile and slot) as laid out on tiles.
function endsOf(G, S, tiles) {
  return G.ends.map(e => { const q = tiles[e.from], [a, l, dth] = S.slots[e.from][e.slot], [x, y] = toWorld(q, a, l); return { ...e, x, y, th: q.th + dth }; });
}

// Gap between two tiles (negative when they overlap). half: half-lengths, so siblings can compare only their outer halves.
function sep(a, b, ha = 1, hb = 1) {
  const dx = b.cx - a.cx, dy = b.cy - a.cy;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) return 3;
  const ua = dir(a.ang), ub = dir(b.ang);
  let best = -Infinity;
  for (const [lx, ly] of [ua, [-ua[1], ua[0]], ub, [-ub[1], ub[0]]]) {
    const ra = ha * Math.abs(ua[0] * lx + ua[1] * ly) + 0.5 * Math.abs(-ua[1] * lx + ua[0] * ly);
    const rb = hb * Math.abs(ub[0] * lx + ub[1] * ly) + 0.5 * Math.abs(-ub[1] * lx + ub[0] * ly);
    best = Math.max(best, Math.abs(dx * lx + dy * ly) - ra - rb);
  }
  return best;
}
// The outer half of a tile: for comparing siblings, which touch near their shared joint by design.
const outer = t => { const [dx, dy] = dir(t.th), o = t.t != null && E.isDouble(t.t) ? 0 : 0.5; return { cx: t.cx + dx * o, cy: t.cy + dy * o, ang: t.ang, th: t.th }; };
const press = s => (s < EL.clear ? EL.crowd * (EL.clear - s) ** 2 : 0) + (s < 0 ? EL.hit * Math.min(1, -s) : 0);

// Cost of a layout: bends, movement, crowding between lines, and too little room ahead of open ends.
// hot (optional Set) collects the tiles caught up in any crowding, so only joints upstream of trouble get moved.
// mv (optional flags) limits it to the terms that touch moved tiles: comparing two layouts that differ only there.
const far = (a, b) => { const dx = b.cx - a.cx, dy = b.cy - a.cy; return dx * dx + dy * dy > 7.3; };
function cost(G, S, bends, tiles, ends, hot, mv) {
  let c = 0;
  for (let i = 1; i < bends.length; i++) c += EL.straight * bends[i] ** 2 + EL.still * (bends[i] - (S.prev[i] ?? bends[i])) ** 2;
  const P = G.placed, n = tiles.length, all = [...tiles.keys()], moved = mv ? all.filter(i => mv[i]) : all;
  const add = (v, a, b) => { if (v) { c += v; if (hot) hot.add(a).add(b); } };
  for (const i of moved) for (let j = 0; j < n; j++) {
    if (i === j || (mv ? mv[j] && j > i : j > i)) continue;   // each pair once
    if (P[i].from === j || P[j].from === i || far(tiles[i], tiles[j])) continue; // joined, or far apart
    const sib = P[i].from === P[j].from && i > 0 && j > 0;
    add(press(sib ? sep(outer(tiles[i]), outer(tiles[j]), 0.5, 0.5) : sep(tiles[i], tiles[j])), i, j);
  }
  // Room ahead of each open end: imagined tiles laid straight on; nearer ones matter more.
  const probes = [];
  ends.forEach(e => {
    const [dx, dy] = dir(e.th);
    for (let k = 0; k < EL.look; k++) probes.push({ e, k, cx: e.x + dx * (1 + 2 * k), cy: e.y + dy * (1 + 2 * k), ang: e.th, th: e.th });
  });
  const probe = (pr, j) => {
    if ((pr.k === 0 && j === pr.e.from) || far(pr, tiles[j])) return;
    const sib = pr.k === 0 && P[j].from === pr.e.from && j > 0;
    add(EL.room / (1 + pr.k) / EL.crowd * press(sib ? sep(outer(pr), outer(tiles[j]), 0.5, 0.5) : sep(pr, tiles[j])), pr.e.from, j);
  };
  for (const pr of probes) for (const j of mv && !mv[pr.e.from] ? moved : all) probe(pr, j);
  for (let a = 0; a < probes.length; a++) for (let b = 0; b < a; b++) {
    const p = probes[a], q = probes[b];
    if (p.e === q.e || p.k + q.k > 2 || (mv && !mv[p.e.from] && !mv[q.e.from]) || far(p, q)) continue; // two legs about to grow into each other
    if (p.k === 0 && q.k === 0 && p.e.from === q.e.from) continue;
    add(EL.room / (2 + p.k + q.k) / EL.crowd * press(sep(p, q)), p.e.from, q.e.from);
  }
  return c;
}

const anc = (P, i) => { const r = []; for (let k = i; k > 0; k = P[k].from) r.push(k); return r; };

// Nudge joints one at a time, coarse to fine, keeping any nudge that lowers the cost. Only joints up the chain
// from tiles in trouble (the legs that can swing clear) and joints already bent (so they can ease back) move.
function relax(G, S, bends) {
  const P = G.placed, hot = new Set();
  let tries = 0, tiles = build(G, S, bends), ends = endsOf(G, S, tiles);
  cost(G, S, bends, tiles, ends, hot);
  const mvOf = j => { const m = new Uint8Array(P.length); m[j] = 1; for (let i = j + 1; i < P.length; i++) m[i] = m[P[i].from]; return m; }; // j and everything hanging off it
  for (const step of [0.24, 0.12, 0.06, 0.03]) {
    const joints = new Set();
    for (const i of hot) for (const k of anc(P, i).slice(0, 10)) joints.add(k);
    bends.forEach((b, i) => { if (b) joints.add(i); });
    const J = [...joints].sort((a, b) => a - b);
    for (let pass = 0; pass < EL.passes; pass++) {
      let moved = false;
      for (const j of J) {
        const mv = mvOf(j), was = cost(G, S, bends, tiles, ends, null, mv);
        for (const d of [step, -step]) {
          const nb = bends[j] + d;
          if (Math.abs(nb) > EL.maxBend || ++tries > EL.budget) continue;
          const old = bends[j]; bends[j] = nb;
          const t2 = build(G, S, bends), e2 = endsOf(G, S, t2);
          if (cost(G, S, bends, t2, e2, null, mv) < was - 0.002) { tiles = t2; ends = e2; moved = true; break; }
          bends[j] = old;
        }
      }
      if (!moved) break;
    }
    hot.clear(); cost(G, S, bends, tiles, ends, hot);
  }
  return { tiles, ends };
}

// Lay out G's board elastically. prev: the state returned last time for this round (or null).
// Returns { placed, ends, state }: copies of G.placed / G.ends with elastic positions.
export function elastic(G, prev) {
  const P = G.placed;
  if (!P.length || P.slice(1).some(p => p.from == null)) return { placed: P, ends: G.ends, state: null };
  const key = `${G.rules}:${G.n}:${P[0].t}`;
  let S = prev && prev.key === key && prev.n <= P.length && prev.tiles.every((t, i) => P[i] && P[i].t === t) ? prev : null;
  if (!S) S = { key, n: 1, tiles: [P[0].t], bends: [0], slotOf: [null], slots: [localSlots(G, 0)], push: [0] };
  S.slotOf = S.slotOf.slice(0, S.n);
  const endSlot = [];
  assignSlots(G, S.slotOf, endSlot);
  // Replay any new tiles one at a time, as if we'd watched them land.
  for (let m = S.n; m < P.length; m++) {
    const sub = { ...G, placed: P.slice(0, m + 1), ends: openAt(G, S, endSlot, m + 1) };
    S.slots[m] = localSlots(G, m);
    // Start the new tile at its straightest clear bend and let the board relax. If it's still stuck in a pocket,
    // try its next-best bends, then (last resort, as in the classic layout) a small gap.
    const starts = firstBends(sub, S, m);
    let bends = null;
    tries: for (const gap of [0, 0.4, 0.8, 1.5, 2.5]) for (const b of gap ? starts.slice(0, 3) : starts.slice(0, 4)) {
      S.prev = S.bends.concat([b]); S.push[m] = gap; bends = S.prev.slice();
      relax(sub, S, bends);
      if (!clashes(sub, S, bends)) break tries;
    }
    S.bends = bends; S.n = m + 1; S.tiles = P.slice(0, m + 1).map(p => p.t);
  }
  S.prev = S.bends;
  const tiles = build(G, S, S.bends);
  return { placed: tiles, ends: endsOf({ ends: G.ends.map((e, j) => ({ ...e, slot: endSlot[j] })) }, S, tiles), state: S };
}

// The open ends when the board had m tiles, in a fixed order (so a phone that replays a whole board lays it out
// exactly like one that watched it): ends still open now, plus those that later tiles covered.
function openAt(G, S, endSlot, m) {
  const out = [];
  G.ends.forEach((e, j) => { if (e.from < m) out.push({ from: e.from, slot: endSlot[j] }); });
  for (let i = m; i < G.placed.length; i++) if (G.placed[i].from < m) out.push({ from: G.placed[i].from, slot: S.slotOf[i] });
  return out.sort((a, b) => a.from - b.from || a.slot - b.slot);
}

// Crowding between a new tile hanging off `from` and tile j (its parent doesn't count; siblings compare outer halves).
const near1 = (p, q, from, qFrom, j) => j === from || far(p, q) ? 0 : press(qFrom === from && j > 0 ? sep(outer(p), outer(q), 0.5, 0.5) : sep(p, q));

// Where a newly played tile could start, best first: straight and clear beats bent, bent beats crowded.
function firstBends(G, S, m) {
  const out = [];
  for (let k = 0; k <= 12; k++) for (const s of k ? [1, -1] : [1]) {
    const b = s * k * 0.087, bends = S.bends.concat([b]), tiles = build(G, S, bends);
    let c = EL.straight * b * b;
    for (let j = 0; j < m; j++) c += near1(tiles[m], tiles[j], G.placed[m].from, G.placed[j].from, j);
    out.push([c, b]);
  }
  return out.sort((x, y) => x[0] - y[0]).map(x => x[1]);
}
// Do any two tiles that aren't joined overlap?
function clashes(G, S, bends) {
  const T = build(G, S, bends), P = G.placed;
  for (let i = 1; i < T.length; i++) for (let j = 0; j < i; j++) {
    if (P[i].from === j || far(T[i], T[j])) continue;
    const sib = P[i].from === P[j].from && j > 0;
    if ((sib ? sep(outer(T[i]), outer(T[j]), 0.5, 0.5) : sep(T[i], T[j])) < -0.02) return true;
  }
  return false;
}

// Where tile t would land on end e of an elastic layout, for the glowing spots: same rule as firstBend.
export function ghost(lay, e, t) {
  const end = lay.ends[e], dbl = E.isDouble(t);
  let best = null, bestC = Infinity;
  for (let k = 0; k <= 12; k++) for (const s of k ? [1, -1] : [1]) {
    const b = s * k * 0.087, th = end.th + b, [ux, uy] = dir(end.th), [dx, dy] = dir(th), h = (dbl ? 1 : 0.5) * Math.abs(Math.sin(b)), f = dbl ? 0.5 : 1;
    const p = { t, cx: end.x + ux * h + dx * f, cy: end.y + uy * h + dy * f, th, ang: dbl ? th + Math.PI / 2 : th, top: end.v };
    let c = EL.straight * b * b;
    lay.placed.forEach((q, j) => { c += near1(p, q, end.from, q.from, j); });
    if (c < bestC) { bestC = c; best = p; }
  }
  return best;
}
