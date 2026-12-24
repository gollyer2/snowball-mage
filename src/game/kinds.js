// What a snowball can be made of. The first ten are known to the simulation as well (KIND in sim.js).
export const K = { snow: 0, ice: 1, fire: 2, shock: 3, frostfire: 4, hole: 5, moon: 6, comet: 7, ember: 8, glacier: 9, zero: 10, time: 11, fold: 12 };
// The light each kind gives off, in the crystal of the staff and in the line that shows where it will land.
export const TINT = { [K.snow]: [0.35, 1.1, 1.7], [K.ice]: [0.2, 1.2, 2.1], [K.fire]: [2.4, 0.8, 0.16], [K.shock]: [1.8, 1.2, 1.5], [K.frostfire]: [0.15, 0.7, 2.6], [K.hole]: [1.2, 0.5, 2.6], [K.glacier]: [0.2, 1.3, 1.9], [K.zero]: [0.4, 1.5, 2.3], [K.fold]: [1.35, 1.4, 1.6] };
