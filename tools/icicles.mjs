// Finds where icicles hang on the figures: on every edge from which water would drip in the pose they freeze in.
// Writes src/render/icicles.json: for each figure, pose and piece a list of [vertex, way down as the piece sees it
// (x, y, z), length, thickness]; and under "open" how much sky each corner of the fallen boss has straight above it (0…f),
// for the snow that settles on him. Run it again when a figure has come out of Blender anew.
//   NODE_ENV=development npx vite build --mode development --outDir .test
//   node tools/icicles.mjs
import { writeFileSync } from 'node:fs';
import { open } from './page.mjs';

const { page, errors, close } = await open({ size: [640, 360], shots: 'shots/game' });
const out = await page.evaluate(() => {
  const g = sm, V3 = g.engine.cam.position.constructor, M4 = g.engine.cam.matrixWorld.constructor, say = [];
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // o: clip, at: how far into it (0…1), size: about how long one is, near: how close together, most: how many, ground: y of the floor
  const find = (a, o) => {
    a.show(true); a.root.position.set(0, 0, 0); a.root.rotation.set(0, 0, 0); a.root.scale.setScalar(1); a.mixer.stopAllAction();
    const x = a.mixer.clipAction(a.clips.get(o.clip)); x.reset().play(); x.setEffectiveWeight(1); x.time = a.clips.get(o.clip).duration * o.at * 0.9999; a.mixer.update(0); a.root.updateMatrixWorld(true);
    // Every triangle of the figure where it stands now.
    const P = [], T = [], from = []; const v = new V3(), n = new V3(), m = new M4(), q = new M4();
    for (const me of a.meshes) {
      if (o.skip?.(me)) continue;
      const pos = me.geometry.attributes.position, nor = me.geometry.attributes.normal, ix = me.geometry.index, first = P.length, si = me.geometry.attributes.skinIndex, sw = me.geometry.attributes.skinWeight;
      for (let i = 0; i < pos.count; i++) {
        if (me.isSkinnedMesh) { // the matrix that carries this vertex, out of its bones
          const e = new Array(16).fill(0); for (const c of ['X', 'Y', 'Z', 'W']) { const w = sw['get' + c](i); if (!w) continue; const b = si['get' + c](i); q.multiplyMatrices(me.skeleton.bones[b].matrixWorld, me.skeleton.boneInverses[b]); for (let k = 0; k < 16; k++) e[k] += q.elements[k] * w; }
          m.fromArray(e).multiply(me.bindMatrix);
        } else m.copy(me.matrixWorld);
        v.fromBufferAttribute(pos, i).applyMatrix4(m); n.fromBufferAttribute(nor, i).transformDirection(m); const d = new V3(0, -1, 0).transformDirection(q.copy(m).invert());
        P.push([v.x, v.y, v.z, n.x, n.y, n.z]); from.push([me.name, i, d.x, d.y, d.z]);
      }
      const k = ix ? ix.count : pos.count; for (let i = 0; i < k; i += 3) T.push([first + (ix ? ix.getX(i) : i), first + (ix ? ix.getX(i + 1) : i + 1), first + (ix ? ix.getX(i + 2) : i + 2)]);
    }
    // Corners in the same place belong together, whatever their normals.
    const key = (p) => p.slice(0, 3).map((c) => Math.round(c / (o.size * 0.02))).join(), at = new Map(), up = P.map(() => 0), num = P.map(() => 0); P.forEach((p, i) => { const k = key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(i); });
    const head = P.map((p) => at.get(key(p))[0]);
    for (const [a1, b1, c1] of T) for (const [i, j] of [[a1, b1], [b1, c1], [c1, a1], [b1, a1], [c1, b1], [a1, c1]]) { const h = head[i], l = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1], P[j][2] - P[i][2]) + 1e-9; up[h] += (P[j][1] - P[i][1]) / l; num[h]++; }
    // Straight down, through cells of a grid.
    const C = o.size * 0.6, grid = new Map(); T.forEach((t, k) => { const xs = t.map((i) => P[i][0]), zs = t.map((i) => P[i][2]); for (let x = Math.floor(Math.min(...xs) / C); x <= Math.max(...xs) / C; x++) for (let z = Math.floor(Math.min(...zs) / C); z <= Math.max(...zs) / C; z++) { const c = x + ',' + z; if (!grid.has(c)) grid.set(c, []); grid.get(c).push(k); } });
    const hit = (p, d, list, max) => { let best = max; for (const k of list) { const [A, B, D] = T[k].map((i) => P[i]); const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [D[0] - A[0], D[1] - A[1], D[2] - A[2]], h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(det) < 1e-12) continue; const s = [p[0] - A[0], p[1] - A[1], p[2] - A[2]], u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det; if (u < 0 || u > 1) continue; const w = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], y = (d[0] * w[0] + d[1] * w[1] + d[2] * w[2]) / det; if (y < 0 || u + y > 1) continue; const t = (e2[0] * w[0] + e2[1] * w[1] + e2[2] * w[2]) / det; if (t > 0 && t < best) best = t; } return best; };
    // How open it is above: nine ways straight up from places close together, so that the snow thins out under an edge.
    if (o.cover) {
      const open = new Map(); let s = '', c = 0;
      for (let i = 0; i < P.length; i++) {
        if (from[i][0] !== o.cover) continue; const h = head[i]; c++;
        if (!open.has(h)) {
          let n1 = 0; const p = P[h]; for (let k = 0; k < 9; k++) { const an = k * 2.4, r = 0.42 * Math.sqrt(k / 8), x1 = p[0] + Math.cos(an) * r, z1 = p[2] + Math.sin(an) * r, y1 = p[1] + 0.34; if (hit([x1, y1, z1], [0, 1, 0], grid.get(Math.floor(x1 / C) + ',' + Math.floor(z1 / C)) || [], 99) >= 99) n1++; }
          open.set(h, Math.round((n1 / 9) * 15).toString(16));
        }
        s += open.get(h);
      }
      // Evened out over the neighbours, three times: the edge of the snow should run in curves, not from corner to corner.
      const next = new Map(); for (const t of T) for (const a1 of t) for (const b1 of t) if (head[a1] !== head[b1]) { if (!next.has(head[a1])) next.set(head[a1], new Set()); next.get(head[a1]).add(head[b1]); }
      let soft = new Map([...open].map(([h, v1]) => [h, parseInt(v1, 16)])); for (let r = 0; r < 3; r++) soft = new Map([...soft].map(([h, v1]) => { let a1 = 0, n1 = 0; for (const q1 of next.get(h) || []) if (soft.has(q1)) { a1 += soft.get(q1); n1++; } return [h, n1 ? v1 * 0.4 + (a1 / n1) * 0.6 : v1]; }));
      s = ''; for (let i = 0; i < P.length; i++) if (from[i][0] === o.cover) s += Math.round(soft.get(head[i])).toString(16);
      o.out.open = s; say.push(`${o.cover}: ${c} corners, ${[...s].filter((q1) => q1 === 'f').length} wide open, ${[...s].filter((q1) => q1 === '0').length} covered`);
    }
    const all = T.map((_, k) => k), found = [];
    for (let i = 0; i < P.length; i++) {
      if (head[i] !== i) continue; const p = P[i], low = up[i] / Math.max(1, num[i]); let ny = 0; for (const j of at.get(key(p))) ny = Math.min(ny, P[j][4]);
      if (low < 0.10 || ny > -0.12 || from[i][0].includes('Fire')) continue;
      const s = o.size * 0.03, f = hit([p[0] + p[3] * s * 0.4, p[1] - s, p[2] + p[5] * s * 0.4], [0, -1, 0], grid.get(Math.floor(p[0] / C) + ',' + Math.floor(p[2] / C)) || [], Math.max(0, p[1] - o.ground)); if (f < o.size * 0.35) continue;
      found.push({ i, p, f, k: (0.25 + low) * (0.5 + Math.min(1, f / o.size) * 0.5) * (0.75 + 0.5 * rnd()) });
    }
    found.sort((a1, b1) => b1.k - a1.k); const l = [];
    for (const c of found) {
      if (l.length >= o.most) break; const gap = o.near * (0.55 + 0.9 * rnd()); if (l.some((q1) => Math.hypot(q1.p[0] - c.p[0], (q1.p[1] - c.p[1]) * 0.6, q1.p[2] - c.p[2]) < gap)) continue;
      // Not inside of something: from most sides one gets at it.
      let open = 0; for (let k = 0; k < 6; k++) { const an = k * 1.047 + 0.3; if (hit([c.p[0] + c.p[3] * o.size * 0.04, c.p[1] - o.size * 0.06, c.p[2] + c.p[5] * o.size * 0.04], [Math.cos(an), 0, Math.sin(an)], all, o.size * 9) >= o.size * 9) open++; } if (open < 2) continue;
      const len = Math.min(c.f * 0.8, o.size * (0.32 + 1.1 * rnd() ** 1.7)), w = Math.min(o.size * 0.11, Math.max(o.size * 0.035, len * (0.085 + 0.05 * rnd()))); l.push({ ...c, len, w });
    }
    const map = {}; for (const c of l) { const [name, i, x1, y1, z1] = from[c.i]; (map[name] ||= []).push([i, +x1.toFixed(3), +y1.toFixed(3), +z1.toFixed(3), +c.len.toFixed(3), +c.w.toFixed(4)]); }
    say.push(`${o.clip}: ${P.length} corners, ${found.length} edges, ${l.length} icicles, ${Object.keys(map).map((k) => k + ' ' + map[k].length).join(', ')}`); return map;
  };
  say.push('boss ' + [...g.boss.a.clips.keys()].join(' ')); say.push('cinderling ' + [...g.foes.pool[0].a.clips.keys()].join(' '));
  const more = {}, r = {
    cinderling: find(g.foes.pool[0].a, { clip: 'Frozen', at: 1, size: 0.10, near: 0.055, most: 34, ground: 0.02 }),
    boss: find(g.boss.a, { clip: 'Walk', at: 0.25, size: 1.15, near: 0.44, most: 180, ground: 0.3 }),
    dead: find(g.boss.a, { clip: 'Death', at: 1, size: 1.15, near: 0.36, most: 240, ground: 0.2, cover: 'Boss_Body', out: more, skip: (m) => /Plate/.test(m.name) }),
  };
  return { r: { ...r, ...more }, say };
});
console.log(out.say.join('\n'), errors.slice(0, 3)); writeFileSync('src/render/icicles.json', JSON.stringify(out.r) + '\n'); await close(); process.exit(0);
