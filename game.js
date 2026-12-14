// ============================================================================
//  DUEL OKTAGON — pengendali pertandingan
//  LocalGame : simulasi di browser melawan bot (tanpa server)
//  NetGame   : duel online — prediksi petarung sendiri + interpolasi lawan
// ============================================================================
import { DT, FIGHTER_MAP } from '../shared/config.js';
import { createMatch, stepMatch, predictStep, matchResult, PH, angDiff } from '../shared/sim.js';
import { Bot } from '../shared/bot.js';
import { packInput, unpackSnapshot } from '../shared/protocol.js';

const VIEW_KEYS = ['hp', 'st', 's', 'm', 'dur', 'down', 'daze', 'mvx', 'mvz', 'ddx', 'ddz', 'kx', 'kz', 'hit'];

function fighterView(src, def) {
  const v = { def, maxHp: def.hp, maxSt: def.st, x: src.x, z: src.z, yaw: src.yaw, t: src.t };
  for (const k of VIEW_KEYS) v[k] = src[k];
  return v;
}

function lerpAngle(a, b, t) {
  return a + angDiff(a, b) * t;
}

// ----------------------------------------------------------------------------
export class LocalGame {
  constructor({ myFighter, botFighter, level, input, onEvent, names }) {
    this.kind = 'bot';
    this.m = createMatch(myFighter, botFighter);
    this.bot = new Bot(level);
    this.me = 0;
    this.input = input;
    this.onEvent = onEvent;
    this.acc = 0;
    this.prev = this.m.f.map((f) => ({ x: f.x, z: f.z, yaw: f.yaw }));
    this.info = {
      players: [
        { name: names[0], fighter: myFighter },
        { name: names[1], fighter: botFighter },
      ],
    };
    this.ping = 0;
  }

  update(dt) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= DT) {
      this.acc -= DT;
      this.prev = this.m.f.map((f) => ({ x: f.x, z: f.z, yaw: f.yaw }));
      const ev = stepMatch(this.m, [this.input.sample(), this.bot.think(this.m, 1)]);
      for (const e of ev) this.onEvent(e, true);
    }
  }

  view() {
    const a = this.acc / DT;
    const m = this.m;
    return {
      phase: m.phase, phaseT: m.phaseT + a, round: m.round, clock: m.clock, winner: m.winner,
      me: 0,
      f: m.f.map((f, i) => {
        const v = fighterView(f, f.def);
        const p = this.prev[i];
        v.x = p.x + (f.x - p.x) * a;
        v.z = p.z + (f.z - p.z) * a;
        v.yaw = lerpAngle(p.yaw, f.yaw, a);
        v.t = Math.max(0, f.t - 1 + a);
        return v;
      }),
    };
  }

  result() {
    return matchResult(this.m);
  }

  destroy() {}
}

// ----------------------------------------------------------------------------
export class NetGame {
  constructor({ socket, info, input, onEvent }) {
    this.kind = 'online';
    this.socket = socket;
    this.info = info;
    this.me = info.you;
    this.input = input;
    this.onEvent = onEvent;
    this.defs = info.players.map((p) => FIGHTER_MAP[p.fighter]);
    this.snaps = [];
    this.latest = null;
    this.pred = null;
    this.pending = [];
    this.seq = 0;
    this.acc = 0;
    this.serverTick = 0;
    this.synced = false;
    this.delay = 4; // tick interpolasi (~67 md)
    this.err = { x: 0, z: 0 };
    this.ping = 0;
    this.events = [];
    this.lastSnapAt = performance.now();
    this.jitter = 0;
    this.onSnap = (arr) => this.handleSnap(arr);
    socket.on('s', this.onSnap);
    this.pingTimer = setInterval(() => {
      const t0 = performance.now();
      socket.emit('p', t0, () => {
        const rtt = performance.now() - t0;
        this.ping = this.ping ? this.ping * 0.7 + rtt * 0.3 : rtt;
      });
    }, 2000);
  }

  destroy() {
    this.socket.off('s', this.onSnap);
    clearInterval(this.pingTimer);
  }

  handleSnap(arr) {
    const s = unpackSnapshot(arr);
    s.f.forEach((f, i) => {
      f.def = this.defs[i];
    });
    const now = performance.now();
    const gap = now - this.lastSnapAt;
    this.lastSnapAt = now;
    this.jitter = this.jitter * 0.9 + Math.abs(gap - 33.3) * 0.1;
    this.delay = Math.min(10, 3 + this.jitter / 16.7 * 1.5);
    this.snaps.push(s);
    if (this.snaps.length > 40) this.snaps.shift();
    this.latest = s;
    if (!this.synced) {
      this.serverTick = s.tick;
      this.synced = true;
    } else {
      const diff = s.tick - this.serverTick;
      if (Math.abs(diff) > 15) this.serverTick = s.tick;
      else this.serverTick += diff * 0.1;
    }
    for (const e of s.events) this.events.push(e);
    this.reconcile(s);
  }

  reconcile(s) {
    const sf = s.f[this.me];
    const def = this.defs[this.me];
    if (!this.pred) {
      this.pred = { ...sf, def, stats: {}, rs: {} };
      return;
    }
    const ox = this.pred.x;
    const oz = this.pred.z;
    Object.assign(this.pred, sf);
    this.pred.def = def;
    this.pending = this.pending.filter((p) => p.seq > s.ack);
    const opp = s.f[1 - this.me];
    const on = s.phase === PH.FIGHT;
    for (const p of this.pending) predictStep(this.pred, opp, p.inp, on);
    this.corr = Math.max(this.corr || 0, Math.hypot(ox - this.pred.x, oz - this.pred.z));
    this.err.x += ox - this.pred.x;
    this.err.z += oz - this.pred.z;
    if (Math.hypot(this.err.x, this.err.z) > 1.2) this.err.x = this.err.z = 0;
  }

  update(dt) {
    this.serverTick += dt * 60;
    this.acc += Math.min(dt, 0.25);
    while (this.acc >= DT) {
      this.acc -= DT;
      const inp = this.input.sample();
      this.seq++;
      this.socket.emit('in', packInput(this.seq, inp));
      this.pending.push({ seq: this.seq, inp });
      if (this.pending.length > 180) this.pending.shift();
      if (this.pred && this.latest) {
        predictStep(this.pred, this.latest.f[1 - this.me], inp, this.latest.phase === PH.FIGHT);
      }
    }
    const k = Math.exp(-dt * 10);
    this.err.x *= k;
    this.err.z *= k;
    // event: aksi sendiri langsung, aksi lawan disinkronkan dengan timeline interpolasi
    const rt = this.serverTick - this.delay;
    for (let i = 0; i < this.events.length; i++) {
      const e = this.events[i];
      const mine = (e.k === 'hit' || e.k === 'td' || e.k === 'gnp') && e.a === this.me;
      if (mine || rt >= e.tk || this.serverTick - e.tk > 20) {
        this.onEvent(e, false);
        this.events.splice(i, 1);
        i--;
      }
    }
  }

  interp(rt) {
    const sn = this.snaps;
    if (!sn.length) return null;
    let a = sn[0];
    let b = sn[sn.length - 1];
    for (let i = 0; i < sn.length - 1; i++) {
      if (sn[i].tick <= rt && sn[i + 1].tick >= rt) {
        a = sn[i];
        b = sn[i + 1];
        break;
      }
    }
    if (rt >= b.tick) a = b;
    const span = b.tick - a.tick;
    const u = span > 0 ? Math.max(0, Math.min(1, (rt - a.tick) / span)) : 1;
    return { a, b, u };
  }

  view() {
    if (!this.latest) return null;
    const L = this.latest;
    const rt = this.serverTick - this.delay;
    const ip = this.interp(rt);
    const oi = 1 - this.me;
    const fa = ip.a.f[oi];
    const fb = ip.b.f[oi];
    const opp = fighterView(fb, this.defs[oi]);
    opp.x = fa.x + (fb.x - fa.x) * ip.u;
    opp.z = fa.z + (fb.z - fa.z) * ip.u;
    opp.yaw = lerpAngle(fa.yaw, fb.yaw, ip.u);
    const rtick = ip.a.tick + (ip.b.tick - ip.a.tick) * ip.u;
    if (fb.s === fa.s && fb.m === fa.m && fb.t >= fa.t) opp.t = fa.t + (fb.t - fa.t) * ip.u;
    else {
      const startB = ip.b.tick - fb.t;
      if (rtick >= startB) opp.t = Math.max(0, rtick - startB);
      else {
        Object.assign(opp, fighterView(fa, this.defs[oi]), { x: opp.x, z: opp.z, yaw: opp.yaw });
        opp.t = fa.t + (rtick - ip.a.tick);
      }
    }
    const P = this.pred || L.f[this.me];
    const mine = fighterView(P, this.defs[this.me]);
    mine.x = P.x + this.err.x;
    mine.z = P.z + this.err.z;
    mine.t = P.t + this.acc / DT;
    // HP sendiri mengikuti timeline lawan agar sinkron dengan pukulan yang terlihat
    const meA = ip.a.f[this.me];
    const meB = ip.b.f[this.me];
    mine.hp = meA.hp + (meB.hp - meA.hp) * ip.u;
    const f = [];
    f[this.me] = mine;
    f[oi] = opp;
    return { phase: L.phase, phaseT: L.phaseT, round: L.round, clock: L.clock, winner: L.winner, me: this.me, f };
  }
}
