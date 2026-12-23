// The simulation on a thread of its own. The page says how many steps to take; every step comes back
// as buffers that change hands instead of being copied.
import { Sim } from './sim.js';

let sim = null;
const queue = [], told = new Set();

async function load() {
  // The build for wide vector instructions is about twice as fast; every current browser has them.
  try { const R = (await import('@dimforge/rapier3d-simd-compat')).default; await R.init(); return R; }
  catch { const R = (await import('@dimforge/rapier3d-compat')).default; await R.init(); return R; }
}

function handle(m) {
  if (m.t === 'step') {
    Object.assign(sim.input, m.input);
    if (m.cmds.length) sim.queue = (sim.queue || []).concat(m.cmds);
    for (let k = 0; k < m.k; k++) {
      let o;
      try { o = sim.step(); }
      catch (e) { // part of a step went wrong: say so once, and go on from where everything stands
        if (!told.has(e.message)) { told.add(e.message); console.error('physics step:', e); }
        try { sim.world.step(sim.events); } finally { sim.events.clear(); }
        o = sim.finish();
      }
      postMessage({ t: 'state', ...o }, [o.blocks.buffer, o.look.buffer, o.balls.buffer, o.foes.buffer, o.pl.buffer]);
    }
  } else if (m.t === 'reset') { sim.reset(); sim.queue = null; postMessage({ t: 'reset', id: m.id }); }
}

onmessage = async ({ data }) => {
  if (data.t === 'init') {
    const R = await load();
    sim = new Sim(R, data.opts);
    sim.step();
    postMessage({ t: 'ready' });
    for (const m of queue) handle(m);
    queue.length = 0;
  } else if (!sim) queue.push(data);
  else handle(data);
};
