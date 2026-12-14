// ============================================================================
//  DUEL OKTAGON — input keyboard & layar sentuh
//  Petarungmu selalu tampil di KIRI layar, jadi:
//    D / →  = maju ke lawan     A / ←  = mundur
//    W / ↑  = geser ke dalam     S / ↓  = geser ke luar layar
// ============================================================================
import { ACT } from '../shared/config.js';

const KEY_ACT = {
  KeyJ: ACT.JAB,
  KeyK: ACT.CROSS,
  KeyL: ACT.HOOK,
  KeyU: ACT.UPPER,
  KeyI: ACT.KICK,
  KeyO: ACT.TD,
  ShiftLeft: ACT.DODGE,
  ShiftRight: ACT.DODGE,
  KeyT: ACT.TAUNT,
};
const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  constructor() {
    this.keys = new Set();
    this.queue = [];
    this.enabled = false;
    this.touch = { x: 0, y: 0, block: false };
    this.onAction = null;
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const a = KEY_ACT[e.code];
      if (a) this.press(a);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.reset();
    });
  }

  press(a) {
    if (this.queue.length < 3) this.queue.push(a);
    if (this.onAction) this.onAction(a);
  }

  reset() {
    this.keys.clear();
    this.queue.length = 0;
    this.touch.x = 0;
    this.touch.y = 0;
    this.touch.block = false;
  }

  /** Satu input per tick simulasi (aksi diambil satu per tick). */
  sample() {
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let mz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    mx = Math.max(-1, Math.min(1, mx + this.touch.x));
    mz = Math.max(-1, Math.min(1, mz + this.touch.y));
    return {
      mx,
      mz,
      blk: k.has('Space') || this.touch.block,
      act: this.enabled ? this.queue.shift() || 0 : 0,
    };
  }

  /** Pasang kontrol sentuh: joystick kiri + tombol kanan. */
  bindTouch(root) {
    const zone = root.querySelector('.joy-zone');
    const base = root.querySelector('.joy-base');
    const knob = root.querySelector('.joy-knob');
    let pid = null;
    let ox = 0;
    let oy = 0;
    const R = 56;
    const move = (e) => {
      if (e.pointerId !== pid) return;
      let dx = e.clientX - ox;
      let dy = e.clientY - oy;
      const d = Math.hypot(dx, dy);
      if (d > R) {
        dx = (dx / d) * R;
        dy = (dy / d) * R;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const nx = dx / R;
      const ny = -dy / R;
      this.touch.x = Math.abs(nx) < 0.18 ? 0 : nx;
      this.touch.y = Math.abs(ny) < 0.25 ? 0 : ny;
    };
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null;
      this.touch.x = 0;
      this.touch.y = 0;
      base.classList.remove('on');
      knob.style.transform = '';
    };
    zone.addEventListener('pointerdown', (e) => {
      if (pid !== null) return;
      pid = e.pointerId;
      zone.setPointerCapture(pid);
      ox = e.clientX;
      oy = e.clientY;
      base.style.left = `${ox}px`;
      base.style.top = `${oy}px`;
      base.classList.add('on');
      move(e);
      e.preventDefault();
    });
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);

    root.querySelectorAll('[data-act]').forEach((btn) => {
      const a = Number(btn.dataset.act);
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.classList.add('down');
        if (this.enabled) this.press(a);
      });
      const up = () => btn.classList.remove('down');
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    });
    const blk = root.querySelector('[data-block]');
    if (blk) {
      blk.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        blk.setPointerCapture(e.pointerId);
        blk.classList.add('down');
        this.touch.block = true;
      });
      const off = () => {
        blk.classList.remove('down');
        this.touch.block = false;
      };
      blk.addEventListener('pointerup', off);
      blk.addEventListener('pointercancel', off);
    }
  }
}
