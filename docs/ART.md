# Art and sound contract

What every asset must look like, and the exact names, axes and sizes the game code expects.
Read `DESIGN.md` first for the game itself.

## The look

Painted, not photographic, but rich up close: think of a hand-painted winter storybook given real
light. Low golden sun, warm light, saturated blue-violet shadow.

- **Shape first.** Chunky, readable silhouettes with a clear big / medium / small rhythm. Slightly
  uneven by hand: nothing perfectly straight, perfectly round or perfectly mirrored.
- **Every edge is bevelled** and catches light. Worn edges are lighter, crevices darker and cooler.
- **Colour is painted in**: soft gradients from top (lighter, warmer) to bottom (darker, cooler),
  baked soft occlusion, gentle hue shifts inside one material. Never flat, never noisy.
- **Snow belongs on everything that faces up**, thick and rounded like icing.
- Nothing copied from another game. No text, no logos, no real people.

Palette: sun `#ffd9a0`, snow `#f4f6ff`, snow shade `#5b78c2`, dusk violet `#5a4b8a`, ember `#ff7a2a`,
ice `#9fe6ff`, pine `#24453f`, timber `#6b4327`, stone `#8d8a94`, mage blue `#2f5fae`,
mage deep blue `#1c2f63`, scarf red `#c8372d`, cream fur `#efe3cf`, brass `#c9973f`, cast iron `#34323c`.

## Rules for working in Blender

One hidden Blender 5.2 serves the Blender MCP (`mcp__Blender__execute_blender_code`) and **several
people share it at the same time**. So:

1. Keep every script as a file in `D:\snowball-mage\blender\` with your prefix (`mage_*.py`,
   `boss_*.py`, `kit_*.py`) and run it through the MCP with
   `exec(compile(open(r"D:\snowball-mage\blender\mage_model.py", encoding="utf-8").read(), "mage_model.py", "exec"))`,
   then set `result = {...}`.
2. Each call must stand on its own: it finds or makes your own scene (`bpy.data.scenes["mage"]`) and
   works through the data API, `bmesh`, or operators under `bpy.context.temp_override(...)`. Never
   count on a selection, mode or active object left by an earlier call.
3. Prefix every datablock you make (`mage_`, `boss_`, `cinder_`, `kit_`). Touch nothing without your
   prefix. No `wm.*` operators, no orphan purge, no saving over `kit.blend`. Save your own scene
   with `bpy.data.libraries.write(r"D:\snowball-mage\blender\mage.blend", {scene}, fake_user=True)`.
4. Anything that runs longer than about 40 seconds (Cycles bakes, long render sets) goes to your own
   private Blender: `"/c/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b your.blend -P your_script.py`
   from Bash. One at a time. Check free memory first and leave at least 3 GB free: the person's
   own programs (Unity, other Blenders, browsers) are open. Never stop a program you did not start.
5. Look at your work. Render small stills (EEVEE, about 512-768 px, warm key light low from one side,
   blue fill) from the front, side, back and three-quarter view, read the images, compare them with
   this document, and fix what looks wrong. For animations look at contact sheets of 6-8 frames
   from two angles, for every clip. Do not declare something done that you have not looked at.
   Test renders go to `D:\snowball-mage\shots\<prefix>\` (ignored by git), not to C:.

## Export

- glTF binary into `D:\snowball-mage\public\models\`. Metres. Blender Z up / glTF Y up
  (`export_yup=True`). Characters face **-Y in Blender = +Z in glTF**. Feet at the origin.
- No Draco, no meshopt, no KTX. Textures inside the GLB as JPEG (quality ~88-92).
- Apply modifiers. Triangulate. Custom normals kept. No cameras or lights.
- Bones: exported so that the bone's own +Y runs from its head to its tail and the child of a chain
  starts at the parent's tail (Blender default).
- After export, import the GLB into an empty scene or parse it, and check: names, clip names and
  lengths, bone counts, triangle counts, texture sizes, no NaN, max 4 weights per vertex.

---

## 1. The mage: `mage.glb`

A small, round, sturdy winter mage. Not old, not young, no gender cues. About four heads tall:
**1.62 m from soles to the brim of the hat, 2.25 m to the tip**. The player looks at the **back** of
this character for the whole game, so the cloak, hat, scarf and staff matter most; the front is seen
in the menu and the victory scene and must be just as good.

- **Hat**: tall pointed wizard hat in mage blue felt, wide floppy brim turned up with cream fur, a
  brass buckle and a band, two soft folds in the cone, the tip bent over with a tiny brass bell or an
  ice crystal charm. Thick snow resting on the brim and on the upper side of the bend.
- **Face**: between the brim and the scarf: a big round rosy nose, two large bright friendly eyes,
  thick eyebrows, rosy cheeks, a tuft of chestnut hair at the temples. The scarf covers the mouth.
- **Scarf**: chunky knitted, scarf red with two cream stripes near the ends, wrapped twice around the
  neck, **two long tails** falling behind, ending in fringes.
- **Cloak**: heavy, deep blue outside, warm lining inside, cream fur collar with a brass snowflake
  clasp, a large six-armed snowflake embroidered in pale thread across the back, a border pattern of
  small snowballs and stars along the hem, frost and snow caught on the last hand's width of the hem.
  Modelled folds that already read well at rest. It hangs from the shoulders to the middle of the shin,
  open in front, and has real thickness (two sides).
- **Coat**: padded, quilted, lighter blue, to just above the knee, toggles, a broad leather belt with
  a brass buckle, a pouch and a small bundle of icicles or a tiny lantern hanging from it.
- **Mittens**: large, cream wool with a red pattern, fur cuffs. The right one is closed round the
  staff, the left one is open and relaxed.
- **Trousers and boots**: dark trousers; big leather boots with thick fur tops, straps and heavy soles.
- **Staff**: 1.95 m, a knotted branch of dark wood that curls at the top into a hook, like a shepherd's
  crook, cradling a floating ice crystal (six-sided, glowing pale blue). Leather wrap at the grip,
  brass ferrules, two small charms on strings, snow on top of the curl.

**Meshes** (skinned to one armature `Mage`): `Mage_Body` (body, clothes, hat, everything opaque),
`Mage_Cloak`, `Mage_Scarf`, `Mage_Staff`, `Mage_Crystal` (only the crystal, own material `crystal`).
25-45k triangles in total. Chunky sculpted fur tufts, not hair cards. No surface may poke through
another at rest or in any clip.

**Textures**: one 2048 set for body + cloak + scarf + staff (or 2048 body, 1024 rest):
base colour (sRGB, with painted gradients, baked soft AO at about half strength and light edge wear),
normal (knit, quilting, felt, leather grain, embroidery, wood: visible and crisp), ORM (R occlusion,
G roughness, B metalness).

**Skeleton** (exact names):
`Root > Hips > Spine > Chest > Neck > Head`,
`Chest > ShoulderL > UpperArmL > LowerArmL > HandL > (FingersL, ThumbL)` and the same with `R`,
`Hips > ThighL > ShinL > FootL > ToeL` and the same with `R`,
`HandR > Staff > StaffTip` (`Staff` runs up along the shaft from the grip, `StaffTip` starts at the
centre of the crystal).
Moved by the game, never keyed (rest pose must look right without it):
`Chest > Cloak{c}_{r}`: 7 chains c = 0..6 from the left edge round the back to the right edge, 5 bones
each r = 0..4 from the shoulder to the hem (`Cloak0_0 > Cloak0_1 > ...`);
`Hips > Skirt{c}_{r}`: 8 chains round the coat skirt, c = 0 at the front middle and going round by the
left side, r = 0..1;
`Chest > ScarfA_0 > ... > ScarfA_7` and `ScarfB_0 ... ScarfB_7`: the two tails, 0.17 m per bone;
`Head > Hat_0 > ... > Hat_3`: the cone of the hat from the crown to the tip.
Weights between neighbouring chains blend smoothly, so the cloak bends as cloth, not as slats.

**Clips** (30 fps, in place: `Root` never moves, feet slide back under the body on a treadmill):

| Clip | Length | What |
|---|---|---|
| `Idle` | loop 4 s | breathing, weight shift, staff planted on the ground at the right side, a glance |
| `Walk` | loop, 1.6 m/s | relaxed, staff touches the ground every second step |
| `Run` | loop, 5.2 m/s | brisk, staff held low and across, clear bounce, big arcs |
| `Sprint` | loop, 9 m/s | leaning well forward, long bounding steps, staff trailing |
| `JumpUp` | 0.35 s, holds last pose | knees tucked, free arm up |
| `Fall` | loop 0.8 s | arms out, legs searching |
| `Land` | 0.35 s | deep squash, back up |
| `Dash` | 0.35 s | low lunge forward, staff behind |
| `ThrowA`, `ThrowB`, `ThrowC` | 0.42 s each | three quick staff casts that chain: from right to left, back-handed left to right, overhead chop. The release is at 0.12 s: fast and snappy with a held follow-through |
| `Charge` | loop 1.6 s | feet planted wide, both hands lift the staff high overhead, straining and trembling under a growing weight |
| `BigThrow` | 0.7 s | from the last pose of `Charge`: a full-body two-handed swing forward and down, release at 0.18 s, one foot steps through, heavy recovery |
| `Ride` | loop 0.7 s | log-rolling on top of a rolling ball: quick high backward steps, arms out for balance, staff held level |
| `Glide` | loop 1.6 s | hanging from both raised hands (each hand grips a scarf tail), legs trailing |
| `Slam` | 0.9 s | leap pose, then drives the staff into the ground with both hands, impact at 0.38 s |
| `Hit` | 0.4 s | knocked back a step |
| `Down` | 1.0 s, holds last pose | falls backwards and sits down in the snow |
| `GetUp` | 0.8 s | from the last pose of `Down` to idle |
| `Cheer` | loop 2.4 s | jumps, staff in the air, spins the scarf end |

Animate with real principles: anticipation, overlap (hips lead, chest follows, hands last), arcs,
held poses, asymmetry. Curves eased, no linear robot motion, no foot below the ground, no hand or staff
through the body, first and last frame of loops match in pose and speed.

---

## 2. Old Cinderbelly: `boss.glb`, and the cinderlings: `cinderling.glb`

A furious old **pot-bellied cast-iron stove**, as tall as a church: **15 m** to the top of the chimney
hat. He climbs out of the ground when the hearths go out. Comic and frightening at once.

- **Body**: a huge round cast-iron belly with ornate raised ironwork (scrolls, ribs, rivets, a rim of
  brass), soot, rust streaks, heat glow in the seams. In the middle of the belly a large round-topped
  **door with a grille**: that is his **mouth**; behind it burns the fire. Above it two round draught
  dampers with slots: the **eyes**, with heavy iron brows that give the scowl.
- **Head**: the stove's top plate and collar with a kettle-like lid, and a crooked **stovepipe chimney**
  with a dented rain cap worn like a hat.
- **Arms**: segments of stovepipe with ball joints; **fists** are enormous iron cauldrons/kettles with
  knuckles made of stove feet. **Legs**: short, bowed cabriole stove legs with clawed feet.
- **Plates**: 14 curved armour plates riveted over belly, shoulders, thighs and forearms, which the game
  can knock off one by one. Under each, the bare inner drum with glowing cracks must be modelled too.

Armature `Boss`, rigid parts (each vertex 100% on one bone; joints covered by balls and collars):
`Root > Hips > Belly > (Door, BrowL, BrowR, Lid > Chimney, UpperArmL > ForearmL > FistL, ... R)`,
`Hips > ThighL > ShinL > FootL`, `... R`. `Door` hinges on its left edge.
Meshes: `Boss_Body` (all fixed iron, skinned), `Boss_Fire` (the visible fire bed behind the door and in the eyes,
material `fire`, UV 0..1 over the opening), and the plates as separate unskinned mesh nodes `Plate01`
... `Plate14`, each parented to its bone, origin at the plate's own centre.
40-70k triangles. Textures 2048: base colour, normal, ORM, emissive (seams, cracks, inner drum glow).

Clips, 30 fps, in place, everything weighs a hundred tonnes: `Idle` (loop 3 s, belly breathing like
bellows, chimney wobble), `Walk` (loop 2.4 s, 5 m per loop, stamping, the whole body pitching and the pipe
lagging), `Climb` (4 s: starts entirely below the ground, one fist slams over the edge, then the other, he
hauls himself up and stands; ends in `Idle`), `Roar` (2.2 s, door bursts open, arms wide), `Slam`
(2.0 s, both fists overhead, impact at 1.15 s), `Swipe` (1.7 s, right arm sweeps low across, contact 0.75-1.0 s),
`Stomp` (1.6 s, impact at 0.95 s), `Spit` (2.2 s, leans back, door opens at 0.7 s, spits at 0.9, 1.2
and 1.5 s), `Stagger` (1.2 s), `Kneel` (1.2 s, drops to one knee, door falls open, holds), `KneelLoop` (loop
2 s, panting), `Rise` (1.4 s from kneel to idle), `Death` (5 s: shudders, legs fold, chimney falls sideways,
sits down and slumps forward; holds the last pose).

**Cinderlings** are his children: a stove the size of a big dog, **0.95 m** tall, round, four stubby legs, one
crooked little pipe, a door for a mouth with two crooked teeth, two little damper eyes. 3-5k triangles,
one 1024 set. Armature `Cinderling`: `Root > Body > (Door, Pipe, LegFL, LegFR, LegBL, LegBR)`; meshes
`Cinderling_Body`, `Cinderling_Fire` (material `fire`). Clips: `Idle` (loop 1.6 s, hopping on the spot, door
chattering), `Run` (loop 0.5 s, a mad scuttle), `Leap` (0.6 s, holds), `Dizzy` (loop 1 s), `Frozen` (0.2 s, holds: startled),
`Die` (0.8 s, legs give way; no longer played, `src/render/wreck.js` breaks the figure apart instead). When a figure
comes out of Blender anew, run `tools/icicles.mjs` again: it finds where icicles hang and where snow can settle.

---

## 3. The valley kit: `kit.glb`, `trees.glb`, and the material tiles

### Breakable pieces: `kit.glb`

Thousands of these are drawn as instances and **stretched to any size**, so they are modelled in a **unit
cube: x, y, z from -0.5 to 0.5** (glTF axes, y up) and the game keeps corners from stretching: per axis,
the outer 0.15 of the cube is treated as 15 cm of real corner, the inside stretches. So put all corner
rounding, chips and dents within 0.15 of the faces (as if the piece were 1 m), and keep the middle calm.
No textures: the game adds a material tile. Instead, **vertex colour** (`COLOR_0`, linear):
R = edge wear (1 on exposed edges and corners, 0 on flats), G = occlusion (1 open, 0.4 in crevices),
B = part number as listed. Smooth, weighted normals. Meshes named exactly:

| Mesh | Triangles | Notes (B = part number) |
|---|---|---|
| `stone_a` `stone_b` `stone_c` `stone_d` | 180-300 | hewn building stones: soft uneven faces, chipped corners, each different |
| `brick_a` `brick_b` | 90-140 | several courses of hand-made brick would be drawn by the tile; softer edges |
| `beam_a` `beam_b` | 100-160 | squared timber along x, y or z: worn edges, adze flats, end grain faces (B 0.5) |
| `plank_a` `plank_b` | 60-110 | long side x, thin y; slightly warped ends |
| `panel` | 40-80 | wall plaster, thin z, gently bulging |
| `tile_a` `tile_b` `tile_c` | 120-220 | a course of roof tiles seen from above: x wide, y thin, z down the slope (lower edge at -z... see below) made of 3 slightly different rounded shingles side by side, lower edges uneven |
| `slate_a` `slate_b` | 120-220 | the same in thin split slate, squarer |
| `window` | 200-400 | thin z. Timber frame (B 0), lead bars (B 0.5), small panes (B 1) |
| `door` | 200-400 | thin z. Vertical boards (B 0), iron straps, studs and ring (B 1) |
| `barrel` | 300-500 | upright y. Bulging staves (B 0), hoops (B 1). Also used thin and long as a roller |
| `log` | 100-160 | upright y. Bark (B 0), cut ends with rings (B 0.5) |
| `pillar` | 150-250 | upright y. Fluted or worn round stone drum |
| `hay` | 200-350 | upright y. Round bale, straw bulges and stray stalks, twine (B 1) |
| `crate` | 200-350 | boards (B 0), battens and nails (B 1) |
| `ball` | 320-500 | lumpy hand-packed snowball, dents and finger marks |
| `hearth` | 900-1600 | a small ornate iron stove with a big open mouth, front +z: iron (B 0), fire opening (B 1), brass (B 0.5) |
| `bell` | 300-500 | upright y, bronze, with yoke (B 1) |
| `hat` | 200-350 | old battered top hat with a ribbon (B 1), for the snowmen |
| `carrot` | 60-100 | along +z, tip at +z |
| `sail` | 400-700 | windmill sail along +x: hub end at -x; wooden lattice (B 0) with patched canvas (B 1), thin z |
| `flag` | 100-200 | thin z, pole edge at -x, forked end at +x, soft waves, fine enough to wave |
| `wheel` | 300-500 | cart wheel, axle along y: rim, spokes, hub (B 0), iron tyre (B 1) |
| `cap_a` `cap_b` `cap_c` | 120-200 | a pillow of snow for a ledge: flat bottom at y = -0.5, plump rounded top and edges, uneven, bulging a little over its own footprint |
| `clump_a` `clump_b` `clump_c` | 60-120 | broken lumps of packed snow, about unit size |
| `shard_a` `shard_b` `shard_c` `shard_d` | 40-90 | ice crystals growing along +y from y = -0.5: irregular six-sided prisms with a broken, slanted point, hard facets (flat normals) |
| `icicle` | 40-70 | hanging down from y = 0.5, tapering, ringed |

For roof tiles the slope runs along local z. In the game the piece is tilted so that **+z is the lower
(eaves) end for one side of the roof and the piece is turned for the other**; model the visible, overlapping,
rounded lower edges at **+z**, and the plain upper edge at -z.
Every mesh also needs a light version with the suffix `_lo` (12-60 triangles, same colours) for the distance
and for shadows.

### Trees and rocks: `trees.glb`

Real sizes in metres, trunk base at the origin. Vertex colour: R = edge light / needle tips, G = occlusion
(dark inside the tree), B = part (0 bark, 0.5 needles, 1 snow), A = how much it sways (0 at the trunk base).

- `pine_a` (8.2 m, tall and slim), `pine_b` (8.2 m, full, heavy branches), `pine_c` (8.2 m, crooked, sparse,
  storm-bent) and `birch` (6.4 m, bare, dark twigs with snow along the upper sides). Firs bent under thick,
  rounded pillows of snow, drooping layered boughs with serrated needle edges as real geometry (no alpha
  cards), dark blue-green depth inside. Each in three versions: `_0` 5-8k, `_1` 1-1.6k, `_2` 150-260 triangles,
  same silhouette and same overall colour.
- `rock_a`, `rock_b`, `rock_c`: weathered boulders in a unit cube like the pieces above, 400-800 triangles
  plus `_lo` (60-100), planes and ledges, not potatoes.

### Material tiles: `public/tex/`

Seamlessly tiling 1024 x 1024 pictures, hand-painted feeling, crisp at 2-3 m per tile, no visible
repeating landmark. For each NAME two JPEGs, quality ~90, **4:4:4 chroma**:
- `NAME_n.jpg`: R, G = tangent-space normal x, y (OpenGL, 0.5 = flat), B = occlusion/cavity (1 = open)
- `NAME_c.jpg`: R = brightness of the paint (0.5 = the material's own colour), G = a slow second mask for hue
  variation (moss, stain, warm/cool), B = roughness

NAMEs: `stone` (tooled, pitted, brush strokes), `brick` (rows of hand-made brick with mortar, 8 rows per
tile), `wood` (grain along the picture's x, knots, cracks), `plaster` (trowelled, hairline cracks), `clay` (terracotta,
crackle, lime), `slate` (cleft layers), `iron` (hammered/cast, soot, rust in G), `hay` (straw along x), `cloth` (felted
weave), `ice` (internal cracks, bubbles, frost in B), `snow` (soft wind-packed surface with fine crystals, very gentle
large forms), `rock` (cliff, bigger planes), `grass` (short pale winter grass, matted blades from above), `dirt` (frozen
earth, pebbles). `frost` (window ferns) comes out of `tools/frost.py` and has its own meaning: `_n` B = height, `_c` R =
when each spot froze, G = how thick the rime lies, B = cracks in the clear ice.

---

## 4. Sound: `public/audio/`

All synthesised by scripts in `D:\snowball-mage\tools\audio\` (Python, numpy, scipy), nothing recorded, nothing
downloaded. MP3, 44.1 kHz, ~160 kbps, peaks at -1 dBFS, no clicks at the ends, one-shots trimmed to start within 3 ms.
Rich and physical: layered transients, bodies and tails, never a bare beep.

**One-shots** (variants a, b, c, ... so repeats differ):
`throw_a..d` (whoosh with a powdery release), `pack_a..d` (squeaky, crunchy pressing of snow), `hit_snow_a..e` (deep satisfying
"whumpf" with a powder spray), `hit_big_a..c` (a house-sized ball landing: sub drop, crunch, long powder fall),
`stone_a..f`, `wood_a..f` (knocks and cracks), `wood_break_a..c`, `glass_a..d` (shatter), `tile_a..d` (clattering), `metal_a..d` (clanks),
`collapse_a..c` (4-6 s: a building coming down: groan, cracks, rubble, settling), `bell_a` (big abbey bell), `ice_grow_a..c` (rising crackle
of growing ice), `ice_break_a..d` (bright shatter), `freeze_a..b` (fast frosting), `fire_whoosh_a..c`, `explode_a..c` (deep, warm, round boom with
debris), `comet` (4 s: falling roar, stops dead at the end), `steam_a..b` (hiss burst), `gravity_open` (1.5 s, inverted swell, deep), `gravity_burst`,
`time_stop` (1.2 s: the world winding down, tick), `time_go`, `rewind` (2.5 s, glassy reversed shimmer), `jump_a..b`, `land_a..b`, `dash_a..b`,
`step_snow_a..f` (single crunchy footsteps), `step_turf_a..f` and `land_turf_a..b` (soft wet ground where a fire has thawed the snow: a dull thud, torn roots, crumbs), `step_wood_a..c`, `step_ice_a..c`, `flake_a..e` (tiny crystal pings, pentatonic: C6 D6 E6 G6 A6), `point`
(rewarding rising sparkle chord), `unlock` (a branch of the snowflake growing: crystalline swell into a chord), `ui_move`, `ui_ok`,
`ui_back`, `hearth_out` (a fire drowned: hiss, sigh, then a warm wintry chord), `cinder_hop_a..c`, `cinder_die_a..c` (little clank and puff), `boss_step_a..c`
(huge iron foot), `boss_roar` (furnace bellow), `boss_slam`, `boss_spit_a..b`, `boss_hit_a..c` (gong-like iron), `boss_plate_a..b` (plate torn off), `boss_death` (6 s),
`hurt_a..b`, `down`, `victory` (8 s fanfare into choir and bells).

**Loops** (seamless; exact loop length, given in `loops.json` with the start offset MP3 encoding adds): `roll_loop` (4 s, a huge
snowball rolling: low rumble and crunch), `charge_loop` (4 s, swirling snow, rising tension kept steady), `wind_loop` (16 s), `fire_loop` (8 s crackling),
`well_loop` (4 s), `slide_loop` (2 s).

**Music** (stereo, 192 kbps, seamless loops, exact bar lengths in `loops.json`): warm, wondrous, a little mischievous. Celesta, music box, soft
strings, harp, clarinet-like and horn-like tones, sleigh bells, deep soft drums, all synthesised with care (envelopes, vibrato, body resonance,
a good hall reverb).
- `music_valley`: 84 bpm, D major / B minor, 64 bars, calm wonder with a memorable 8-note theme.
- `music_action`: same key, tempo and length, bar for bar in step with `music_valley`, so the game can fade it in on top while things
  collapse: drums, low strings, staccato.
- `music_boss`: 126 bpm, D minor, 48 bars, heavy anvils, drums, brass, the theme turned dark.
- `music_title`: 84 bpm, 32 bars, the theme on celesta and strings, snowy and intimate.
