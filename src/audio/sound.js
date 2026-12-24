// Everything you hear. How loud, how far to the side and how dull a sound is follows from where it
// happens; big ones come back from the mountains.
import { clamp, damp } from '../core/util.js';
import { LEVEL } from './levels.js';

const SETS = {
  throw: 'abcd', pack: 'abcd', hit_snow: 'abcde', hit_big: 'abc', stone: 'abcdef', wood: 'abcdef', wood_break: 'abc', glass: 'abcd', tile: 'abcd', metal: 'abcd',
  collapse: 'abc', bell: 'a', ice_grow: 'abc', ice_break: 'abcd', freeze: 'ab', fire_whoosh: 'abc', explode: 'abc', comet: '', steam: 'ab', gravity_open: '', gravity_burst: '',
  time_stop: '', time_go: '', rewind: '', jump: 'ab', land: 'ab', dash: 'ab', step_snow: 'abcdef', step_turf: 'abcdef', land_turf: 'ab', step_wood: 'abc', step_ice: 'abc', flake: 'abcde', point: '', unlock: '',
  ui_move: '', ui_ok: '', ui_back: '', hearth_out: '', cinder_hop: 'abc', cinder_die: 'abc', boss_step: 'abc', boss_roar: '', boss_slam: '', boss_spit: 'ab', boss_hit: 'abc',
  boss_plate: 'ab', boss_death: '', hurt: 'ab', down: '', victory: '',
  step_out: 'ab', step_in: 'ab', ghost_break: 'abc', skate_push: 'abcd', skid: 'ab', perfect: '', wind1: '', wind2: '', wind3: '', wind4: '', wind5: '', hurl: 'abc', poof: 'ab',
  stomp: 'ab', twirl: 'ab', catch: 'ab', decoy: '', trick1: '', trick2: '', trick3: '', trick4: '', memory: '',
  fold_form: '', fold_leave: 'abcd', fold_flake: '', fold_crease: '', fold_rise: '', fold_days: '', fold_moments: '', fold_strike: '', fold_away: '', fold_breath: '', fold_note: '', fold_light: '', fold_open: '', fold_hiss: '', fold_fall: '', fold_blow: '',
};
// The last beat inside each of them (tools/audio/fold.py). Up to there a sound goes with the picture, after it it only dies away.
const LAST = { fold_form: 1.96, fold_flake: 1.02, fold_crease: 0.76, fold_rise: 2.2, fold_days: 2.6, fold_moments: 1.29, fold_away: 0.71, fold_breath: 0.36, fold_light: 0.5, fold_open: 1.0, fold_fall: 1.34 };
const LOOPS = ['roll_loop', 'charge_loop', 'wind_loop', 'fire_loop', 'well_loop', 'slide_loop', 'skate_loop'];
const MUSIC = ['music_title', 'music_valley', 'music_action', 'music_boss'];

export class Sound {
  constructor() {
    this.ready = false; this.buf = new Map(); this.last = new Map(); this.prev = new Map();
    this.live = 0; this.ear = [0, 0, 0]; this.right = [1, 0, 0];
    this.vol = { all: 0.9, fx: 1, music: 0.55 }; this.muted = false;
    this.loops = new Map(); this.tracks = new Map(); this.want = {}; this.info = {}; this.duck = 1; this.cold = 0;
    this.still = 0; this.folds = new Set(); this.held = false;
  }

  // A context may exist before the first click; it only starts to sound after one.
  open() {
    if (this.c) return;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const c = (this.c = new C({ latencyHint: 'interactive' })), g = (v, to) => { const n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    // Nothing may clip, however much comes down at once.
    const stop = c.createDynamicsCompressor();
    stop.threshold.value = -2.5; stop.knee.value = 2; stop.ratio.value = 20; stop.attack.value = 0.002; stop.release.value = 0.12; stop.connect(c.destination);
    this.master = g(this.vol.all, stop);
    const press = c.createDynamicsCompressor();
    press.threshold.value = -15; press.knee.value = 14; press.ratio.value = 5; press.attack.value = 0.004; press.release.value = 0.2;
    // Everything but the fold itself goes through one door, and the Worldfold can shut it: hush().
    this.door = g(1, this.master); this.doorDull = c.createBiquadFilter(); this.doorDull.type = 'lowpass'; this.doorDull.frequency.value = 20000; this.doorDull.Q.value = 0.4; this.doorDull.connect(this.door);
    press.connect(this.doorDull);
    this.fxDull = c.createBiquadFilter(); this.fxDull.type = 'lowpass'; this.fxDull.frequency.value = 20000; this.fxDull.connect(press);
    this.fx = g(this.vol.fx, this.fxDull);
    this.dry = g(1, press);                       // sounds that stopped time does not muffle
    this.muDull = c.createBiquadFilter(); this.muDull.type = 'lowpass'; this.muDull.frequency.value = 20000; this.muDull.connect(this.doorDull);
    this.music = g(this.vol.music, this.muDull);
    // The valley answers: a soft tail and two echoes off the mountains.
    const n = Math.floor(c.sampleRate * 2.6), ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let a = 0, b = 0;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate, k = 0.12 + 0.5 * Math.min(1, t * 1.6), w = Math.random() * 2 - 1;
        a += (w - a) * (1 - k * 0.9); b += (a - b) * 0.5;
        const e = Math.exp(-t * 2.6) * 0.5 + Math.exp(-(((t - 0.36 - ch * 0.03) / 0.05) ** 2)) * 0.5 + Math.exp(-(((t - 0.71 + ch * 0.05) / 0.08) ** 2)) * 0.3;
        d[i] = b * e * Math.min(1, t * 90);
      }
    }
    this.hall = c.createConvolver(); this.hall.buffer = ir;
    this.wet = g(0.55); this.wet.connect(this.hall); this.hall.connect(this.fx);
    // The folded world: six white walls, kilometres of them. Its sounds have a way of their own past the door, and his own steps
    // are the one thing from outside that is let in, very small, with the whole of that room behind them.
    this.fold = g(1, this.master); this.vast = c.createConvolver(); this.vast.buffer = vast(c); this.vastOut = g(0.6, this.fold); this.vast.connect(this.vastOut);
    this.near = g(1); this.near.connect(this.fx); this.nearIn = g(0, this.fold);
    const wool = c.createBiquadFilter(); wool.type = 'lowpass'; wool.frequency.value = 2600; this.near.connect(wool); wool.connect(this.nearIn);
    this.nearVast = g(0, this.vast); wool.connect(this.nearVast);
  }

  async load(step) {
    this.open();
    if (!this.c) return;
    const get = async (n) => { const r = await fetch(`audio/${n}.mp3`); if (!r.ok) throw new Error(n); return this.c.decodeAudioData(await r.arrayBuffer()); };
    try { this.info = await (await fetch('audio/loops.json')).json(); } catch { this.info = {}; }
    const names = [];
    for (const k in SETS) for (const v of SETS[k] || ['']) names.push(v ? `${k}_${v}` : k);
    let done = 0;
    const all = [...names, ...LOOPS], run = async () => {
      while (all.length) {
        const n = all.shift();
        try { const b = await get(n); this.buf.set(n, { b, at: LOOPS.includes(n) || n.startsWith('fold_') ? 0 : onset(b) }); } catch { this.missing = (this.missing || []).concat(n); }
        step?.(++done / (names.length + LOOPS.length));
      }
    };
    await Promise.all([run(), run(), run(), run(), run(), run()]);
    this.ready = true;
    for (const n of MUSIC) try { this.buf.set(n, { b: await get(n), at: 0 }); } catch { this.missing = (this.missing || []).concat(n); }
    this.musicReady = true;
  }

  wake() { if (this.c && this.c.state !== 'running') this.c.resume().catch(() => {}); }

  // o: p where, v loudness, rate, spread of pitch, gap shortest time between two, ref metres at which it is half as loud, wet how much of it echoes
  play(name, o = {}) {
    if (!this.ready || !this.c || this.c.state !== 'running') return null;
    const now = this.c.currentTime, set = SETS[name];
    if (set === undefined) return null;
    if (name.startsWith('fold_')) return this.playFold(name, set, o, now);
    if (now - (this.last.get(name) ?? -9) < (o.gap ?? 0.028)) return null;
    let v = o.v ?? 1, pan = 0, dull = 20000, late = o.delay || 0;
    if (o.p) {
      const dx = o.p[0] - this.ear[0], dy = o.p[1] - this.ear[1], dz = o.p[2] - this.ear[2], d = Math.hypot(dx, dy, dz) + 0.01, ref = o.ref ?? 16;
      v *= 1 / (1 + (d / ref) ** 1.6);
      pan = clamp(((dx * this.right[0] + dz * this.right[2]) / d) * clamp(d / 5, 0, 1), -1, 1) * 0.72;
      dull = 20000 / (1 + (d / 55) ** 1.7);
      late += Math.max(0, d - 12) / 420;
    }
    if (!(v >= 0.012) || !(o.rate === undefined || o.rate > 0) || this.live > (v > 0.3 ? 56 : 38)) return null;
    this.last.set(name, now);
    let id = name;
    if (set) { let k = (Math.random() * set.length) | 0; if (set.length > 1 && k === this.prev.get(name)) k = (k + 1) % set.length; this.prev.set(name, k); id = `${name}_${set[k]}`; }
    const e = this.buf.get(id);
    if (!e) return null;
    const s = this.c.createBufferSource(), g = this.c.createGain();
    s.buffer = e.b; s.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * (o.spread ?? 0.06));
    g.gain.value = v * (LEVEL[id] ?? 1);
    let out = g;
    if (dull < 15000) { const f = this.c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(300, dull); g.connect(f); out = f; }
    if (this.c.createStereoPanner && Math.abs(pan) > 0.02) { const p = this.c.createStereoPanner(); p.pan.value = pan; out.connect(p); out = p; }
    out.connect(this.held && name.startsWith('ui_') ? this.master : o.clear ? this.dry : name.startsWith('step_') ? this.near : this.fx);
    if (o.wet) { const w = this.c.createGain(); w.gain.value = o.wet; out.connect(w); w.connect(this.wet); }
    s.connect(g);
    s.start(now + late, e.at);
    this.live++;
    s.onended = () => { this.live--; g.disconnect(); };
    return s;
  }

  // The Worldfold's own sounds. They keep time with the picture, so nothing about them is left to chance: no spread, no late start.
  // o: v, rate, p (only for which side it comes from and how far), wet: how much of it rings in the folded world, at: the second of the
  // spell to which its beginning belongs; with it, it follows the picture (follow)
  playFold(name, set, o, now) {
    let id = name, v = (o.v ?? 1) * (LEVEL[name] ?? 1), pan = 0;
    if (set) {                                    // the still snowballs: one chord, note after note
      if (now - (this.last.get(name) ?? -9) < 0.03) return null;
      const n = now - (this.last.get(name) ?? -9) > 3 ? 0 : (this.prev.get(name) ?? -1) + 1, k = [0, 1, 2, 3, 2, 1][n % 6];
      this.prev.set(name, n); id = `${name}_${set[k]}`; v = (o.v ?? 1) * (LEVEL[id] ?? 1); this.dip(0.7);
    }
    this.last.set(name, now);
    const e = this.buf.get(id);
    if (!e) return null;
    if (o.p) {
      const dx = o.p[0] - this.ear[0], dy = o.p[1] - this.ear[1], dz = o.p[2] - this.ear[2], d = Math.hypot(dx, dy, dz) + 0.01;
      v *= 1 / (1 + (d / (o.ref ?? 40)) ** 1.4); pan = clamp(((dx * this.right[0] + dz * this.right[2]) / d) * clamp(d / 5, 0, 1), -1, 1) * 0.7;
    }
    const bus = this.c.createGain(), one = { s: null, g: null, bus, b: e.b, v, rate: set ? 1 : o.rate ?? 1, name, at: o.at, last: LAST[name] ?? 0, armed: 0 }; // a chord stays a chord
    let out = bus;
    if (this.c.createStereoPanner && Math.abs(pan) > 0.02) { const p = this.c.createStereoPanner(); p.pan.value = pan; out.connect(p); out = p; }
    out.connect(this.fold);
    if (o.wet) { const w = this.c.createGain(); w.gain.value = o.wet; out.connect(w); w.connect(this.vast); }
    const at = now + (o.delay || 0);
    if (name === 'fold_away') {                   // the world leaves, and takes every sound with it that is still in the air
      for (const q of this.folds) { q.left = true; if (!q.s) { this.folds.delete(q); continue; } q.g.gain.cancelScheduledValues(at); q.bus.gain.setValueAtTime(1, at); q.bus.gain.linearRampToValueAtTime(0, at + 0.7); }
      this.gone = true;
    } else if (name !== 'fold_note' && name !== 'fold_breath') this.gone = false;
    if (name === 'fold_form') this.dip(0.35);
    this.folds.add(one); return this.run(one, 0, at);
  }

  // Lets it sound from this second of its file on; what sounded of it before makes way without a click.
  run(q, from, when) {
    const s = this.c.createBufferSource(), g = this.c.createGain(), now = this.c.currentTime; s.buffer = q.b; s.playbackRate.value = q.rate; s.connect(g); g.connect(q.bus);
    if (from > 0) { g.gain.value = 0; g.gain.setTargetAtTime(q.v, now, 0.01); } else g.gain.value = q.v;
    if (q.s) { const old = q.g; old.gain.cancelScheduledValues(now); old.gain.setTargetAtTime(0, now, 0.01); q.s.stop(now + 0.08); }
    q.s = s; q.g = g; q.t0 = when - from / q.rate; q.armed = 0; s.start(when, from);
    s.onended = () => { g.disconnect(); if (q.s !== s) return; q.s = null; if (q.at === undefined || q.left) { this.folds.delete(q); q.bus.disconnect(); } }; // one that has run ahead of a halting picture is still wanted
    return s;
  }

  // Asked with every picture, with the time t of the spell. A clock runs on when the picture halts, a spell does not: so every sound that
  // still has beats before it holds its breath as soon as no picture comes, and goes on from where the picture is.
  follow(t) {
    if (!this.c || this.held) return; const now = this.c.currentTime;
    for (const q of this.folds) {
      if (q.at === undefined || q.left) continue; const want = (t - q.at) * q.rate, G = q.g.gain;
      if (want >= q.last) { q.at = undefined; if (!q.s) { this.folds.delete(q); q.bus.disconnect(); } else { G.cancelScheduledValues(now); G.setTargetAtTime(q.v, now, 0.01); } continue; }
      if (!q.s || Math.abs((now - q.t0) * q.rate - want) > 0.06) { this.slips = (this.slips || 0) + 1; this.run(q, Math.max(0.001, want), now); }
      if (now - q.armed > 0.03) { const g = q.g.gain; if (q.armed) { g.cancelScheduledValues(now); g.setTargetAtTime(q.v, now, 0.01); } g.setTargetAtTime(0, now + 0.16, 0.03); q.armed = now; }
    }
  }

  // 0..1: how far the door to everything else is shut. Quick, and never with a click.
  hush(k) { this.still = clamp(k || 0, 0, 1); }

  // The game is held in the middle of it: its sounds wait where they are, and go on from there.
  hold(on) {
    if (on === this.held || !this.c) return;
    this.held = on; const now = this.c.currentTime;
    for (const q of this.folds) {
      if (!q.s || q.out) continue; if (on) q.stood = now; else if (q.at !== undefined && !q.left) { this.run(q, Math.max(0.001, (q.stood - q.t0) * q.rate), now); continue; } // exactly where the picture stood
      q.g.gain.cancelScheduledValues(now); q.g.gain.setTargetAtTime(on ? 0 : q.v, now, 0.012); q.armed = 0;
      q.s.playbackRate.setValueAtTime(on ? 0 : q.rate, on ? now + 0.06 : now);
    }
  }

  // One of them is over before its time.
  cut(name) { if (!this.c) return; const now = this.c.currentTime; for (const q of this.folds) if (q.name === name) this.leave(q, now, 0.04, 0.3); }
  leave(q, now, k, sec) { q.left = q.out = true; if (!q.s) { this.folds.delete(q); return; } q.g.gain.cancelScheduledValues(now); q.g.gain.setTargetAtTime(0, now, k); q.s.stop(now + sec); }

  // Broken off in the middle: whatever still sounds of it dies away, and the door is open.
  unfold() {
    this.still = 0; this.gone = false; if (!this.c) return; const now = this.c.currentTime;
    for (const q of this.folds) this.leave(q, now, 0.08, 0.6);
  }

  // Sounds that go on: asked for every frame with how loud and how high.
  loop(name, v, rate = 1, pan = 0) { this.want[name] = [v > 0 ? v : 0, rate > 0 ? rate : 1, pan || 0]; } // whatever is not a number stays silent

  startLoop(name) {
    const e = this.buf.get(name);
    if (!e) return null;
    const s = this.c.createBufferSource(), g = this.c.createGain(), i = this.info[name] || {}, a = i.start ?? i.offset ?? 0, len = i.length ?? i.duration ?? e.b.duration - a;
    s.buffer = e.b; s.loop = true; s.loopStart = a; s.loopEnd = Math.min(e.b.duration, a + len);
    g.gain.value = 0;
    let out = g, p = null;
    if (this.c.createStereoPanner) { p = this.c.createStereoPanner(); g.connect(p); out = p; }
    out.connect(this.fx);
    s.connect(g); s.start(0, a);
    const l = { s, g, p, v: 0, r: 1 };
    this.loops.set(name, l);
    return l;
  }

  // which: { title, valley, action, boss } loudness 0..1
  score(which) { this.mix = which; }

  startMusic(names, at) {
    for (const n of names) {
      const e = this.buf.get(n);
      if (!e || this.tracks.has(n)) continue;
      const s = this.c.createBufferSource(), g = this.c.createGain(), i = this.info[n] || {}, a = i.start ?? i.offset ?? 0, len = i.length ?? i.duration ?? e.b.duration - a;
      s.buffer = e.b; s.loop = true; s.loopStart = a; s.loopEnd = Math.min(e.b.duration, a + len);
      g.gain.value = 0; s.connect(g); g.connect(this.music); s.start(at, a);
      this.tracks.set(n, { s, g, v: 0 });
    }
  }

  update(dt, cam) {
    if (!this.c || this.c.state !== 'running' || !this.ready) return;
    const e = cam.matrixWorld.elements;
    this.ear[0] = e[12]; this.ear[1] = e[13]; this.ear[2] = e[14]; this.right[0] = e[0]; this.right[1] = e[1]; this.right[2] = e[2];
    const now = this.c.currentTime;
    for (const n in this.want) {
      const [v, r, p] = this.want[n];
      const l = this.loops.get(n) || (v > 0.01 ? this.startLoop(n) : null);
      if (!l) continue;
      l.v = damp(l.v, v, v > l.v ? 9 : 4.5, dt); l.r = damp(l.r, r, 8, dt);
      l.g.gain.setTargetAtTime(l.v < 0.002 ? 0 : l.v * (LEVEL[n] ?? 1), now, 0.03); l.s.playbackRate.setTargetAtTime(l.r, now, 0.05);
      if (l.p) l.p.pan.setTargetAtTime(clamp(p, -0.8, 0.8), now, 0.06);
      this.want[n][0] = 0;
    }
    const m = this.mix || {};
    if (this.musicReady) {
      if (m.title > 0) this.startMusic(['music_title'], now + 0.05);
      if (m.valley > 0 || m.action > 0) this.startMusic(['music_valley', 'music_action'], now + 0.08);
      if (m.boss > 0) this.startMusic(['music_boss'], now + 0.05);
    }
    for (const [n, t] of this.tracks) {
      const v = m[n.slice(6)] || 0;
      t.v = damp(t.v, v, v > t.v ? 1.1 : 0.9, dt);
      t.g.gain.setTargetAtTime(t.v * (LEVEL[n] ?? 1), now, 0.05);
      if (n !== 'music_action' && n !== 'music_valley' ? t.v < 0.004 && v === 0 : t.v < 0.004 && !(m.valley > 0) && !(m.action > 0)) {
        t.dead = (t.dead || 0) + dt;
        if (t.dead > 2) { t.s.stop(); this.tracks.delete(n); }
      } else t.dead = 0;
    }
    this.duck = damp(this.duck, 1, 1.4, dt);
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.vol.all, now, 0.04);
    this.fx.gain.setTargetAtTime(this.vol.fx, now, 0.04);
    this.music.gain.setTargetAtTime(this.vol.music * this.duck * (1 - this.cold * 0.45), now, 0.06);
    const f = 20000 * (0.022 ** this.cold);
    const q = this.still, open = (1 - q) ** 1.6;
    if (this.fold) {
      this.door.gain.setTargetAtTime(open, now, q > 0.5 ? 0.045 : 0.09); this.doorDull.frequency.setTargetAtTime(20000 * 0.012 ** q, now, 0.05);
      this.fold.gain.setTargetAtTime(this.vol.fx, now, 0.04); this.vastOut.gain.setTargetAtTime(this.gone ? 0 : 0.6, now, this.gone ? 0.16 : 0.05);
      this.nearIn.gain.setTargetAtTime(this.gone ? 0 : q * 0.3, now, 0.1); this.nearVast.gain.setTargetAtTime(this.gone ? 0 : q * 0.5, now, 0.1);
    }
    this.fxDull.frequency.setTargetAtTime(f, now, 0.08); this.muDull.frequency.setTargetAtTime(f, now, 0.1);
  }

  // Lets the music step back for something big.
  dip(k = 0.4) { this.duck = Math.min(this.duck, k); }
}

// The answer of a room as large as a valley with snow on all its walls: nothing at first, then it comes from everywhere, soft and
// dark, and takes five seconds to forget.
function vast(c) {
  const n = Math.floor(c.sampleRate * 5.2), ir = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch); let a = 0, b = 0, low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / c.sampleRate, k = 0.5 * Math.exp(-t * 0.9) + 0.035, w = Math.random() * 2 - 1;
      a += (w - a) * k; b += (a - b) * k; low += (b - low) * 0.006;
      d[i] = ((b - low) * Math.exp(-t * 1.15) * (1 - Math.exp(-t / 0.09)) / (0.25 + k)) * Math.min(1, (5.2 - t) * 2);
    }
  }
  return ir;
}

// The first sample that is not silence: packing adds a different pause in every browser.
function onset(b) {
  const d = b.getChannelData(0), e = b.numberOfChannels > 1 ? b.getChannelData(1) : d, n = Math.min(d.length, b.sampleRate * 0.25);
  for (let i = 0; i < n; i++) if (Math.abs(d[i]) > 0.004 || Math.abs(e[i]) > 0.004) return Math.max(0, i / b.sampleRate - 0.002);
  return 0;
}
