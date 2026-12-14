// ============================================================================
//  DUEL OKTAGON — model petarung 3D prosedural + rig + IK (tanpa file model)
//  Tiap petarung dibangun dari primitif (silinder, bola) yang ditempel pada
//  sendi. Lengan & kaki digerakkan dengan inverse kinematics 2 tulang, kaki
//  "menapak" ke lantai secara prosedural saat bergerak.
// ============================================================================
import * as THREE from 'three';

export const DIM = {
  ankleH: 0.085, shin: 0.44, thigh: 0.45, hipW: 0.095, hipDrop: 0.05,
  spineH: 0.09, chestH: 0.22, neckH: 0.29, headH: 0.135,
  shoulderW: 0.19, shoulderH: 0.235, upperArm: 0.29, forearm: 0.27, gloveOff: 0.055,
};

// posisi kaki ideal saat kuda-kuda (ruang root, ortodoks: kaki kiri di depan)
const STANCE_FEET = [new THREE.Vector3(0.13, DIM.ankleH, 0.2), new THREE.Vector3(-0.15, DIM.ankleH, -0.21)];

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4();
const _e1 = new THREE.Euler(0, 0, 0, 'YXZ');
const X_AXIS = new THREE.Vector3(1, 0, 0);

function joint(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.order = 'YXZ';
  parent.add(g);
  return g;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

function shortsTexture(sh, leg) {
  // u: 0 = depan, 0.25 = sisi kiri (+X), 0.5 = belakang, 0.75 = sisi kanan
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = sh.main;
    g.fillRect(0, 0, w, h);
    if (sh.pattern === 'split' && leg) {
      g.fillStyle = sh.accent;
      g.fillRect(0, h * 0.5, w, h * 0.5);
    } else if (sh.pattern === 'stripe') {
      g.fillStyle = sh.accent;
      const cx = w * 0.25;
      g.fillRect(cx - 9, 0, 18, h);
      g.fillRect(w * 0.75 - 9, 0, 18, h);
      if (leg) g.fillRect(0, h - 10, w, 10);
    } else if (sh.pattern === 'tiger') {
      g.fillStyle = sh.accent;
      for (let i = 0; i < 14; i++) {
        const x = (i / 14) * w + (i % 2) * 6;
        g.beginPath();
        g.moveTo(x, 0);
        g.quadraticCurveTo(x + 14, h * 0.35, x + 4, h * (0.55 + (i % 3) * 0.12));
        g.lineTo(x + 9, h * (0.55 + (i % 3) * 0.12));
        g.quadraticCurveTo(x + 20, h * 0.3, x + 9, 0);
        g.fill();
      }
      if (leg) {
        g.fillRect(0, h - 8, w, 8);
      }
    }
    if (!leg) {
      // sabuk pinggang
      g.fillStyle = sh.pattern === 'tiger' ? '#1a1a1a' : sh.accent;
      g.fillRect(0, 0, w, 18);
    }
  });
}

function mix(c1, c2, t) {
  return new THREE.Color(c1).lerp(new THREE.Color(c2), t);
}

/**
 * Rig petarung. root: posisi & arah hadap di dunia.
 * body: rotasi seluruh badan (dipakai saat jatuh / terbaring).
 */
export class FighterRig {
  constructor(def, opts = {}) {
    this.def = def;
    const L = def.look;
    this.look = L;
    this.sc = L.height;
    const mu = L.muscle;
    const sw = L.shoulder;
    const fem = L.female;

    this.root = new THREE.Group();
    this.root.name = `fighter-${def.id}`;
    this.body = new THREE.Group();
    this.body.scale.setScalar(this.sc);
    this.body.rotation.order = 'YXZ';
    this.root.add(this.body);

    // ---------------------------------------------------------------- material
    this.mSkin = new THREE.MeshStandardMaterial({ color: L.skin, roughness: 0.55, metalness: 0.0 });
    this.mShorts = new THREE.MeshStandardMaterial({ map: shortsTexture(L.shorts, false), roughness: 0.72 });
    const legTexL = shortsTexture(L.shorts, true);
    const legTexR = legTexL.clone();
    legTexR.offset.x = 0.5;
    legTexR.needsUpdate = true;
    this.mShortsLegL = new THREE.MeshStandardMaterial({ map: legTexL, roughness: 0.72 });
    this.mShortsLegR = new THREE.MeshStandardMaterial({ map: legTexR, roughness: 0.72 });
    this.mGlove = new THREE.MeshStandardMaterial({ color: L.gloves, roughness: 0.3, metalness: 0.05 });
    this.mStrap = new THREE.MeshStandardMaterial({ color: L.strap, roughness: 0.6 });
    this.mHair = new THREE.MeshStandardMaterial({ color: L.hair.color, roughness: 0.92 });
    this.mDark = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.4 });
    this.mEyeW = new THREE.MeshStandardMaterial({ color: '#f2efe9', roughness: 0.3 });
    this.mLip = new THREE.MeshStandardMaterial({ color: mix(L.skin, '#5a1f1f', 0.45), roughness: 0.6 });
    this.mStubble = new THREE.MeshStandardMaterial({ color: mix(L.skin, L.hair.color, 0.38), roughness: 0.9 });
    this.mTop = L.top ? new THREE.MeshStandardMaterial({ color: L.top, roughness: 0.65 }) : null;
    this.mTattoo = L.tattoo ? new THREE.MeshStandardMaterial({ color: L.tattoo, roughness: 0.6 }) : null;
    this.mBand = L.headband ? new THREE.MeshStandardMaterial({ color: L.headband, roughness: 0.7 }) : null;
    this.mAnkle = L.ankle ? new THREE.MeshStandardMaterial({ color: L.ankle, roughness: 0.8 }) : null;
    this.skinMats = [this.mSkin];

    const meshes = [];
    const add = (parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      parent.add(m);
      meshes.push(m);
      return m;
    };
    const sph = new THREE.SphereGeometry(1, 20, 14);
    const sphLo = new THREE.SphereGeometry(1, 12, 8);
    const cyl = (rt, rb, h, seg = 16) => new THREE.CylinderGeometry(rt, rb, h, seg, 1);

    // ------------------------------------------------------------------- sendi
    this.hips = joint(this.body, 0, 0.93, 0);
    this.spine = joint(this.hips, 0, DIM.spineH, 0);
    this.chest = joint(this.spine, 0, DIM.chestH, 0);
    this.neck = joint(this.chest, 0, DIM.neckH, 0);
    this.head = joint(this.neck, 0, DIM.headH, 0);
    this.arms = [];
    this.legs = [];
    for (const side of [1, -1]) {
      const sh = joint(this.chest, side * DIM.shoulderW * sw, DIM.shoulderH, 0);
      const el = joint(sh, 0, -DIM.upperArm, 0);
      const wr = joint(el, 0, -DIM.forearm, 0);
      this.arms.push({ side, sh, el, wr });
      const hip = joint(this.hips, side * DIM.hipW * (fem ? 1.08 : 1), -DIM.hipDrop, 0);
      const kn = joint(hip, 0, -DIM.thigh, 0);
      const an = joint(kn, 0, -DIM.shin, 0);
      this.legs.push({ side, hip, kn, an });
    }

    // --------------------------------------------------------------- badan
    const belly = L.belly;
    // panggul / celana
    add(this.hips, cyl(0.165, fem ? 0.188 : 0.176, 0.2, 20), this.mShorts, 0, -0.02, 0, 1, 1, 0.74);
    // perut
    add(this.spine, cyl(fem ? 0.13 : 0.148 * belly, 0.155 * Math.max(1, belly * 0.98), 0.26, 20), this.mSkin, 0, 0.1, 0.0, 1, 1, 0.68 * belly);
    // rongga dada (V-taper)
    add(this.chest, cyl(0.2 * sw, fem ? 0.14 : 0.152, 0.28, 20), this.mSkin, 0, 0.11, -0.005, 1, 1, 0.62);
    add(this.chest, sph, this.mSkin, 0, 0.225, -0.01, 0.205 * sw, 0.085, 0.13);
    // trapezius
    add(this.chest, sph, this.mSkin, 0, 0.255, -0.03, 0.11 * sw * mu, 0.06, 0.075);
    if (!fem) {
      // otot dada
      for (const s of [1, -1]) add(this.chest, sph, this.mSkin, s * 0.072 * sw, 0.16, 0.065, 0.088 * mu, 0.066 * mu, 0.05 * mu);
      // otot perut (samar)
      for (let r = 0; r < 3; r++)
        for (const s of [1, -1]) add(this.spine, sphLo, this.mSkin, s * 0.032, 0.19 - r * 0.052, 0.086 * belly, 0.027, 0.021, 0.011);
    } else {
      for (const s of [1, -1]) add(this.chest, sph, this.mTop, s * 0.062, 0.135, 0.06, 0.07, 0.068, 0.062);
      add(this.chest, cyl(0.172, 0.15, 0.13, 20), this.mTop, 0, 0.1, 0.0, 1, 1, 0.66);
      for (const s of [1, -1]) add(this.chest, new THREE.BoxGeometry(0.03, 0.16, 0.012), this.mTop, s * 0.1, 0.22, 0.07, 1, 1, 1, -0.25, 0, s * 0.12);
    }
    // leher
    add(this.neck, cyl(0.058 * Math.max(1, mu), 0.07 * Math.max(1, mu), 0.16, 14), this.mSkin, 0, 0.03, -0.01);

    // ---------------------------------------------------------------- kepala
    const H = this.head;
    add(H, sph, this.mSkin, 0, 0.022, -0.005, 0.094, 0.114, 0.104);
    add(H, sph, this.mSkin, 0, -0.042, 0.016, 0.081, 0.068, 0.086); // rahang
    add(H, sphLo, this.mSkin, 0, -0.008, 0.098, 0.017, 0.03, 0.022); // hidung
    for (const s of [1, -1]) {
      add(H, sphLo, this.mSkin, s * 0.093, 0.0, -0.008, 0.017, 0.031, 0.024); // telinga
      add(H, sphLo, this.mEyeW, s * 0.034, 0.023, 0.084, 0.017, 0.012, 0.01);
      add(H, sphLo, this.mDark, s * 0.034, 0.023, 0.092, 0.0085, 0.0085, 0.006);
      add(H, new THREE.BoxGeometry(0.036, 0.009, 0.012), this.mHair, s * 0.036, 0.047, 0.09, 1, 1, 1, 0, 0, s * -0.12);
    }
    add(H, new THREE.BoxGeometry(0.036, 0.007, 0.01), this.mLip, 0, -0.058, 0.093);
    this.buildHair(H, L, add, sph, sphLo, cyl);
    if (L.beard === 'full') {
      add(H, sph, this.mHair, 0, -0.06, 0.03, 0.082, 0.064, 0.082);
      add(H, new THREE.BoxGeometry(0.05, 0.012, 0.014), this.mHair, 0, -0.04, 0.097);
    } else if (L.beard === 'goatee') {
      add(H, sph, this.mHair, 0, -0.098, 0.072, 0.026, 0.035, 0.024);
      add(H, new THREE.BoxGeometry(0.046, 0.01, 0.012), this.mHair, 0, -0.042, 0.097);
    } else if (L.beard === 'stubble') {
      add(H, sph, this.mStubble, 0, -0.056, 0.024, 0.0795, 0.0655, 0.0845);
    }
    if (this.mBand) {
      add(H, new THREE.TorusGeometry(0.1, 0.012, 8, 28), this.mBand, 0, 0.058, -0.004, 0.94, 1.06, 1, Math.PI / 2 - 0.12, 0, 0);
      add(H, new THREE.BoxGeometry(0.025, 0.12, 0.006), this.mBand, 0.02, -0.0, -0.11, 1, 1, 1, 0.25, 0, 0.15);
      add(H, new THREE.BoxGeometry(0.025, 0.1, 0.006), this.mBand, -0.02, 0.01, -0.11, 1, 1, 1, 0.3, 0, -0.1);
    }

    // ---------------------------------------------------------------- lengan
    for (const a of this.arms) {
      add(a.sh, sph, this.mSkin, 0, -0.03, 0, 0.068 * mu * sw, 0.086 * mu, 0.068 * mu); // deltoid
      add(a.sh, cyl(0.056 * mu, 0.045 * mu, DIM.upperArm, 14), this.mSkin, 0, -DIM.upperArm / 2, 0);
      add(a.sh, sph, this.mSkin, 0, -0.13, 0.014, 0.052 * mu, 0.095 * mu, 0.056 * mu); // bisep
      add(a.el, sph, this.mSkin, 0, 0, 0, 0.044 * mu, 0.044 * mu, 0.044 * mu);
      add(a.el, cyl(0.047 * mu, 0.035, DIM.forearm, 14), this.mSkin, 0, -DIM.forearm / 2, 0);
      add(a.el, sph, this.mSkin, 0, -0.08, 0.0, 0.048 * mu, 0.075, 0.046 * mu);
      // sarung tangan MMA
      add(a.wr, cyl(0.041, 0.043, 0.06, 14), this.mStrap, 0, -0.005, 0);
      a.glove = add(a.wr, sph, this.mGlove, 0, -DIM.gloveOff, 0.006, 0.058, 0.068, 0.062);
      add(a.wr, sphLo, this.mGlove, 0, -0.065, 0.045, 0.045, 0.03, 0.03);
      if (this.mTattoo) {
        for (const y of [-0.07, -0.1, -0.13]) add(a.sh, cyl(0.058 * mu, 0.056 * mu, 0.012, 14), this.mTattoo, 0, y, 0, 1.02, 1, 1.02);
        add(a.el, cyl(0.046 * mu, 0.044 * mu, 0.014, 14), this.mTattoo, 0, -0.06, 0, 1.03, 1, 1.03);
      }
    }

    // ---------------------------------------------------------------- kaki
    for (const l of this.legs) {
      add(l.hip, sph, this.mShorts, 0, 0, 0, 0.1 * mu, 0.1, 0.1 * mu);
      add(l.hip, cyl(0.094 * mu, 0.064 * mu, DIM.thigh, 14), this.mSkin, 0, -DIM.thigh / 2, 0);
      add(l.hip, cyl(0.106 * mu, 0.093 * mu, 0.25, 16), l.side > 0 ? this.mShortsLegL : this.mShortsLegR, 0, -0.11, 0);
      add(l.kn, sph, this.mSkin, 0, 0, 0.008, 0.058 * mu, 0.058 * mu, 0.06 * mu);
      add(l.kn, cyl(0.058 * mu, 0.038, DIM.shin, 14), this.mSkin, 0, -DIM.shin / 2, 0);
      add(l.kn, sph, this.mSkin, 0, -0.13, -0.022, 0.053 * mu, 0.11, 0.058 * mu); // betis
      add(l.an, sph, this.mSkin, 0, -0.045, 0.06, 0.047, 0.032, 0.112); // telapak
      add(l.an, sph, this.mSkin, 0, -0.04, -0.012, 0.04, 0.04, 0.045); // tumit
      if (this.mAnkle) add(l.an, cyl(0.046, 0.05, 0.08, 12), this.mAnkle, 0, 0.015, 0.005);
    }
    this.meshes = meshes;

    // ------------------------------------------------------------ status anim
    this.cur = null;
    this.footState = [0, 1].map(() => ({ plant: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), stepping: false, p: 0, dur: 0.15, lift: 0.06, init: false, poseW: 0, wasPose: false }));
    this.footWorld = [new THREE.Vector3(), new THREE.Vector3()];
    this.headWorld = new THREE.Vector3();
    this.chestWorld = new THREE.Vector3();
    this.handWorld = [new THREE.Vector3(), new THREE.Vector3()];
    this.flash = 0;
    this.tail = this.tail || null;
    this.tailVel = new THREE.Vector2();
    this.tailAng = new THREE.Vector2();
    this.prevHead = new THREE.Vector3();
    if (opts.noShadow) for (const m of meshes) m.castShadow = false;
  }

  buildHair(H, L, add, sph, sphLo, cyl) {
    const st = L.hair.style;
    const capGeo = (cover) => new THREE.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, Math.PI * cover);
    if (st === 'short' || st === 'ponytail' || st === 'topknot') {
      add(H, capGeo(0.5), this.mHair, 0, 0.03, -0.012, 0.101, 0.124, 0.113, -0.32, 0, 0);
    }
    if (st === 'buzz') {
      add(H, capGeo(0.46), this.mStubble, 0, 0.03, -0.008, 0.097, 0.12, 0.108, -0.3, 0, 0).material = new THREE.MeshStandardMaterial({ color: mix(L.skin, L.hair.color, 0.7), roughness: 1 });
    }
    if (st === 'mohawk') {
      add(H, capGeo(0.44), this.mStubble, 0, 0.03, -0.008, 0.097, 0.12, 0.108, -0.3, 0, 0);
      for (let i = 0; i < 7; i++) {
        const a = -0.9 + i * 0.36;
        add(H, new THREE.BoxGeometry(0.026, 0.075, 0.05), this.mHair, 0, 0.025 + Math.cos(a) * 0.112, -0.005 + Math.sin(a) * 0.105, 1, 1, 1, a, 0, 0);
      }
    }
    if (st === 'ponytail') {
      add(H, sph, this.mHair, 0, 0.06, -0.1, 0.045, 0.045, 0.04);
      const pivot = joint(H, 0, 0.055, -0.125);
      add(pivot, cyl(0.03, 0.012, 0.22, 10), this.mHair, 0, -0.11, -0.01);
      add(pivot, sph, this.mHair, 0, -0.02, 0, 0.032, 0.04, 0.032);
      this.tail = pivot;
    }
    if (st === 'topknot') {
      add(H, sph, this.mHair, 0, 0.135, -0.04, 0.042, 0.038, 0.042);
      add(H, cyl(0.02, 0.025, 0.03, 10), this.mStrap, 0, 0.11, -0.035, 1, 1, 1, -0.4, 0, 0);
    }
    if (st === 'bald') {
      this.mSkin.roughness = 0.45;
    }
  }

  dispose() {
    const mats = new Set();
    const geos = new Set();
    this.root.traverse((o) => {
      if (o.isMesh) {
        geos.add(o.geometry);
        mats.add(o.material);
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) {
      if (m.map) m.map.dispose();
      m.dispose();
    }
  }

  // ------------------------------------------------------------------- IK
  /** IK dua tulang. target & pole dalam koordinat dunia. */
  solveTwoBone(j1, j2, L1, L2, target, poleDir) {
    j1.parent.updateWorldMatrix(true, false);
    const p1 = _v1.copy(j1.position).applyMatrix4(j1.parent.matrixWorld);
    const toT = _v2.subVectors(target, p1);
    let d = toT.length();
    const maxD = (L1 + L2) * 0.999;
    d = Math.max(Math.abs(L1 - L2) + 0.01, Math.min(maxD, d));
    const u = toT.normalize();
    const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
    const a1 = Math.acos(Math.max(-1, Math.min(1, cosA)));
    // komponen pole yang tegak lurus u
    const v = _v3.copy(poleDir).addScaledVector(u, -poleDir.dot(u));
    if (v.lengthSq() < 1e-8) v.set(0, -1, 0).addScaledVector(u, u.y).normalize();
    else v.normalize();
    const elbow = _v4.copy(p1).addScaledVector(u, L1 * Math.cos(a1)).addScaledVector(v, L1 * Math.sin(a1));
    const endP = _v5.copy(p1).addScaledVector(u, d);
    const dir1 = elbow.sub(p1).normalize(); // _v4
    const dir2 = endP.sub(_v1.copy(p1).addScaledVector(dir1, L1)).normalize(); // _v5
    // basis: -Y = dir1, Z = arah tekuk
    const yAx = _v2.copy(dir1).negate();
    const zAx = _v3.copy(dir2).addScaledVector(dir1, -dir2.dot(dir1));
    if (zAx.lengthSq() < 1e-8) {
      zAx.copy(poleDir).addScaledVector(dir1, -poleDir.dot(dir1));
      if (zAx.lengthSq() < 1e-8) zAx.set(0, 0, 1);
    }
    zAx.normalize();
    const xAx = _v1.crossVectors(yAx, zAx).normalize();
    _m1.makeBasis(xAx, yAx, zAx);
    _q1.setFromRotationMatrix(_m1);
    j1.parent.getWorldQuaternion(_q2);
    j1.quaternion.copy(_q2.invert().multiply(_q1));
    const bend = Math.acos(Math.max(-1, Math.min(1, dir1.dot(dir2))));
    j2.quaternion.setFromAxisAngle(X_AXIS, -bend);
  }

  // ---------------------------------------------------------- foot planting
  stepFeet(dt, vel, speedK) {
    const fs = this.footState;
    const ideal = [_v1, _v2];
    for (let i = 0; i < 2; i++) {
      ideal[i].copy(STANCE_FEET[i]).multiplyScalar(this.sc);
      this.root.localToWorld(ideal[i]);
      ideal[i].addScaledVector(vel, 0.11);
      ideal[i].y = DIM.ankleH * this.sc;
      const f = fs[i];
      if (!f.init) {
        f.plant.copy(ideal[i]);
        f.init = true;
      }
    }
    for (const f of fs) {
      if (f.stepping) {
        f.p += dt / f.dur;
        if (f.p >= 1) {
          f.stepping = false;
          f.plant.copy(f.to);
        }
      }
    }
    if (!fs[0].stepping && !fs[1].stepping) {
      const e0 = fs[0].poseW > 0.5 ? 0 : fs[0].plant.distanceTo(ideal[0]);
      const e1 = fs[1].poseW > 0.5 ? 0 : fs[1].plant.distanceTo(ideal[1]);
      const i = e0 >= e1 ? 0 : 1;
      const e = i === 0 ? e0 : e1;
      const spd = vel.length();
      const thr = spd > 0.3 ? 0.1 : 0.14;
      if (e > thr) {
        const f = fs[i];
        f.stepping = true;
        f.p = 0;
        f.from.copy(f.plant);
        f.to.copy(ideal[i]);
        f.dur = Math.max(0.1, Math.min(0.2, 0.2 - spd * 0.025)) / speedK;
        f.lift = Math.min(0.09, 0.035 + e * 0.25);
      }
    }
    for (let i = 0; i < 2; i++) {
      const f = fs[i];
      if (f.stepping) {
        const s = f.p * f.p * (3 - 2 * f.p);
        this.footWorld[i].lerpVectors(f.from, f.to, s);
        this.footWorld[i].y += Math.sin(Math.PI * f.p) * f.lift;
      } else this.footWorld[i].copy(f.plant);
    }
  }

  resetFeet() {
    for (const f of this.footState) {
      f.init = false;
      f.stepping = false;
    }
  }

  // ------------------------------------------------------------------- pose
  /**
   * Terapkan pose (target) dengan penghalusan, lalu IK.
   * ctx: { vel: Vector3 (kecepatan dunia), dt, speedK }
   */
  update(dt, target, ctx) {
    if (!this.cur) this.cur = clonePose(target);
    const c = this.cur;
    const a = 1 - Math.exp(-target.k * dt);
    for (const k of SCALARS) c[k] += (target[k] - c[k]) * a;
    for (const k of VECS) {
      const cv = c[k];
      const tv = target[k];
      cv[0] += (tv[0] - cv[0]) * a;
      cv[1] += (tv[1] - cv[1]) * a;
      cv[2] += (tv[2] - cv[2]) * a;
    }
    // kaki: target pose (bisa null = menapak)
    for (let i = 0; i < 2; i++) {
      const key = i === 0 ? 'lf' : 'rf';
      const tv = target[key];
      const fs = this.footState[i];
      const goal = tv ? 1 : 0;
      fs.poseW += (goal - fs.poseW) * (1 - Math.exp(-(target.footK || 16) * dt));
      if (tv) {
        if (!c[key]) c[key] = tv.slice();
        else for (let j = 0; j < 3; j++) c[key][j] += (tv[j] - c[key][j]) * a;
        fs.wasPose = true;
      } else if (fs.wasPose && fs.poseW < 0.02) {
        fs.wasPose = false;
        fs.plant.copy(this.footWorld[i]);
        fs.plant.y = DIM.ankleH * this.sc;
        fs.stepping = false;
      }
    }

    this.body.rotation.set(c.bodyRx, c.bodyRy, c.bodyRz);
    this.body.position.set(0, c.bodyY, c.bodyZ);
    this.hips.position.set(c.hipsX, c.hipsY, c.hipsZ);
    this.hips.rotation.set(c.hipsRx, c.hipsRy, c.hipsRz);
    this.spine.rotation.set(c.spineRx, c.spineRy, c.spineRz);
    this.chest.rotation.set(c.chestRx, c.chestRy, c.chestRz);
    this.neck.rotation.set(c.neckRx, c.neckRy, c.neckRz);
    this.head.rotation.set(c.headRx, c.headRy, c.headRz);
    this.root.updateMatrixWorld(true);

    const bq = this.body.getWorldQuaternion(_q1).clone();
    const sc = this.sc;

    // lengan
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      const h = i === 0 ? c.lh : c.rh;
      const e = i === 0 ? c.le : c.re;
      const tgt = this.body.localToWorld(new THREE.Vector3(h[0], h[1], h[2]));
      const pole = new THREE.Vector3(e[0], e[1], e[2]).normalize().applyQuaternion(bq);
      this.solveTwoBone(arm.sh, arm.el, DIM.upperArm * sc, (DIM.forearm + DIM.gloveOff) * sc, tgt, pole);
    }

    // kaki
    this.stepFeet(dt, ctx.vel, ctx.speedK || 1);
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i];
      const fs = this.footState[i];
      const planted = this.body.worldToLocal(_v4.copy(this.footWorld[i]));
      const pv = i === 0 ? c.lf : c.rf;
      const tl = new THREE.Vector3().copy(planted);
      if (pv && fs.poseW > 0.001) tl.lerp(new THREE.Vector3(pv[0], pv[1], pv[2]), Math.min(1, fs.poseW));
      const tgt = this.body.localToWorld(tl);
      const kh = i === 0 ? c.lk : c.rk;
      const pole = new THREE.Vector3(kh[0], kh[1], kh[2]).normalize().applyQuaternion(bq);
      this.solveTwoBone(leg.hip, leg.kn, DIM.thigh * sc, DIM.shin * sc, tgt, pole);
      // orientasi telapak: ikut badan + yaw/pitch
      leg.kn.updateWorldMatrix(true, false);
      _e1.set(i === 0 ? c.lfp : c.rfp, i === 0 ? c.lfy : c.rfy, 0, 'YXZ');
      const want = new THREE.Quaternion().setFromEuler(_e1).premultiply(bq);
      leg.kn.getWorldQuaternion(_q2);
      leg.an.quaternion.copy(_q2.invert().multiply(want));
    }

    // kuncir rambut (pegas sederhana)
    this.root.updateMatrixWorld(true);
    this.head.getWorldPosition(this.headWorld);
    if (this.tail && dt > 0) {
      const vx = (this.headWorld.x - this.prevHead.x) / dt;
      const vy = (this.headWorld.y - this.prevHead.y) / dt;
      const vz = (this.headWorld.z - this.prevHead.z) / dt;
      const inv = this.root.quaternion.clone().invert();
      const lv = new THREE.Vector3(vx, vy, vz).applyQuaternion(inv);
      const tx = Math.max(-0.9, Math.min(0.9, lv.z * 0.35 + lv.y * 0.2)) + 0.25;
      const tz = Math.max(-0.7, Math.min(0.7, -lv.x * 0.3));
      this.tailVel.x += ((tx - this.tailAng.x) * 60 - this.tailVel.x * 7) * dt;
      this.tailVel.y += ((tz - this.tailAng.y) * 60 - this.tailVel.y * 7) * dt;
      this.tailAng.x += this.tailVel.x * dt;
      this.tailAng.y += this.tailVel.y * dt;
      this.tail.rotation.set(this.tailAng.x, 0, this.tailAng.y);
    }
    this.prevHead.copy(this.headWorld);
    this.chest.getWorldPosition(this.chestWorld);
    this.arms[0].glove.getWorldPosition(this.handWorld[0]);
    this.arms[1].glove.getWorldPosition(this.handWorld[1]);
    this.leftFootWorld = this.legs[0].an.getWorldPosition(new THREE.Vector3());
    this.rightFootWorld = this.legs[1].an.getWorldPosition(new THREE.Vector3());

    // efek kilat terkena pukulan + kulit berkeringat
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4);
    this.mSkin.emissive.setRGB(this.flash * 0.6, this.flash * 0.05, this.flash * 0.02);
  }

  setSweat(k) {
    this.mSkin.roughness = 0.55 - k * 0.25;
  }
}

export const SCALARS = [
  'bodyRx', 'bodyRy', 'bodyRz', 'bodyY', 'bodyZ',
  'hipsX', 'hipsY', 'hipsZ', 'hipsRx', 'hipsRy', 'hipsRz',
  'spineRx', 'spineRy', 'spineRz', 'chestRx', 'chestRy', 'chestRz',
  'neckRx', 'neckRy', 'neckRz', 'headRx', 'headRy', 'headRz',
  'lfp', 'rfp', 'lfy', 'rfy',
];
export const VECS = ['lh', 'rh', 'le', 're', 'lk', 'rk'];

export function clonePose(p) {
  const o = { k: p.k, footK: p.footK };
  for (const k of SCALARS) o[k] = p[k];
  for (const k of VECS) o[k] = p[k].slice();
  o.lf = p.lf ? p.lf.slice() : null;
  o.rf = p.rf ? p.rf.slice() : null;
  return o;
}
