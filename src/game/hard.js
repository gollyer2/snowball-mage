// How hard it is. Not only how much things hurt, but how many come at once and how well they think.
// hurt: what a blow does; speed; front: how many attack together; aim: how many spit at a time; dodge: how often one hops
// out of the way; pack: how many come; gap: seconds between packs; tough: how much of a blow the stove feels; rest: his pauses;
// back: what he gets back when the mage falls; fall: what is left of the gathered flakes; kill: warmth for each one put out.
export const HARD = [
  { name: 'Story', text: 'Fewer of them, slower, and a blow hurts half as much.', hurt: 0.65, speed: 0.84, front: 2, aim: 1, dodge: 0.15, pack: 0.55, gap: 1.5, tough: 1.5, rest: 1.8, back: 0, fall: 1, kill: 4 },
  { name: 'Mage', text: 'The way it is meant to be. You will fall.', hurt: 1.35, speed: 1, front: 3, aim: 3, dodge: 0.5, pack: 1, gap: 1, tough: 1, rest: 1, back: 1, fall: 0.5, kill: 2 },
  { name: 'Blizzard', text: 'They see your snowballs coming, and a fall costs every flake.', hurt: 1.85, speed: 1.14, front: 5, aim: 5, dodge: 0.75, pack: 1.35, gap: 0.72, tough: 0.78, rest: 0.6, back: 0.7, fall: 0, kill: 1 },
];
