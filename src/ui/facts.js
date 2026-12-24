// What a card says besides its one sentence: how strong it is, what it is good for, what it goes with, and what to press
// when it is tried out. walls and foes (one to five) come from tools/strength.mjs, which throws everything at every building.
import { mouse } from './icons.js';

const L = mouse('left'), R = mouse('right'), HURL = 'let go, then turn the wheel', BIG = `Hold ${R}, ${HURL}`, SKY = `Look far away, hold ${R} and let go`;
export const FACTS = {
  hands: { walls: 2, foes: 2, good: 'Good against groups. It rolls them up and carries them off.', pair: ['heavy', 'Bigger and heavier at once.'], how: `Hold ${L}, ${HURL}` },
  flurry: { walls: 1, foes: 2, good: 'Good against one tough enemy. All twenty hit the same spot.', pair: ['zero', 'Twenty taps on whatever is frozen.'], how: `${R} sends all twenty where you look` },
  avalanche: { walls: 4, foes: 4, good: 'Good against whole crowds coming at you.', pair: ['glacier', 'Frozen walls shatter under it.'], how: `${R} smashes it into the ground in front of you` },
  hail: { walls: 3, foes: 2, good: 'Good against whoever hides behind a wall.', pair: ['cinder', 'Frost, then fire. That cracks Old Cinderbelly.'], how: `${BIG}. Then hit the same place again` },
  glacier: { walls: 4, foes: 3, good: 'Good against houses. It breaks them from below.', pair: ['avalanche', 'What still stands is frozen, and shatters.'], how: BIG },
  zero: { walls: 5, foes: 5, good: 'Good against stone, and against any number of enemies.', pair: ['flurry', 'Twenty taps, and all of it comes down.'], how: `${BIG}. Then tap it with ${L}` },
  cinder: { walls: 3, foes: 4, good: 'Good against wood. The fire spreads.', pair: ['hail', 'Frost, then fire. That cracks Old Cinderbelly.'], how: BIG },
  keg: { walls: 4, foes: 5, good: 'Good against enemies that stand far apart.', pair: ['echo', 'Twelve small ones instead of six.'], how: BIG },
  comet: { walls: 5, foes: 5, good: 'Good against thick stone. Nothing it hits stays up.', pair: ['hole', 'Nobody can run from it any more.'], how: SKY },
  shock: { walls: 4, foes: 5, good: 'Good against crowds. They freeze first, so nobody gets away.', pair: ['decoy', 'They all gather round the snowman.'], how: BIG },
  frostfire: { walls: 4, foes: 2, good: 'Good against big buildings. Enemies hardly mind it.', pair: ['hands', 'The bigger it is, the further it burns.'], how: BIG },
  hole: { walls: 5, foes: 5, good: 'Good against everyone. It swallows the small ones and holds Old Cinderbelly fast.', pair: ['comet', 'Nobody can run from it any more.'], how: BIG },
  heavy: { walls: 4, foes: 3, good: 'Good against houses, and when enemies are all around you.', pair: ['hands', 'The bigger the ball, the further the ground jumps.'], how: `Hold ${L}, ${HURL}` },
  moon: { walls: 5, foes: 5, good: 'Good against everything you can see.', pair: ['rewind', 'Puts it all back, so you can do it again.'], how: SKY },
  breath: { good: 'Good when you are surrounded.', pair: ['flurry', 'All twenty wait in the air, then land at once.'], how: `${R} stops time. Throw something, then press ${R} again` },
  rewind: { good: 'Good when nothing is left to break.', pair: ['moon', 'Puts it all back, so you can do it again.'], how: `Break something, then press ${R}` },
  echo: { good: 'Good with everything that explodes.', pair: ['keg', 'Twelve small ones instead of six.'], how: 'Throw anything at all' },

  wind: { good: 'Good for getting out of a crowd.', pair: ['hush', 'Two steps, two chances to dodge.'], how: '<kbd>Shift</kbd> twice, for two steps in a row' },
  wall: { good: 'Good for getting onto roofs and towers.', pair: ['dive', 'Run up, leap off, come down as a snowball.'], how: '<kbd>Space</kbd> at the wall, and keep running' },
  hush: { good: 'Good against anything that leaps at you or spits.', pair: ['cinder', 'Twice the explosion.'], how: '<kbd>Shift</kbd> just before something hits you' },
  scarf: { good: 'Good for crossing the valley without touching it.', pair: ['hook', 'Let go of a swing, and glide on.'], how: 'Jump off and hold <kbd>Space</kbd>' },
  hook: { good: 'Good for getting anywhere in a hurry.', pair: ['scarf', 'Let go of a swing, and glide on.'], how: 'Look at the tower and hold <kbd>R</kbd>' },
  dive: { good: 'Good against a crowd right below you.', pair: ['wall', 'Any tower will do to start from.'], how: 'Jump off and press <kbd>C</kbd>' },
  catch: { good: 'Good against enemies that spit from far away.', pair: ['coat', 'It forgives you the ones you miss.'], how: `${L} just before a shot hits you, and again to throw it back` },
  third: { good: 'Good against anything that needs two hits.', pair: ['hail', 'The first one freezes, the second one shatters.'], how: 'Throw anything, and it flies along' },
  curve: { good: 'Good against enemies that never stand still.', pair: ['hands', 'Big ones bend too, and roll up whoever they meet.'], how: 'Throw past an enemy' },
  heart: { good: 'Good after every fight. It starts six seconds after the last blow.', pair: ['coat', 'The coat takes the next blow while you warm up.'], how: 'Get hit, then keep out of reach for six seconds' },
  coat: { good: 'Good against the one blow you did not see.', pair: ['heart', 'You warm up while the snow settles again.'], how: 'Let something hit you' },
  decoy: { good: 'Good against crowds. They turn their backs on you.', pair: ['cinder', 'They stand close together, and one throw gets them all.'], how: '<kbd>X</kbd> leaves a snowman in your place' },
  hop: { good: 'Good for getting over walls, and onto enemies.', pair: ['heavy', 'The ground jumps every time you land.'], how: '<kbd>Space</kbd> makes it jump' },
  trick: { good: 'Good for making your snowball grow fast.', pair: ['hands', 'It can grow even bigger.'], how: '<kbd>Space</kbd>, then tap <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> in the air' },
  guard: { good: 'Good against climbers, and against everything they spit.', pair: ['hop', 'They fly along when you jump.'], how: 'Stay on it until snowballs circle you' },
};

// Five small snowballs, as many of them packed as it is strong.
export const strength = (name, n) => `<span class="str" role="img" aria-label="${name}: ${n} of 5">${name}<svg viewBox="0 0 118 22" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<g transform="translate(${11 + i * 24} 11)">${i < n ? '<circle r="9.4" class="f"/><path class="s" d="M-6.200 7A9.400 9.400 0 0 0 7-6.200C6.500 1.500 1.500 6.500-6.200 7z"/>' : '<circle r="8.400" class="e"/>'}</g>`).join('')}</svg></span>`;
