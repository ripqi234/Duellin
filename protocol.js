// ============================================================================
//  DUEL OKTAGON — format paket jaringan yang ringkas (array, bukan objek)
// ============================================================================

export const F_FIELDS = [
  'x', 'z', 'yaw', 'hp', 'st', 's', 'm', 't', 'dur', 'hit', 'buf', 'bufT',
  'kx', 'kz', 'daze', 'down', 'pw', 'ddx', 'ddz', 'mvx', 'mvz',
];

const r3 = (v) => (Number.isInteger(v) ? v : Math.round(v * 1000) / 1000);

export function packFighter(f) {
  return F_FIELDS.map((k) => r3(f[k]));
}

export function unpackFighter(arr, into = {}) {
  for (let i = 0; i < F_FIELDS.length; i++) into[F_FIELDS[i]] = arr[i];
  return into;
}

/** Snapshot: [tick, phase, phaseT, round, clock, winner, f0, f1, ack, events] */
export function packSnapshot(m, ack, events) {
  return [m.tick, m.phase, m.phaseT, m.round, m.clock, m.winner, packFighter(m.f[0]), packFighter(m.f[1]), ack, events];
}

export function unpackSnapshot(a) {
  return {
    tick: a[0], phase: a[1], phaseT: a[2], round: a[3], clock: a[4], winner: a[5],
    f: [unpackFighter(a[6]), unpackFighter(a[7])], ack: a[8], events: a[9] || [],
  };
}

/** Input: [seq, mx, mz, blk, act] */
export function packInput(seq, inp) {
  return [seq, Math.round(inp.mx * 100) / 100, Math.round(inp.mz * 100) / 100, inp.blk ? 1 : 0, inp.act | 0];
}

export function unpackInput(a) {
  if (!Array.isArray(a) || a.length < 5) return null;
  const seq = a[0];
  if (!Number.isInteger(seq) || seq < 0) return null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
  const act = Number.isInteger(a[4]) && a[4] >= 0 && a[4] <= 8 ? a[4] : 0;
  return { seq, mx: num(a[1]), mz: num(a[2]), blk: a[3] === 1, act };
}
