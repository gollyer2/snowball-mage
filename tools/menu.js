// For tools/run.mjs: the title and the settings, each difficulty in turn.
const g = sm, press = (d, p = '.page.on') => { document.querySelector(`${p} [data-do="${d}"]`).click(); }, out = [];
for (const n of [0, 2, 1]) { press('h-' + n); await wait(250); await snap('menu_' + n); out.push(document.querySelector('.how small').textContent); }
press('settings'); await wait(500); await snap('menu_set'); return out;
