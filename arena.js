// ============================================================================
//  DUEL OKTAGON — arena: matras oktagon, pagar, lampu, penonton, efek
// ============================================================================
import * as THREE from 'three';
import { ARENA } from '../shared/config.js';

const R_VERT = ARENA.apothem / Math.cos(Math.PI / 8) + 0.06; // radius sudut (tiang)

function tex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.linear ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  return t;
}

function octPath(g, cx, cy, r, rot = Math.PI / 8) {
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + (i * Math.PI) / 4;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

function matTexture() {
  return tex(2048, 2048, (g, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const R = w / 2;
    g.fillStyle = '#121418';
    g.fillRect(0, 0, w, h);
    // kanvas utama
    octPath(g, cx, cy, R * 0.97);
    g.fillStyle = '#e8e4dc';
    g.fill();
    // tekstur halus
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.035})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    // pita gelap di tepi
    g.lineWidth = 46;
    g.strokeStyle = '#1b2230';
    octPath(g, cx, cy, R * 0.93);
    g.stroke();
    g.lineWidth = 6;
    g.strokeStyle = '#c62828';
    octPath(g, cx, cy, R * 0.895);
    g.stroke();
    // sudut merah & biru
    const corner = (ang, col) => {
      g.save();
      g.translate(cx + Math.cos(ang) * R * 0.78, cy + Math.sin(ang) * R * 0.78);
      g.rotate(ang + Math.PI / 2);
      g.fillStyle = col;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.moveTo(-90, -40);
      g.lineTo(90, -40);
      g.lineTo(0, 70);
      g.closePath();
      g.fill();
      g.restore();
    };
    corner(Math.PI, '#d32f2f');
    corner(0, '#1e5bd8');
    // logo tengah
    g.save();
    g.translate(cx, cy);
    g.lineWidth = 16;
    g.strokeStyle = '#1b2230';
    g.beginPath();
    g.arc(0, 0, 330, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 6;
    g.strokeStyle = '#c62828';
    g.beginPath();
    g.arc(0, 0, 300, 0, Math.PI * 2);
    g.stroke();
    // emblem sayap
    g.fillStyle = '#c62828';
    for (const s of [1, -1]) {
      g.save();
      g.scale(s, 1);
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.moveTo(40, -40 + k * 22);
        g.quadraticCurveTo(170 - k * 12, -120 + k * 30, 250 - k * 30, -60 + k * 34);
        g.quadraticCurveTo(160 - k * 10, -40 + k * 26, 40, -18 + k * 22);
        g.fill();
      }
      g.restore();
    }
    g.fillStyle = '#1b2230';
    g.font = '900 150px "Arial Black", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('DUEL', 0, 95);
    g.font = '900 78px "Arial Black", Impact, sans-serif';
    g.fillStyle = '#c62828';
    g.fillText('OKTAGON', 0, 200);
    g.restore();
    // tulisan di sisi
    g.fillStyle = 'rgba(27,34,48,0.75)';
    g.font = '900 70px "Arial Black", Impact, sans-serif';
    g.textAlign = 'center';
    for (const [ang, txt] of [
      [-Math.PI / 2, 'TARUNG BERSIH'],
      [Math.PI / 2, 'JUARA SEJATI'],
    ]) {
      g.save();
      g.translate(cx + Math.cos(ang) * R * 0.62, cy + Math.sin(ang) * R * 0.62);
      g.rotate(ang + Math.PI / 2);
      g.fillText(txt, 0, 0);
      g.restore();
    }
  });
}

function fenceTexture() {
  return tex(
    128,
    128,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = 'rgba(30,30,32,1)';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(0, h / 2);
      g.lineTo(w / 2, 0);
      g.lineTo(w, h / 2);
      g.lineTo(w / 2, h);
      g.closePath();
      g.stroke();
    },
    { repeat: true },
  );
}

export class Arena {
  constructor(scene, quality) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.panels = [];
    this.excite = 0;
    this.buildFloor();
    this.buildFence();
    this.buildLights(quality);
    this.buildCrowd(quality);
  }

  buildFloor() {
    const g = this.group;
    // lantai gedung
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: '#0b0d12', roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.0;
    floor.receiveShadow = true;
    g.add(floor);
    // panggung
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(R_VERT + 0.7, R_VERT + 0.8, 1.0, 8, 1, false, Math.PI / 8),
      new THREE.MeshStandardMaterial({ color: '#151a24', roughness: 0.6, metalness: 0.2 }),
    );
    base.position.y = -0.5;
    base.receiveShadow = true;
    g.add(base);
    // matras
    const matR = R_VERT + 0.6;
    const mat = new THREE.Mesh(
      new THREE.CircleGeometry(matR, 8, Math.PI / 8),
      new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.85, metalness: 0 }),
    );
    mat.rotation.x = -Math.PI / 2;
    mat.position.y = 0.001;
    mat.receiveShadow = true;
    // sesuaikan UV agar tekstur oktagon pas dengan geometri
    const uv = mat.geometry.attributes.uv;
    const pos = mat.geometry.attributes.position;
    const texR = matR / 0.97;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, 0.5 + pos.getX(i) / (2 * texR), 0.5 + pos.getY(i) / (2 * texR));
    }
    g.add(mat);
  }

  buildFence() {
    const g = this.group;
    const postMat = new THREE.MeshStandardMaterial({ color: '#16181d', roughness: 0.5 });
    const padMat = new THREE.MeshStandardMaterial({ color: '#1d2433', roughness: 0.75 });
    const redPad = new THREE.MeshStandardMaterial({ color: '#b71c1c', roughness: 0.7 });
    const bluePad = new THREE.MeshStandardMaterial({ color: '#1e4fbf', roughness: 0.7 });
    const fenceTex = fenceTexture();
    const H = 1.8;
    for (let i = 0; i < 8; i++) {
      const a0 = Math.PI / 8 + (i * Math.PI) / 4;
      const a1 = a0 + Math.PI / 4;
      const p0 = new THREE.Vector3(Math.cos(a0) * R_VERT, 0, Math.sin(a0) * R_VERT);
      const p1 = new THREE.Vector3(Math.cos(a1) * R_VERT, 0, Math.sin(a1) * R_VERT);
      // tiang + bantalan
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, H + 0.1, 10), postMat);
      post.position.set(p0.x, (H + 0.1) / 2, p0.z);
      post.castShadow = true;
      g.add(post);
      const isRed = Math.abs(Math.cos(a0) + 1) < 0.2;
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.25, 12), i === 3 ? redPad : i === 7 ? bluePad : padMat);
      pad.position.set(p0.x * 0.995, 0.85, p0.z * 0.995);
      pad.castShadow = true;
      g.add(pad);
      void isRed;
      // panel kawat
      const mid = p0.clone().add(p1).multiplyScalar(0.5);
      const len = p0.distanceTo(p1);
      const t = fenceTex.clone();
      t.repeat.set(len / 0.075, H / 0.075);
      t.needsUpdate = true;
      const mat = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4, depthWrite: false });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, H - 0.25), mat);
      panel.position.set(mid.x, 0.25 + (H - 0.25) / 2, mid.z);
      panel.lookAt(0, panel.position.y, 0);
      g.add(panel);
      const normal = mid.clone().setY(0).normalize();
      this.panels.push({ mat, normal });
      // rel atas & bantalan bawah
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, len + 0.05, 10), padMat);
      rail.position.set(mid.x, H, mid.z);
      rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
      rail.castShadow = true;
      g.add(rail);
      const bot = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, 0.08), padMat);
      bot.position.set(mid.x, 0.125, mid.z);
      bot.lookAt(0, 0.125, 0);
      g.add(bot);
    }
  }

  buildLights(quality) {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#7f8fb8', '#20180f', 0.55));
    const key = new THREE.SpotLight('#fff4e6', 140, 30, 0.62, 0.55, 1.4);
    key.position.set(0, 10, 0);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(quality.shadow, quality.shadow);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.camera.near = 4;
    key.shadow.camera.far = 14;
    s.add(key, key.target);
    this.key = key;
    const rimCols = ['#ffd3a6', '#a8c6ff', '#ffd3a6', '#a8c6ff'];
    rimCols.forEach((c, i) => {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const l = new THREE.SpotLight(c, 70, 26, 0.5, 0.7, 1.4);
      l.position.set(Math.cos(a) * 9, 7.5, Math.sin(a) * 9);
      l.target.position.set(0, 1, 0);
      s.add(l, l.target);
    });
    // rangka lampu di atas
    const truss = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.08, 6, 8), new THREE.MeshStandardMaterial({ color: '#2a2f3a', metalness: 0.7, roughness: 0.4 }));
    truss.rotation.x = Math.PI / 2;
    truss.rotation.z = Math.PI / 8;
    truss.position.y = 7.2;
    this.group.add(truss);
    const lampGeo = new THREE.BoxGeometry(0.5, 0.18, 0.5);
    const lampMat = new THREE.MeshStandardMaterial({ color: '#222', emissive: '#fff2d8', emissiveIntensity: 2.2 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(Math.cos(a) * 6.4, 7.05, Math.sin(a) * 6.4);
      this.group.add(lamp);
    }
  }

  buildCrowd(quality) {
    const n = quality.crowd;
    const bodyGeo = new THREE.BoxGeometry(0.44, 0.62, 0.3);
    bodyGeo.translate(0, 0.31, 0);
    const headGeo = new THREE.SphereGeometry(0.12, 8, 6);
    headGeo.translate(0, 0.76, 0);
    const mkMat = () => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.9 });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.crowdUniforms.uTime;
        sh.uniforms.uExcite = this.crowdUniforms.uExcite;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uExcite;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            float fid = float(gl_InstanceID);
            float ph = fid * 1.731;
            float spd = 3.0 + mod(fid, 5.0) * 0.6;
            transformed.y += abs(sin(uTime * spd * (0.6 + uExcite) + ph)) * (0.02 + uExcite * 0.16);`,
          );
      };
      return m;
    };
    this.crowdUniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
    const bodies = new THREE.InstancedMesh(bodyGeo, mkMat(), n);
    const heads = new THREE.InstancedMesh(headGeo, mkMat(), n);
    const shirt = ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#37474f', '#eeeeee', '#212121', '#ef6c00', '#00838f'];
    const skin = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#a0522d'];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    let k = 0;
    const rows = 9;
    for (let r = 0; r < rows && k < n; r++) {
      const rad = 8.2 + r * 1.05;
      const y = -0.6 + r * 0.55;
      const count = Math.floor((2 * Math.PI * rad) / 0.62);
      for (let i = 0; i < count && k < n; i++) {
        if (Math.random() < 0.12) continue;
        const a = (i / count) * Math.PI * 2 + r * 0.13;
        // lorong masuk petarung
        if (Math.abs(Math.sin(a)) < 0.1 && Math.cos(a) < 0) continue;
        const x = Math.cos(a) * rad;
        const z = Math.sin(a) * rad;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-x, -z));
        const sc = 0.9 + Math.random() * 0.2;
        m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sc, sc, sc));
        bodies.setMatrixAt(k, m4);
        heads.setMatrixAt(k, m4);
        bodies.setColorAt(k, col.set(shirt[(Math.random() * shirt.length) | 0]).multiplyScalar(0.55));
        heads.setColorAt(k, col.set(skin[(Math.random() * skin.length) | 0]).multiplyScalar(0.6));
        k++;
      }
    }
    bodies.count = k;
    heads.count = k;
    this.group.add(bodies, heads);
    // tribun
    for (let r = 0; r < rows; r++) {
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(8.2 + r * 1.05 + 0.5, 8.2 + r * 1.05 + 0.5, 0.55, 48, 1, true),
        new THREE.MeshStandardMaterial({ color: '#0e1016', roughness: 1, side: THREE.BackSide }),
      );
      ring.position.y = -0.6 + r * 0.55 - 0.27;
      this.group.add(ring);
    }
    // kilatan kamera penonton
    const fl = 60;
    const fgeo = new THREE.BufferGeometry();
    const fpos = new Float32Array(fl * 3);
    for (let i = 0; i < fl; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 8.5 + Math.random() * 8;
      fpos[i * 3] = Math.cos(a) * r;
      fpos[i * 3 + 1] = -0.2 + ((r - 8.5) / 8) * 4.5 + 0.9;
      fpos[i * 3 + 2] = Math.sin(a) * r;
    }
    fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
    this.flashAlpha = new Float32Array(fl);
    fgeo.setAttribute('alpha', new THREE.BufferAttribute(this.flashAlpha, 1));
    const fmat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = 70.0 / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.0,d) * vA; gl_FragColor = vec4(1.0,1.0,0.95,a); }',
    });
    this.flashes = new THREE.Points(fgeo, fmat);
    this.group.add(this.flashes);
  }

  cheer(amount) {
    this.excite = Math.min(1.2, this.excite + amount);
  }

  update(dt, time, camPos) {
    this.excite = Math.max(0.08, this.excite - dt * 0.35);
    this.crowdUniforms.uTime.value = time;
    this.crowdUniforms.uExcite.value = this.excite;
    const fa = this.flashAlpha;
    const rate = 0.3 + this.excite * 3;
    for (let i = 0; i < fa.length; i++) {
      fa[i] = Math.max(0, fa[i] - dt * 9);
      if (Math.random() < rate * dt * 0.25) fa[i] = 1;
    }
    this.flashes.geometry.attributes.alpha.needsUpdate = true;
    // panel pagar di depan kamera dibuat transparan agar duel terlihat jelas
    if (camPos) {
      const cdir = new THREE.Vector3(camPos.x, 0, camPos.z);
      const far = cdir.length();
      cdir.normalize();
      for (const p of this.panels) {
        const facing = p.normal.dot(cdir);
        const target = far > ARENA.apothem && facing > 0.35 ? 0.12 : 0.9;
        p.mat.opacity += (target - p.mat.opacity) * Math.min(1, dt * 6);
      }
    }
  }
}

// ----------------------------------------------------------------------------
//  Partikel: percikan pukulan & keringat
// ----------------------------------------------------------------------------
export class Particles {
  constructor(scene, max = 400) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      vertexShader:
        'attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 300.0 / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vC; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.05,d); gl_FragColor = vec4(vC * a, a); }',
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
    // cincin benturan
    this.rings = [];
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.6, 1, 32),
        new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      ring.visible = false;
      scene.add(ring);
      this.rings.push({ mesh: ring, t: 1 });
    }
  }

  spawn(p, v, color, size, life, grav) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.baseSize[i] = size;
    this.size[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = grav;
  }

  burst(at, kind, power, camera) {
    const c1 = new THREE.Color(kind === 'block' ? '#9ec9ff' : '#fff1b0');
    const c2 = new THREE.Color('#ffffff');
    const sweat = new THREE.Color('#bfe6ff');
    const n = kind === 'block' ? 10 : 12 + Math.round(power * 10);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 4 * (0.5 + power));
      this.spawn(at, v, Math.random() < 0.5 ? c1 : c2, 0.05 + Math.random() * 0.05, 0.25 + Math.random() * 0.2, 6);
    }
    if (kind !== 'block') {
      for (let i = 0; i < 6 + power * 8; i++) {
        v.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(1.2 + Math.random() * 2);
        this.spawn(at, v, sweat, 0.03 + Math.random() * 0.03, 0.6 + Math.random() * 0.4, 9.8);
      }
    }
    const r = this.rings.find((x) => x.t >= 1) || this.rings[0];
    r.t = 0;
    r.power = power;
    r.kind = kind;
    r.mesh.position.copy(at);
    if (camera) r.mesh.quaternion.copy(camera.quaternion);
    r.mesh.visible = true;
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.01) {
        this.pos[i * 3 + 1] = 0.01;
        this.vel[i * 3 + 1] *= -0.2;
      }
      this.size[i] = this.baseSize[i] * k;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    for (const r of this.rings) {
      if (r.t >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.t += dt * 5;
      const s = 0.05 + r.t * (0.25 + r.power * 0.35);
      r.mesh.scale.setScalar(s);
      r.mesh.material.opacity = (1 - r.t) * 0.8;
    }
  }
}
