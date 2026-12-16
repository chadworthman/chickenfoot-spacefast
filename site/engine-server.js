// Chickenfoot rules engine: pure functions over a plain JSON game state.
// Shared by the page now and the room server later (the server will deal and hide hands).
//
// Board geometry is in tile units: a tile is 1 wide and 2 long. Each placed tile stores its centre,
// the angle of its long axis, and which value sits at the "top" (the -axis end).

// Ids 0-54 are the double-9 set in its original order (old saved games still decode); 55-90 add the tiles with a 10-12.
export const TILES = [];
for (let a = 0; a <= 9; a++) for (let b = a; b <= 9; b++) TILES.push([a, b]);
for (let b = 10; b <= 12; b++) for (let a = 0; a <= b; a++) TILES.push([a, b]);
export const SETS = [9, 12];
export const tilesFor = set => TILES.map((_, i) => i).filter(i => TILES[i][1] <= set && TILES[i][0] <= set);
export const maxPlayers = set => (set === 12 ? 8 : 6);
const setOf = G => G.set || 9;

export const RULES = {
  deal: { 9: { 2: 20, 3: 14, 4: 11, 5: 9, 6: 7 },               // tiles per player (University Games double-9 sheet)
          12: { 2: 15, 3: 15, 4: 15, 5: 12, 6: 12, 7: 10, 8: 10 } }, // the usual double-12 table
  doubleBlank: 50,                             // 0-0 left in hand scores 50
  toeAngle: 50 * Math.PI / 180,                // how far the outer toes of a chickenfoot splay
};

export const isDouble = t => TILES[t][0] === TILES[t][1];
export const has = (t, v) => TILES[t][0] === v || TILES[t][1] === v;
export const other = (t, v) => (TILES[t][0] === v ? TILES[t][1] : TILES[t][0]);
export const points = t => TILES[t][0] + TILES[t][1] || RULES.doubleBlank;
export const idOf = (a, b) => TILES.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
export const name = t => TILES[t][0] + '-' + TILES[t][1];
export const handPoints = h => h.reduce((s, t) => s + points(t), 0);
export const dealFor = (set, n) => RULES.deal[set === 12 ? 12 : 9][n];
export const totals = G => G.scores.map(r => r.reduce((a, b) => a + b, 0));

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// seats: [{name, kind:'human'|'cpu', level:0|1|2}], rounds: 1..set+1 (starting doubles set-set downwards)
// opts: {set: 9|12, rules: 'cf' (Chickenfoot) | 'mt' (Mexican Train)}
export function newGame(seats, rounds = 10, rng = Math.random, opts = {}) {
  const set = opts.set === 12 ? 12 : 9, rules = opts.rules === 'mt' ? 'mt' : 'cf';
  const G = { v: 1, n: seats.length, seats, set, rules, rounds: Math.max(1, Math.min(set + 1, rounds)), round: 0, scores: seats.map(() => []), phase: 'play' };
  startRound(G, rng);
  return G;
}

// ---- Geometry ----
const dir = th => [Math.cos(th), Math.sin(th)];
// The three toe slots off one side of a crosswise double centred at (cx,cy), facing angle th.
export const TOE = { spread: 0.95, gap: 0.06 };
function toeEnd(cx, cy, th, k, v, kind) {
  const [dx, dy] = dir(th), px = -dy, py = dx, tk = th + k * RULES.toeAngle, [kx, ky] = dir(tk);
  return { x: cx + dx * 0.5 + px * k * TOE.spread + kx * TOE.gap, y: cy + dy * 0.5 + py * k * TOE.spread + ky * TOE.gap, th: tk, v, kind };
}
const HL = 0.985, HW = 0.485; // half extents with a hair of tolerance so touching tiles don't count
function overlap(a, b) {
  const ua = dir(a.ang), ub = dir(b.ang), axes = [ua, [-ua[1], ua[0]], ub, [-ub[1], ub[0]]];
  const dx = b.cx - a.cx, dy = b.cy - a.cy;
  for (const [lx, ly] of axes) {
    const ra = HL * Math.abs(ua[0] * lx + ua[1] * ly) + HW * Math.abs(-ua[1] * lx + ua[0] * ly);
    const rb = HL * Math.abs(ub[0] * lx + ub[1] * ly) + HW * Math.abs(-ub[1] * lx + ub[0] * ly);
    if (Math.abs(dx * lx + dy * ly) > ra + rb) return false;
  }
  return true;
}
// Candidate bends (10° steps), grouped by how far the tile steps out from the end. A tile joined to its end
// always beats one with a gap (a floating tile is harder to read than a tight one), so gaps are tried only when
// nothing joined fits; the last steps go well out rather than lay a tile on top of another.
const BENDS = [];
for (let k = -16; k <= 16; k++) { const a = Math.abs(k) / 2; BENDS.push({ off: k * 10 * Math.PI / 180, cost: a + Math.max(0, a - 2) * 2.5 + (k < 0 ? 0.01 : 0) }); }
BENDS.sort((a, b) => a.cost - b.cost);
const PUSHES = [0, 0.15, 0.4, 0.8, 1.5, 2.5, 4, 6, 8];
const hits = (p, tiles, skip) => tiles.some((q, i) => i !== skip && Math.abs(q.cx - p.cx) < 2.1 && Math.abs(q.cy - p.cy) < 2.1 && overlap(p, q));
// Rectangles grown by m on every side: used to keep a clear gap between lines that aren't joined.
function near(a, b, m) {
  if (Math.abs(b.cx - a.cx) > 2.2 + 2 * m || Math.abs(b.cy - a.cy) > 2.2 + 2 * m) return false;
  const ua = dir(a.ang), ub = dir(b.ang), axes = [ua, [-ua[1], ua[0]], ub, [-ub[1], ub[0]]], L = 1 + m, Wd = 0.5 + m;
  const dx = b.cx - a.cx, dy = b.cy - a.cy, r = (u, lx, ly) => L * Math.abs(u[0] * lx + u[1] * ly) + Wd * Math.abs(-u[1] * lx + u[0] * ly);
  for (const [lx, ly] of axes) if (Math.abs(dx * lx + dy * ly) > r(ua, lx, ly) + r(ub, lx, ly)) return false;
  return true;
}
// How many tiles could follow straight on (or with a slight bend) from an open end before running into something.
const LOOK = 4;
function room(tiles, x, y, th) {
  let best = 0;
  for (const off of [0, -0.35, 0.35]) {
    const [dx, dy] = dir(th + off); let n = 0;
    while (n < LOOK && !tiles.some(q => near({ cx: x + dx * (2 * n + 1), cy: y + dy * (2 * n + 1), ang: th + off }, q, 0.12))) n++;
    best = Math.max(best, n - (off ? 0.4 : 0));
    if (best >= LOOK) break;
  }
  return best;
}
// The tile an end hangs off (stored on newer ends; older saved games fall back to the nearest tile).
function parentOf(G, end) {
  if (end.from != null) return end.from;
  let b = 0, bd = Infinity;
  G.placed.forEach((q, i) => { const d = Math.hypot(q.cx - end.x, q.cy - end.y); if (d < bd) { bd = d; b = i; } });
  return b;
}
// Where tile t would sit if played on end e. Every candidate bend/gap that doesn't overlap is scored: its own
// cost, a penalty for crowding a line it isn't joined to, and a penalty for leaving its open end(s) with no room
// ahead. So lines keep a clear gap from each other and steer into open table instead of tangling.
export function placement(G, e, t) {
  const end = G.ends[e], dbl = isDouble(t), par = parentOf(G, end), P = G.placed;
  const kin = new Set([par]); P.forEach((q, i) => { if (q.from === par) kin.add(i); }); // the tile it joins, and its siblings
  const others = P.filter((_, i) => !kin.has(i));
  let first = null;
  for (const push of PUSHES) {
    let best = null, bestCost = Infinity;
    for (const { off, cost } of BENDS) {
      if (cost >= bestCost) break; // BENDS is sorted, so nothing later can win
      const th = end.th + off, [dx, dy] = dir(th), sx = end.x + dx * push, sy = end.y + dy * push;
      const p = dbl
        ? { cx: sx + dx * 0.5, cy: sy + dy * 0.5, ang: th + Math.PI / 2, th, top: end.v }
        : { cx: sx + dx, cy: sy + dy, ang: th, th, top: end.v };
      first = first || p;
      if (hits(p, P)) continue;
      let c = cost;
      if (others.some(q => near(p, q, 0.14))) c += 30;
      if (c >= bestCost) continue;
      const all = P.concat([p]);
      // Open ends this tile would leave: one off the far end, or a chickenfoot's three toes off a double.
      const outs = dbl && G.rules !== 'mt' ? [-1, 0, 1].map(k => toeEnd(p.cx, p.cy, th, k, 0)) : [dbl ? toeEnd(p.cx, p.cy, th, 0, 0) : { x: p.cx + dx * 1.04, y: p.cy + dy * 1.04, th }];
      for (const o of outs) c += (LOOK - room(all, o.x, o.y, o.th)) * 1.6;
      if (c < bestCost) { bestCost = c; best = p; }
    }
    if (best) return best;
  }
  return first;
}

// ---- Round flow ----
export function startRound(G, rng = Math.random) {
  const n = G.n, d = setOf(G) - G.round, sp = idOf(d, d);
  const bone = shuffle(tilesFor(setOf(G)), rng);
  G.hands = Array.from({ length: n }, () => bone.splice(0, dealFor(setOf(G), n)));
  Object.assign(G, { bone, placed: [], ends: [], drew: false, phase: 'play', out: null, last: null, double: d, found: null, seq: (G.seq || 0) + 1 });
  let holder = G.hands.findIndex(h => h.includes(sp));
  if (holder < 0) { // nobody has it: draw in turn until it turns up
    let s = G.round % n;
    for (;;) { const t = G.bone.pop(); G.hands[s].push(t); if (t === sp) { holder = s; break; } s = (s + 1) % n; }
    G.found = holder;
  }
  G.hands[holder] = G.hands[holder].filter(t => t !== sp);
  G.placed.push({ t: sp, cx: 0, cy: 0, ang: Math.PI / 2, th: 0, top: d, seat: holder });
  if (G.rules === 'mt') { // Mexican Train: the double is the hub; a train per seat (seat 0 at the top) plus the Mexican train (owner -1)
    const k = n + 1, r = Math.max(1.35, k * 1.15 / (2 * Math.PI));
    for (let i = 0; i < k; i++) { const th = -Math.PI / 2 + 2 * Math.PI * i / k; G.ends.push({ x: Math.cos(th) * r, y: Math.sin(th) * r, th, v: d, kind: 'train', owner: i < n ? i : -1, from: 0 }); }
    G.open = Array(n).fill(false);
  } else for (const th of [0, Math.PI]) for (const k of [-1, 0, 1]) G.ends.push({ ...toeEnd(0, 0, th, k, d, 'spoke'), from: 0 });
  G.starter = holder;
  G.turn = (holder + 1) % n;
}

// Chickenfoot: until the spinner's six toes (or a chickenfoot's three) are down, only those ends can be played.
// Mexican Train: an uncovered double must be covered first; otherwise your own train, the Mexican train and open trains.
const mayUse = (G, e, s) => e.owner === s || e.owner === -1 || !!(G.open && G.open[e.owner]);
export function activeEnds(G, s = G.turn) {
  if (G.rules === 'mt') {
    const dbl = [], ok = [];
    G.ends.forEach((e, i) => { if (e.kind === 'dbl') dbl.push(i); if (mayUse(G, e, s)) ok.push(i); });
    return dbl.length ? dbl : ok;
  }
  const forced = [], all = [];
  G.ends.forEach((e, i) => { all.push(i); if (e.kind !== 'line') forced.push(i); });
  return forced.length ? forced : all;
}
export function legalMoves(G, s) {
  const out = [], act = activeEnds(G, s);
  for (const t of G.hands[s]) for (const e of act) if (has(t, G.ends[e].v)) out.push({ t, e });
  return out;
}
export const chicken = G => G.ends.filter(e => e.kind === 'toe').length; // toes still to cover
export const spokes = G => G.ends.filter(e => e.kind === 'spoke').length;

// Mexican Train: passing opens trains, so the round is only stuck when no tile fits any end, ownership aside.
function blocked(G) {
  if (G.bone.length) return false;
  if (G.rules !== 'mt') return G.seats.every((_, s) => legalMoves(G, s).length === 0);
  const dbl = G.ends.filter(e => e.kind === 'dbl'), ends = dbl.length ? dbl : G.ends;
  return G.hands.every(h => !h.some(t => ends.some(e => has(t, e.v))));
}
// What the player on turn has to do next.
export function needs(G) {
  if (G.phase !== 'play') return G.phase;
  if (legalMoves(G, G.turn).length) return 'play';
  if (blocked(G)) return 'blocked';
  return G.bone.length && !G.drew ? 'draw' : 'pass';
}

export function play(G, s, t, e) {
  if (G.phase !== 'play' || G.turn !== s) throw new Error('not_your_turn');
  if (!legalMoves(G, s).some(m => m.t === t && m.e === e)) throw new Error('bad_move');
  const end = G.ends[e], p = G.sim ? { cx: 0, cy: 0, ang: 0, th: 0, top: end.v } : placement(G, e, t);
  const from = parentOf(G, end), idx = G.placed.length;
  G.placed.push({ t, cx: p.cx, cy: p.cy, ang: p.ang, th: p.th, top: p.top, seat: s, from });
  G.ends.splice(e, 1);
  const mt = G.rules === 'mt', [dx, dy] = dir(p.th);
  if (isDouble(t)) {
    if (mt) G.ends.push({ ...toeEnd(p.cx, p.cy, p.th, 0, end.v, 'dbl'), owner: end.owner, from: idx });
    else for (const k of [-1, 0, 1]) G.ends.push({ ...toeEnd(p.cx, p.cy, p.th, k, end.v, 'toe'), from: idx });
  } else G.ends.push({ x: p.cx + dx * 1.04, y: p.cy + dy * 1.04, th: p.th, v: other(t, end.v), kind: mt ? 'train' : 'line', from: idx, ...(mt ? { owner: end.owner } : {}) });
  if (mt && end.owner === s) G.open[s] = false;
  G.hands[s] = G.hands[s].filter(x => x !== t);
  G.last = { seat: s, kind: 'play', t };
  G.drew = false; G.seq++;
  if (!G.hands[s].length) endRound(G, s);
  else if (!(mt && isDouble(t))) G.turn = (s + 1) % G.n; // Mexican Train: a double earns another go
  return G.placed.length - 1;
}
export function draw(G, s) {
  if (needs(G) !== 'draw' || G.turn !== s) throw new Error('cannot_draw');
  const t = G.bone.pop();
  G.hands[s].push(t);
  G.drew = true; G.seq++;
  G.last = { seat: s, kind: 'draw' };
  return t;
}
export function pass(G, s) {
  const need = needs(G);
  if (G.turn !== s || (need !== 'pass' && need !== 'blocked')) throw new Error('cannot_pass');
  if (need === 'blocked') return endRound(G, null);
  G.last = { seat: s, kind: 'pass' };
  if (G.rules === 'mt') G.open[s] = true; // no play: your train opens to everyone
  G.drew = false; G.seq++;
  G.turn = (s + 1) % G.n;
}
export function endRound(G, out) {
  G.scores.forEach((r, s) => r.push(handPoints(G.hands[s])));
  G.out = out; G.seq++;
  if (out == null) G.last = { kind: 'blocked' };
  G.phase = G.round + 1 >= G.rounds ? 'over' : 'roundOver';
}
export function nextRound(G, rng = Math.random) {
  if (G.phase !== 'roundOver') return;
  G.round++;
  startRound(G, rng);
}

export const AI = { follow: 6, followEach: 1.5, dbl: 4, block: 3, rush: 6 };
// ---- Computer players: 0 easy (random), 1 medium (dump big tiles), 2 hard (dump, keep options, block) ----
export function cpuMove(G, s, level = 1, rng = Math.random) {
  const moves = legalMoves(G, s);
  if (!moves.length) return null;
  if (level <= 0) return moves[Math.floor(rng() * moves.length)];
  if (level >= 2 && moves.length > 1) return searchMove(G, s, moves, rng);
  let best = null, bestScore = -Infinity;
  const hand = G.hands[s];
  let unseen = null, nextLow = Infinity;
  const cf = level >= 2 && G.rules !== 'mt'; // the toe forecast is Chickenfoot-only; Mexican Train's hard level relies on search
  if (cf) {
    const seen = new Set([...hand, ...G.placed.map(p => p.t)]);
    unseen = Array(setOf(G) + 1).fill(0);
    TILES.forEach(([a, b], t) => { if (!seen.has(t)) { unseen[a]++; if (a !== b) unseen[b]++; } });
    for (let k = 1; k < G.n; k++) nextLow = Math.min(nextLow, G.hands[(s + k) % G.n].length);
  }
  for (const m of moves) {
    const dbl = isDouble(m.t), v = G.ends[m.e].v;
    let sc = points(m.t) + (dbl ? 2 : 0) + rng() * 0.5;
    if (cf) {
      // Ends after this move, and how many of my remaining tiles could still go down.
      const ends = G.ends.filter((_, i) => i !== m.e).map(e => ({ v: e.v, kind: e.kind }));
      if (dbl) for (let k = 0; k < 3; k++) ends.push({ v, kind: 'toe' }); else ends.push({ v: other(m.t, v), kind: 'line' });
      const forced = ends.filter(e => e.kind !== 'line'), act = forced.length ? forced : ends;
      const follow = hand.filter(t => t !== m.t && act.some(e => has(t, e.v))).length;
      sc += (follow ? AI.follow : 0) + Math.min(follow, 3) * AI.followEach;
      if (dbl) sc += AI.dbl + (4 - Math.min(4, unseen[v])) * AI.block + (nextLow <= 2 ? AI.rush : 0); // few unseen = others must draw
    }
    if (sc > bestScore) { bestScore = sc; best = m; }
  }
  return best;
}

// One automatic step, if one is due: a computer's move, or a forced draw / pass / blocked round.
// Returns what happened, or null when a human has to choose a tile.
export const STEP_MS = 900;
export function autoStep(G, rng = Math.random) {
  if (G.phase !== 'play') return null;
  const need = needs(G), s = G.turn, seat = G.seats[s];
  if (need === 'blocked') { endRound(G, null); return 'blocked'; }
  if (need === 'draw') { draw(G, s); return 'draw'; }
  if (need === 'pass') { pass(G, s); return 'pass'; }
  if (seat.kind === 'cpu') { const m = cpuMove(G, s, seat.level, rng); play(G, s, m.t, m.e); return 'play'; }
  return null;
}

// What one seat may see: its own hand, everyone's tile counts; all hands once the round is over.
export function viewOf(G, me) {
  return {
    n: G.n, seats: G.seats, round: G.round, rounds: G.rounds, scores: G.scores, placed: G.placed, ends: G.ends,
    bone: G.bone.length, counts: G.hands.map(h => h.length), hand: me >= 0 ? G.hands[me].slice() : null, me,
    turn: G.turn, phase: G.phase, drew: G.drew, last: G.last, double: G.double, found: G.found, out: G.out,
    starter: G.starter, seq: G.seq, hands: G.phase === 'play' ? null : G.hands,
    set: setOf(G), rules: G.rules || 'cf', open: G.open || null,
  };
}

// Hard: try each move in quick simulated finishes of the round (others' hands guessed from the unseen tiles,
// everyone then playing like medium) and keep the move that leaves us furthest ahead.
export const SEARCH = { playouts: 24, maxSteps: 400 };
function searchMove(G, s, moves, rng) {
  const mine = new Set(G.hands[s]), seen = new Set([...mine, ...G.placed.map(p => p.t)]);
  const unseen = tilesFor(setOf(G)).filter(t => !seen.has(t));
  const per = Math.max(4, Math.round(SEARCH.playouts * 6 / Math.max(6, moves.length)));
  let best = moves[0], bestScore = Infinity;
  for (const m of moves) {
    let sum = 0;
    for (let k = 0; k < per; k++) {
      const pool = shuffle(unseen.slice(), rng);
      const H = G.hands.map((h, i) => (i === s ? h.slice() : pool.splice(0, h.length)));
      const S = { n: G.n, seats: G.seats, set: G.set, rules: G.rules, open: G.open && G.open.slice(), hands: H, bone: pool, placed: G.placed.slice(), ends: G.ends.slice(), turn: s, drew: G.drew,
        phase: 'play', round: 0, rounds: 1, scores: G.seats.map(() => []), seq: 0, sim: true };
      play(S, s, m.t, m.e);
      for (let step = 0; S.phase === 'play' && step < SEARCH.maxSteps; step++) {
        const need = needs(S), t = S.turn;
        if (need === 'blocked') { endRound(S, null); break; }
        if (need === 'draw') draw(S, t); else if (need === 'pass') pass(S, t);
        else { const mv = cpuMove(S, t, 1, rng); play(S, t, mv.t, mv.e); }
      }
      const pts = S.hands.map(handPoints);
      let others = 0; pts.forEach((p, i) => { if (i !== s) others += p; });
      sum += pts[s] - others / (G.n - 1);
    }
    if (sum < bestScore) { bestScore = sum; best = m; }
  }
  return best;
}
