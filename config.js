// ============================================================================
//  DUEL OKTAGON — konfigurasi bersama (dipakai server & browser)
//  Semua waktu dalam "tick" (60 tick = 1 detik), jarak dalam meter.
// ============================================================================

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const SNAPSHOT_EVERY = 2; // server kirim snapshot 30x per detik

export const ARENA = {
  apothem: 4.4,   // jarak pusat oktagon ke pagar (sisi datar)
  radius: 0.36,   // radius badan petarung untuk tabrakan
  startGap: 3.0,  // jarak awal kedua petarung
};

export const RULES = {
  rounds: 3,
  roundTicks: 60 * TICK_RATE,     // 60 detik per ronde
  introTicks: 3 * TICK_RATE,      // "RONDE X" + hitung mundur
  firstIntroTicks: 4.5 * TICK_RATE, // ronde 1: layar VS + hitung mundur
  roundEndTicks: 90,              // bel berbunyi, petarung berhenti
  breakTicks: 150,                // jeda antar ronde
  koTicks: 4 * TICK_RATE,         // animasi KO sebelum hasil
  recoverBetweenRounds: 0.12,     // pemulihan HP antar ronde (12%)
  dazeLimit: 44,                  // akumulasi "pusing" -> knockdown
  dazeDecayPerTick: 9 / TICK_RATE,
  koThreshold: 0.3,               // knockdown saat HP <= 30% langsung KO
  minStaminaPower: 0.55,          // pukulan saat stamina habis = 55% tenaga
};

// Kode aksi (dipakai input & jaringan)
export const ACT = { NONE: 0, JAB: 1, CROSS: 2, HOOK: 3, UPPER: 4, KICK: 5, TD: 6, DODGE: 7, TAUNT: 8 };

// Definisi serangan. s = startup, a = active, r = recovery (tick)
// range = jarak maksimum antar pusat badan, arc = sudut toleransi (radian)
export const MOVES = {
  1: { key: 'jab',   name: 'Jab',        type: 'punch', s: 6,  a: 3, r: 11, dmg: 4,  cost: 5,  range: 1.30, arc: 0.55, stun: 16, push: 1.2, heavy: false, cancel: 11 },
  2: { key: 'cross', name: 'Straight',   type: 'punch', s: 9,  a: 3, r: 15, dmg: 7,  cost: 8,  range: 1.36, arc: 0.50, stun: 20, push: 1.8, heavy: false, cancel: 18 },
  3: { key: 'hook',  name: 'Hook',       type: 'punch', s: 12, a: 4, r: 18, dmg: 10, cost: 11, range: 1.14, arc: 0.95, stun: 24, push: 2.2, heavy: true,  cancel: 99 },
  4: { key: 'upper', name: 'Uppercut',   type: 'punch', s: 13, a: 4, r: 20, dmg: 12, cost: 12, range: 1.04, arc: 0.60, stun: 26, push: 2.0, heavy: true,  cancel: 99 },
  5: { key: 'kick',  name: 'Tendangan',  type: 'kick',  s: 17, a: 5, r: 22, dmg: 14, cost: 15, range: 1.62, arc: 0.85, stun: 28, push: 3.0, heavy: true,  cancel: 99 },
  6: { key: 'td',    name: 'Takedown',   type: 'grab',  s: 22, a: 6, r: 34, dmg: 0,  cost: 18, range: 1.20, arc: 0.60, stun: 0,  push: 0,   heavy: false, cancel: 99 },
};

export const DODGE = { ticks: 20, invFrom: 2, invTo: 12, cost: 12, speed: 6.2 };
export const GETUP_TICKS = 30;
export const TAUNT_TICKS = 80;
export const KD_DOWN_TICKS = 80;
export const GNP = { dur: 105, hits: [28, 50, 72, 94], dmg: 6, mashCut: 6 };

// ----------------------------------------------------------------------------
//  ROSTER — 6 petarung original. "look" dipakai pembuat model 3D di browser.
// ----------------------------------------------------------------------------
const BASE = {
  hp: 270, st: 100, power: 1, speed: 1, stRegen: 1,
  punchMul: 1, kickMul: 1, gnpMul: 1, counterMul: 1.35,
  punchStartup: 0, kickStartup: 0, tdStartup: 0,
  dodgeInvBonus: 0, reach: 0,
};

export const FIGHTERS = [
  {
    ...BASE, id: 'garuda', name: 'Garuda', title: 'Si Serba Bisa', style: 'MMA Campuran',
    hp: 278, power: 1.03, stRegen: 1.1,
    desc: 'Seimbang di semua lini. Cocok untuk pemula maupun jago.',
    bars: { power: 6, speed: 6, stamina: 6, tough: 6 },
    look: {
      skin: '#c68a5a', height: 1.0, shoulder: 1.0, muscle: 1.0, belly: 1.0, female: false,
      hair: { style: 'short', color: '#17110d' }, beard: 'stubble',
      shorts: { main: '#d32f2f', accent: '#ffffff', pattern: 'split' },
      gloves: '#1d1d1f', strap: '#d32f2f', top: null, tattoo: null, headband: null, ankle: null,
    },
  },
  {
    ...BASE, id: 'banteng', name: 'Banteng', title: 'Pegulat Baja', style: 'Gulat',
    hp: 289, st: 105, power: 1.05, speed: 0.94, tdStartup: -6, gnpMul: 1.45, kickMul: 0.9,
    desc: 'Takedown super cepat & ground-and-pound brutal. Sedikit lambat.',
    bars: { power: 7, speed: 4, stamina: 7, tough: 8 },
    look: {
      skin: '#9a6340', height: 1.0, shoulder: 1.13, muscle: 1.2, belly: 1.12, female: false,
      hair: { style: 'bald', color: '#1a120c' }, beard: 'full',
      shorts: { main: '#2e7d32', accent: '#ffd54f', pattern: 'stripe' },
      gloves: '#2b2b2b', strap: '#ffd54f', top: null, tattoo: null, headband: null, ankle: null,
    },
  },
  {
    ...BASE, id: 'kilat', name: 'Kilat', title: 'Tangan Petir', style: 'Tinju',
    hp: 272, st: 110, power: 0.95, speed: 1.12, punchStartup: -2, punchMul: 1.16, kickMul: 0.8,
    desc: 'Pukulan paling cepat di roster. Gerak lincah, tapi badan ringan.',
    bars: { power: 5, speed: 9, stamina: 8, tough: 4 },
    look: {
      skin: '#e3b089', height: 0.98, shoulder: 0.95, muscle: 0.9, belly: 0.95, female: false,
      hair: { style: 'mohawk', color: '#f4c84a' }, beard: 'none',
      shorts: { main: '#1565c0', accent: '#8fd3ff', pattern: 'stripe' },
      gloves: '#1565c0', strap: '#8fd3ff', top: null, tattoo: null, headband: null, ankle: null,
    },
  },
  {
    ...BASE, id: 'macan', name: 'Macan', title: 'Raja Tendangan', style: 'Muay Thai',
    hp: 265, power: 1.0, speed: 1.02, kickMul: 1.12, kickStartup: -2, reach: 0.04,
    desc: 'Tendangan keras dan cepat dengan jangkauan panjang.',
    bars: { power: 7, speed: 6, stamina: 6, tough: 5 },
    look: {
      skin: '#b8784a', height: 1.02, shoulder: 0.98, muscle: 0.95, belly: 0.95, female: false,
      hair: { style: 'buzz', color: '#141414' }, beard: 'none',
      shorts: { main: '#ff8f00', accent: '#1a1a1a', pattern: 'tiger' },
      gloves: '#e65100', strap: '#1a1a1a', top: null, tattoo: null, headband: '#c62828', ankle: '#f5f5f5',
    },
  },
  {
    ...BASE, id: 'badai', name: 'Badai', title: 'Raksasa Badai', style: 'Brawler Kelas Berat',
    hp: 315, st: 92, power: 1.12, speed: 0.86, stRegen: 0.9, reach: 0.06,
    desc: 'Pukulan paling berat & badan paling tahan. Gerak dan stamina terbatas.',
    bars: { power: 9, speed: 3, stamina: 4, tough: 9 },
    look: {
      skin: '#87532b', height: 1.06, shoulder: 1.2, muscle: 1.25, belly: 1.2, female: false,
      hair: { style: 'topknot', color: '#0e0e0e' }, beard: 'goatee',
      shorts: { main: '#6a1b9a', accent: '#e1bee7', pattern: 'stripe' },
      gloves: '#121212', strap: '#ab47bc', top: null, tattoo: '#1b1b2f', headband: null, ankle: null,
    },
  },
  {
    ...BASE, id: 'srikandi', name: 'Srikandi', title: 'Ratu Serangan Balik', style: 'Pencak Silat',
    hp: 270, st: 108, power: 0.97, speed: 1.08, stRegen: 1.1, counterMul: 1.65, dodgeInvBonus: 4,
    desc: 'Ahli menghindar & serangan balik (counter) yang mematikan.',
    bars: { power: 5, speed: 8, stamina: 8, tough: 5 },
    look: {
      skin: '#d9a066', height: 0.95, shoulder: 0.86, muscle: 0.8, belly: 0.9, female: true,
      hair: { style: 'ponytail', color: '#2a1a12' }, beard: 'none',
      shorts: { main: '#212121', accent: '#ec407a', pattern: 'stripe' },
      gloves: '#ec407a', strap: '#212121', top: '#ec407a', tattoo: null, headband: null, ankle: null,
    },
  },
];

export const FIGHTER_MAP = Object.fromEntries(FIGHTERS.map((f) => [f.id, f]));

/** Timing serangan setelah dimodifikasi bakat petarung. */
export function moveTiming(def, moveId) {
  const mv = MOVES[moveId];
  let s = mv.s;
  if (mv.type === 'punch') s += def.punchStartup;
  else if (mv.type === 'kick') s += def.kickStartup;
  else if (mv.type === 'grab') s += def.tdStartup;
  s = Math.max(3, s);
  const shift = s - mv.s;
  return { s, a: mv.a, r: mv.r, total: s + mv.a + mv.r, cancel: mv.cancel + shift };
}

export function sanitizeName(raw) {
  let n = String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim();
  if (n.length > 16) n = n.slice(0, 16);
  return n || 'Petarung';
}
