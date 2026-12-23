// Prints what is inside a model: node tools/glb.mjs public/models/boss.glb
import fs from 'node:fs';
const b = fs.readFileSync(process.argv[2]), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString());
const acc = j.accessors;
console.log('meshes'); for (const m of j.meshes) console.log(' ', m.name, m.primitives.map((p) => `${acc[p.indices].count / 3} tris, ${Object.keys(p.attributes).join(' ')}, mat ${j.materials?.[p.material]?.name}`).join(' | '));
console.log('materials', (j.materials || []).map((m) => `${m.name}[${['normalTexture', 'emissiveTexture'].filter((k) => m[k]).join(' ')} ${m.pbrMetallicRoughness?.baseColorTexture ? 'base' : ''} ${m.pbrMetallicRoughness?.metallicRoughnessTexture ? 'orm' : ''} ${m.doubleSided ? 'two-sided' : ''}]`).join(' '));
console.log('images', (j.images || []).map((m) => m.name + ' ' + m.mimeType + ' ' + (j.bufferViews[m.bufferView].byteLength >> 10) + 'KB').join(', '));
console.log('clips', (j.animations || []).map((a) => `${a.name} ${Math.max(...a.samplers.map((s) => acc[s.input].max[0])).toFixed(2)}s/${a.channels.length}`).join(', '));
const name = (i) => j.nodes[i].name, out = []; const walk = (i, d) => { const q = j.nodes[i]; out.push('  '.repeat(d) + q.name + (q.mesh !== undefined ? ' [mesh]' : '') + (q.translation ? ' ' + q.translation.map((v) => v.toFixed(2)).join(',') : '')); (q.children || []).forEach((c) => walk(c, d + 1)); };
j.scenes[0].nodes.forEach((i) => walk(i, 0)); console.log(out.join('\n'));
console.log('joints', (j.skins || []).map((s) => s.joints.length).join(' '));
