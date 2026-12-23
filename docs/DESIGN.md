# Snowball Mage: design

Entry for **Winter GenJam 2026** (theme: *snowball*). Runs in a browser, keyboard + mouse.
Submissions close **2026-12-24 15:00 UTC** on itch.io.

> You are a mage who only ever learned one spell: the snowball.
> You learned it very, very well.

## Intent

Inspired by *Small Magic* (blendi, patch.gg): third person, a staff, a painted landscape where
every building is made of separate stones, beams and tiles and breaks the way you break it, a
giant boss, spells that are spectacles. What is ours: the world is deep winter, **every spell is a
snowball**, and the snowball itself grows down branches of one tree. No code, model, texture,
text or sound is taken from Small Magic.

**Scoring (hypolayer rubric, 10 points each):** engagement, presentation, innovation, theme,
pylon traceability.

**Goals**
- The first throw feels great within ten seconds of pressing play.
- Destruction as rich as the reference: walls lose stones, towers topple whole, then shatter.
- A real build choice: fire route, ice route, a merged route; gravity and time unlock later.
- AAA look: low golden sun, deep snow that keeps every footprint, volumetric powder.
- Assets modelled and animated in Blender through the Blender MCP.

**Non-goals:** online play, phones, a second level.

**Anti-goals:** clipping, popping or floating objects; hitches at the moment of a collapse;
anything that reads as unfinished; mentions of AI inside the game.

## The game

**The Long Winter** (main way to play)
1. The valley is thawing: five *hearths* burn inside five buildings (cottage, mill, abbey, tower,
   keep). Around each one the snow has melted to bare grass.
2. Bring the building down on its hearth and it goes out: winter rushes back over that ground.
3. Everything you break sheds **flakes**. Flakes fill the meter; a full meter is one **point** to
   grow the Snowflake (the ability tree).
4. Five hearths out -> the ground splits and **Old Cinderbelly**, a walking iron stove the size
   of a church, climbs out. Beat him and winter stays.

**Free Snow**: the whole tree open, no hearths needed, R puts the valley back.
**Cinderbelly**: straight to the boss with a chosen build.

## The one spell

- **Tap**: throw a packed snowball. **Hold**: snow spirals up off the ground and packs round it;
  from a fist to the size of a house. Let go to throw.
- A big one does not stop: it **rolls**, gathers the snow under it (leaving bare ground), grows,
  picks up what it runs over (planks, stones, cinderlings stick to it) and goes through walls.
- **E: climb on and ride it.** WASD steers. The camera backs away as it grows.

## The Snowflake (ability tree)

The tree is drawn as a snowflake that grows as you learn. Six arms; between two arms sit the
merges.

| Arm | Nodes (tier 1 / 2 / 3) |
|---|---|
| Snow | Bigger Snowballs (bigger, faster) / **Snowball Storm** / **Snowball Avalanche** |
| Ice | **Ice Snowball** / **Ice Spike Snowball** / **Deep Freeze Snowball** |
| Fire | **Fire Snowball** / Splitting Fire Snowball / **Comet Snowball** |
| Ice + Fire | **Fire and Ice Snowball** (needs both tier 1) / **Frostfire Snowball** (needs both tier 2) |
| Gravity (opens at 6 points spent) | **Black Hole Snowball** / Heavy Snowballs / **Moon Snowball** |
| Time (opens at 6 points spent) | **Time Stop Snowball** / **Rewind Snowball** / Echo Snowballs |
| Mage | Second Wind (more dashes) / Long Scarf (glide) / Snow Heart (life back) |

Spells in bold sit on number keys in the order they are learned.

## Look

Low winter sun, warm light and saturated blue shadow. Painted, not photographic: big readable
shapes, bevels that catch light, no noise for its own sake. Snow does the work: it holds
footprints, trails, craters and melt, sparkles against the sun, sits on every ledge and leaves in
a cloud when the ledge goes.

Palette: sun `#ffd9a0`, snow `#f4f6ff`, shade `#5b78c2`, dusk violet `#5a4b8a`, ember `#ff7a2a`,
ice `#9fe6ff`, pine `#24453f`, timber `#6b4327`, stone `#8d8a94`.

## Technical shape

- **Three.js (WebGL2)**, custom shaders for everything, own post chain. WebGL2 rather than WebGPU
  so the same build runs in Firefox, Chrome, Edge and Safari inside the itch frame.
- **Rapier** in a **Web Worker**, fixed 60 Hz. Rendering interpolates, so a collapse never
  stalls a frame.
- Structures are graphs of blocks. Damage breaks blocks loose; whatever loses its path to the
  ground, or carries more than it can, comes away as one rigid chunk that topples and shatters
  where it hits.
- The ground is a height field (craters) plus a snow map on the GPU (prints, trails, melt, ice).
- Sound is synthesised offline to files and mixed live.

```
src/main.js            boot, loop, game states
src/core/              maths, random, input, settings, events
src/render/            engine, sky, terrain, snow map, blocks, particles, effects, post
src/physics/worker.js  Rapier world, structures, balls, wells, rewind
src/physics/client.js  main-thread side: buffers, events
src/world/             height field, building kits, layout
src/game/              player, camera, spells, tree, cinderlings, boss, hearths
src/ui/                HUD, Snowflake, menus
src/audio/             mixer, music
blender/               scripts that build every model (run through the Blender MCP)
```
