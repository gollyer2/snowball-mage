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

**Free Snow**: both trees open, no hearths needed, Backspace puts the valley back.
**Cinderbelly**: straight to the boss with a chosen build.

## The one spell

- **Tap**: throw a packed snowball. **Hold**: snow comes up off the ground and packs round it;
  from a fist to the size of a house. **Let go, and it stays over your head**: walk, jump and aim
  with it.
- **Turn the wheel up to hurl it.** Five strengths, about 20, 40, 65, 95 and 130 m on level ground.
  It leaves when the wheel stops. While it turns, a band of light shows the way it will fly and
  where it comes down. Turn back to put it away; a click throws it at medium strength.
- A big one does not stop: it **rolls**, gathers the snow under it (leaving bare ground), grows,
  picks up what it runs over (planks, stones, cinderlings stick to it) and goes through walls.
- **E: climb on and ride it.** WASD steers, Shift blasts snow out of its back and makes it surge.
  The camera backs away as it grows.

**Hitting is never the hard part**
- **The crosshair means somebody.** Whoever points at an enemy, or only just past one, means it. The stove is as big as a
  house and is meant from far beside him (`src/game/lock.js`). A band of light shows the way the snowball will take, with
  a ring where it lands (`src/render/aimline.js`).
- **The snowball knows where they will be.** It is thrown to where somebody will stand when it gets there, and in the last
  stretch it bends towards them. What falls from the sky follows whoever was meant.
- **The best spells are worth the wait.** Told in Cinderbelly's life, a Black Hole Snowball does the most of all, then the
  Moon Snowball, the Comet Snowball and the Deep Freeze Snowball.

**The order of importance for every snowball**
0. How the ball itself looks. Nothing may ever cover it, in the hands or in flight.
1. What it does when it hits. 2. How it is formed. 3. How it flies. 4. What it leaves behind.

Every spell is a snowball, by name and by how it works.

## The mage moves

Everything the player does has its own movement, its own snow and its own sound.

| | |
|---|---|
| Shift | A **Snow Step**: 7 m as a streak of powder. Through an enemy it freezes them; at the last moment before a hit, time slows |
| Shift held | **Skating** on a ribbon of ice the mage lays down under the feet; a jump from it bends the ribbon up into a ramp |
| Jump | A crown of snow kicked out of the ground |
| Second jump | A flower of ice opens in the air and breaks under the feet; standing a twirl, running a somersault |
| Landing | By how hard: steps, a knee, or a crash that cracks the snow into slabs and throws a ring of powder; at a run it turns into a roll |
| Climbing on | Over the ball on one hand, or a somersault onto a big one |
| A hit | Snow is knocked off on the far side, the body bends, the camera is shoved |

**Nothing stops the mage that one cannot see.** The ground is no obstacle: whoever walks is put on its known height, so no
crease, bank or crater rim can hold anybody. Low things (fences, carts, broken walls up to 1.3 m) are hopped over, loose
pieces are pushed along, and what is wedged in crumbles. The valley has no edge either: from about 130 m a **snowstorm** closes
in, and at 165 m, in the white, mage, snowball and view are turned round together, so that walking on leads back into the
valley (`tread`, `vault`, `around` in `src/physics/sim.js`, `src/game/storm.js`). `node tools/check-sim.mjs walls` walks 25 km
through valley, ruins, craters and storm and asks at every stop what stood in the way.

**The scarf holds on to anything**: snow, ice, rubble, trees, walls, roofs, enemies, the stove. What the crosshair is on wins;
if it is on nothing within 38 m, the farthest place that way is taken. Three red threads round the crosshair ask the same
function as the key, so the mark is never wrong. A tap is enough to be pulled all the way, low over the snow, and to slide on
(`find` in `src/game/powers.js`, `pull` in `src/physics/skills.js`; `node tools/check-sim.mjs grab`: 200 random places,
200 holds).

## Who is in the way

**The small ones** fall to one plain snowball in Story and Mage and to two in Blizzard, so nobody needs a spell to get by.
They crouch before they leap: half a second in Mage, less in Blizzard. Two attack at a time at first, one more for every two
fires that are out. What stays hard is their number, never their toughness (`src/game/hard.js`).
Against a group every element has a trick of its own. **Fire** runs from one to the next, they panic, and the ground goes on
burning for a few seconds. **Ice** freezes the whole group, and one hit on a frozen one shatters the others in a chain. **Fire
and Ice** freezes everybody around and bursts every frozen one in a wave. **Frostfire** turns them to glass one after another.

**Old Cinderbelly** is won by looking and by choosing, not by pressing fast.
- **He gets thirsty.** Every twenty seconds or so he stops, scoops up snow and drinks, and stands still for ten, eight or five
  seconds by difficulty. This is the moment for everything the mage has.
- **He has three lives**, one bar each; the three stove doors beside the bar count them. He leaps rarely, never twice in a row,
  and stands where he came down.
- **Every kind of magic does something of its own to him.** Ice slows him down to half his speed, and the third full one freezes
  him solid. Fire leaves embers in his iron: at five a plate bursts off, and the iron there stays soft. Fire and Ice uses up
  whatever heat or cold is in him in one great crack. Frostfire burns and slows him for eight seconds, and everything else hurts
  a third more. He can be beaten with only fire or only ice.
- **He can be stopped in the middle of anything**, a leap too: by a Black Hole, a Deep Freeze, an Ice Spike and any full Ice
  Snowball. Quickly repeated it holds him for less long, but it always stops him.
- **Snow Step only saves whoever has rested.** The marks beside the health show it. Used again straight away it is just a
  step, so stepping on and on gets the mage hit.
- **His stance** is the golden bar under his life. Heavy hits shake it, and when it is full he goes down on one knee and
  takes much more. So does whoever hits the fire behind his open door, or throws fire at what is frozen.
- **A black hole holds him** where he stands when it hits him or when he walks through it. The small ones are drawn in,
  swallowed, and come out again in pieces.
- **He says what he is about to do** before every blow, he runs at whoever keeps away, and he falls over what he runs into.
- Three levels change how he thinks: how far ahead he aims, how short his pauses are, how many blows follow each other.
  Measured with a test player that aims late, misses and throws whatever is ready: about two minutes in Mage with everything
  learned, two with fire alone, just under four with ice alone. Whoever only steps away with Shift loses.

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

Spells in bold sit on number keys in the order they are learned.

Heavy Snowballs keep most of their speed when they hit a wall and open a wider hole, so they go
through a house where a plain one stops. They leave everyone near the landing dizzy.

**The Worldfold Snowball** is the first legendary one: time and space in a single throw. It takes one whole life of the stove
and every small enemy near him, and nobody can touch the mage meanwhile.
- **Never bought, only won.** Whoever has all six of Time and Gravity finds a crack in the air over the frozen lake. Out of it
  comes the mage's own shadow. It throws the mage's own spells, and it knows what was thrown at it last: the same snowball twice is
  caught or sidestepped. Winning once is enough for every world to come; losing costs nothing (`src/game/shadow.js`).
- **The ball** is folded from a sheet of snow. Through its six gaps one looks into this very valley, tiny, with a day of two and
  a half seconds (`src/render/paper.js`).
- **It does not explode.** One flake falls. The valley creases, rises at its rim and closes over him like a page, with a six-pointed star
  of sky left open. Five winters pass. The boss stands there in every moment he has just lived through, and every snowball that was
  thrown in this fight comes back and strikes in the same instant. The folded world shrinks until the mage holds it in front of
  him, he lets it fall, and it opens again with a snowflake more than a hundred metres wide pressed into the snow
  (`src/game/worldfold.js` is the timetable, `BEATS`; `fold.js`, `winters.js`, `moments.js`, `dendrite.js` in `src/render`).
- **The fold is one formula** (`FOLD` in `glsl.js`) through which everything that stands in the valley goes on its way to the
  eye. The ground under the mage's feet stays where it is, so nothing can fall through anything.
- **It is a show wherever it is thrown.** Under a roof, or with a house in the way, the eye goes up and over it
  (`plan()`, `seen()`), and the storm at the edge of the valley holds its breath.

Echo Snowballs bring back the mage of one second ago as a figure of amber, seen through, with snow
inside that falls upwards. It does what the mage did, bones and all: it packs the same snowball and
throws it at the same place. It always stands beside the mage as the eye sees it, never in front of a
snowball and never between the eye and the mage, and when it goes, its gold flows back into the mage.
Everything comes back that way, a storm, a comet, a moon and an avalanche too. The second comet falls
10 m farther, the second moon 17 m (`src/game/echo.js`, `src/render/twin.js`).

## The Mage (a tree of its own)

What the mage can do has nothing to do with the snowball, so it has its own page, its own points and
its own picture: the mage stands there life-size, and every skill learned knits the next piece of a
scarf that starts at that part of the body. Two needles do it while you watch.

It is paid with **Memories**: 24 deeds, each done once. Ring the abbey bell with a snowball, throw a
caught shot back, land three tricks in one jump. The card says what to do and shows what is done.
Flakes never buy a skill, and Memories never buy a spell.

| Arm | 1 / 2 / 3 (one, one and two Memories) |
|---|---|
| Feet | Second Wind (two Snow Steps in a row) / Wall Run / Perfect Dodge |
| Scarf | Long Scarf (gliding) / Hook Scarf (swing, pull) / Dive Bomb |
| Hands | Catch (and throw it back) / Third Hand (a second snowball flies along) / Curveball |
| Robe | Snow Heart (warmth comes back) / Coat of Snow / Decoy Snowman |
| Rider | Ball Jump / Tricks / Ball Shield |

The boss alone starts with six Memories; Free Snow has everything, and a click takes a skill off again
to try the valley without it.

## Numbers, and worlds that wait

**What there is to spend is a number in a picture.** Points stand in a cut snow crystal, Memories are knitted into a piece of
the scarf that still hangs on its needle. The crystal turns on by one arm for every point, the scarf swings. The same two
signs stand wherever a price is named (`src/ui/token.js`).

**Every way to play keeps its own world** (`src/game/save.js`): what was learned, which fires are out, how much Cinderbelly
has left and which of his plates are gone, and where every fallen stone of the valley lies. It is written down every fifteen
seconds, after every fire and every new power, and when the page is closed. If the browser itself dies, fifteen seconds are
gone and no more. "Go on" on the title leads back to the world that was left last. `node tools/reload.mjs winter` (`fight`,
`stove`, `pick`, `free`, `crash`) plays, leaves, comes back and compares the two worlds piece by piece.

## The card, and trying things out

Every spell and every skill has a card with the same five parts, always in the same order: a small moving
picture, one plain sentence, its strength against walls and enemies as five little snowballs, what it is
good for, and one thing it goes well with. Then how it is used. No numbers and no words of our own that
need explaining first.

- The pictures are filmed in the game itself (`tools/clips.mjs`, scenes in `tools/clips/scenes.js`), so
  they never promise more than the game does. When an effect changes, film it again.
- The strength is measured, not guessed: `tools/strength.mjs` throws each one at the same four buildings
  and into the same crowd of fourteen. The texts and the results live in `src/ui/facts.js`.
- **T** tries the thing on the card before it is paid for. The winter is put aside, a whole valley stands
  there with a few enemies, spells come back three times as fast, and the thing is learned together with
  its partner. Tab goes back: same place, same health, same broken walls (`src/game/practice.js`).

## Fire

A burst of fire is a volume the picture walks through (`src/render/fx.js`), and it has four moments: white
light, lumps with glowing seams that swell and roll, a breath of soot, and flames that stand on the ground
and burn down from the top, tips upwards. It never ends as a fading ball, a brown haze or a curtain that
hangs from above. Blue fire is the same fire. Nothing of it exists before the snowball has landed.

## What stays behind

Whatever a snowball does to the valley stays done, and every kind leaves something of its own.

- **Craters** are cut into the snow with cracks, slabs, soot or frost round them. The moon's crater is a real
  hole: the mage and the enemies run down into it and climb out again (`carveCrater` in `src/world/height.js`).
- **Trees** break where they are hit. The torn end is wood, the stump stays, and the snow comes off in one
  cloud (`src/render/stumps.js`). **Walls** keep snow splashes until the stones they stick to fall.
- **Where a fire has thawed the ground** there is grass, not snow: steps and landings throw turf and earth and
  sound soft, snowballs leave white splashes on top of it, ice leaves hoarfrost.
- **The lake** keeps the scratches of the skates and of everything that slides over it.
- **Frozen enemies** grow frost ferns and then icicles, which fall when they thaw or are shaken
  (`src/render/icicles.js`). **Beaten enemies** break into 24 pieces of their own, which lie there for about
  ten seconds and then sink into the snow (`src/render/wreck.js`).
- **Old Cinderbelly** freezes over where he falls. Icicles grow, snow settles on him and drifts up around him, and
  whoever stays in the valley finds him there as a statue (`settle` and `drift` in `src/game/boss.js`). The last
  pictures look for their own best view of him and the mage (`src/game/finale.js`).
- The Rewind Snowball takes all of it back, down to the snow on the branches. Nothing may play a second time
  by itself afterwards (`rewound` in `src/game/react.js`).

**Rubble lies on the snow, never in it.** Pieces that are let into one another have a smaller body while the house stands;
once they are loose and have room they get their own size back (`stretch` in `src/physics/sim.js`). Whatever still slips into
the ground is pushed out again, the shortest way, at the very end that is in it: a beam that comes down like a spear tips
over. `node tools/check-sim.mjs debris deep` brings three buildings down and says how deep the deepest pieces lie.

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
- A tree between the eye and the mage steps aside as a whole within a moment, and comes back the same way.
  Walls thin out where they are in the way (`aside` in `blocks.js`, `SEE` in `glsl.js`).
- Every shader is prepared before the title, so that nothing stutters when it first shows up. Firefox works them
  off one after another, so none may grow fat: a kind of snowball only says what its surface is like, and the
  light is worked out once, at the end, for all of them (`BALL_FS` in `balls.js`). `tools/firefox.mjs` with
  `load` shows which one takes long. The fold, the running years and the shadow's night would make every shader three times as dear, so
  each material has a plain and a LIVE version: the second is built quietly behind the title and only put in while it is needed
  (`mat` in `glsl.js`, `brew` and `live` in `engine.js`). Firefox cannot build anything quietly: every shader stops the picture. There
  the loading page comes back once for all of them, when somebody first reaches for the legendary snowball or is about to meet the
  shadow (`hurry` in `engine.js`, `ready` in `ui.js`). Pictures without smaller copies are read with `textureLod`: only then can a
  branch that reads them really be skipped.
- Sound is synthesised offline to files and mixed live.

```
src/main.js            boot, loop, game states
src/core/              maths, random, input, settings, events
src/render/            engine, sky, terrain, snow map, blocks, particles, effects, post
src/physics/worker.js  Rapier world, structures, balls, wells, rewind
src/physics/client.js  main-thread side: buffers, events
src/world/             height field, building kits, layout
src/game/              player, camera, spells, skills and Memories, practice, cinderlings, boss, hearths
src/ui/                HUD, Snowflake, the Mage's page, cards, menus
src/audio/             mixer, music
blender/               scripts that build every model (run through the Blender MCP)
```
