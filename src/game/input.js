// Keyboard and mouse. Looks are taken while the pointer is captured by the game.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.dx = 0; this.dy = 0;
    this.left = false; this.right = false;
    this.on = {};                       // name → handler, for things that happen once per press
    this.active = false;                // the game takes input
    this.locked = false;
    this.sens = 1; this.invert = false;
    this.dead = 0;
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Quote', 'Slash', 'AltLeft'].includes(e.code) && this.active) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.fire('key', e.code, e);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.fire('keyup', e.code, e); });
    addEventListener('blur', () => this.release());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (!this.locked) { this.lock(); if (!this.free) return; }
      if (e.button === 0) { this.left = true; this.fire('left'); }
      if (e.button === 2) { this.right = true; this.fire('right'); }
      if (e.button === 1) { e.preventDefault(); this.fire('middle'); }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0 && this.left) { this.left = false; this.fire('leftup'); }
      if (e.button === 2 && this.right) { this.right = false; this.fire('rightup'); }
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.locked && !(this.free && this.active)) return;
      // Some browsers hand out one wild jump right after the pointer is captured.
      if (performance.now() < this.dead || Math.abs(e.movementX) > 700 || Math.abs(e.movementY) > 700) return;
      this.dx += e.movementX; this.dy += e.movementY;
    });
    addEventListener('wheel', (e) => { if (this.active) this.fire('wheel', Math.sign(e.deltaY)); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.dead = performance.now() + 80;
      if (was && !this.locked) { this.release(); this.fire('unlock'); }
    });
    document.addEventListener('pointerlockerror', () => { this.fire('lockfail'); });
  }

  fire(name, ...a) { this.on[name]?.(...a); }
  release() { this.keys.clear(); if (this.left) { this.left = false; this.fire('leftup'); } this.right = false; this.dx = this.dy = 0; }

  lock() {
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: false });
      p?.catch?.(() => {});
    } catch { /* the next click tries again */ }
    this.canvas.focus({ preventScroll: true });
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  axis() {
    const k = this.keys, d = (a, b) => (k.has(a) || k.has(b) ? 1 : 0);
    return { x: d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft'), y: d('KeyW', 'ArrowUp') - d('KeyS', 'ArrowDown') };
  }
  look() { const o = [this.dx, this.dy]; this.dx = this.dy = 0; return o; }
}
