// Who may touch whom, and how a collider says what it is.
export const DT = 1 / 60;
export const B = { ground: 1, held: 2, loose: 4, ball: 8, player: 16, foe: 32, boss: 64, chunk: 128, tree: 256, small: 512 };
export const ALL = 0xffff;
export const grp = (member, mask = ALL) => ((member << 16) | mask) >>> 0;
export const T_BALL = 1e6, T_FOE = 2e6, T_GROUND = 3e6, T_BOSS = 4e6, T_PLAYER = 5e6, T_DECOY = 6e6;
