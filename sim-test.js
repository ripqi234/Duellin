// Uji headless: ratusan duel bot-vs-bot untuk memastikan simulasi stabil & seimbang.
import { FIGHTERS, TICK_RATE } from '../shared/config.js';
import { createMatch, stepMatch, PH, matchResult } from '../shared/sim.js';
import { Bot } from '../shared/bot.js';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(1234);
const methods = {};
const wins = Object.fromEntries(FIGHTERS.map((f) => [f.id, { w: 0, l: 0, d: 0 }]));
let totalTicks = 0;
let games = 0;
let kd = 0;
let td = 0;
let landed = 0;
let thrown = 0;
const events = {};
const levelWins = { 0: 0, 1: 0, 2: 0, total: 0 };

function play(idA, idB, lvA, lvB) {
  const m = createMatch(idA, idB);
  const bots = [new Bot(lvA, rng), new Bot(lvB, rng)];
  let guard = 0;
  while (m.phase !== PH.OVER && guard++ < 60 * TICK_RATE * 6) {
    const ins = [bots[0].think(m, 0), bots[1].think(m, 1)];
    const ev = stepMatch(m, ins);
    for (const e of ev) events[e.k] = (events[e.k] || 0) + 1;
    for (const f of m.f) {
      for (const k of ['x', 'z', 'yaw', 'hp', 'st']) {
        if (!Number.isFinite(f[k])) throw new Error(`NaN pada ${k} tick ${m.tick}`);
      }
    }
  }
  if (m.phase !== PH.OVER) throw new Error('Pertandingan tidak selesai');
  return m;
}

for (const a of FIGHTERS) {
  for (const b of FIGHTERS) {
    for (let rep = 0; rep < 10; rep++) {
      const m = play(a.id, b.id, 1, 1);
      const r = matchResult(m);
      games++;
      totalTicks += m.tick;
      methods[r.method] = (methods[r.method] || 0) + 1;
      if (r.winner === -1) {
        wins[a.id].d++;
        wins[b.id].d++;
      } else {
        wins[m.f[r.winner].id].w++;
        wins[m.f[1 - r.winner].id].l++;
      }
      for (const s of r.stats) {
        kd += s.kd;
        td += s.td;
        landed += s.lnd;
        thrown += s.thr;
      }
    }
  }
}

// level vs level
for (let i = 0; i < 40; i++) {
  const A = FIGHTERS[i % 6].id;
  const B = FIGHTERS[(i * 7 + 3) % 6].id;
  const m = play(A, B, 2, 0);
  levelWins.total++;
  if (m.winner === 0) levelWins[2]++;
  else if (m.winner === 1) levelWins[0]++;
}

console.log(`Duel: ${games}, rata-rata durasi: ${(totalTicks / games / TICK_RATE).toFixed(1)} detik`);
console.log('Metode:', methods);
console.log('Event:', events);
console.log(`Rata-rata per duel -> knockdown ${(kd / games).toFixed(2)}, takedown ${(td / games).toFixed(2)}, akurasi ${((landed / Math.max(1, thrown)) * 100).toFixed(0)}%`);
console.log('Menang/Kalah/Seri per petarung:');
for (const [id, w] of Object.entries(wins)) console.log(`  ${id.padEnd(9)} ${w.w}/${w.l}/${w.d}  (${((w.w / (w.w + w.l + w.d)) * 100).toFixed(0)}%)`);
console.log(`Bot Sulit vs Mudah: Sulit menang ${levelWins[2]}/${levelWins.total}, Mudah menang ${levelWins[0]}`);
console.log('OK: simulasi stabil');

// Jalur keputusan juri: bot pasif (hanya sesekali jab) harus berakhir dengan keputusan.
{
  const m = createMatch('garuda', 'kilat');
  let n = 0;
  while (m.phase !== PH.OVER && n++ < 60 * TICK_RATE * 6) {
    const a = { mx: 0, mz: 0, blk: false, act: m.tick % 240 === 0 ? 1 : 0 };
    const b = { mx: 0.4, mz: 0, blk: false, act: m.tick % 300 === 0 ? 2 : 0 };
    stepMatch(m, [a, b]);
  }
  const r = matchResult(m);
  if (!['UD', 'SD', 'MD', 'DRAW'].includes(r.method)) throw new Error('Keputusan juri gagal: ' + r.method);
  console.log(`Keputusan juri: ${r.method}, kartu: ${JSON.stringify(r.judges)}, pemenang: ${r.winner}`);
}
// Level mudah vs mudah: durasi lebih panjang
{
  let tot = 0;
  const meth = {};
  for (let i = 0; i < 30; i++) {
    const m = play(FIGHTERS[i % 6].id, FIGHTERS[(i + 2) % 6].id, 0, 0);
    tot += m.tick;
    meth[m.method] = (meth[m.method] || 0) + 1;
  }
  console.log(`Mudah vs Mudah: rata-rata ${(tot / 30 / TICK_RATE).toFixed(0)} detik`, meth);
}
