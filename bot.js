// ============================================================================
//  DUEL OKTAGON — AI lawan (bot). Menghasilkan input seperti pemain manusia,
//  dengan waktu reaksi terbatas sehingga bisa dikalahkan.
// ============================================================================
import { ARENA, MOVES, ACT, moveTiming } from './config.js';
import { PH, S, OCT_NORMALS } from './sim.js';

export const BOT_LEVELS = [
  { name: 'Mudah',  react: 24, think: 16, blockP: 0.22, dodgeP: 0.05, aggr: 0.35, combo: 0.15, mash: 0.08, punish: 0.15, tdP: 0.05 },
  { name: 'Sedang', react: 15, think: 10, blockP: 0.48, dodgeP: 0.10, aggr: 0.55, combo: 0.45, mash: 0.25, punish: 0.50, tdP: 0.08 },
  { name: 'Sulit',  react: 9,  think: 6,  blockP: 0.70, dodgeP: 0.18, aggr: 0.70, combo: 0.70, mash: 0.55, punish: 0.85, tdP: 0.10 },
];

function weighted(R, opts) {
  let tot = 0;
  for (const o of opts) tot += o[0];
  let r = R() * tot;
  for (const o of opts) {
    r -= o[0];
    if (r <= 0) return o[1];
  }
  return opts[opts.length - 1][1];
}

export class Bot {
  constructor(level = 1, rng = Math.random) {
    this.p = BOT_LEVELS[Math.max(0, Math.min(2, level | 0))];
    this.rng = rng;
    this.hist = [];
    this.plan = [];
    this.planWait = 0;
    this.planAge = 0;
    this.blockHold = 0;
    this.strafe = rng() < 0.5 ? 1 : -1;
    this.strafeT = 0;
    this.thinkT = 0;
    this.move = { mx: 0, mz: 0 };
    this.reacted = -1;
    this.oppBlocks = 0;
  }

  pickCombo(d) {
    const R = this.rng;
    const c = this.p.combo;
    if (d < 1.22 && R() < this.p.tdP + Math.min(0.25, this.oppBlocks * 0.03)) return [ACT.TD];
    if (d > 1.36) return [ACT.KICK];
    if (d > 1.14) {
      return weighted(R, [
        [0.25, [ACT.JAB]],
        [0.3 * c + 0.05, [ACT.JAB, ACT.CROSS]],
        [0.12 * c, [ACT.JAB, ACT.JAB, ACT.CROSS]],
        [0.12 * c, [ACT.JAB, ACT.CROSS, ACT.HOOK]],
        [0.15, [ACT.CROSS]],
        [0.15, [ACT.KICK]],
      ]);
    }
    return weighted(R, [
      [0.2, [ACT.HOOK]],
      [0.15, [ACT.UPPER]],
      [0.2 * c + 0.05, [ACT.CROSS, ACT.HOOK]],
      [0.12, [ACT.JAB, ACT.UPPER]],
      [0.12 * c, [ACT.UPPER, ACT.HOOK]],
      [0.2, [ACT.JAB, ACT.CROSS]],
    ]);
  }

  think(m, me) {
    const f = m.f[me];
    const o = m.f[1 - me];
    const P = this.p;
    const R = this.rng;
    this.hist.push({ s: o.s, m: o.m, t: o.t, tick: m.tick });
    if (this.hist.length > 48) this.hist.shift();
    const seen = this.hist[Math.max(0, this.hist.length - 1 - P.react)];
    const inp = { mx: 0, mz: 0, blk: false, act: 0 };

    if (m.phase !== PH.FIGHT) {
      this.plan.length = 0;
      this.blockHold = 0;
      return inp;
    }
    if (o.s === S.BSTUN && o.t === 1) this.oppBlocks++;

    const dx = o.x - f.x;
    const dz = o.z - f.z;
    const d = Math.hypot(dx, dz) || 1e-4;

    // ditindih (ground & pound): tekan tombol cepat untuk lolos
    if (f.s === S.DOWN) {
      if (f.down === 1 && R() < P.mash) inp.act = ACT.JAB;
      return inp;
    }

    // reaksi terhadap serangan lawan yang "terlihat" (tertunda sesuai level)
    if (seen.s === S.ATTACK && seen.m) {
      const tm = moveTiming(o.def, seen.m);
      const startTick = seen.tick - seen.t;
      if (seen.t < tm.s && this.reacted !== startTick && d < MOVES[seen.m].range + o.def.reach + 0.35) {
        this.reacted = startTick;
        const r = R();
        if (seen.m === ACT.TD) {
          if (r < P.punish) {
            this.plan = [ACT.JAB];
            this.planWait = 0;
            this.planAge = 0;
          } else if (r < P.punish + P.dodgeP * 2) inp.act = ACT.DODGE;
        } else if (r < P.blockP) {
          this.blockHold = 14 + ((R() * 12) | 0);
        } else if (r < P.blockP + P.dodgeP) {
          inp.act = ACT.DODGE;
          inp.mz = R() < 0.5 ? 1 : -1;
        }
      }
      // hukum lawan yang sedang recovery setelah serangan berat meleset
      const remaining = tm.total - seen.t - P.react;
      if (seen.t >= tm.s + tm.a && MOVES[seen.m].heavy && remaining > 10 && d < 1.3 && this.plan.length === 0 && R() < P.punish * 0.25) {
        this.plan = [d < 1.1 ? ACT.HOOK : ACT.CROSS];
        this.planWait = 0;
        this.planAge = 0;
        this.blockHold = 0;
      }
    }

    if (this.blockHold > 0) {
      this.blockHold--;
      inp.blk = true;
      inp.mx = -0.15;
      return inp;
    }

    if (f.s !== S.IDLE && f.s !== S.BLOCK && f.s !== S.ATTACK) {
      inp.mx = this.move.mx;
      inp.mz = this.move.mz;
      return inp;
    }

    // jalankan rencana kombo
    if (this.plan.length) {
      this.planAge++;
      if (f.s === S.ATTACK && f.hit === 0) {
        const tm = moveTiming(f.def, f.m);
        if (f.t >= tm.s + tm.a) this.plan.length = 0; // meleset: batalkan kombo
      } else if (f.s === S.ATTACK && f.hit === 2) this.plan.length = 0;
    }
    if (this.plan.length) {
      const next = this.plan[0];
      const inCombo = f.s === S.ATTACK;
      const reach = MOVES[next].range + f.def.reach - 0.05;
      if (!inCombo && d > reach) {
        inp.mx = 1;
        if (this.planAge > 45) this.plan.length = 0;
        return inp;
      }
      if (this.planWait > 0) this.planWait--;
      else if (f.s === S.IDLE || f.s === S.BLOCK || (f.s === S.ATTACK && f.hit === 1 && f.t >= moveTiming(f.def, f.m).cancel - 3)) {
        inp.act = this.plan.shift();
        this.planWait = 3;
        this.planAge = 0;
        return inp;
      }
    }

    // keputusan periodik: jarak, gerak samping, serang
    if (--this.thinkT <= 0) {
      this.thinkT = P.think + ((R() * P.think) | 0);
      // dekat pagar? geser ke arah tengah
      let fence = 0;
      for (const [nx, nz] of OCT_NORMALS) fence = Math.max(fence, f.x * nx + f.z * nz);
      if (fence > ARENA.apothem - 1.1) {
        const px = dz / d;
        const pz = -dx / d;
        this.strafe = px * -f.x + pz * -f.z >= 0 ? 1 : -1;
        this.strafeT = 4;
      } else if (--this.strafeT <= 0) {
        this.strafe = -this.strafe;
        this.strafeT = 3 + ((R() * 5) | 0);
      }
      const tired = f.st < 22;
      if (tired) {
        this.move.mx = d < 2.4 ? -0.9 : 0.1;
        this.move.mz = this.strafe;
        if (d < 1.6 && R() < 0.4) this.blockHold = 20;
      } else if (d > 1.62) {
        this.move.mx = 1;
        this.move.mz = R() < 0.3 ? this.strafe * 0.6 : 0;
      } else {
        if (this.plan.length === 0 && R() < P.aggr) {
          this.plan = this.pickCombo(d);
          this.planWait = 0;
          this.planAge = 0;
        }
        const r = R();
        this.move.mx = r < 0.4 ? 0.35 : r < 0.75 ? -0.35 : 0;
        this.move.mz = R() < 0.5 ? this.strafe * 0.8 : 0;
      }
      if (!tired && d > 2.6 && f.hp > o.hp + 20 && R() < 0.05) inp.act = ACT.TAUNT;
    }
    inp.mx = this.move.mx;
    inp.mz = this.move.mz;
    return inp;
  }
}
