import { Game } from './game/game.js';
import { Ui } from './ui/ui.js';

const root = document.getElementById('ui'), game = new Game(document.getElementById('view'), root);
const ui = (game.ui = new Ui(root, game));
if (import.meta.env.DEV) import('./dev.js').then(({ dev }) => { window.sm = game; window.T = dev(game); });
try {
  await game.boot((k) => ui.load(k));
  await game.story.title();
  await ui.warm();
  ui.open('title');
} catch (e) {
  console.error(e);
  ui.broken(e);
}
