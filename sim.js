// ============================================================================
//  DUEL OKTAGON — simulasi pertarungan (deterministik, tanpa DOM / Node API)
//  Server menjalankannya sebagai otoritas; browser memakainya untuk mode bot
//  offline dan untuk memprediksi gerakan petarung sendiri (client prediction).
// ============================================================================
import {
  DT, ARENA, RULES, MOVES, ACT, DODGE, GETUP_TICKS, TAUNT_TICKS, KD_DOWN_TICKS, GNP,
  FIGHTER_MAP, moveTiming,
} from './config.js';

export const PH = { INTRO: 0, FIGHT: 1, ROUNDEND: 2, BREAK: 3, KO: 4, OVER: 5 };
export const S = {
  IDLE: 0, ATTACK: 1, BLOCK: 2, HURT: 3, BSTUN: 4, DODGE: 5, DOWN: 6,
  GETUP: 7, GNP: 8, KO: 9, WIN: 10, TAUNT: 11,
};
export const NO_INPUT = Object.freeze({ mx: 0, mz: 0, blk: false, act: 0 });

// Normal sisi oktagon (bidang x-z). Sisi datar menghadap ±X, ±Z dan diagonal.
export const OCT_NORMALS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function angDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function turnToward(cur, target, maxStep) {
  const d = angDiff(cur, target);
  if (Math.abs(d) <= maxStep) return target;
  return cur + Math.sign(d) * maxStep;
}

const newStats = () => ({ thr: 0, lnd: 0, dmg: 0, td: 0, tda: 0, kd: 0, blk: 0, ctr: 0 });
const newRound = () => ({ thr: 0, lnd: 0, dmg: 0, td: 0, kd: 0 });

export function createFighter(defId, side) {
  const def = FIGHTER_MAP[defId] || FIGHTER_MAP.garuda;
  const f = {
    id: def.id, def,
    x: 0, z: 0, yaw: 0,
    hp: def.hp, st: def.st,
    s: S.IDLE, m: 0, t: 0, dur: 0, hit: 0,
    buf: 0, bufT: 0,
    kx: 0, kz: 0, daze: 0, down: 0, pw: 1,
    ddx: 0, ddz: 0, mvx: 0, mvz: 0,
    stats: newStats(), rs: newRound(),
  };
  placeInCorner(f, side);
  return f;
}

function placeInCorner(f, side) {
  f.x = side === 0 ? -ARENA.startGap / 2 : ARENA.startGap / 2;
  f.z = 0;
  f.yaw = side === 0 ? Math.PI / 2 : -Math.PI / 2;
}

export function createMatch(idA, idB) {
  return {
    tick: 0, phase: PH.INTRO, phaseT: 0, round: 1, clock: RULES.roundTicks,
    f: [createFighter(idA, 0), createFighter(idB, 1)],
    winner: -1, method: '', rounds: [], judges: null,
    finishRound: 0, finishTime: 0,
  };
}

export function cleanInput(i) {
  if (!i) return NO_INPUT;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, -1, 1) : 0);
  const act = Number.isInteger(i.act) && i.act >= 0 && i.act <= 8 ? i.act : 0;
  return { mx: n(i.mx), mz: n(i.mz), blk: !!i.blk, act };
}

function setState(f, s) {
  f.s = s;
  f.t = 0;
}
function toIdle(f) {
  f.s = S.IDLE;
  f.t = 0;
  f.m = 0;
  f.hit = 0;
}

export function staminaPower(st) {
  return RULES.minStaminaPower + (1 - RULES.minStaminaPower) * clamp(st / 35, 0, 1);
}

export const isLying = (f) => f.s === S.DOWN || f.s === S.KO;
const isSolid = (f) => f.s !== S.DOWN && f.s !== S.GNP && f.s !== S.KO;

function canAct(f) {
  if (f.s === S.IDLE || f.s === S.BLOCK) return true;
  if (f.s === S.ATTACK && f.hit === 1) return f.t >= moveTiming(f.def, f.m).cancel;
  return false;
}

function tryAction(f, inp, dx, dz) {
  const act = f.buf;
  if (!canAct(f)) return;
  f.buf = 0;
  f.bufT = 0;
  if (act >= ACT.JAB && act <= ACT.TD) {
    const mv = MOVES[act];
    f.pw = staminaPower(f.st);
    f.st = Math.max(0, f.st - mv.cost);
    setState(f, S.ATTACK);
    f.m = act;
    f.hit = 0;
    if (mv.type === 'grab') f.stats.tda++;
    else {
      f.stats.thr++;
      f.rs.thr++;
    }
  } else if (act === ACT.DODGE) {
    if (f.st < 6) return;
    f.st = Math.max(0, f.st - DODGE.cost);
    setState(f, S.DODGE);
    f.m = 0;
    let side = 0;
    if (Math.abs(inp.mz) > 0.3) side = Math.sign(inp.mz);
    else if (inp.mx > 0.3) side = 1;
    if (side !== 0) {
      f.ddx = dz * side;
      f.ddz = -dx * side;
    } else {
      f.ddx = -dx;
      f.ddz = -dz;
    }
  } else if (act === ACT.TAUNT) {
    if (f.s === S.IDLE) setState(f, S.TAUNT);
  }
}

/**
 * Update satu petarung selama satu tick (timer state, aksi, gerak, hadap).
 * Dipakai server (otoritas) dan klien (prediksi petarung sendiri).
 */
export function updateFighter(f, o, inp, fightOn) {
  const def = f.def;
  f.t++;

  let dx = o.x - f.x;
  let dz = o.z - f.z;
  let dist = Math.hypot(dx, dz);
  if (dist < 1e-4) {
    dx = Math.sin(f.yaw);
    dz = Math.cos(f.yaw);
  } else {
    dx /= dist;
    dz /= dist;
  }

  // buffer input aksi (9 tick) supaya tombol yang ditekan sedikit lebih awal tetap keluar
  if (fightOn && inp.act) {
    f.buf = inp.act;
    f.bufT = 9;
  } else if (f.bufT > 0 && --f.bufT === 0) f.buf = 0;

  // timer state
  switch (f.s) {
    case S.ATTACK:
      if (f.t >= moveTiming(def, f.m).total) toIdle(f);
      break;
    case S.HURT:
    case S.BSTUN:
      if (f.t >= f.dur) toIdle(f);
      break;
    case S.DODGE:
      if (f.t >= DODGE.ticks) toIdle(f);
      break;
    case S.DOWN:
      if (f.down === 2 && f.t >= f.dur) {
        setState(f, S.GETUP);
        f.down = 0;
        f.buf = 0;
      }
      break;
    case S.GETUP:
      if (f.t >= GETUP_TICKS) toIdle(f);
      break;
    case S.TAUNT:
      if (f.t >= TAUNT_TICKS) toIdle(f);
      break;
    default:
      break;
  }

  // tahan blok
  if (fightOn) {
    if (f.s === S.IDLE && inp.blk) setState(f, S.BLOCK);
    else if (f.s === S.BLOCK && !inp.blk) toIdle(f);
  } else if (f.s === S.BLOCK) toIdle(f);

  if (fightOn && f.buf) tryAction(f, inp, dx, dz);

  // gerak
  let vx = 0;
  let vz = 0;
  if (fightOn && (f.s === S.IDLE || f.s === S.BLOCK)) {
    let mx = inp.mx;
    let mz = inp.mz;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    const fwd = mx > 0 ? 2.5 : 2.05;
    const side = 2.15;
    const sp = def.speed * (f.s === S.BLOCK ? 0.45 : 1) * (f.st < 15 ? 0.82 : 1);
    // arah "masuk layar" untuk petarung ini = (dz, -dx)
    vx = (dx * mx * fwd + dz * mz * side) * sp;
    vz = (dz * mx * fwd - dx * mz * side) * sp;
  } else if (f.s === S.ATTACK) {
    const tm = moveTiming(def, f.m);
    if (f.m === ACT.TD && f.t >= tm.s - 8 && f.t < tm.s + tm.a) {
      const sp = 4.2 * def.speed;
      vx = dx * sp;
      vz = dz * sp;
    } else if ((f.m === ACT.CROSS || f.m === ACT.KICK) && f.t < tm.s) {
      vx = dx * 0.8;
      vz = dz * 0.8;
    }
  } else if (f.s === S.DODGE) {
    const k = Math.max(0, 1 - f.t / DODGE.ticks);
    const sp = DODGE.speed * def.speed * k;
    vx = f.ddx * sp;
    vz = f.ddz * sp;
  }
  f.mvx = vx;
  f.mvz = vz;
  f.x += (vx + f.kx) * DT;
  f.z += (vz + f.kz) * DT;
  f.kx *= 0.86;
  f.kz *= 0.86;
  if (Math.abs(f.kx) < 0.01) f.kx = 0;
  if (Math.abs(f.kz) < 0.01) f.kz = 0;

  // menghadap lawan
  let rate = 16;
  if (f.s === S.ATTACK) rate = f.t < moveTiming(def, f.m).s ? 5 : 0.6;
  else if (f.s === S.DOWN || f.s === S.KO || f.s === S.GNP || f.s === S.GETUP) rate = 0;
  if (rate > 0) f.yaw = turnToward(f.yaw, Math.atan2(dx, dz), rate * DT);

  // stamina & pusing
  let regen = 0;
  if (f.s === S.IDLE) regen = Math.hypot(vx, vz) > 0.2 ? 0.2 : 0.32;
  else if (f.s === S.BLOCK) regen = 0.06;
  else if (f.s === S.HURT || f.s === S.BSTUN) regen = 0.05;
  else if (f.s === S.TAUNT) regen = 0.45;
  f.st = clamp(f.st + regen * def.stRegen, 0, def.st);
  f.daze = Math.max(0, f.daze - RULES.dazeDecayPerTick);
}

export function clampArena(f) {
  const lim = ARENA.apothem - ARENA.radius;
  for (const [nx, nz] of OCT_NORMALS) {
    const p = f.x * nx + f.z * nz;
    if (p > lim) {
      f.x -= (p - lim) * nx;
      f.z -= (p - lim) * nz;
    }
  }
}

// Saat terbaring, badan memanjang ~1.8 m ke belakang. Jaga agar kepala tidak menembus pagar.
function clampLying(f) {
  const hx = f.x - Math.sin(f.yaw) * 1.8;
  const hz = f.z - Math.cos(f.yaw) * 1.8;
  const lim = ARENA.apothem - 0.25;
  let sx = 0;
  let sz = 0;
  for (const [nx, nz] of OCT_NORMALS) {
    const p = (hx + sx) * nx + (hz + sz) * nz;
    if (p > lim) {
      sx -= (p - lim) * nx;
      sz -= (p - lim) * nz;
    }
  }
  f.x += sx;
  f.z += sz;
  clampArena(f);
}

function resolveBodies(m) {
  const [a, b] = m.f;
  if (isSolid(a) && isSolid(b)) {
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    let d = Math.hypot(dx, dz);
    const minD = ARENA.radius * 2;
    if (d < minD) {
      if (d < 1e-4) {
        dx = Math.sin(a.yaw);
        dz = Math.cos(a.yaw);
        d = 1;
      } else {
        dx /= d;
        dz /= d;
      }
      const push = (minD - Math.min(d, minD)) / 2;
      a.x -= dx * push;
      a.z -= dz * push;
      b.x += dx * push;
      b.z += dz * push;
    }
  }
  for (const f of m.f) {
    if (isLying(f)) clampLying(f);
    else if (f.s !== S.GNP) clampArena(f);
  }
}

function doKO(m, wi, method, ev) {
  const w = m.f[wi];
  const l = m.f[1 - wi];
  setState(l, S.KO);
  l.hp = 0;
  l.down = 0;
  if (w.s === S.GNP) toIdle(w);
  m.phase = PH.KO;
  m.phaseT = 0;
  m.winner = wi;
  m.method = method;
  m.finishRound = m.round;
  m.finishTime = RULES.roundTicks - m.clock;
  recordRound(m);
  clampLying(l);
  ev.push({ k: 'ko', w: wi, method });
}

function applyHit(m, r, ev) {
  const { i, a, b, mv } = r;
  a.hit = 1;
  if (mv.type === 'grab') {
    setState(b, S.DOWN);
    b.down = 1;
    b.dur = 0;
    b.daze = 0;
    b.kx = b.kz = 0;
    b.buf = 0;
    a.yaw = Math.atan2(r.dx, r.dz);
    b.yaw = Math.atan2(-r.dx, -r.dz);
    b.x += r.dx * 0.25;
    b.z += r.dz * 0.25;
    clampLying(b);
    setState(a, S.GNP);
    a.dur = GNP.dur;
    a.kx = a.kz = 0;
    a.x = b.x - r.dx * 0.5;
    a.z = b.z - r.dz * 0.5;
    a.stats.td++;
    a.rs.td++;
    ev.push({ k: 'td', a: i });
    return;
  }
  const blocked = b.s === S.BLOCK || b.s === S.BSTUN;
  const counter = !blocked && b.s === S.ATTACK && b.t < moveTiming(b.def, b.m).s;
  const typeMul = mv.type === 'kick' ? a.def.kickMul : a.def.punchMul;
  let dmg = mv.dmg * a.def.power * typeMul * a.pw;
  if (counter) dmg *= a.def.counterMul;
  if (blocked) dmg *= 0.12;
  dmg = Math.round(dmg * 10) / 10;
  b.hp = blocked ? Math.max(1, b.hp - dmg) : Math.max(0, b.hp - dmg);
  a.stats.dmg += dmg;
  a.rs.dmg += dmg;
  let kd = 0;
  let gb = 0;
  if (blocked) {
    b.stats.blk++;
    b.st -= mv.dmg * 1.3;
    if (b.st <= 0) {
      b.st = 0;
      setState(b, S.HURT);
      b.dur = 50;
      gb = 1;
    } else {
      setState(b, S.BSTUN);
      b.dur = 6 + Math.round(mv.dmg * 0.8);
    }
    b.kx += r.dx * mv.push * 0.6;
    b.kz += r.dz * mv.push * 0.6;
  } else {
    a.stats.lnd++;
    a.rs.lnd++;
    if (counter) a.stats.ctr++;
    b.daze += dmg * (mv.heavy ? 1.4 : 1) + (counter ? 8 : 0);
    b.kx += r.dx * mv.push;
    b.kz += r.dz * mv.push;
    if (b.hp > 0 && b.daze >= RULES.dazeLimit && b.hp <= b.def.hp * RULES.koThreshold) {
      // knockdown saat sudah babak belur = KO
      b.hp = 0;
      a.stats.kd++;
      a.rs.kd++;
      kd = 1;
    } else if (b.hp > 0 && b.daze >= RULES.dazeLimit) {
      kd = 1;
      b.daze = 0;
      setState(b, S.DOWN);
      b.down = 2;
      b.dur = KD_DOWN_TICKS;
      b.buf = 0;
      a.stats.kd++;
      a.rs.kd++;
    } else if (b.hp > 0) {
      setState(b, S.HURT);
      b.dur = mv.stun + (counter ? 6 : 0);
    }
  }
  b.m = 0;
  ev.push({ k: 'hit', a: i, mv: a.m, dmg, blk: blocked ? 1 : 0, ctr: counter ? 1 : 0, kd, gb });
  if (b.hp <= 0) doKO(m, i, 'KO', ev);
}

function resolveHits(m, ev) {
  const res = [];
  for (let i = 0; i < 2; i++) {
    const a = m.f[i];
    const b = m.f[1 - i];
    if (a.s !== S.ATTACK || a.hit) continue;
    const tm = moveTiming(a.def, a.m);
    if (a.t < tm.s || a.t >= tm.s + tm.a) continue;
    const mv = MOVES[a.m];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz) || 1e-4;
    if (dist > mv.range + a.def.reach) continue;
    if (Math.abs(angDiff(a.yaw, Math.atan2(dx, dz))) > mv.arc) continue;
    if (b.s === S.DOWN || b.s === S.GETUP || b.s === S.KO || b.s === S.GNP) continue;
    if (b.s === S.DODGE && b.t >= DODGE.invFrom && b.t <= DODGE.invTo + b.def.dodgeInvBonus) {
      a.hit = 2;
      ev.push({ k: 'evade', i: 1 - i });
      continue;
    }
    res.push({ i, a, b, mv, dx: dx / dist, dz: dz / dist });
  }
  if (res.length === 2) {
    const g0 = res[0].mv.type === 'grab';
    const g1 = res[1].mv.type === 'grab';
    if (g0 && !g1) res.shift();
    else if (g1 && !g0) res.pop();
    else if (g0 && g1) {
      // dua-duanya shoot bersamaan: saling dorong lepas
      for (const r of res) {
        setState(r.a, S.HURT);
        r.a.dur = 18;
        r.a.kx -= r.dx * 2;
        r.a.kz -= r.dz * 2;
      }
      ev.push({ k: 'clash' });
      return;
    }
  }
  for (const r of res) {
    if (m.phase !== PH.FIGHT) break;
    applyHit(m, r, ev);
  }
}

function resolveGnp(m, ev, inputs) {
  for (let i = 0; i < 2; i++) {
    const a = m.f[i];
    const b = m.f[1 - i];
    if (a.s !== S.GNP) continue;
    const bi = inputs[1 - i];
    if (bi && bi.act) a.dur = Math.max(a.t + 8, a.dur - GNP.mashCut);
    if (GNP.hits.includes(a.t) && a.t < a.dur) {
      const dmg = Math.round(GNP.dmg * a.def.power * a.def.gnpMul * 10) / 10;
      b.hp = Math.max(0, b.hp - dmg);
      a.stats.dmg += dmg;
      a.rs.dmg += dmg;
      a.stats.lnd++;
      a.rs.lnd++;
      ev.push({ k: 'gnp', a: i, dmg });
      if (b.hp <= 0) {
        doKO(m, i, 'TKO', ev);
        return;
      }
    }
    if (a.t >= a.dur) standUp(a, b, ev, 1 - i);
  }
}

function standUp(a, b, ev, bi) {
  toIdle(a);
  setState(b, S.GETUP);
  b.down = 0;
  b.buf = 0;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz) || 1;
  a.x = b.x - (dx / d) * 1.25;
  a.z = b.z - (dz / d) * 1.25;
  clampArena(a);
  if (ev) ev.push({ k: 'escape', i: bi });
}

function recordRound(m) {
  m.rounds.push([{ ...m.f[0].rs }, { ...m.f[1].rs }]);
  m.f[0].rs = newRound();
  m.f[1].rs = newRound();
}

function resetForRound(m) {
  m.f.forEach((f, side) => {
    placeInCorner(f, side);
    toIdle(f);
    f.down = 0;
    f.kx = f.kz = 0;
    f.buf = f.bufT = 0;
    f.daze = 0;
    f.st = f.def.st;
    f.hp = Math.min(f.def.hp, f.hp + f.def.hp * RULES.recoverBetweenRounds);
  });
}

// Tiga juri dengan "selera" berbeda — sistem poin 10-9 ala MMA.
const JUDGES = [
  (r) => r.dmg + 12 * r.kd + 4 * r.td,
  (r) => r.dmg * 0.7 + 12 * r.kd + 8 * r.td + r.lnd * 0.3,
  (r) => r.dmg * 0.5 + 10 * r.kd + 5 * r.td + r.lnd * 1.2,
];

function decide(m) {
  const cards = JUDGES.map(() => [0, 0]);
  for (const [r0, r1] of m.rounds) {
    JUDGES.forEach((J, j) => {
      const s0 = J(r0);
      const s1 = J(r1);
      let p0 = 10;
      let p1 = 10;
      if (Math.abs(s0 - s1) >= 1.5) {
        if (s0 > s1) p1 = r0.kd >= 2 || s0 - s1 > 40 ? 8 : 9;
        else p0 = r1.kd >= 2 || s1 - s0 > 40 ? 8 : 9;
      }
      cards[j][0] += p0;
      cards[j][1] += p1;
    });
  }
  let w0 = 0;
  let w1 = 0;
  let dr = 0;
  for (const [a, b] of cards) {
    if (a > b) w0++;
    else if (b > a) w1++;
    else dr++;
  }
  m.judges = cards;
  m.finishRound = m.round;
  m.finishTime = RULES.roundTicks;
  if (w0 >= 2 || w1 >= 2) {
    m.winner = w0 >= 2 ? 0 : 1;
    const wins = Math.max(w0, w1);
    m.method = wins === 3 ? 'UD' : dr === 1 ? 'MD' : 'SD';
  } else {
    m.winner = -1;
    m.method = 'DRAW';
  }
}

function phaseLogic(m, ev) {
  switch (m.phase) {
    case PH.INTRO:
      if (m.phaseT >= (m.round === 1 ? RULES.firstIntroTicks : RULES.introTicks)) {
        m.phase = PH.FIGHT;
        m.phaseT = 0;
        ev.push({ k: 'fight', r: m.round });
      }
      break;
    case PH.FIGHT:
      if (--m.clock <= 0) {
        m.clock = 0;
        m.phase = PH.ROUNDEND;
        m.phaseT = 0;
        for (let i = 0; i < 2; i++) {
          if (m.f[i].s === S.GNP) standUp(m.f[i], m.f[1 - i], null, 1 - i);
        }
        recordRound(m);
        ev.push({ k: 'bell', r: m.round });
      }
      break;
    case PH.ROUNDEND:
      if (m.phaseT >= RULES.roundEndTicks) {
        if (m.round < RULES.rounds) {
          m.phase = PH.BREAK;
          m.phaseT = 0;
          resetForRound(m);
          ev.push({ k: 'break', r: m.round });
        } else {
          decide(m);
          m.phase = PH.OVER;
          m.phaseT = 0;
          ev.push({ k: 'over' });
        }
      }
      break;
    case PH.BREAK:
      if (m.phaseT >= RULES.breakTicks) {
        m.round++;
        m.clock = RULES.roundTicks;
        m.phase = PH.INTRO;
        m.phaseT = 0;
        ev.push({ k: 'round', r: m.round });
      }
      break;
    case PH.KO:
      if (m.phaseT === 50) {
        const w = m.f[m.winner];
        if (w && w.s !== S.KO) {
          setState(w, S.WIN);
          w.m = 0;
        }
      }
      if (m.phaseT >= RULES.koTicks) {
        m.phase = PH.OVER;
        m.phaseT = 0;
        ev.push({ k: 'over' });
      }
      break;
    default:
      break;
  }
}

/** Maju satu tick. inputs = [inputP0, inputP1]. Mengembalikan daftar event tick ini. */
export function stepMatch(m, inputs) {
  const ev = [];
  if (m.phase === PH.OVER) return ev;
  m.tick++;
  m.phaseT++;
  const fightOn = m.phase === PH.FIGHT;
  const ins = [cleanInput(inputs && inputs[0]), cleanInput(inputs && inputs[1])];
  for (let i = 0; i < 2; i++) {
    updateFighter(m.f[i], m.f[1 - i], fightOn ? ins[i] : NO_INPUT, fightOn);
  }
  resolveBodies(m);
  if (fightOn) {
    resolveHits(m, ev);
    if (m.phase === PH.FIGHT) resolveGnp(m, ev, ins);
  }
  phaseLogic(m, ev);
  return ev;
}

/** Hentikan pertandingan karena salah satu pemain keluar (walk over). */
export function forfeit(m, leaverIdx) {
  if (m.phase === PH.OVER) return;
  m.winner = 1 - leaverIdx;
  m.method = 'WO';
  m.finishRound = m.round;
  m.finishTime = RULES.roundTicks - m.clock;
  m.phase = PH.OVER;
}

/** Prediksi satu tick untuk petarung sendiri di klien (tanpa resolusi pukulan). */
export function predictStep(f, opp, inp, fightOn) {
  updateFighter(f, opp, fightOn ? inp : NO_INPUT, fightOn);
  if (isSolid(f) && isSolid(opp)) {
    const dx = f.x - opp.x;
    const dz = f.z - opp.z;
    const d = Math.hypot(dx, dz);
    const minD = ARENA.radius * 2;
    if (d < minD && d > 1e-4) {
      f.x += (dx / d) * (minD - d);
      f.z += (dz / d) * (minD - d);
    }
  }
  if (isLying(f)) clampLying(f);
  else if (f.s !== S.GNP) clampArena(f);
}

export function matchResult(m) {
  return {
    winner: m.winner,
    method: m.method,
    round: m.finishRound || m.round,
    time: m.finishTime,
    judges: m.judges,
    stats: m.f.map((f) => ({ ...f.stats, hp: Math.round(f.hp), maxHp: f.def.hp })),
  };
}
