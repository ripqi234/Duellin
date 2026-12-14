// ============================================================================
//  DUEL OKTAGON — aplikasi utama (lobby, matchmaking, render, HUD)
// ============================================================================
import * as THREE from 'three';
import { FIGHTERS, FIGHTER_MAP, RULES, MOVES, ACT, sanitizeName, moveTiming } from '../shared/config.js';
import { PH, S } from '../shared/sim.js';
import { FighterRig } from './fighterModel.js';
import { computePose } from './poses.js';
import { Arena, Particles } from './arena.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { LocalGame, NetGame } from './game.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const lowPower = isTouch || (navigator.hardwareConcurrency || 4) <= 4;
const quality = {
  dpr: Math.min(window.devicePixelRatio || 1, lowPower ? 1.25 : 1.75),
  shadow: lowPower ? 1024 : 2048,
  crowd: lowPower ? 380 : 720,
  antialias: !lowPower,
};

function store(key, val) {
  try {
    if (val === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, val);
  } catch {
    return null;
  }
  return null;
}

// ---------------------------------------------------------------- renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: quality.antialias, powerPreference: 'high-performance' });
} catch (err) {
  $('loadingText').textContent = 'Browser kamu tidak mendukung WebGL (grafis 3D). Coba Chrome/Firefox terbaru.';
  throw err;
}
renderer.setPixelRatio(quality.dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#07090d');
scene.fog = new THREE.Fog('#07090d', 16, 38);
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.05, 90);
camera.position.set(0, 2.2, 7);
const arena = new Arena(scene, quality);
const particles = new Particles(scene);
const input = new Input();
const sfx = new Sfx();

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// ----------------------------------------------------------------- status
const app = {
  fighterIdx: Math.max(0, FIGHTERS.findIndex((f) => f.id === store('do_fighter'))),
  name: sanitizeName(store('do_name') || `Petarung${Math.floor(Math.random() * 900 + 100)}`),
  botLevel: Number(store('do_bot') ?? 1) || 0,
  socket: null,
  serverOk: false,
  game: null,
  rigs: [null, null],
  lobbyRig: null,
  lobbyAnim: { m: 0, t: 0, next: 2 },
  prev: [{ s: 0, m: 0, t: 0 }, { s: 0, m: 0, t: 0 }],
  hurt: [{ mv: 1, gb: 0 }, { mv: 1, gb: 0 }],
  camAngle: null,
  camPos: new THREE.Vector3(0, 2.2, 7),
  camLook: new THREE.Vector3(0, 1, 0),
  shake: 0,
  time: 0,
  resultShown: false,
  bannerKey: '',
  koStart: -1,
  searchTimer: null,
  lastResult: null,
  hudCache: {},
  lastView: null,
};
if (app.botLevel < 0 || app.botLevel > 2) app.botLevel = 1;

// ------------------------------------------------------------- helpers UI
let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function show(id, on = true) {
  $(id).classList.toggle('hidden', !on);
}
function fmtClock(ticks) {
  const s = Math.max(0, Math.ceil(ticks / 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function banner(text, cls = 'red', sub = '', hold = false) {
  const b = $('banner');
  b.className = 'banner';
  void b.offsetWidth;
  b.textContent = text;
  if (sub) {
    const s = document.createElement('span');
    s.className = 'sub';
    s.textContent = sub;
    b.appendChild(s);
  }
  b.classList.add(hold ? 'hold' : 'show', cls);
}
function clearBanner() {
  $('banner').className = 'banner';
  app.bannerKey = '';
}
const _pv = new THREE.Vector3();
function popupAt(world, text, cls) {
  _pv.copy(world).project(camera);
  if (_pv.z > 1) return;
  const el = document.createElement('div');
  el.className = `pop ${cls}`;
  el.textContent = text;
  el.style.left = `${((_pv.x + 1) / 2) * window.innerWidth}px`;
  el.style.top = `${((1 - _pv.y) / 2) * window.innerHeight}px`;
  $('popups').appendChild(el);
  setTimeout(() => el.remove(), 950);
}

// ------------------------------------------------------------------ lobby
const BAR_LABEL = { power: 'Kekuatan', speed: 'Kecepatan', stamina: 'Stamina', tough: 'Daya tahan' };
function renderRoster() {
  const r = $('roster');
  r.innerHTML = '';
  FIGHTERS.forEach((f, i) => {
    const b = document.createElement('button');
    b.title = `${f.name} — ${f.style}`;
    const chip = document.createElement('i');
    chip.style.background = `linear-gradient(90deg, ${f.look.shorts.main} 60%, ${f.look.shorts.accent} 60%)`;
    b.appendChild(chip);
    b.appendChild(document.createTextNode(f.name));
    b.addEventListener('click', () => selectFighter(i));
    r.appendChild(b);
  });
}
function renderFighterInfo() {
  const f = FIGHTERS[app.fighterIdx];
  $('fStyle').textContent = f.style;
  $('fName').textContent = f.name;
  $('fTitle').textContent = f.title;
  $('fDesc').textContent = f.desc;
  const bars = $('fBars');
  bars.innerHTML = '';
  for (const k of ['power', 'speed', 'stamina', 'tough']) {
    const l = document.createElement('span');
    l.textContent = BAR_LABEL[k];
    const bar = document.createElement('div');
    bar.className = 'bar';
    const i = document.createElement('i');
    i.style.width = `${f.bars[k] * 10}%`;
    bar.appendChild(i);
    bars.append(l, bar);
  }
  [...$('roster').children].forEach((b, i) => b.classList.toggle('on', i === app.fighterIdx));
}
function selectFighter(i) {
  app.fighterIdx = (i + FIGHTERS.length) % FIGHTERS.length;
  store('do_fighter', FIGHTERS[app.fighterIdx].id);
  renderFighterInfo();
  buildLobbyRig();
  sendHello();
  sfx.click();
}
function buildLobbyRig() {
  if (app.lobbyRig) {
    scene.remove(app.lobbyRig.root);
    app.lobbyRig.dispose();
  }
  const rig = new FighterRig(FIGHTERS[app.fighterIdx]);
  rig.root.position.set(0, 0, 0);
  scene.add(rig.root);
  app.lobbyRig = rig;
  app.lobbyAnim = { m: 0, t: 0, next: 1.5 };
}
function disposeFightRigs() {
  for (let i = 0; i < 2; i++) {
    if (app.rigs[i]) {
      scene.remove(app.rigs[i].root);
      app.rigs[i].dispose();
      app.rigs[i] = null;
    }
  }
}

function showLobby() {
  show('lobby');
  show('hud', false);
  show('result', false);
  show('searching', false);
  show('breakOverlay', false);
  show('vs', false);
  show('confirmExit', false);
  document.body.classList.remove('fighting');
  input.enabled = false;
  clearBanner();
  disposeFightRigs();
  if (!app.lobbyRig) buildLobbyRig();
  app.lobbyRig.root.visible = true;
  app.camAngle = null;
}

// ----------------------------------------------------------- server/online
function setStatus(text, cls) {
  const el = $('onlineStatus');
  el.className = `online-status ${cls || ''}`;
  el.querySelector('span').textContent = text;
}
function setOnlineButtons(on) {
  $('btnRandom').disabled = !on;
  $('btnFriend').disabled = !on;
}
function sendHello() {
  if (app.socket && app.socket.connected) {
    app.socket.emit('hello', { name: app.name, fighter: FIGHTERS[app.fighterIdx].id });
  }
}
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = rej;
    document.head.appendChild(s);
  });
}
async function initNet() {
  setOnlineButtons(false);
  if (window.DO_OFFLINE_MSG) {
    setStatus(window.DO_OFFLINE_MSG, 'off');
    return;
  }
  try {
    const r = await fetch('api/status', { cache: 'no-store' });
    const j = await r.json();
    if (!j || !j.ok) throw new Error('no server');
    await loadScript('/socket.io/socket.io.min.js');
  } catch {
    setStatus(window.DO_OFFLINE_MSG || 'Mode offline — fitur online butuh server Node.js (lihat README). Latihan vs bot tetap bisa.', 'off');
    return;
  }
  app.serverOk = true;
  const socket = window.io({ transports: ['websocket', 'polling'] });
  app.socket = socket;
  socket.on('connect', () => {
    setOnlineButtons(true);
    setStatus('Terhubung ke server', 'on');
    sendHello();
  });
  socket.on('disconnect', () => {
    setOnlineButtons(false);
    setStatus('Koneksi terputus — mencoba menyambung ulang…', 'off');
    show('searching', false);
    show('friendModal', false);
    if (app.game && app.game.kind === 'online') {
      endGame();
      showLobby();
      toast('Koneksi ke server terputus. Duel dihentikan.');
    }
  });
  socket.on('lobby', (info) => {
    const parts = [`${info.online} pemain online`, `${info.matches} duel berlangsung`];
    if (info.queue > 0) parts.push(`${info.queue} menunggu lawan`);
    setStatus(parts.join(' · '), 'on');
    const ol = $('lbList');
    ol.innerHTML = '';
    if (!info.top || !info.top.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'Belum ada pemenang. Jadilah yang pertama!';
      ol.appendChild(li);
    } else {
      for (const t of info.top) {
        const li = document.createElement('li');
        const b = document.createElement('b');
        b.textContent = t.name;
        li.append(b, document.createTextNode(` — ${t.wins} menang, ${t.kos} KO`));
        ol.appendChild(li);
      }
    }
    if (!$('searching').classList.contains('hidden')) {
      $('searchInfo').textContent = `${info.online} pemain online · ${info.queue} di antrian`;
    }
  });
  socket.on('match', (info) => {
    show('searching', false);
    show('friendModal', false);
    clearInterval(app.searchTimer);
    endGame();
    startGame(new NetGame({ socket, info, input, onEvent: onGameEvent }));
  });
  socket.on('end', (r) => {
    if (!app.game || app.game.kind !== 'online') return;
    handleResult(r, r.you);
  });
  socket.on('private:code', ({ code }) => {
    show('friendStart', false);
    show('friendWait', true);
    $('roomCode').textContent = code;
  });
  socket.on('private:err', ({ msg }) => {
    $('friendErr').textContent = msg;
  });
  socket.on('rematch:req', ({ name }) => {
    $('resNote').textContent = `${name} mengajak tanding ulang! Tekan "Tanding Ulang" untuk menerima.`;
    sfx.beep(true);
  });
  socket.on('rematch:no', () => {
    $('resNote').textContent = 'Lawan sudah meninggalkan arena.';
    $('btnRematch').disabled = true;
  });
}

// ------------------------------------------------------------ game start/end
function startGame(game) {
  app.game = game;
  app.resultShown = false;
  app.koStart = -1;
  app.camAngle = null;
  app.shake = 0;
  app.hudCache = {};
  app.prev = [{ s: 0, m: 0, t: 0 }, { s: 0, m: 0, t: 0 }];
  app.hurt = [{ mv: 1, gb: 0 }, { mv: 1, gb: 0 }];
  app.lastView = null;
  disposeFightRigs();
  game.info.players.forEach((p, i) => {
    const rig = new FighterRig(FIGHTER_MAP[p.fighter]);
    scene.add(rig.root);
    app.rigs[i] = rig;
  });
  if (app.lobbyRig) app.lobbyRig.root.visible = false;
  show('lobby', false);
  show('result', false);
  show('hud');
  show('touch', isTouch);
  show('keysHint', !isTouch);
  show('breakOverlay', false);
  document.body.classList.add('fighting');
  clearBanner();
  input.reset();
  input.enabled = true;
  const me = game.kind === 'online' ? game.me : 0;
  const P = game.info.players;
  const L = P[me];
  const R = P[1 - me];
  $('hudNameL').textContent = L.name;
  $('hudFighterL').textContent = FIGHTER_MAP[L.fighter].name;
  $('hudNameR').textContent = R.name;
  $('hudFighterR').textContent = FIGHTER_MAP[R.fighter].name;
  $('vsFighterL').textContent = FIGHTER_MAP[L.fighter].name;
  $('vsStyleL').textContent = FIGHTER_MAP[L.fighter].style;
  $('vsNameL').textContent = L.name;
  $('vsFighterR').textContent = FIGHTER_MAP[R.fighter].name;
  $('vsStyleR').textContent = FIGHTER_MAP[R.fighter].style;
  $('vsNameR').textContent = R.name;
  const vs = $('vs');
  vs.classList.add('hidden');
  void vs.offsetWidth;
  vs.classList.remove('hidden');
  $('ping').textContent = '';
  sfx.cheer(0.5);
  arena.cheer(0.6);
}

function endGame() {
  if (app.game) app.game.destroy();
  app.game = null;
  input.enabled = false;
}

function startBotMatch(botFighter) {
  sfx.unlock();
  const me = FIGHTERS[app.fighterIdx].id;
  const others = FIGHTERS.filter((f) => f.id !== me);
  const opp = botFighter || others[Math.floor(Math.random() * others.length)].id;
  const lv = ['Mudah', 'Sedang', 'Sulit'][app.botLevel];
  endGame();
  startGame(new LocalGame({ myFighter: me, botFighter: opp, level: app.botLevel, input, onEvent: onGameEvent, names: [app.name, `Bot ${lv}`] }));
}

// ------------------------------------------------------------------ hasil
const METHOD_TEXT = {
  KO: (r) => `Menang KO • Ronde ${r.round} • ${fmtClock(r.time)}`,
  TKO: (r) => `TKO (ground & pound) • Ronde ${r.round} • ${fmtClock(r.time)}`,
  UD: () => 'Keputusan juri bulat (Unanimous Decision)',
  SD: () => 'Keputusan juri terbelah (Split Decision)',
  MD: () => 'Keputusan juri mayoritas (Majority Decision)',
  DRAW: () => 'Hasil imbang menurut juri',
};
function handleResult(r, me) {
  if (app.resultShown) return;
  app.resultShown = true;
  app.lastResult = { r, me };
  const decision = ['UD', 'SD', 'MD', 'DRAW'].includes(r.method);
  if (decision) {
    banner('KEPUTUSAN JURI', 'gold', 'membacakan hasil…', true);
    sfx.bell(3);
    setTimeout(() => showResult(r, me), 2200);
  } else showResult(r, me);
}
function showResult(r, me) {
  if (!app.game) return;
  clearBanner();
  input.enabled = false;
  show('touch', false);
  show('breakOverlay', false);
  const win = r.winner === me;
  const draw = r.winner === -1;
  const t = $('resTitle');
  t.textContent = draw ? 'SERI' : win ? 'MENANG!' : 'KALAH';
  t.className = `res-title ${draw ? 'draw' : win ? 'win' : 'lose'}`;
  let method;
  if (r.method === 'WO') method = win ? 'Menang WO — lawan meninggalkan arena' : 'Kalah WO';
  else method = (METHOD_TEXT[r.method] || (() => r.method))(r);
  if (!win && !draw && (r.method === 'KO' || r.method === 'TKO')) method = method.replace('Menang ', '');
  $('resMethod').textContent = method;
  $('resJudges').textContent = r.judges ? r.judges.map((c, i) => `Juri ${i + 1}: ${c[me]}–${c[1 - me]}`).join('   ·   ') : '';
  const a = r.stats[me];
  const b = r.stats[1 - me];
  const pct = (x) => (x.thr ? `${Math.round((x.lnd / x.thr) * 100)}%` : '–');
  const rows = [
    ['Serangan kena', `${a.lnd}/${a.thr}`, `${b.lnd}/${b.thr}`, a.lnd, b.lnd],
    ['Akurasi', pct(a), pct(b), a.thr ? a.lnd / a.thr : 0, b.thr ? b.lnd / b.thr : 0],
    ['Damage diberikan', Math.round(a.dmg), Math.round(b.dmg), a.dmg, b.dmg],
    ['Knockdown', a.kd, b.kd, a.kd, b.kd],
    ['Takedown', `${a.td}/${a.tda}`, `${b.td}/${b.tda}`, a.td, b.td],
    ['Counter', a.ctr, b.ctr, a.ctr, b.ctr],
    ['Pukulan diblok', a.blk, b.blk, a.blk, b.blk],
  ];
  const tb = $('resStats');
  tb.innerHTML = '';
  const P = app.game.info.players;
  const head = document.createElement('tr');
  for (const txt of [P[me].name, '', P[1 - me].name]) {
    const th = document.createElement('th');
    th.textContent = txt;
    head.appendChild(th);
  }
  tb.appendChild(head);
  for (const [label, va, vb, na, nb] of rows) {
    const tr = document.createElement('tr');
    const c1 = document.createElement('td');
    c1.textContent = va;
    if (na > nb) c1.className = 'best';
    const c2 = document.createElement('td');
    c2.className = 'lbl';
    c2.textContent = label;
    const c3 = document.createElement('td');
    c3.textContent = vb;
    if (nb > na) c3.className = 'best';
    tr.append(c1, c2, c3);
    tb.appendChild(tr);
  }
  $('resNote').textContent = '';
  const online = app.game.kind === 'online';
  $('btnRematch').disabled = online && r.method === 'WO';
  $('btnRematch').textContent = online ? '🔁 Tanding Ulang' : '🔁 Main Lagi';
  $('btnAgain').textContent = online ? '⚔ Cari Lawan Baru' : '🤖 Lawan Bot Lain';
  show('result');
  if (win) {
    sfx.cheer(1);
    arena.cheer(1.2);
  }
}

// ---------------------------------------------------------------- events
function bodyPoint(rig, which) {
  return which === 'chest' ? rig.chestWorld : rig.headWorld;
}
function onGameEvent(e) {
  const R = app.rigs;
  if (!R[0] || !R[1]) return;
  switch (e.k) {
    case 'hit': {
      const ti = 1 - e.a;
      app.hurt[ti] = { mv: e.mv, gb: e.gb };
      const mv = MOVES[e.mv];
      const at = bodyPoint(R[ti], mv.type === 'kick' ? 'chest' : 'head').clone().lerp(R[e.a].chestWorld, 0.12);
      const power = Math.min(1, e.dmg / 13);
      particles.burst(at, e.blk ? 'block' : 'hit', e.blk ? 0.3 : power, camera);
      sfx.hit(e.blk ? 0.3 : power, !!e.blk);
      if (!e.blk) {
        R[ti].flash = 0.55 + power * 0.45;
        app.shake = Math.max(app.shake, 0.025 + power * 0.07);
        arena.cheer(0.12 + power * 0.3);
        sfx.cheer(power * 0.5);
        popupAt(at, `-${Math.round(e.dmg)}`, 'dmg');
      }
      if (e.ctr) popupAt(at.clone().add(new THREE.Vector3(0, 0.25, 0)), 'COUNTER!', 'ctr');
      if (e.kd) {
        banner('KNOCKDOWN!', 'gold');
        arena.cheer(1);
        sfx.cheer(1);
        sfx.thud();
      }
      if (e.gb) banner('GUARD PECAH!', 'blue');
      break;
    }
    case 'evade':
      popupAt(R[e.i].headWorld, 'DIHINDARI!', 'info');
      break;
    case 'td':
      banner('TAKEDOWN!', 'blue', 'tekan tombol serang berulang untuk lolos');
      sfx.thud();
      app.shake = 0.08;
      arena.cheer(0.7);
      sfx.cheer(0.6);
      break;
    case 'gnp': {
      const t = R[1 - e.a];
      particles.burst(t.headWorld.clone(), 'hit', 0.45, camera);
      sfx.hit(0.5);
      t.flash = 0.6;
      app.shake = Math.max(app.shake, 0.035);
      popupAt(t.headWorld, `-${Math.round(e.dmg)}`, 'dmg');
      break;
    }
    case 'escape':
      popupAt(R[e.i].chestWorld, 'LOLOS!', 'info');
      break;
    case 'clash':
      popupAt(R[0].chestWorld.clone().lerp(R[1].chestWorld, 0.5), 'BENTROK!', 'info');
      break;
    case 'fight':
      banner('FIGHT!', 'red');
      sfx.bell(1);
      arena.cheer(0.6);
      sfx.cheer(0.5);
      break;
    case 'bell':
      banner(`AKHIR RONDE ${e.r}`, 'gold', '', true);
      sfx.bell(3);
      break;
    case 'break': {
      const v = app.game && app.game.view();
      if (v) {
        const me = v.me;
        $('breakTitle').textContent = `AKHIR RONDE ${e.r}`;
        const info = $('breakInfo');
        info.innerHTML = '';
        [me, 1 - me].forEach((i) => {
          const d = document.createElement('div');
          const b = document.createElement('b');
          b.textContent = `${Math.round((v.f[i].hp / v.f[i].maxHp) * 100)}%`;
          d.append(b, document.createTextNode(`HP ${app.game.info.players[i].name}`));
          info.appendChild(d);
        });
      }
      clearBanner();
      show('breakOverlay');
      break;
    }
    case 'round':
      show('breakOverlay', false);
      break;
    case 'ko':
      banner(e.method === 'TKO' ? 'TKO!' : 'K.O.!', 'red');
      sfx.thud();
      sfx.bell(4);
      arena.cheer(1.2);
      sfx.cheer(1);
      app.shake = 0.12;
      app.koStart = app.time;
      break;
    case 'over':
      if (app.game && app.game.kind === 'bot') handleResult(app.game.result(), 0);
      break;
    default:
      break;
  }
}

// --------------------------------------------------------------- per frame
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _vel = new THREE.Vector3();
function toBody(rig, w) {
  const p = rig.body.worldToLocal(_v1.copy(w));
  return [p.x, p.y, p.z];
}

function updateFighters(dt, v) {
  for (let i = 0; i < 2; i++) {
    const fv = v.f[i];
    const rig = app.rigs[i];
    const other = app.rigs[1 - i];
    rig.root.position.set(fv.x, 0, fv.z);
    rig.root.rotation.y = fv.yaw;
    rig.root.updateMatrixWorld(true);
    const ctx = {
      time: app.time,
      yaw: fv.yaw,
      hurt: app.hurt[i],
      oppHead: toBody(rig, other.headWorld),
      oppChest: toBody(rig, other.chestWorld),
      oppHips: toBody(rig, other.hips.getWorldPosition(_v2)),
    };
    _vel.set(fv.mvx + fv.kx, 0, fv.mvz + fv.kz);
    rig.update(dt, computePose(fv, ctx), { vel: _vel, speedK: fv.def.speed });
    rig.setSweat(Math.min(1, (1 - fv.st / fv.maxSt) * 0.6 + (1 - fv.hp / fv.maxHp) * 0.4));
    // suara ayunan saat serangan / menghindar dimulai
    const p = app.prev[i];
    if (fv.s === S.ATTACK && (p.s !== S.ATTACK || p.m !== fv.m || fv.t + 0.5 < p.t)) {
      const mv = MOVES[fv.m];
      if (mv) sfx.whoosh(mv.heavy || mv.type === 'grab' ? 0.8 : 0.4);
    } else if (fv.s === S.DODGE && p.s !== S.DODGE) sfx.whoosh(0.3);
    app.prev[i] = { s: fv.s, m: fv.m, t: fv.t };
  }
}

function updateCamera(dt, v) {
  const me = v.me;
  const A = app.rigs[me];
  const B = app.rigs[1 - me];
  const pa = A.hips.getWorldPosition(new THREE.Vector3());
  const pb = B.hips.getWorldPosition(new THREE.Vector3());
  const mid = pa.clone().add(pb).multiplyScalar(0.5);
  mid.y = 0;
  let dx = v.f[1 - me].x - v.f[me].x;
  let dz = v.f[1 - me].z - v.f[me].z;
  const sep = Math.hypot(dx, dz);
  const lying = (f) => f.s === S.DOWN || f.s === S.KO || f.s === S.GNP;
  const target = sep > 0.3 && !lying(v.f[0]) && !lying(v.f[1]) ? Math.atan2(-dz / sep, dx / sep) : null;
  if (app.camAngle === null) app.camAngle = target ?? 0;
  else if (target !== null) {
    let d = target - app.camAngle;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const maxStep = 2.4 * dt;
    app.camAngle += Math.max(-maxStep, Math.min(maxStep, d * Math.min(1, dt * 4)));
  }
  const aspect = window.innerWidth / window.innerHeight;
  const span = Math.max(sep, pa.distanceTo(pb));
  let dist = Math.max(3.4, Math.min(7.8, 2.4 + span * 1.2));
  if (aspect < 1.3) dist *= 1.3 / Math.max(0.55, aspect);
  const height = 1.45 + span * 0.12;
  const pos = new THREE.Vector3(mid.x + Math.sin(app.camAngle) * dist, height, mid.z + Math.cos(app.camAngle) * dist);
  const look = new THREE.Vector3(mid.x, 1.0, mid.z);
  let k = 5;
  if (v.phase === PH.INTRO && v.round === 1) {
    // sinematik pembuka
    const u = Math.min(1, v.phaseT / (RULES.firstIntroTicks * 0.75));
    const ang = app.camAngle + (1 - u) * 2.2;
    const r = 9 - u * (9 - dist);
    pos.set(Math.sin(ang) * r, 4.5 - u * (4.5 - height), Math.cos(ang) * r);
    k = 20;
  } else if (v.phase === PH.KO || (v.phase === PH.OVER && app.koStart >= 0)) {
    const loser = app.rigs[v.winner >= 0 ? 1 - v.winner : 1 - me];
    const lp = loser.hips.getWorldPosition(new THREE.Vector3());
    const tt = app.time - Math.max(0, app.koStart);
    const ang = app.camAngle + tt * 0.35;
    pos.set(lp.x + Math.sin(ang) * 4.3, 1.5 + Math.max(0, 0.6 - tt * 0.2), lp.z + Math.cos(ang) * 4.3);
    look.set(lp.x, 0.75, lp.z);
    k = 3;
  } else if (v.phase === PH.BREAK) {
    pos.set(Math.sin(app.camAngle) * 8, 5.5, Math.cos(app.camAngle) * 8);
    look.set(0, 0.8, 0);
    k = 2;
  }
  const a = 1 - Math.exp(-k * dt);
  app.camPos.lerp(pos, a);
  app.camLook.lerp(look, a);
  camera.position.copy(app.camPos);
  if (app.shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * app.shake;
    camera.position.y += (Math.random() - 0.5) * app.shake;
    app.shake *= Math.exp(-dt * 9);
  }
  camera.lookAt(app.camLook);
}

function setW(id, frac) {
  const key = Math.round(frac * 1000);
  if (app.hudCache[id] === key) return;
  app.hudCache[id] = key;
  $(id).style.width = `${Math.max(0, Math.min(100, frac * 100))}%`;
}
function setText(id, txt) {
  if (app.hudCache[id] === txt) return;
  app.hudCache[id] = txt;
  $(id).textContent = txt;
}

function updateHud(v) {
  const me = v.me;
  const L = v.f[me];
  const R = v.f[1 - me];
  setW('hpL', L.hp / L.maxHp);
  setW('hpTrailL', L.hp / L.maxHp);
  setW('hpR', R.hp / R.maxHp);
  setW('hpTrailR', R.hp / R.maxHp);
  setW('stL', L.st / L.maxSt);
  setW('stR', R.st / R.maxSt);
  $('hpL').classList.toggle('low', L.hp / L.maxHp < 0.3);
  $('hpR').classList.toggle('low', R.hp / R.maxHp < 0.3);
  $('stL').classList.toggle('tired', L.st < 25);
  $('stR').classList.toggle('tired', R.st < 25);
  setText('hudRound', `RONDE ${v.round}/${RULES.rounds}`);
  setText('hudClock', fmtClock(v.clock));
  $('hudClock').classList.toggle('warn', v.phase === PH.FIGHT && v.clock < 600);
  if (app.game.kind === 'online') setText('ping', `ping ${Math.round(app.game.ping)} ms`);
  if (!$('vs').classList.contains('hidden') && (v.phase !== PH.INTRO || v.round > 1 || v.phaseT > 160)) show('vs', false);
  // hitung mundur pembuka ronde
  if (v.phase === PH.INTRO) {
    const len = v.round === 1 ? RULES.firstIntroTicks : RULES.introTicks;
    const rem = len - v.phaseT;
    let key = '';
    if (rem > 130) key = v.round > 1 || v.phaseT > 150 ? `r${v.round}` : '';
    else if (rem > 10) key = `c${Math.ceil((rem - 10) / 40)}`;
    if (key !== app.bannerKey) {
      app.bannerKey = key;
      if (key.startsWith('r')) banner(`RONDE ${v.round}`, 'gold', v.round === RULES.rounds ? 'ronde terakhir!' : '', true);
      else if (key.startsWith('c')) {
        banner(key.slice(1), 'gold', '', false);
        sfx.beep(false);
      }
    }
  } else if (app.bannerKey) app.bannerKey = '';
}

function lobbyFrame(dt) {
  const rig = app.lobbyRig;
  if (!rig) return;
  const la = app.lobbyAnim;
  la.next -= dt;
  let fv = { s: S.IDLE, m: 0, t: 0, dur: 0, down: 0, daze: 0, st: rig.def.st, mvx: 0, mvz: 0, ddx: 0, ddz: 0, kx: 0, kz: 0, def: rig.def };
  if (la.m) {
    la.t += dt * 60;
    const tm = moveTiming(rig.def, la.m);
    if (la.t >= tm.total) la.m = 0;
    else fv = { ...fv, s: S.ATTACK, m: la.m, t: la.t };
  } else if (la.next <= 0) {
    const seq = [ACT.JAB, ACT.CROSS, ACT.HOOK, ACT.KICK, ACT.UPPER, ACT.JAB, ACT.KICK];
    la.m = seq[Math.floor(Math.random() * seq.length)];
    la.t = 0;
    la.next = 1.6 + Math.random() * 1.6;
    sfx.whoosh(0.3);
  }
  rig.root.rotation.y = 0;
  rig.root.updateMatrixWorld(true);
  rig.update(dt, computePose(fv, { time: app.time, yaw: 0, oppHead: [0, 1.62, 1.15], oppChest: [0, 1.3, 1.2] }), { vel: new THREE.Vector3(), speedK: 1 });
  const portrait = window.innerWidth < window.innerHeight;
  const ang = 0.6 + Math.sin(app.time * 0.18) * 0.75;
  const r = portrait ? 4.6 : 3.5;
  app.camPos.set(Math.sin(ang) * r, 1.5, Math.cos(ang) * r);
  camera.position.copy(app.camPos);
  app.camLook.set(0, portrait ? 0.75 : 1.08, 0);
  camera.lookAt(app.camLook);
}

function tick(dt) {
  app.time += dt;
  const g = app.game;
  if (g) {
    g.update(dt);
    const v = g.view();
    if (v && app.rigs[0] && app.rigs[1]) {
      app.lastView = v;
      updateFighters(dt, v);
      updateCamera(dt, v);
      updateHud(v);
    }
  } else lobbyFrame(dt);
  arena.update(dt, app.time, camera.position);
  particles.update(dt);
}

let lastT = performance.now();
let firstFrame = true;
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  tick(dt);
  if (!window.__noRender) renderer.render(scene, camera);
  if (firstFrame) {
    firstFrame = false;
    $('loading').classList.add('fade');
    setTimeout(() => show('loading', false), 600);
  }
  requestAnimationFrame(frame);
}

// --------------------------------------------------------------- tombol UI
function bindUi() {
  const nameIn = $('nameInput');
  nameIn.value = app.name;
  nameIn.addEventListener('change', () => {
    app.name = sanitizeName(nameIn.value);
    nameIn.value = app.name;
    store('do_name', app.name);
    sendHello();
  });
  $('prevF').addEventListener('click', () => selectFighter(app.fighterIdx - 1));
  $('nextF').addEventListener('click', () => selectFighter(app.fighterIdx + 1));
  $('botLevel').value = String(app.botLevel);
  $('botLevel').addEventListener('change', (e) => {
    app.botLevel = Number(e.target.value);
    store('do_bot', String(app.botLevel));
  });
  const unlockAll = () => sfx.unlock();
  window.addEventListener('pointerdown', unlockAll);
  window.addEventListener('keydown', unlockAll);

  $('btnBot').addEventListener('click', () => startBotMatch());
  $('btnRandom').addEventListener('click', () => {
    if (!app.socket || !app.socket.connected) return toast('Belum terhubung ke server.');
    sfx.unlock();
    app.name = sanitizeName($('nameInput').value);
    sendHello();
    app.socket.emit('queue');
    show('searching');
    $('searchInfo').textContent = 'Kamu akan dipertemukan dengan pemain acak yang sedang online.';
    const t0 = Date.now();
    $('searchTime').textContent = '0:00';
    clearInterval(app.searchTimer);
    app.searchTimer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      $('searchTime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 500);
  });
  $('btnCancelSearch').addEventListener('click', () => {
    if (app.socket) app.socket.emit('cancel');
    clearInterval(app.searchTimer);
    show('searching', false);
  });
  $('btnFriend').addEventListener('click', () => {
    if (!app.socket || !app.socket.connected) return toast('Belum terhubung ke server.');
    sfx.unlock();
    sendHello();
    show('friendStart', true);
    show('friendWait', false);
    $('friendErr').textContent = '';
    $('codeInput').value = '';
    show('friendModal');
  });
  $('btnCreateRoom').addEventListener('click', () => app.socket.emit('private:create'));
  const join = () => {
    const code = $('codeInput').value.trim().toUpperCase();
    if (code.length < 4) {
      $('friendErr').textContent = 'Masukkan 4 huruf kode room.';
      return;
    }
    $('friendErr').textContent = '';
    app.socket.emit('private:join', { code });
  };
  $('btnJoinRoom').addEventListener('click', join);
  $('codeInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join();
  });
  $('btnCopyCode').addEventListener('click', async () => {
    const code = $('roomCode').textContent;
    try {
      await navigator.clipboard.writeText(code);
      toast('Kode disalin!');
    } catch {
      toast(`Kode room: ${code}`);
    }
  });
  $('btnCloseFriend').addEventListener('click', () => {
    if (app.socket) app.socket.emit('cancel');
    show('friendModal', false);
  });
  $('btnHelp').addEventListener('click', () => show('helpModal'));
  $('btnCloseHelp').addEventListener('click', () => show('helpModal', false));

  const soundIcon = () => {
    const ic = sfx.muted ? '🔇' : '🔊';
    $('btnSound').textContent = ic;
    $('btnSoundLobby').textContent = ic;
  };
  soundIcon();
  const toggleSound = () => {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    soundIcon();
  };
  $('btnSound').addEventListener('click', toggleSound);
  $('btnSoundLobby').addEventListener('click', toggleSound);

  $('btnExit').addEventListener('click', () => {
    if (!app.game) return;
    $('exitNote').textContent = app.game.kind === 'online' ? 'Kalau keluar sekarang, kamu kalah WO.' : 'Latihan melawan bot akan dihentikan.';
    show('confirmExit');
  });
  $('btnExitNo').addEventListener('click', () => show('confirmExit', false));
  $('btnExitYes').addEventListener('click', () => {
    show('confirmExit', false);
    if (app.game && app.game.kind === 'online' && app.socket) app.socket.emit('leave');
    endGame();
    showLobby();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape') return;
    if (!$('helpModal').classList.contains('hidden')) show('helpModal', false);
    else if (app.game && $('result').classList.contains('hidden')) $('btnExit').click();
  });

  $('btnRematch').addEventListener('click', () => {
    if (!app.game) return;
    if (app.game.kind === 'online') {
      app.socket.emit('rematch');
      $('resNote').textContent = 'Menunggu lawan menyetujui tanding ulang…';
      $('btnRematch').disabled = true;
    } else {
      const opp = app.game.info.players[1].fighter;
      startBotMatch(opp);
    }
  });
  $('btnAgain').addEventListener('click', () => {
    if (!app.game) return;
    if (app.game.kind === 'online') {
      endGame();
      showLobby();
      $('btnRandom').click();
    } else startBotMatch();
  });
  $('btnMenu').addEventListener('click', () => {
    if (app.game && app.game.kind === 'online' && app.socket) app.socket.emit('cancel');
    endGame();
    showLobby();
  });

  input.bindTouch($('touch'));
}

// ------------------------------------------------------------------ mulai
renderRoster();
renderFighterInfo();
bindUi();
buildLobbyRig();
showLobby();
initNet();

window.__lastView = () => app.lastView;
window.__dbgGame = () => app.game;

if (TEST) {
  // mode uji: loop dihentikan, frame dirender manual
  window.__dbg = {
    app,
    input,
    advance(sec, fps = 60) {
      const n = Math.round(sec * fps);
      for (let i = 0; i < n; i++) tick(1 / fps);
    },
    render() {
      renderer.render(scene, camera);
    },
    startBot: (opp, lvl) => {
      if (lvl !== undefined) app.botLevel = lvl;
      startBotMatch(opp);
    },
  };
  show('loading', false);
  document.title = 'ready';
} else {
  requestAnimationFrame(frame);
}
