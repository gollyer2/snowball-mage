// The page's side of the simulation: asks for steps, keeps the last two, and says where between them
// the picture is.
export class Physics {
  constructor() {
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.states = [];
    this.cmds = [];
    this.asked = 0; this.got = 0;
    this.clock = 0;            // steps the picture has reached
    this.onState = null;       // called once per step, in order
    this.waiting = null;
    this.worker.onmessage = ({ data }) => this.receive(data);
    this.worker.onerror = (e) => { console.error('physics:', e.message, e.filename, e.lineno); this.failed = e.message || 'worker error'; };
    this.ready = new Promise((ok) => { this.isReady = ok; });
    this.age = 0;
  }

  init(opts) { this.worker.postMessage({ t: 'init', opts }); return this.ready; }
  send(c) { this.cmds.push(c); }

  receive(m) {
    if (m.t === 'ready') { this.isReady(); return; }
    if (m.t === 'reset') { this.states.length = 0; this.got = this.asked; this.clock = this.asked; this.skip = false; if (this.onReset) this.onReset(); return; }
    if (this.skip) { this.got++; return; }
    this.got++;
    m.k = this.got;
    this.states.push(m);
  }

  reset() { this.skip = true; this.cmds.length = 0; this.worker.postMessage({ t: 'reset' }); return new Promise((ok) => { this.onReset = () => { this.onReset = null; ok(); }; }); }

  // Moves the picture on by dt seconds. Returns how far it is between the last two steps, 0..1.
  update(dt, input) {
    const BUFFER = 1.35;                      // steps the picture stays behind the simulation
    const lead = this.got - this.clock;
    // Never run ahead of what has been worked out: a heavy collapse plays a touch slower instead of
    // stopping.
    let rate = 1;
    if (lead < 0.35) rate = 0.25; else if (lead < 0.8) rate = 0.8; else if (lead > 2.6) rate = 1.12;
    this.clock = Math.min(this.clock + dt * 60 * rate, this.got);
    const want = Math.ceil(this.clock + BUFFER);
    const k = Math.min(want - this.asked, 4);
    if (k > 0 && this.asked - this.got < 4 && !this.skip) {
      this.asked += k;
      this.worker.postMessage({ t: 'step', k, input, cmds: this.cmds });
      this.cmds = [];
      input.jump = 0; input.dash = 0; input.ride = 0;
    }
    while (this.states.length && this.states[0].k <= Math.floor(this.clock) + 1) this.onState(this.states.shift());
    return this.clock - Math.floor(this.clock);
  }
}
