// Chickenfoot rules engine: pure functions over a plain JSON game state.
// Shared by the page now and the room server later (the server will deal and hide hands).
//
// Board geometry is in tile units: a tile is 1 wide and 2 long. Each placed tile stores its centre,
// the angle of its long axis, and which value sits at the "top" (the -axis end).

export const TILES = [];
for (let a = 0; a <= 9; a++) for (let b = a; b <= 9; b++) TILES.push([a, b]); // double-9 set: 55 tiles

export const RULES = {
  deal: { 2: 20, 3: 14, 4: 11, 5: 9, 6: 7 }, // tiles per player (University Games double-9 sheet)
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
export const totals = G => G.scores.map(r => r.reduce((a, b) => a + b, 0));

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// seats: [{name, kind:'human'|'cpu', level:0|1|2}], rounds: 1..10 (starting doubles 9-9 downwards)
export function newGame(seats, rounds = 10, rng = Math.random) {
  const G = { v: 1, n: seats.length, seats, rounds: Math.max(1, Math.min(10, rounds)), round: 0, scores: seats.map(() => []), phase: 'play' };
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
// Candidate bends (20° steps) and gaps, cheapest first. A line prefers to carry on straight, then to bend a
// little, then to step out a short gap; sharp turns come last so open ends stay easy to read.
const TRY = [];
for (let k = -8; k <= 8; k++) for (const push of [0, 0.3, 0.6, 1, 1.5, 2.2, 3]) {
  const a = Math.abs(k);
  TRY.push({ off: k * 20 * Math.PI / 180, push, cost: a + Math.max(0, a - 2) * 2.5 + push * 4 + (k < 0 ? 0.01 : 0) });
}
TRY.sort((a, b) => a.cost - b.cost);
// Where tile t would sit if played on end e: straight on if free, otherwise the cheapest bend or gap that fits.
export function placement(G, e, t) {
  const end = G.ends[e], dbl = isDouble(t);
  let first = null;
  for (const { off, push } of TRY) {
    const th = end.th + off, [dx, dy] = dir(th), sx = end.x + dx * push, sy = end.y + dy * push;
    const p = dbl
      ? { cx: sx + dx * 0.5, cy: sy + dy * 0.5, ang: th + Math.PI / 2, th, top: end.v }
      : { cx: sx + dx, cy: sy + dy, ang: th, th, top: end.v };
    first = first || p;
    if (!G.placed.some(q => overlap(p, q))) return p;
  }
  return first;
}

// ---- Round flow ----
export function startRound(G, rng = Math.random) {
  const n = G.n, d = 9 - G.round, sp = idOf(d, d);
  const bone = shuffle(TILES.map((_, i) => i), rng);
  G.hands = Array.from({ length: n }, () => bone.splice(0, RULES.deal[n]));
  Object.assign(G, { bone, placed: [], ends: [], drew: false, phase: 'play', out: null, last: null, double: d, found: null, seq: (G.seq || 0) + 1 });
  let holder = G.hands.findIndex(h => h.includes(sp));
  if (holder < 0) { // nobody has it: draw in turn until it turns up
    let s = G.round % n;
    for (;;) { const t = G.bone.pop(); G.hands[s].push(t); if (t === sp) { holder = s; break; } s = (s + 1) % n; }
    G.found = holder;
  }
  G.hands[holder] = G.hands[holder].filter(t => t !== sp);
  G.placed.push({ t: sp, cx: 0, cy: 0, ang: Math.PI / 2, th: 0, top: d, seat: holder });
  for (const th of [0, Math.PI]) for (const k of [-1, 0, 1]) G.ends.push(toeEnd(0, 0, th, k, d, 'spoke'));
  G.starter = holder;
  G.turn = (holder + 1) % n;
}

// Until the spinner's six toes (or a chickenfoot's three) are down, only those ends can be played.
export function activeEnds(G) {
  const forced = [], all = [];
  G.ends.forEach((e, i) => { all.push(i); if (e.kind !== 'line') forced.push(i); });
  return forced.length ? forced : all;
}
export function legalMoves(G, s) {
  const out = [], act = activeEnds(G);
  for (const t of G.hands[s]) for (const e of act) if (has(t, G.ends[e].v)) out.push({ t, e });
  return out;
}
export const chicken = G => G.ends.filter(e => e.kind === 'toe').length; // toes still to cover
export const spokes = G => G.ends.filter(e => e.kind === 'spoke').length;

const blocked = G => G.bone.length === 0 && G.seats.every((_, s) => legalMoves(G, s).length === 0);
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
  G.placed.push({ t, cx: p.cx, cy: p.cy, ang: p.ang, th: p.th, top: p.top, seat: s });
  G.ends.splice(e, 1);
  if (isDouble(t)) for (const k of [-1, 0, 1]) G.ends.push(toeEnd(p.cx, p.cy, p.th, k, end.v, 'toe'));
  else { const [dx, dy] = dir(p.th); G.ends.push({ x: p.cx + dx * 1.04, y: p.cy + dy * 1.04, th: p.th, v: other(t, end.v), kind: 'line' }); }
  G.hands[s] = G.hands[s].filter(x => x !== t);
  G.last = { seat: s, kind: 'play', t };
  G.drew = false; G.seq++;
  if (!G.hands[s].length) endRound(G, s);
  else G.turn = (s + 1) % G.n;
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
  if (level >= 2) {
    const seen = new Set([...hand, ...G.placed.map(p => p.t)]);
    unseen = Array(10).fill(0);
    TILES.forEach(([a, b], t) => { if (!seen.has(t)) { unseen[a]++; if (a !== b) unseen[b]++; } });
    for (let k = 1; k < G.n; k++) nextLow = Math.min(nextLow, G.hands[(s + k) % G.n].length);
  }
  for (const m of moves) {
    const dbl = isDouble(m.t), v = G.ends[m.e].v;
    let sc = points(m.t) + (dbl ? 2 : 0) + rng() * 0.5;
    if (level >= 2) {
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
  };
}

// Hard: try each move in quick simulated finishes of the round (others' hands guessed from the unseen tiles,
// everyone then playing like medium) and keep the move that leaves us furthest ahead.
export const SEARCH = { playouts: 24, maxSteps: 400 };
function searchMove(G, s, moves, rng) {
  const mine = new Set(G.hands[s]), seen = new Set([...mine, ...G.placed.map(p => p.t)]);
  const unseen = TILES.map((_, i) => i).filter(t => !seen.has(t));
  const per = Math.max(4, Math.round(SEARCH.playouts * 6 / Math.max(6, moves.length)));
  let best = moves[0], bestScore = Infinity;
  for (const m of moves) {
    let sum = 0;
    for (let k = 0; k < per; k++) {
      const pool = shuffle(unseen.slice(), rng);
      const H = G.hands.map((h, i) => (i === s ? h.slice() : pool.splice(0, h.length)));
      const S = { n: G.n, seats: G.seats, hands: H, bone: pool, placed: G.placed.slice(), ends: G.ends.slice(), turn: s, drew: G.drew,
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
