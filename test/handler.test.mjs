import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import handler from '../site/handler.js';
import * as E from '../site/lib/engine.js';

const sql = new DatabaseSync(':memory:');
const DB = { prepare(q) { let a = []; const st = { bind(...x) { a = x; return st; },
  async run() { const r = sql.prepare(q.replace('MEDIUMTEXT', 'TEXT')).run(...a); return { meta: { changes: r.changes } }; },
  async first() { return sql.prepare(q).get(...a) ?? null; },
  async all() { return { results: sql.prepare(q).all(...a) }; } }; return st; } };
const call = async (method, path, body) => {
  const r = await handler.fetch(new Request('http://x' + path, { method, body: body && JSON.stringify(body) }), { DB });
  return { status: r.status, ...(await r.json()) };
};

test('two phones and a computer play a round; hands stay private', async () => {
  const a = await call('POST', '/api/room', { name: 'Ann' });
  const b = await call('POST', `/api/room/${a.code}/join`, { name: 'Bob' });
  assert.equal(b.room.seat, 1);
  await call('POST', `/api/room/${a.code}/setup`, { token: a.token, cpus: [2], rounds: 1 });
  assert.equal((await call('POST', `/api/room/${a.code}/setup`, { token: b.token, cpus: [] })).status, 403);
  let r = (await call('POST', `/api/room/${a.code}/start`, { token: a.token })).room;
  assert.equal(r.v.n, 3);
  assert.equal(r.v.hand.length + 0 >= 13, true);
  const late = await call('POST', `/api/room/${a.code}/join`, { name: 'Cat' });
  assert.equal(late.error, 'already_started');
  const tok = [a.token, b.token];
  for (let i = 0; i < 3000; i++) {
    const g = await call('GET', `/api/room/${a.code}?token=${tok[i % 2]}`);
    const v = g.room.v;
    assert.equal(v.hands, v.phase === 'play' ? null : v.hands);
    assert.ok(!JSON.stringify(g.room).includes('token'));
    if (v.phase !== 'play') break;
    if (v.turn === i % 2 && v.me === i % 2) {
      const act = E.activeEnds(v), m = v.hand.flatMap(t => act.filter(e => E.has(t, v.ends[e].v)).map(e => ({ t, e })))[0];
      if (m) { const res = await call('POST', `/api/room/${a.code}/move`, { token: tok[i % 2], seq: v.seq, ...m }); assert.equal(res.status, 200, res.error); continue; }
    }
    // let the server's step timer pass
    const row = sql.prepare('SELECT data FROM cf_rooms').get(); const d = JSON.parse(row.data); d.G.at = 0;
    sql.prepare('UPDATE cf_rooms SET data = ?').run(JSON.stringify(d));
  }
  const end = await call('GET', `/api/room/${a.code}?token=${a.token}`);
  assert.equal(end.room.v.phase, 'over');
  assert.ok(end.room.v.hands);
});

test('rematch needs every person to agree', async () => {
  const a = await call('POST', '/api/room', { name: 'Ann' });
  const b = await call('POST', `/api/room/${a.code}/join`, { name: 'Bob' });
  await call('POST', `/api/room/${a.code}/setup`, { token: a.token, cpus: [1], rounds: 1 });
  await call('POST', `/api/room/${a.code}/start`, { token: a.token });
  // finish the game quickly by editing the stored state
  const row = sql.prepare('SELECT data FROM cf_rooms WHERE code = ?').get(a.code), d = JSON.parse(row.data);
  E.endRound(d.G, 0); sql.prepare('UPDATE cf_rooms SET data = ? WHERE code = ?').run(JSON.stringify(d), a.code);
  let r = (await call('POST', `/api/room/${a.code}/rematch`, { token: a.token, game: 1 })).room;
  assert.equal(r.game, 1); assert.deepEqual(r.rematch, [0]); assert.equal(r.v.phase, 'over');
  r = (await call('POST', `/api/room/${a.code}/rematch`, { token: a.token, game: 1 })).room;
  assert.equal(r.game, 1, 'voting twice changes nothing');
  r = (await call('GET', `/api/room/${a.code}?token=${b.token}`)).room;
  assert.deepEqual(r.rematch, [0]);
  r = (await call('POST', `/api/room/${a.code}/rematch`, { token: b.token, game: 1 })).room;
  assert.equal(r.game, 2); assert.deepEqual(r.rematch, []); assert.equal(r.v.phase, 'play');
});

test('polls report how long since each person checked in', async () => {
  const a = await call('POST', '/api/room', { name: 'Ann' });
  const b = await call('POST', `/api/room/${a.code}/join`, { name: 'Bob' });
  let g = await call('GET', `/api/room/${a.code}?token=${a.token}`);
  assert.equal(g.seen.length, 2); assert.ok(g.seen[0] < 1000); assert.equal(g.seen[1], null);
  await call('GET', `/api/room/${a.code}?token=${b.token}`);
  sql.prepare('UPDATE cf_seen SET seen = ? WHERE code = ? AND seat = 1').run(Date.now() - 30000, a.code); // Bob goes quiet
  g = await call('GET', `/api/room/${a.code}?token=${a.token}&v=${g.room.ver}`);
  assert.equal(g.same, 1); assert.ok(g.seen[1] >= 30000);
});

test('host can let a computer play for someone offline; they get the seat back on return', async () => {
  const a = await call('POST', '/api/room', { name: 'Ann' });
  const b = await call('POST', `/api/room/${a.code}/join`, { name: 'Bob' });
  await call('POST', `/api/room/${a.code}/setup`, { token: a.token, rounds: 1 });
  await call('POST', `/api/room/${a.code}/start`, { token: a.token });
  await call('GET', `/api/room/${a.code}?token=${b.token}`); // Bob checks in
  let r = await call('POST', `/api/room/${a.code}/takeover`, { token: a.token, seat: 1 });
  assert.equal(r.error, 'still_here');
  assert.equal((await call('POST', `/api/room/${a.code}/takeover`, { token: b.token, seat: 0 })).error, 'not_host');
  sql.prepare('UPDATE cf_seen SET seen = ? WHERE code = ? AND seat = 1').run(Date.now() - 30000, a.code); // Bob drops
  r = await call('POST', `/api/room/${a.code}/takeover`, { token: a.token, seat: 1 });
  assert.deepEqual(r.room.bots, [false, true]); assert.equal(r.room.v.seats[1].kind, 'cpu');
  // the stand-in plays Bob's turns
  for (let i = 0; i < 60; i++) {
    const row = sql.prepare('SELECT data FROM cf_rooms WHERE code = ?').get(a.code), d = JSON.parse(row.data);
    if (d.G.turn === 0) { const m = E.legalMoves(d.G, 0)[0]; if (m) { await call('POST', `/api/room/${a.code}/move`, { token: a.token, seq: d.G.seq, ...m }); continue; } }
    d.G.at = 0; sql.prepare('UPDATE cf_rooms SET data = ? WHERE code = ?').run(JSON.stringify(d), a.code);
    await call('GET', `/api/room/${a.code}?token=${a.token}`);
  }
  const mid = JSON.parse(sql.prepare('SELECT data FROM cf_rooms WHERE code = ?').get(a.code).data);
  assert.ok(mid.G.placed.some(p => p.seat === 1), 'the computer played for Bob');
  const back = await call('GET', `/api/room/${a.code}?token=${b.token}`); // Bob returns
  assert.equal(back.back, 1); assert.deepEqual(back.room.bots, [false, false]); assert.equal(back.room.v.seats[1].kind, 'human');
});

test('lobby: double-12 and Mexican Train; the set caps the table', async () => {
  const a = await call('POST', '/api/room', { name: 'Ann' });
  assert.equal(a.room.set, 9); assert.equal(a.room.rules, 'cf');
  let r = (await call('POST', `/api/room/${a.code}/setup`, { token: a.token, set: 12, rules: 'mt', rounds: 13, cpus: [1, 1, 1, 1, 1, 1, 1, 1] })).room;
  assert.equal(r.set, 12); assert.equal(r.rules, 'mt'); assert.equal(r.rounds, 13);
  assert.equal(r.cpus.length, 7, '8 seats with double-12');
  assert.equal((await call('POST', `/api/room/${a.code}/join`, { name: 'Bob' })).error, 'room_full');
  r = (await call('POST', `/api/room/${a.code}/setup`, { token: a.token, set: 9 })).room;
  assert.equal(r.cpus.length, 5, 'double-9 trims to 6 seats'); assert.equal(r.rounds, 10);
  r = (await call('POST', `/api/room/${a.code}/setup`, { token: a.token, set: 12, cpus: [1] })).room;
  for (const nm of ['B', 'C', 'D', 'E', 'F', 'G']) await call('POST', `/api/room/${a.code}/join`, { name: nm });
  assert.equal((await call('POST', `/api/room/${a.code}/setup`, { token: a.token, set: 9 })).error, 'too_many_players');
  r = (await call('POST', `/api/room/${a.code}/start`, { token: a.token })).room;
  assert.equal(r.v.n, 8); assert.equal(r.v.set, 12); assert.equal(r.v.rules, 'mt');
  assert.equal(r.v.ends.length, 9);
  assert.equal(E.name(r.v.placed[0].t), '12-12');
});
