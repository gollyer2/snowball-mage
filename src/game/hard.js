// How hard it is. Not only how much things hurt, but how many come at once and how well they think.
// hurt: what a blow does; foe: what a small one can take (a plain snowball does 30); speed; front: how many attack together; aim: how
// many spit at a time; dodge: how often one hops out of the way; more: what every fire that is out adds to those three; wind: how
// long one crouches before it leaps, in seconds; pack: how many come; gap: seconds between packs; tough: how much of a blow the stove
// feels; rest: his pauses; fury: how quick his blows are; press: how many more follow straight on one; lead: how well he guesses where the mage is going; lock: how late he makes up his mind in the air; heal: how much of the mage's warmth comes back by itself while he is there; step: seconds until the snow step is back in a fight; thirst: for how many seconds he stands there and drinks; back: what he gets back when the mage falls, in fifths (two of them at 1) of the life he is in; hold: for how long a spell that stops him holds him; fall: what is left of the gathered flakes; kill: warmth for
// each one put out.
export const HARD = [
  { name: 'Story', text: 'Fewer of them, slower, and a blow hurts half as much.', hurt: 0.65, foe: 18, speed: 0.86, front: 1, aim: 0, dodge: 0, more: [0.35, 0.25, 0], wind: 0.62, pack: 0.6, gap: 1.4, tough: 1.25, rest: 1.8, hold: 1.2, thirst: 10, back: 0, fall: 1, kill: 6, step: 1.1, fury: 0.86, press: 0, lead: 0.5, lock: 0.55, heal: 1 },
  { name: 'Mage', text: 'The way it is meant to be. You will fall.', hurt: 1.35, foe: 27, speed: 1, front: 2, aim: 0, dodge: 0, more: [0.5, 0.6, 0.07], wind: 0.46, pack: 1, gap: 1, tough: 1, rest: 1, hold: 1, thirst: 8, back: 0.4, fall: 0.5, kill: 3, step: 1.6, fury: 1, press: 1, lead: 0.92, lock: 0.62, heal: 0.45 },
  { name: 'Blizzard', text: 'They see your snowballs coming. A fall costs every flake.', hurt: 1.7, foe: 46, speed: 1.14, front: 3, aim: 2, dodge: 0.3, more: [0.6, 0.6, 0.09], wind: 0.32, pack: 1.35, gap: 0.72, tough: 0.72, rest: 0.65, hold: 0.62, thirst: 5, back: 0.8, fall: 0, kill: 1, step: 1.9, fury: 1.14, press: 2, lead: 1, lock: 0.66, heal: 0.4 },
];
// What the small ones are like when so many fires are out.
export const packOf = (h, out) => ({ front: Math.floor(h.front + h.more[0] * out + 0.01), aim: Math.floor(h.aim + h.more[1] * out + 0.01), dodge: h.dodge + h.more[2] * out, speed: h.speed * (1 + 0.055 * out), wind: h.wind, hp: h.foe });
