// Every name used in the source must exist somewhere: node tools/names.mjs
import { parseSync } from 'vite';
import fs from 'node:fs'; import path from 'node:path';
const files = []; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } }; walk('src');
const known = new Set('HTMLInputElement btoa atob Path2D window document navigator performance console Math Number String Array Object JSON Map Set WeakMap Promise Float32Array Uint8Array Uint16Array Uint32Array Int32Array Int16Array Uint8ClampedArray Int8Array Float64Array requestAnimationFrame cancelAnimationFrame setTimeout clearTimeout setInterval clearInterval localStorage sessionStorage location Image ImageData Blob URL fetch self postMessage Worker AudioContext OfflineAudioContext undefined NaN Infinity isNaN parseFloat parseInt Error TypeError Symbol Date matchMedia innerWidth innerHeight devicePixelRatio createImageBitmap addEventListener removeEventListener import globalThis process structuredClone queueMicrotask WebGL2RenderingContext PointerEvent KeyboardEvent MouseEvent WheelEvent Event CustomEvent getComputedStyle OffscreenCanvas TextDecoder TextEncoder Atomics SharedArrayBuffer ArrayBuffer DataView encodeURIComponent decodeURIComponent arguments ResizeObserver MutationObserver HTMLElement Element Node screen isFinite Function Boolean Proxy Reflect BigInt RegExp crypto DecompressionStream Response close onmessage alert confirm history'.split(' '));
let bad = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8'); const r = parseSync(f, src); if (r.errors?.length) { console.log(f, r.errors[0].message); bad++; continue; }
  const root = { v: new Set(), up: null }; const miss = new Map();
  const names = (p, s) => { if (!p) return; switch (p.type) { case 'Identifier': s.v.add(p.name); break; case 'ObjectPattern': for (const q of p.properties) names(q.type === 'RestElement' ? q.argument : q.value, s); break; case 'ArrayPattern': for (const q of p.elements) names(q, s); break; case 'AssignmentPattern': names(p.left, s); break; case 'RestElement': names(p.argument, s); break; default: } };
  const hoist = (n, s, fn) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const q of n) hoist(q, s, fn); return; } if (n.type === 'VariableDeclaration') for (const d of n.declarations) names(d.id, s); if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') { if (n.id) s.v.add(n.id.name); return; } if (/^Import/.test(n.type || '') && n.specifiers) for (const q of n.specifiers) s.v.add(q.local.name); if (/Function|Class/.test(n.type || '')) return; for (const k in n) if (k !== 'type' && n[k] && typeof n[k] === 'object') hoist(n[k], s, fn); };
  const has = (n, s) => { for (; s; s = s.up) if (s.v.has(n)) return true; return known.has(n); };
  const go = (n, s, parent, key) => {
    if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const q of n) go(q, s, parent, key); return; }
    if (n.type === 'Identifier') { if (!has(n.name, s)) miss.set(n.name, n.start); return; }
    if (/Function/.test(n.type || '') && n.params) { const t = { v: new Set(['arguments']), up: s }; if (n.id) t.v.add(n.id.name); for (const p of n.params) names(p.type === 'FormalParameter' ? p.pattern : p, t); if (n.params.items) for (const p of n.params.items) names(p.pattern || p, t); hoist(n.body, t); for (const p of n.params.items || n.params) go(p, t, n, 'param'); go(n.body, t, n, 'body'); return; }
    if (n.type === 'CatchClause') { const t = { v: new Set(), up: s }; names(n.param?.pattern || n.param, t); go(n.body, t, n, 'body'); return; }
    if (n.type === 'MemberExpression' || n.type === 'StaticMemberExpression') { go(n.object, s, n, 'object'); if (n.computed) go(n.property, s, n, 'property'); return; }
    if (n.type === 'Property' || n.type === 'MethodDefinition' || n.type === 'PropertyDefinition') { if (n.computed) go(n.key, s, n, 'key'); go(n.value, s, n, 'value'); return; }
    if (n.type === 'LabeledStatement') { go(n.body, s, n); return; } if (n.type === 'BreakStatement' || n.type === 'ContinueStatement') return;
    if (/^Import/.test(n.type || '') && n.type !== 'ImportExpression') return; if (n.type === 'ExportSpecifier' || n.type === 'ExportNamedDeclaration' && n.source) return; if (n.type === 'MetaProperty') return;
    for (const k in n) if (k !== 'type' && n[k] && typeof n[k] === 'object') go(n[k], s, n, k);
  };
  hoist(r.program.body, root); go(r.program.body, root);
  if (miss.size) { bad++; for (const [n, at] of miss) console.log(f + ':' + src.slice(0, at).split('\n').length, n); }
}
console.log(bad ? 'names missing' : `${files.length} files, every name exists`);
