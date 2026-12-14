// Chickenfoot online rooms. The server owns the game: it deals, keeps the boneyard and every hand,
// runs the computer seats, and sends each phone only its own tiles. Phones poll.
//
// POST /api/room                      {name}                 -> {code, token, room}
// POST /api/room/:code/join           {name, token?}         -> {token, room}
// GET  /api/room/:code?token=&v=                             -> {room, seen} | {same:1, seen}   (seen: ms since each person's last poll)
// POST /api/room/:code/setup          {token, cpus, rounds, set, rules}  host, lobby: computer seats (levels), round count, double-9/12, 'cf'/'mt'
// POST /api/room/:code/start          {token}                host
// POST /api/room/:code/move           {token, seq, t, e}
// POST /api/room/:code/next           {token, round}         anyone: deal the next round
// POST /api/room/:code/rematch        {token, game}          after the last round: a vote; a new game starts once every person agrees
// POST /api/room/:code/leave          {token}                lobby guest: frees the seat; otherwise closes the room
// POST /api/room/:code/say            {token, text}          table chat (last 40 lines kept)
// POST /api/room/:code/takeover       {token, seat}          host: a computer plays for someone who's offline; they get the seat back when they return
import * as E from './engine-server.js'; // exact copy of lib/engine.js (Spacefast keeps handler imports server-only; dev.mjs syncs it)

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', TOKCH = LETTERS + 'abcdefghijkmnpqrstuvwxyz23456789';
const ROOM_TTL = 3 * 24 * 3600 * 1000;
const CPU_NAMES = ['Henny', 'Clucky', 'Nugget', 'Pecky', 'Drumstick', 'Wishbone', 'Feathers'];
const setOf = r => (r.set === 12 ? 12 : 9), opts = r => ({ set: setOf(r), rules: r.rules === 'mt' ? 'mt' : 'cf' });
let ready = false;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});
const fail = (status, error, extra) => json({ error, ...extra }, status);
const rand = (n, chars) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => chars[b % chars.length]).join('');
const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Player';
const seatsOf = r => [...r.players.map(p => (p.bot ? { name: p.name, kind: 'cpu', level: 1, stand: true } : { name: p.name, kind: 'human' })),
  ...r.cpus.map((level, i) => ({ name: CPU_NAMES[i], kind: 'cpu', level }))];
const seatOf = (r, token) => (token ? r.players.findIndex(p => p.token === token) : -1);

function view(r, ver, seat) {
  return { code: r.code, game: r.game, ver, seat, names: r.players.map(p => p.name), cpus: r.cpus, rounds: r.rounds, set: setOf(r), rules: opts(r).rules,
    started: !!r.G, leftBy: r.leftBy ?? null, chat: r.chat || [], rematch: r.votes || [], bots: r.players.map(p => !!p.bot), v: r.G ? E.viewOf(r.G, seat) : null };
}

async function init(db) {
  if (ready) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS cf_rooms (code VARCHAR(8) PRIMARY KEY, data MEDIUMTEXT NOT NULL, ver INT NOT NULL, updated BIGINT NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS cf_seen (code VARCHAR(8) NOT NULL, seat INT NOT NULL, seen BIGINT NOT NULL, PRIMARY KEY (code, seat))').run();
  ready = true;
}
// Presence: every poll is a keep-alive. Kept in its own table so check-ins don't bump the room's version.
async function presence(db, code, seat) {
  const now = Date.now(), rows = await db.prepare('SELECT seat, seen FROM cf_seen WHERE code = ?').bind(code).all();
  const list = (rows && (rows.results || rows)) || [], seen = {};
  for (const r of list) seen[Number(r.seat)] = Number(r.seen);
  if (seat >= 0 && !(now - (seen[seat] || 0) < 3000)) { // throttled write
    const res = await db.prepare('UPDATE cf_seen SET seen = ? WHERE code = ? AND seat = ?').bind(now, code, seat).run();
    const changed = res && res.meta && (res.meta.changes ?? res.meta.rows_written ?? res.meta.affectedRows);
    if (!changed) { try { await db.prepare('INSERT INTO cf_seen (code, seat, seen) VALUES (?, ?, ?)').bind(code, seat, now).run(); } catch { } }
    seen[seat] = now;
  }
  return seen;
}
const GONE_MS = 10000;
const ages = (seen, n) => Array.from({ length: n }, (_, s) => (seen[s] ? Date.now() - seen[s] : null));
async function load(db, code) {
  const row = await db.prepare('SELECT data, ver FROM cf_rooms WHERE code = ?').bind(code).first();
  return row ? { room: JSON.parse(row.data), ver: Number(row.ver) } : null;
}
// Optimistic write: only lands if nobody else wrote since we read.
async function store(db, room, ver) {
  room.updated = Date.now();
  const res = await db.prepare('UPDATE cf_rooms SET data = ?, ver = ver + 1, updated = ? WHERE code = ? AND ver = ?')
    .bind(JSON.stringify(room), room.updated, room.code, ver).run();
  const changed = res && res.meta && (res.meta.changes ?? res.meta.rows_written ?? res.meta.affectedRows);
  return changed == null ? true : changed > 0;
}
// Computer turns and forced draws/passes happen as phones poll, one step per STEP_MS.
function settle(r) {
  const G = r.G;
  if (!G || r.leftBy != null || G.phase !== 'play' || Date.now() - (G.at || 0) < E.STEP_MS) return false;
  if (!E.autoStep(G)) return false;
  G.at = Date.now();
  return true;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), parts = url.pathname.split('/').filter(Boolean); // ['api','room',code?,action?]
    if (parts[0] !== 'api' || parts[1] !== 'room') return fail(404, 'not_found');
    const db = env.DB; await init(db);
    let body = {};
    if (req.method === 'POST') { try { body = await req.json(); } catch { body = {}; } }

    if (parts.length === 2 && req.method === 'POST') { // create
      const token = rand(24, TOKCH);
      for (let tries = 0; tries < 8; tries++) {
        const code = rand(4, LETTERS);
        const room = { code, game: 1, rounds: 10, players: [{ name: cleanName(body.name), token }], cpus: [], G: null, updated: Date.now() };
        try {
          await db.prepare('INSERT INTO cf_rooms (code, data, ver, updated) VALUES (?, ?, 0, ?)').bind(code, JSON.stringify(room), room.updated).run();
        } catch { continue; } // code taken
        if (Math.random() < 0.05) {
          await db.prepare('DELETE FROM cf_rooms WHERE updated < ?').bind(Date.now() - ROOM_TTL).run();
          await db.prepare('DELETE FROM cf_seen WHERE seen < ?').bind(Date.now() - ROOM_TTL).run();
        }
        return json({ code, token, room: view(room, 0, 0) });
      }
      return fail(503, 'no_code_available');
    }

    const code = String(parts[2] || '').toUpperCase(), action = parts[3] || '';
    if (!/^[A-Z]{4}$/.test(code)) return fail(400, 'bad_code');

    for (let attempt = 0; attempt < 5; attempt++) { // retry on write races
      const got = await load(db, code);
      if (!got) return fail(404, 'no_such_room');
      const { room, ver } = got;
      const reply = (r, v, s) => json({ room: view(r, v, s) });

      if (req.method === 'GET' && !action) {
        const seat = seatOf(room, url.searchParams.get('token'));
        const seen = ages(await presence(db, code, seat), room.players.length); // ms since each person last checked in
        if (seat >= 0 && room.players[seat].bot) { // back after a computer stood in: hand the seat back
          room.players[seat].bot = false;
          if (room.G) room.G.seats[seat] = { name: room.players[seat].name, kind: 'human' };
          if (await store(db, room, ver)) return json({ room: view(room, ver + 1, seat), seen, back: 1 });
          continue;
        }
        if (settle(room)) { if (await store(db, room, ver)) return json({ room: view(room, ver + 1, seat), seen }); continue; }
        if (url.searchParams.get('v') === String(ver)) return json({ same: 1, seen });
        return json({ room: view(room, ver, seat), seen });
      }
      if (req.method !== 'POST') return fail(405, 'method');

      if (action === 'join') {
        if (room.leftBy != null) return fail(409, 'room_closed');
        let seat = seatOf(room, body.token);
        if (seat >= 0) room.players[seat].name = cleanName(body.name || room.players[seat].name); // rejoin after reload
        else if (room.G) return fail(409, 'already_started');
        else if (room.players.length + room.cpus.length >= E.maxPlayers(setOf(room))) return fail(409, 'room_full');
        else { seat = room.players.length; room.players.push({ name: cleanName(body.name), token: rand(24, TOKCH) }); }
        if (await store(db, room, ver)) return json({ token: room.players[seat].token, room: view(room, ver + 1, seat) });
        continue;
      }

      const seat = seatOf(room, body.token);
      if (seat < 0) return fail(403, 'not_a_player');

      if (action === 'leave') {
        if (room.leftBy != null) return reply(room, ver, seat);
        if (!room.G && seat > 0) room.players.splice(seat, 1);
        else room.leftBy = room.players[seat].name;
        if (await store(db, room, ver)) return reply(room, ver + 1, -1);
        continue;
      }
      if (room.leftBy != null) return fail(409, 'room_closed');

      if (action === 'say') {
        const text = String(body.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
        if (!text) return reply(room, ver, seat);
        room.chat = [...(room.chat || []), { s: seat, n: room.players[seat].name, text, at: Date.now() }].slice(-40);
        if (await store(db, room, ver)) return reply(room, ver + 1, seat);
        continue;
      }

      if (action === 'takeover') {
        const t = body.seat;
        if (seat !== 0) return fail(403, 'not_host');
        if (!room.G || !Number.isInteger(t) || t <= 0 || t >= room.players.length) return fail(400, 'bad_seat');
        if (room.players[t].bot) return reply(room, ver, seat);
        const seen = ages(await presence(db, code, -1), room.players.length);
        if (seen[t] != null && seen[t] < GONE_MS) return fail(409, 'still_here');
        room.players[t].bot = true;
        room.G.seats[t] = { name: room.players[t].name, kind: 'cpu', level: 1, stand: true };
        room.G.at = Math.min(room.G.at || 0, Date.now() - E.STEP_MS); // move straight away if it's their turn
        if (await store(db, room, ver)) return reply(room, ver + 1, seat);
        continue;
      }

      if (action === 'setup') {
        if (seat !== 0) return fail(403, 'not_host');
        if (room.G) return reply(room, ver, seat);
        if (body.set === 9 || body.set === 12) {
          if (room.players.length > E.maxPlayers(body.set)) return fail(409, 'too_many_players');
          room.set = body.set;
        }
        if (body.rules === 'cf' || body.rules === 'mt') room.rules = body.rules;
        const cap = E.maxPlayers(setOf(room)) - room.players.length;
        if (Array.isArray(body.cpus)) room.cpus = body.cpus.map(l => [0, 1, 2].includes(l) ? l : 1);
        room.cpus = room.cpus.slice(0, cap); // a smaller set drops the extra computers
        if (Number.isInteger(body.rounds)) room.rounds = body.rounds;
        room.rounds = Math.max(1, Math.min(setOf(room) + 1, room.rounds));
        if (await store(db, room, ver)) return reply(room, ver + 1, seat);
        continue;
      }

      if (action === 'start') {
        if (seat !== 0) return fail(403, 'not_host');
        if (room.G) return reply(room, ver, seat);
        const seats = seatsOf(room);
        if (seats.length < 2) return fail(409, 'need_two_players');
        room.G = E.newGame(seats, room.rounds, Math.random, opts(room)); room.G.at = Date.now();
        if (await store(db, room, ver)) return reply(room, ver + 1, seat);
        continue;
      }

      if (!room.G) return fail(409, 'not_started');
      const G = room.G;

      if (action === 'move') {
        if (body.seq !== G.seq) return fail(409, 'out_of_sync', { room: view(room, ver, seat) });
        try { E.play(G, seat, body.t, body.e); } catch (err) { return fail(400, err.message, { room: view(room, ver, seat) }); }
        G.at = Date.now();
        if (await store(db, room, ver)) return reply(room, ver + 1, seat);
        continue;
      }

      if (action === 'next') {
        if (G.phase === 'roundOver' && body.round === G.round) { E.nextRound(G); G.at = Date.now(); }
        else return reply(room, ver, seat);
        if (await store(db, room, ver)) return reply(room, ver + 1, seat);
        continue;
      }

      if (action === 'rematch') {
        if (G.phase !== 'over' || body.game !== room.game) return reply(room, ver, seat);
        room.votes = [...new Set([...(room.votes || []), seat])];
        if (room.players.every((p, s) => p.bot || room.votes.includes(s))) { // stand-ins don't vote // everyone's in: deal a new game
          room.game++; room.votes = []; room.G = E.newGame(seatsOf(room), room.rounds, Math.random, opts(room)); room.G.at = Date.now();
        }
        if (await store(db, room, ver)) return reply(room, ver + 1, seat);
        continue;
      }
      return fail(404, 'unknown_action');
    }
    return fail(503, 'busy');
  },
};
