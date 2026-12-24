# Snowball Mage

> You only ever learned one spell. You learned it very, very well.

![The whole valley folds over the iron stove Old Cinderbelly like a page, in autumn colours, with a star of sky left open](docs/snowball-mage.jpg)

A browser game for **Winter GenJam 2026** (theme: *snowball*). You are a mage who can do exactly one
thing: throw snowballs. Small ones, enormous ones, burning ones, frozen ones, ones that fall from the
sky and one that swallows a barn. Every building in the valley is made of separate stones, beams and
tiles, and comes down the way you hit it.

Third person, mouse and keyboard, WebGL 2. Inspired by *Small Magic* by blendi; no code, model,
sound or text of it is used.

## Play it here

```
npm install
npm run play       # builds the game and opens it in your browser
npm run dev        # http://localhost:5187
npm run build      # dist/, plain files for any web host
npm run preview    # the finished build on http://localhost:5188
npm run pack       # builds, then writes release/snowball-mage.zip for itch.io
```

This needs Node 22.12 or newer, and `pack` needs Python as well. The browser checks further down run on Windows, with
Playwright's Chromium (`npx playwright install chromium`) and, for `firefox.mjs`, an installed Firefox.

## How it is put together

| Folder | What is in it |
|---|---|
| `src/world` | The shape of the valley and the buildings, piece by piece |
| `src/physics` | The simulation (Rapier) on its own thread: what holds what up, breaking, rolling, time |
| `src/render` | Everything drawn: snow that keeps footprints, light, powder, ice, sky, the picture's finish |
| `src/game` | The mage, the powers, the cinderlings, the boss, the story, the camera |
| `src/ui`, `src/audio` | Menus, the two trees and their cards, sound and music |
| `blender` | The scripts that model, rig and animate every mesh in Blender |
| `tools` | Checks: physics scenes without a browser, a test player that plays the whole game |
| `docs` | Design and art direction |

## How it is checked

| Command | What it does |
|---|---|
| `tools/check-all.sh shots/scenes ride smash topple moon ...` | Plays physics scenes without a browser and measures every step |
| `node tools/check-world.mjs` | Makes sure that every piece of every building is held up by something |
| `node tools/bot.mjs long 900 real` | A test player plays the whole game with the player's own controls and notes every wait |
| `node tools/fresh.mjs long` | Makes sure that nothing is left to compile once play has begun |
| `node tools/pagework.mjs 74` | Lists what the browser still has to prepare for the interface during play |
| `python tools/fast.py node tools/gpu.mjs 2560 1440 high` | Times every pass on the graphics card (`fast.py` keeps Windows from putting a test on the slow cores) |
| `node tools/gpuspell.mjs 2560 1440 high cinder,comet` | The same for every picture while a spell is thrown, flies and lands (`echo` at the end: the double throws too) |
| `node tools/strength.mjs walls hail,cinder` | Throws spells at the same four buildings (`foes`: into the same crowd): the five snowballs on the cards come from this |
| `node tools/clips.mjs cinder,hail` | Films the moving pictures on the cards from the game itself (`draft`: only a sheet to look at) |
| `node tools/reload.mjs winter` | Plays, leaves, comes back and compares the two worlds piece by piece (`fight`, `stove`, `pick`, `free`; `crash`: the page is killed in the middle of play) |
| `node tools/check-sim.mjs walls grab` | Walks 25 km and asks at every stop what stood in the way; throws the scarf at 200 random places |
| `node tools/names.mjs` | Makes sure that every name used in the code exists |
| `node tools/firefox.mjs FOLDER boss 70` | Plays the boss fight in the Firefox that is installed (`release 12`: the finished build, `look`: pictures with trees in the way) |
| `node tools/release.mjs` | Unpacks the zip and plays it in a frame, as itch.io shows it, with real clicks and keys |

They play a build with test hooks: `vite build --mode development --outDir .test`, with
`NODE_ENV=development`. The release check plays the finished build itself.

## Credits

Drawing: [three.js](https://threejs.org) (MIT). Physics: [Rapier](https://rapier.rs) (Apache 2.0).
Typefaces: Grenze and Grenze Gotisch by Omnibus-Type (SIL Open Font License).
All licence texts are in `public/licenses.txt`.
