// Uji server: matchmaking acak, snapshot, walk-over, room privat, rematch.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import { unpackSnapshot, packInput } from '../shared/protocol.js';

const PORT = 3101;
const URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), TEST_FAST: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let srvLog = '';
srv.stdout.on('data', (d) => (srvLog += d));
srv.stderr.on('data', (d) => (srvLog += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('GAGAL:', msg, '\n--- log server ---\n' + srvLog);
  srv.kill();
  process.exit(1);
};
const once = (sock, ev, ms = 4000) =>
  new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timeout menunggu '${ev}'`)), ms);
    sock.once(ev, (d) => {
      clearTimeout(t);
      res(d);
    });
  });

function client(name, fighter) {
  const s = io(URL, { transports: ['websocket'], forceNew: true });
  s.emit('hello', { name, fighter });
  s.snaps = [];
  s.seq = 0;
  s.on('s', (a) => s.snaps.push(unpackSnapshot(a)));
  return s;
}

// kirim input 60x/detik: jab sesekali + maju
function drive(s, pattern) {
  const h = setInterval(() => {
    s.seq++;
    const act = pattern === 'jab' && s.seq % 20 === 0 ? 1 : 0;
    s.emit('in', packInput(s.seq, { mx: pattern === 'jab' ? 1 : 0.5, mz: 0, blk: pattern === 'block' && s.seq % 90 < 45, act }));
  }, 1000 / 60);
  return () => clearInterval(h);
}

async function main() {
  // tunggu server siap
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(URL + '/api/status');
      if (r.ok) break;
    } catch {}
    await sleep(100);
  }
  const st = await (await fetch(URL + '/api/status')).json();
  if (!st.ok) fail('status API');
  for (const f of ['/', '/shared/sim.js', '/vendor/three/three.module.js', '/vendor/three/three.core.js']) {
    const r = await fetch(URL + f);
    if (!r.ok) fail('file statis tidak tersedia: ' + f);
  }
  console.log('✓ HTTP & file statis OK');

  // 1) matchmaking acak
  const A = client('Andi', 'garuda');
  const B = client('Budi', 'macan');
  await Promise.all([once(A, 'connect'), once(B, 'connect')]);
  const mA = once(A, 'match');
  const mB = once(B, 'match');
  A.emit('queue');
  await sleep(50);
  B.emit('queue');
  const [ma, mb] = await Promise.all([mA, mB]);
  if (ma.id !== mb.id || ma.you === mb.you) fail('match tidak konsisten');
  if (ma.players[ma.you].name !== 'Andi') fail('nama pemain salah');
  console.log(`✓ Matchmaking acak: ${ma.players[0].name} vs ${ma.players[1].name} (${ma.kind})`);

  const stopA = drive(A, 'jab');
  const stopB = drive(B, 'block');
  await sleep(2500);
  const n = A.snaps.length;
  if (n < 55 || n > 90) fail('laju snapshot tidak wajar: ' + n + ' dalam 2.5s');
  const last = A.snaps[A.snaps.length - 1];
  if (last.phase !== 1) fail('fase belum FIGHT: ' + last.phase);
  if (!(last.ack > 100)) fail('ack input tidak naik: ' + last.ack);
  const evs = A.snaps.flatMap((s) => s.events.map((e) => e.k));
  if (!evs.includes('fight')) fail('event fight tidak diterima');
  console.log(`✓ Snapshot ${n}/2.5s, ack=${last.ack}, event: ${[...new Set(evs)].join(',')}`);

  // 2) walk-over: B keluar -> A menang WO
  const endA = once(A, 'end');
  B.emit('leave');
  const ra = await endA;
  if (ra.method !== 'WO' || ra.winner !== ra.you) fail('WO salah: ' + JSON.stringify(ra));
  console.log('✓ Lawan keluar -> menang WO');
  stopA();
  stopB();

  // rematch dengan lawan yang sudah pergi -> ditolak
  const rn = once(A, 'rematch:no');
  A.emit('rematch');
  await rn;
  console.log('✓ Rematch ke lawan yang pergi ditolak');

  // 3) room privat
  const codeP = once(A, 'private:code');
  A.emit('private:create');
  const { code } = await codeP;
  const errP = once(B, 'private:err');
  B.emit('private:join', { code: 'ZZZZ' });
  await errP;
  const pa = once(A, 'match');
  const pb = once(B, 'match');
  B.emit('private:join', { code: code.toLowerCase() });
  const [pma] = await Promise.all([pa, pb]);
  if (pma.kind !== 'private') fail('jenis room privat salah');
  console.log(`✓ Room privat dengan kode ${code}`);

  // 4) pertandingan penuh (mode cepat) -> keputusan juri -> rematch
  const stopA2 = drive(A, 'jab');
  const stopB2 = drive(B, 'block');
  const [ea, eb] = await Promise.all([once(A, 'end', 30000), once(B, 'end', 30000)]);
  stopA2();
  stopB2();
  if (ea.method !== eb.method) fail('hasil berbeda antar pemain');
  console.log(`✓ Duel selesai: ${ea.method}, ronde ${ea.round}, juri ${JSON.stringify(ea.judges)}`);
  const req = once(B, 'rematch:req');
  A.emit('rematch');
  await req;
  const ra2 = once(A, 'match');
  B.emit('rematch');
  const rem = await ra2;
  if (rem.kind !== 'rematch') fail('rematch gagal');
  console.log('✓ Rematch disetujui kedua pemain');

  // 5) putus koneksi di tengah duel -> lawan menang WO
  const endB = once(B, 'end');
  A.disconnect();
  const rb = await endB;
  if (rb.method !== 'WO' || rb.winner !== rb.you) fail('WO saat disconnect salah');
  console.log('✓ Disconnect -> lawan menang WO');

  // 6) lobby info & papan peringkat
  const lob = await once(B, 'lobby', 3000);
  if (!Array.isArray(lob.top) || lob.top.length < 1) fail('papan peringkat kosong');
  console.log(`✓ Lobby: online=${lob.online}, top=${lob.top.map((t) => t.name + ':' + t.wins).join(', ')}`);

  B.disconnect();
  srv.kill();
  console.log('SEMUA UJI SERVER LULUS');
  process.exit(0);
}
main().catch((e) => fail(e.message));
