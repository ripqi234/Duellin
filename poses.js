// ============================================================================
//  DUEL OKTAGON — pose prosedural untuk setiap state petarung.
//  Semua posisi tangan/kaki dalam "ruang badan" (body space): sumbu +Z ke arah
//  lawan, +X sisi kiri petarung, +Y ke atas. Pose dihitung dari state simulasi
//  (state, gerakan, waktu tick), jadi animasi selalu sinkron dengan server.
// ============================================================================
import { ACT, DODGE, GETUP_TICKS, GNP, moveTiming } from '../shared/config.js';
import { S } from '../shared/sim.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const E = {
  outQ: (t) => 1 - (1 - t) * (1 - t),
  inQ: (t) => t * t,
  inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outC: (t) => 1 - Math.pow(1 - t, 3),
};
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function bez(a, c, b, t) {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1], u * u * a[2] + 2 * u * t * c[2] + t * t * b[2]];
}

const GUARD_L = [0.14, 1.46, 0.32];
const GUARD_R = [-0.05, 1.49, 0.2];
const STANCE_RF = [-0.15, 0.085, -0.21];

export function basePose(time, fv) {
  const tired = fv.st < 28 ? 1 - fv.st / 28 : 0;
  const bob = Math.sin(time * 7.2) * 0.011;
  const breathe = Math.sin(time * (3 + tired * 4)) * (0.012 + tired * 0.025);
  const drop = tired * 0.1;
  const p = {
    k: 14, footK: 16,
    bodyRx: 0, bodyRy: 0, bodyRz: 0, bodyY: 0, bodyZ: 0,
    hipsX: 0, hipsY: 0.925 + bob, hipsZ: 0,
    hipsRx: 0.05, hipsRy: -0.42, hipsRz: 0,
    spineRx: 0.1 + tired * 0.1, spineRy: 0.12, spineRz: 0,
    chestRx: 0.05 - breathe, chestRy: 0.1, chestRz: 0,
    neckRx: -0.05, neckRy: 0.1, neckRz: 0,
    headRx: -0.04 - tired * 0.05, headRy: 0.12, headRz: 0,
    lh: [GUARD_L[0], GUARD_L[1] + bob - drop, GUARD_L[2]],
    rh: [GUARD_R[0], GUARD_R[1] + bob - drop, GUARD_R[2]],
    le: [0.55, -1, -0.15], re: [-0.55, -1, -0.15],
    lf: null, rf: null,
    lk: [0.35, 0, 1], rk: [-0.35, 0, 1],
    lfp: 0, rfp: 0, lfy: -0.2, rfy: -0.75,
  };
  if (fv.daze > 20) {
    const w = clamp01((fv.daze - 20) / 16);
    p.hipsRz += Math.sin(time * 5.3) * 0.07 * w;
    p.headRz += Math.sin(time * 4.1) * 0.14 * w;
    p.headRx += 0.1 * w;
    p.lh[1] -= 0.07 * w;
    p.rh[1] -= 0.07 * w;
    p.hipsY -= 0.03 * w;
  }
  return p;
}

/** Fase serangan: wind-up -> dorong -> aktif -> kembali. */
function phases(t, tm) {
  const S0 = tm.s;
  const c = Math.max(1, S0 * 0.4);
  if (t < c) {
    const w = E.outQ(clamp01(t / c));
    return { stage: 0, u: w, amt: -0.3 * w };
  }
  if (t < S0) {
    const d = clamp01((t - c) / (S0 - c));
    return { stage: 1, u: E.inOut(d), amt: -0.3 + 1.3 * E.inOut(d) };
  }
  if (t < S0 + tm.a) return { stage: 2, u: 1, amt: 1 };
  const r = E.inOut(clamp01((t - S0 - tm.a) / tm.r));
  return { stage: 3, u: r, amt: 1 - r };
}
function path(ph, G, C, M, T) {
  switch (ph.stage) {
    case 0: return lerp3(G, C, ph.u);
    case 1: return bez(C, M, T, ph.u);
    case 2: return T.slice();
    default: return lerp3(T, G, ph.u);
  }
}

function faceTarget(ctx) {
  const h = ctx.oppHead || [0, 1.62, 1.15];
  return [h[0], h[1] - 0.02, h[2] - 0.07];
}

function strike(p, fv, ctx) {
  const tm = moveTiming(fv.def, fv.m);
  const t = fv.t;
  const ph = phases(t, tm);
  const a = Math.max(0, ph.amt);
  p.k = 38;
  switch (fv.m) {
    case ACT.JAB: {
      const T = faceTarget(ctx);
      const G = p.lh;
      const C = [G[0] + 0.02, G[1] - 0.02, G[2] - 0.05];
      p.lh = path(ph, G, C, lerp3(C, T, 0.5), T);
      p.le = [0.3, -1, 0.05];
      p.chestRy -= 0.32 * a;
      p.headRy += 0.18 * a;
      p.spineRx += 0.07 * a;
      p.hipsZ += 0.06 * a;
      p.lfp += 0.05 * a;
      break;
    }
    case ACT.CROSS: {
      const T = faceTarget(ctx);
      const G = p.rh;
      const C = [G[0] - 0.02, G[1] - 0.03, G[2] - 0.04];
      p.rh = path(ph, G, C, lerp3(C, T, 0.5), T);
      p.re = [-0.3, -1, 0.0];
      p.lh = lerp3(p.lh, [0.08, 1.52, 0.2], a);
      p.hipsRy += 0.6 * a + 0.12 * Math.min(0, ph.amt);
      p.chestRy += 0.28 * a;
      p.headRy -= 0.38 * a;
      p.spineRx += 0.1 * a;
      p.hipsZ += 0.1 * a;
      p.hipsY -= 0.02 * a;
      p.rfy += 0.55 * a;
      p.rfp += 0.35 * a;
      break;
    }
    case ACT.HOOK: {
      const T = faceTarget(ctx);
      T[0] += 0.05;
      const G = p.lh;
      const C = [0.3, 1.44, 0.22];
      const M = [0.62, 1.52, T[2] * 0.55];
      p.lh = path(ph, G, C, M, T);
      const ew = ph.stage === 0 ? ph.u : ph.stage === 3 ? 1 - ph.u : 1;
      p.le = lerp3([0.55, -1, -0.15], [1, 0.45, -0.25], ew);
      p.chestRy += -0.3 * Math.max(0, -ph.amt / 0.3) + 0.55 * a;
      p.hipsRy += 0.3 * a;
      p.headRy -= 0.25 * a;
      p.spineRz += -0.12 * a;
      p.hipsY -= 0.03 * ew;
      p.lfy += 0.5 * a;
      p.lfp += 0.2 * a;
      break;
    }
    case ACT.UPPER: {
      const T = faceTarget(ctx);
      T[1] -= 0.08;
      T[2] -= 0.02;
      const G = p.rh;
      const C = [-0.1, 1.1, 0.3];
      const M = [-0.04, 1.15, T[2] * 0.85];
      p.rh = path(ph, G, C, M, T);
      p.re = [-0.25, -1, 0.35];
      p.lh = lerp3(p.lh, [0.08, 1.52, 0.2], a);
      const dip = ph.stage === 0 ? ph.u : ph.stage === 1 ? 1 - ph.u : 0;
      p.hipsY += -0.08 * dip + 0.04 * a;
      p.spineRx += 0.12 * dip - 0.08 * a;
      p.hipsRy += 0.45 * a;
      p.chestRy += 0.2 * a;
      p.headRy -= 0.32 * a;
      p.rfy += 0.45 * a;
      p.rfp += 0.3 * a;
      break;
    }
    case ACT.KICK: {
      const oc = ctx.oppChest || [0, 1.3, 1.2];
      const K = [oc[0] - 0.1, Math.max(1.0, oc[1] - 0.08), oc[2] - 0.22];
      const G = STANCE_RF;
      const C = [-0.42, 0.62, 0.08];
      const M = [-0.6, 1.05, K[2] * 0.55];
      let foot;
      if (ph.stage === 0) foot = lerp3(G, C, ph.u);
      else if (ph.stage === 1) foot = bez(C, M, K, ph.u);
      else if (ph.stage === 2) foot = K.slice();
      else foot = ph.u < 0.5 ? lerp3(K, C, ph.u * 2) : lerp3(C, G, (ph.u - 0.5) * 2);
      const lift = ph.stage === 3 ? 1 - ph.u : 1;
      p.rf = foot;
      p.footK = 40;
      p.rk = [-0.8, 0.5, 0.45];
      p.rfp = 0.9 * a;
      p.rfy = -0.75 + 0.6 * a;
      p.hipsRy += 1.35 * a;
      p.hipsRx -= 0.1 * a;
      p.spineRz -= 0.42 * a;
      p.spineRx -= 0.12 * a;
      p.spineRy -= 0.35 * a;
      p.headRy -= 0.55 * a;
      p.headRz += 0.3 * a;
      p.hipsY += 0.03 * a;
      p.hipsZ += 0.04 * a;
      p.hipsX += 0.05 * a;
      p.rh = lerp3(p.rh, [-0.38, 1.08, -0.22], a);
      p.lh = lerp3(p.lh, [0.06, 1.55, 0.26], a);
      p.lfy -= 1.2 * a;
      p.lfp += 0.25 * a;
      if (lift < 0.02) p.rf = null;
      break;
    }
    case ACT.TD: {
      const S0 = tm.s;
      let low;
      let lunge;
      if (t < S0 - 8) {
        low = E.outQ(clamp01(t / Math.max(1, S0 - 8)));
        lunge = 0;
      } else if (t < S0 + tm.a) {
        low = 1;
        lunge = E.outQ(clamp01((t - (S0 - 8)) / 10));
      } else {
        const r = E.inOut(clamp01((t - S0 - tm.a) / tm.r));
        low = 1 - r;
        lunge = 1 - r;
      }
      p.k = 26;
      p.hipsY = lerp(p.hipsY, 0.64, low) - 0.05 * lunge;
      p.hipsZ += 0.26 * lunge;
      p.hipsRy = lerp(p.hipsRy, -0.1, low);
      p.spineRx = lerp(p.spineRx, 0.55, low) + 0.22 * lunge;
      p.chestRx += 0.1 * low;
      p.spineRy *= 1 - low;
      p.chestRy *= 1 - low;
      p.neckRx -= 0.35 * low;
      p.headRx -= 0.25 * low;
      p.headRy *= 1 - low;
      p.neckRy *= 1 - low;
      p.lh = lerp3(lerp3(p.lh, [0.19, 1.16, 0.45], low), [0.22, 0.9, 0.78], lunge);
      p.rh = lerp3(lerp3(p.rh, [-0.19, 1.16, 0.45], low), [-0.22, 0.9, 0.78], lunge);
      p.le = [0.8, -0.6, -0.2];
      p.re = [-0.8, -0.6, -0.2];
      p.lk = [0.3, -0.3, 1];
      p.rk = [-0.3, -0.3, 1];
      break;
    }
    default:
      break;
  }
}

function blockPose(p, time) {
  p.k = 24;
  p.lh = [0.085, 1.61, 0.22];
  p.rh = [-0.075, 1.62, 0.2];
  p.le = [0.25, -1, 0.1];
  p.re = [-0.25, -1, 0.1];
  p.hipsY -= 0.035;
  p.spineRx += 0.12;
  p.neckRx += 0.1;
  p.headRx += 0.12;
  p.hipsRy = -0.32;
}

function hurtPose(p, fv, ctx, time) {
  const t = fv.t;
  const dur = Math.max(6, fv.dur || 16);
  const w = t < 4 ? E.outQ(t / 4) : clamp01(1 - (t - 4) / (dur - 4));
  const hk = ctx.hurt || { mv: ACT.JAB, gb: 0 };
  p.k = 30;
  if (hk.gb) {
    // guard pecah: limbung
    const sway = Math.sin(time * 6) * 0.08;
    p.hipsY -= 0.08 * w;
    p.spineRx += 0.25 * w;
    p.headRx += 0.35 * w;
    p.hipsRz += sway * w;
    p.lh = lerp3(p.lh, [0.25, 1.15, 0.2], w);
    p.rh = lerp3(p.rh, [-0.25, 1.15, 0.15], w);
    return;
  }
  const side = ctx.hurtSide || 1;
  switch (hk.mv) {
    case ACT.HOOK:
      p.headRy += 0.6 * w * side;
      p.headRz += 0.25 * w * side;
      p.neckRy += 0.2 * w * side;
      p.spineRz += 0.14 * w * side;
      p.chestRy += 0.15 * w * side;
      break;
    case ACT.UPPER:
      p.headRx -= 0.65 * w;
      p.neckRx -= 0.25 * w;
      p.spineRx -= 0.22 * w;
      p.hipsY += 0.02 * w;
      break;
    case ACT.KICK:
      p.spineRz += 0.35 * w;
      p.hipsX -= 0.07 * w;
      p.chestRz += 0.15 * w;
      p.headRz += 0.2 * w;
      p.lh = lerp3(p.lh, [0.3, 1.25, 0.12], w);
      break;
    default:
      p.headRx -= 0.42 * w;
      p.neckRx -= 0.16 * w;
      p.spineRx -= 0.14 * w;
      break;
  }
  p.lh = lerp3(p.lh, [p.lh[0] + 0.1, p.lh[1] - 0.12, p.lh[2] - 0.05], w);
  p.rh = lerp3(p.rh, [p.rh[0] - 0.1, p.rh[1] - 0.12, p.rh[2] - 0.03], w);
  p.hipsZ -= 0.05 * w;
}

function lyingBase(p) {
  p.bodyRx = -Math.PI / 2;
  p.bodyY = 0.12;
  p.hipsY = 0.93;
  p.hipsX = 0;
  p.hipsZ = 0;
  p.hipsRx = 0;
  p.hipsRy = 0;
  p.hipsRz = 0;
  p.spineRx = 0;
  p.spineRy = 0;
  p.spineRz = 0;
  p.chestRx = 0;
  p.chestRy = 0;
  p.chestRz = 0;
  p.neckRx = 0;
  p.neckRy = 0;
  p.neckRz = 0;
  p.headRx = 0;
  p.headRy = 0;
  p.headRz = 0;
  p.lf = [0.2, 0.08, -0.03];
  p.rf = [-0.2, 0.08, -0.03];
  p.lk = [0.15, 0, 1];
  p.rk = [-0.15, 0, 1];
  p.lfp = -0.6;
  p.rfp = -0.6;
  p.lfy = 0.25;
  p.rfy = -0.25;
  p.footK = 30;
}

function fallPose(p, fv, time, fallTicks, kind) {
  const t = fv.t;
  const f = clamp01(t / fallTicks);
  const g = E.inQ(f);
  // lutut lemas dulu, lalu jatuh ke belakang
  const buckle = clamp01(t / 6);
  const stand = { ...p, lh: p.lh, rh: p.rh };
  lyingBase(p);
  p.k = 45;
  const bounce = f >= 1 ? Math.sin((t - fallTicks) * 0.7) * Math.exp(-(t - fallTicks) * 0.25) * 0.05 : 0;
  p.bodyRx = -Math.PI / 2 * g + bounce;
  p.bodyY = 0.12 * g;
  p.hipsY = lerp(stand.hipsY - 0.12 * buckle, 0.93, g);
  if (kind === 'ko') {
    p.lh = lerp3([0.3, 1.55, 0.25], [0.55, 1.5, -0.04], g);
    p.rh = lerp3([-0.3, 1.55, 0.25], [-0.6, 1.42, -0.04], g);
    p.le = [1, 0, -0.3];
    p.re = [-1, 0, -0.3];
    p.headRz = 0.45 * g;
    p.headRy = 0.35 * g;
    p.headRx = -0.15 * g;
    p.bodyRz = 0.12 * g;
    p.lf = [0.24, 0.1, -0.03];
    p.rf = [-0.12, 0.3, -0.03];
  } else if (kind === 'td') {
    // ditindih: tangan lindungi wajah, lutut naik (guard)
    const gd = clamp01((t - fallTicks) / 8);
    p.lh = lerp3([0.2, 1.5, 0.3], [0.1, 1.68, 0.24], gd);
    p.rh = lerp3([-0.2, 1.5, 0.3], [-0.1, 1.7, 0.22], gd);
    p.le = [0.9, -0.3, 0.2];
    p.re = [-0.9, -0.3, 0.2];
    p.headRx = 0.35 * g;
    p.chestRx = 0.1 * g;
    p.lf = lerp3([0.2, 0.08, -0.03], [0.32, 0.5, -0.03], gd);
    p.rf = lerp3([-0.2, 0.08, -0.03], [-0.32, 0.5, -0.03], gd);
    p.lk = [0.5, 0, 1];
    p.rk = [-0.5, 0, 1];
    p.lfp = -0.2;
    p.rfp = -0.2;
    p.lh[2] += Math.sin(time * 9) * 0.015;
  } else {
    // knockdown: bertumpu siku, kepala terangkat
    const up = clamp01((t - fallTicks - 10) / 14);
    p.lh = lerp3([0.3, 1.55, 0.25], [0.42, 1.25, -0.04], g);
    p.rh = lerp3([-0.3, 1.55, 0.25], [-0.42, 1.25, -0.04], g);
    p.le = [0.6, 0, -1];
    p.re = [-0.6, 0, -1];
    p.bodyRx += 0.32 * up;
    p.headRx = 0.4 * up;
    p.headRz = 0.2 * (1 - up) * g;
    p.lf = [0.22, 0.12, -0.03];
    p.rf = [-0.18, 0.4, -0.03];
  }
}

function gnpPose(p, fv, ctx, time) {
  const t = fv.t;
  const oh = ctx.oppHips || [0, 0.15, 1.3];
  const head = ctx.oppHead || [0, 0.2, 2.1];
  const hz = oh[2] - 0.2;
  p.k = 30;
  p.hipsX = oh[0];
  p.hipsZ = hz;
  p.hipsY = 0.5;
  p.hipsRy = 0;
  p.hipsRx = 0.3;
  p.hipsRz = 0;
  p.spineRx = 0.5;
  p.spineRy = 0;
  p.chestRy = 0;
  p.chestRx = 0.12;
  p.neckRy = 0;
  p.headRy = 0;
  p.neckRx = -0.05;
  p.headRx = 0.1;
  p.lf = [0.3, 0.07, hz - 0.48];
  p.rf = [-0.3, 0.07, hz - 0.48];
  p.lk = [0.25, -0.9, 0.6];
  p.rk = [-0.25, -0.9, 0.6];
  p.lfp = 1.35;
  p.rfp = 1.35;
  p.lfy = 0;
  p.rfy = 0;
  p.footK = 22;
  const restL = [0.2, 0.95, hz + 0.45];
  const restR = [-0.2, 0.95, hz + 0.45];
  p.lh = restL;
  p.rh = restR;
  p.le = [0.8, -0.2, -0.4];
  p.re = [-0.8, -0.2, -0.4];
  const target = [head[0], head[1] + 0.07, head[2] - 0.05];
  GNP.hits.forEach((h, k) => {
    if (t < h - 14 || t > h + 9) return;
    const right = k % 2 === 0;
    const up = [right ? -0.14 : 0.14, 1.32, hz + 0.25];
    const rest = right ? restR : restL;
    let pos;
    if (t < h - 6) pos = lerp3(rest, up, E.outQ(clamp01((t - (h - 14)) / 8)));
    else if (t < h) pos = lerp3(up, target, E.inQ(clamp01((t - (h - 6)) / 6)));
    else pos = lerp3(target, rest, E.inOut(clamp01((t - h) / 9)));
    if (right) p.rh = pos;
    else p.lh = pos;
    const wind = t < h - 6 ? clamp01((t - (h - 14)) / 8) : t < h ? 1 - clamp01((t - (h - 6)) / 6) : 0;
    const lean = t < h ? clamp01((t - (h - 6)) / 6) : 1 - clamp01((t - h) / 9);
    p.spineRx += 0.18 * lean - 0.22 * wind;
    p.hipsY += 0.06 * wind;
    p.chestRy += (right ? 0.3 : -0.3) * wind - (right ? 0.15 : -0.15) * lean;
  });
}

function getupPose(p, fv) {
  const t = fv.t;
  p.k = 9;
  if (t < GETUP_TICKS * 0.55) {
    p.hipsY = 0.52;
    p.spineRx = 0.5;
    p.lf = [0.14, 0.085, 0.32];
    p.rf = [-0.15, 0.24, -0.4];
    p.rk = [-0.2, -1, 0.6];
    p.lk = [0.3, 0, 1];
    p.rfp = 1.3;
    p.lh = [0.25, 0.95, 0.38];
    p.rh = [-0.25, 1.1, 0.25];
    p.footK = 20;
  }
}

function winPose(p, time) {
  const hop = Math.abs(Math.sin(time * 5.5)) * 0.045;
  p.k = 8;
  p.hipsY = 0.95 + hop;
  p.hipsRy = -0.1;
  p.spineRy = 0;
  p.chestRy = 0;
  p.neckRy = 0;
  p.headRy = 0;
  p.spineRx = -0.12;
  p.chestRx = -0.08;
  p.headRx = -0.3;
  p.lh = [0.34, 2.12 + hop, 0.08];
  p.rh = [-0.34, 2.12 + hop, 0.08];
  p.le = [1, 0.1, -0.2];
  p.re = [-1, 0.1, -0.2];
}

function tauntPose(p, fv, time) {
  const t = fv.t;
  const w = clamp01(t / 10) * clamp01((80 - t) / 10);
  const beck = Math.sin(t * 0.35) * 0.08;
  p.k = 12;
  p.spineRx = lerp(p.spineRx, -0.14, w);
  p.chestRx = lerp(p.chestRx, -0.08, w);
  p.headRx = lerp(p.headRx, -0.18 + Math.sin(t * 0.2) * 0.08, w);
  p.hipsRy = lerp(p.hipsRy, -0.15, w);
  p.lh = lerp3(p.lh, [0.48, 1.3 + beck, 0.36 - beck], w);
  p.rh = lerp3(p.rh, [-0.48, 1.3 - beck, 0.36 + beck], w);
  p.le = [1, -0.6, -0.3];
  p.re = [-1, -0.6, -0.3];
}

function dodgePose(p, fv, ctx) {
  const t = fv.t;
  const w = Math.sin(Math.PI * clamp01(t / DODGE.ticks));
  p.k = 30;
  // arah menghindar relatif terhadap badan
  const yaw = ctx.yaw || 0;
  const lx = fv.ddx * Math.cos(yaw) - fv.ddz * Math.sin(yaw);
  const lz = fv.ddx * Math.sin(yaw) + fv.ddz * Math.cos(yaw);
  p.lh = [0.09, 1.56, 0.22];
  p.rh = [-0.07, 1.57, 0.2];
  if (Math.abs(lx) > Math.abs(lz)) {
    const sd = Math.sign(lx);
    p.hipsY -= 0.1 * w;
    p.spineRz -= 0.38 * sd * w;
    p.headRz -= 0.2 * sd * w;
    p.spineRx += 0.15 * w;
    p.hipsX += 0.06 * sd * w;
  } else {
    p.spineRx -= 0.38 * w;
    p.headRx -= 0.15 * w;
    p.hipsZ -= 0.1 * w;
    p.hipsY -= 0.03 * w;
  }
}

/**
 * fv = tampilan petarung {s, m, t, dur, down, daze, st, mvx, mvz, ddx, ddz, def}
 * ctx = {time, yaw, oppHead, oppChest, oppHips (ruang badan), hurt, phase, intro}
 */
export function computePose(fv, ctx) {
  const time = ctx.time;
  const p = basePose(time, fv);
  // condong sesuai arah gerak
  if (fv.s === S.IDLE || fv.s === S.BLOCK) {
    const yaw = ctx.yaw || 0;
    const lx = fv.mvx * Math.cos(yaw) - fv.mvz * Math.sin(yaw);
    const lz = fv.mvx * Math.sin(yaw) + fv.mvz * Math.cos(yaw);
    p.hipsRx += lz * 0.03;
    p.hipsRz -= lx * 0.025;
    const spd = Math.hypot(lx, lz);
    p.hipsY -= Math.min(0.03, spd * 0.01);
  }
  switch (fv.s) {
    case S.ATTACK:
      strike(p, fv, ctx);
      break;
    case S.BLOCK:
      blockPose(p, time);
      break;
    case S.BSTUN: {
      blockPose(p, time);
      const w = clamp01(1 - fv.t / Math.max(4, fv.dur || 8));
      p.spineRx -= 0.18 * w;
      p.hipsZ -= 0.06 * w;
      p.headRx -= 0.1 * w;
      break;
    }
    case S.HURT:
      hurtPose(p, fv, ctx, time);
      break;
    case S.DODGE:
      dodgePose(p, fv, ctx);
      break;
    case S.DOWN:
      fallPose(p, fv, time, fv.down === 1 ? 16 : 24, fv.down === 1 ? 'td' : 'kd');
      break;
    case S.KO:
      fallPose(p, fv, time, 28, 'ko');
      break;
    case S.GETUP:
      getupPose(p, fv);
      break;
    case S.GNP:
      gnpPose(p, fv, ctx, time);
      break;
    case S.WIN:
      winPose(p, time);
      break;
    case S.TAUNT:
      tauntPose(p, fv, time);
      break;
    default:
      break;
  }
  return p;
}
