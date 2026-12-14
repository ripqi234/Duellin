// ============================================================================
//  DUEL OKTAGON — server game online
//  - Express: menyajikan file web (public/, shared/, three.js)
//  - Socket.IO: matchmaking acak, room privat via kode, sinkronisasi duel
//  - Server = otoritas: simulasi berjalan 60x/detik, klien hanya kirim input
// ============================================================================
import express from 'express';
import compression from 'compression';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { TICK_RATE, SNAPSHOT_EVERY, FIGHTER_MAP, RULES, sanitizeName } from './shared/config.js';
import { createMatch, stepMatch, forfeit, matchResult, PH, NO_INPUT } from './shared/sim.js';
import { packSnapshot, unpackInput } from './shared/protocol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

// Mode uji cepat (dipakai tests/server-test.js): ronde 3 detik
if (process.env.TEST_FAST) {
  Object.assign(RULES, { roundTicks: 180, introTicks: 30, firstIntroTicks: 30, roundEndTicks: 30, breakTicks: 30, koTicks: 60 });
}

// ---------------------------------------------------------------------------
//  HTTP
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build')));
app.get('/api/status', (_req, res) => {
  res.json({ ok: true, online: players.size, queue: queue.length, matches: rooms.size });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  pingInterval: 10000,
  pingTimeout: 8000,
  maxHttpBufferSize: 1e5,
});

// ---------------------------------------------------------------------------
//  State server
// ---------------------------------------------------------------------------
/** @type {Map<string, Player>} */
const players = new Map();
/** @type {string[]} antrian matchmaking acak (id socket) */
let queue = [];
/** @type {Map<string, Player>} kode room privat -> host */
const privateRooms = new Map();
/** @type {Map<string, Room>} */
const rooms = new Map();
/** papan peringkat sesi ini (hilang saat server restart) */
const leaderboard = new Map();
let roomSeq = 0;

class Player {
  constructor(socket) {
    this.id = socket.id;
    this.socket = socket;
    this.name = 'Petarung';
    this.fighter = 'garuda';
    this.state = 'lobby'; // lobby | queue | private | match | post
    this.room = null;
    this.side = 0;
    this.code = null;
    this.lastOpp = null;
    this.wantRematch = false;
    this.inputBudget = 0;
  }
  get connected() {
    return this.socket.connected;
  }
}

function leaderboardTop() {
  return [...leaderboard.values()]
    .sort((a, b) => b.wins - a.wins || b.kos - a.kos || a.losses - b.losses)
    .slice(0, 10);
}

function recordResult(winner, loser, method) {
  const get = (n) => {
    if (!leaderboard.has(n)) leaderboard.set(n, { name: n, wins: 0, losses: 0, kos: 0 });
    return leaderboard.get(n);
  };
  const w = get(winner.name);
  const l = get(loser.name);
  w.wins++;
  if (method === 'KO' || method === 'TKO') w.kos++;
  l.losses++;
  if (leaderboard.size > 500) {
    // buang entri paling lemah agar memori tetap kecil
    const weakest = [...leaderboard.values()].sort((a, b) => a.wins - b.wins)[0];
    leaderboard.delete(weakest.name);
  }
}

// ---------------------------------------------------------------------------
//  Room duel
// ---------------------------------------------------------------------------
class Room {
  constructor(a, b, kind) {
    this.id = `duel-${++roomSeq}`;
    this.kind = kind; // 'random' | 'private' | 'rematch'
    this.players = [a, b];
    this.match = createMatch(a.fighter, b.fighter);
    this.queues = [[], []];
    this.lastInput = [NO_INPUT, NO_INPUT];
    this.lastInputAt = [performance.now(), performance.now()];
    this.ack = [0, 0];
    this.events = [];
    this.done = false;
    rooms.set(this.id, this);
    [a, b].forEach((p, side) => {
      p.state = 'match';
      p.room = this;
      p.side = side;
      p.wantRematch = false;
      p.lastOpp = null;
      p.code = null;
      p.socket.join(this.id);
    });
    const info = this.players.map((p) => ({ name: p.name, fighter: p.fighter }));
    a.socket.emit('match', { id: this.id, you: 0, players: info, kind });
    b.socket.emit('match', { id: this.id, you: 1, players: info, kind });
    log(`Duel ${this.id} (${kind}): ${a.name} [${a.fighter}] vs ${b.name} [${b.fighter}]`);
  }

  pushInput(side, raw) {
    const inp = unpackInput(raw);
    if (!inp) return;
    const q = this.queues[side];
    if (q.length && inp.seq <= q[q.length - 1].seq) return;
    if (inp.seq <= this.ack[side]) return;
    q.push(inp);
    if (q.length > 40) {
      // klien terlalu jauh di depan: gabungkan input lama tanpa kehilangan aksi
      const old = q.shift();
      if (old.act && !q[0].act) q[0].act = old.act;
    }
    this.lastInputAt[side] = performance.now();
  }

  takeInput(side) {
    const q = this.queues[side];
    if (q.length === 0) {
      if (performance.now() - this.lastInputAt[side] > 250) return NO_INPUT;
      return { ...this.lastInput[side], act: 0 };
    }
    let inp = q.shift();
    if (q.length > 4) {
      // tertinggal: proses dua input sekaligus
      const extra = q.shift();
      inp = { ...extra, act: extra.act || inp.act };
    }
    this.ack[side] = inp.seq;
    this.lastInput[side] = inp;
    return inp;
  }

  tick() {
    if (this.done) return;
    const ins = [this.takeInput(0), this.takeInput(1)];
    const ev = stepMatch(this.match, ins);
    for (const e of ev) {
      e.tk = this.match.tick;
      this.events.push(e);
    }
    if (this.match.tick % SNAPSHOT_EVERY === 0 || this.match.phase === PH.OVER) this.broadcast();
    if (this.match.phase === PH.OVER) this.finish();
  }

  broadcast() {
    const ev = this.events;
    this.events = [];
    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      if (p.connected) p.socket.emit('s', packSnapshot(this.match, this.ack[i], ev));
    }
  }

  playerLeft(p) {
    if (this.done) return;
    forfeit(this.match, p.side);
    this.broadcast();
    this.finish();
  }

  finish() {
    if (this.done) return;
    this.done = true;
    rooms.delete(this.id);
    const r = matchResult(this.match);
    r.players = this.players.map((p) => ({ name: p.name, fighter: p.fighter }));
    r.kind = this.kind;
    if (r.winner >= 0) recordResult(this.players[r.winner], this.players[1 - r.winner], r.method);
    const [a, b] = this.players;
    for (const p of this.players) {
      p.socket.leave(this.id);
      p.room = null;
      if (p.connected) {
        p.state = 'post';
        p.socket.emit('end', { ...r, you: p.side });
      }
    }
    if (a.connected && b.connected) {
      a.lastOpp = b;
      b.lastOpp = a;
    }
    log(`Selesai ${this.id}: ${r.method} pemenang=${r.winner >= 0 ? this.players[r.winner].name : 'seri'}`);
  }
}

// ---------------------------------------------------------------------------
//  Matchmaking
// ---------------------------------------------------------------------------
function removeFromQueue(p) {
  queue = queue.filter((id) => id !== p.id);
}

function cancelPrivate(p) {
  if (p.code && privateRooms.get(p.code) === p) privateRooms.delete(p.code);
  p.code = null;
}

function clearRematch(p) {
  const o = p.lastOpp;
  if (o) {
    o.lastOpp = null;
    if (o.connected && o.state === 'post') o.socket.emit('rematch:no');
  }
  p.lastOpp = null;
  p.wantRematch = false;
}

function toLobby(p) {
  removeFromQueue(p);
  cancelPrivate(p);
  clearRematch(p);
  if (p.state !== 'match') p.state = 'lobby';
}

function tryMatchmaking() {
  queue = queue.filter((id) => {
    const p = players.get(id);
    return p && p.connected && p.state === 'queue';
  });
  while (queue.length >= 2) {
    // ambil dua pemain acak dari antrian
    const i = Math.floor(Math.random() * queue.length);
    const aId = queue.splice(i, 1)[0];
    const j = Math.floor(Math.random() * queue.length);
    const bId = queue.splice(j, 1)[0];
    new Room(players.get(aId), players.get(bId), 'random');
  }
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
    if (!privateRooms.has(c)) return c;
  }
  return String(Date.now()).slice(-6);
}

// ---------------------------------------------------------------------------
//  Socket.IO
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  const p = new Player(socket);
  players.set(p.id, p);
  socket.emit('lobby', lobbyInfo());

  const on = (ev, fn) =>
    socket.on(ev, (...args) => {
      try {
        fn(...args);
      } catch (err) {
        console.error(`Error di event ${ev}:`, err);
      }
    });

  on('hello', (data) => {
    if (!data || typeof data !== 'object') return;
    p.name = sanitizeName(data.name);
    if (FIGHTER_MAP[data.fighter]) p.fighter = data.fighter;
  });

  on('queue', () => {
    if (p.state === 'match') return;
    toLobby(p);
    p.state = 'queue';
    queue.push(p.id);
    socket.emit('queued', { size: queue.length });
    tryMatchmaking();
  });

  on('cancel', () => {
    if (p.state === 'match') return;
    toLobby(p);
    socket.emit('lobby', lobbyInfo());
  });

  on('private:create', () => {
    if (p.state === 'match') return;
    toLobby(p);
    p.code = makeCode();
    p.state = 'private';
    privateRooms.set(p.code, p);
    socket.emit('private:code', { code: p.code });
  });

  on('private:join', (data) => {
    if (p.state === 'match') return;
    const code = String((data && data.code) || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    const host = privateRooms.get(code);
    if (!host || host === p || !host.connected || host.state !== 'private') {
      socket.emit('private:err', { msg: 'Kode room tidak ditemukan atau sudah dipakai.' });
      return;
    }
    toLobby(p);
    privateRooms.delete(code);
    host.code = null;
    new Room(host, p, 'private');
  });

  on('in', (raw) => {
    if (p.state !== 'match' || !p.room) return;
    // batasi laju input (anti spam)
    p.inputBudget++;
    if (p.inputBudget > 150) return;
    p.room.pushInput(p.side, raw);
  });

  on('p', (t, ack) => {
    if (typeof ack === 'function') ack(t);
  });

  on('rematch', () => {
    if (p.state !== 'post') return;
    const o = p.lastOpp;
    if (!o || !o.connected || o.state !== 'post' || o.lastOpp !== p) {
      socket.emit('rematch:no');
      return;
    }
    p.wantRematch = true;
    if (o.wantRematch) {
      // tukar sisi agar adil
      new Room(o, p, 'rematch');
    } else {
      o.socket.emit('rematch:req', { name: p.name });
    }
  });

  on('leave', () => {
    if (p.state === 'match' && p.room) p.room.playerLeft(p);
    toLobby(p);
    p.state = 'lobby';
    socket.emit('lobby', lobbyInfo());
  });

  socket.on('disconnect', () => {
    if (p.state === 'match' && p.room) p.room.playerLeft(p);
    removeFromQueue(p);
    cancelPrivate(p);
    clearRematch(p);
    players.delete(p.id);
  });
});

function lobbyInfo() {
  return { online: players.size, queue: queue.length, matches: rooms.size, top: leaderboardTop() };
}

setInterval(() => {
  const info = lobbyInfo();
  for (const p of players.values()) {
    p.inputBudget = 0;
    if (p.state !== 'match') p.socket.emit('lobby', info);
  }
}, 1000);

// ---------------------------------------------------------------------------
//  Game loop 60 Hz (akumulator waktu agar stabil)
// ---------------------------------------------------------------------------
const TICK_MS = 1000 / TICK_RATE;
let lastLoop = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += now - lastLoop;
  lastLoop = now;
  let steps = 0;
  while (acc >= TICK_MS && steps < 6) {
    for (const room of rooms.values()) room.tick();
    acc -= TICK_MS;
    steps++;
  }
  if (steps >= 6) acc = 0;
}, 4);

function log(msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

httpServer.listen(PORT, () => {
  log(`Duel Oktagon berjalan di http://localhost:${PORT}`);
});
