// How much louder or quieter each recording has to be played for all of them to be equally loud (measured
// after EBU R128). Very short ones are left as they are.
export const LEVEL = {
  bell_a: 1.17, boss_death: 0.67, boss_hit_a: 1.07, boss_hit_c: 1.12, boss_plate_b: 0.94, boss_roar: 0.6, boss_slam: 1.26, boss_spit_a: 0.67,
  boss_spit_b: 0.79, boss_step_a: 1.11, boss_step_b: 1.15, boss_step_c: 1.06, catch_a: 1.2, catch_b: 1.33, charge_loop: 0.65, collapse_a: 0.79,
  collapse_b: 0.82, collapse_c: 0.76, comet: 0.87, dash_b: 0.88, decoy: 1.38, down: 1.3, explode_a: 0.9, explode_b: 1.05, fire_loop: 0.62, fire_whoosh_a: 0.72,
  fire_whoosh_b: 0.71, fire_whoosh_c: 0.62, flake_c: 1.16, flake_d: 1.08, flake_e: 0.94, freeze_a: 0.65, freeze_b: 0.71, ghost_break_a: 1.1,
  ghost_break_b: 1.08, ghost_break_c: 1.19, glass_a: 0.72, glass_b: 1.1, glass_c: 0.73, glass_d: 0.79, gravity_burst: 1.06, gravity_open: 0.65,
  hearth_out: 0.71, hit_big_a: 1.15, hit_big_b: 1.1, hit_big_c: 1.1, hit_snow_a: 1.45, hit_snow_b: 1.45, hit_snow_c: 1.45, hit_snow_d: 1.45, hit_snow_e: 1.43,
  hurl_a: 0.93, hurl_b: 0.92, hurl_c: 0.95, hurt_a: 1.22, hurt_b: 0.89, ice_break_a: 1.1, ice_break_c: 1.26, ice_break_d: 1.2, ice_grow_a: 0.87,
  ice_grow_b: 0.9, ice_grow_c: 0.91, jump_a: 0.79, jump_b: 0.76, land_a: 1.05, land_b: 1.06, memory: 0.79, metal_b: 1.23, metal_c: 1.05, metal_d: 1.12,
  music_boss: 0.72, music_title: 0.88, music_valley: 0.86, pack_a: 0.75, pack_b: 0.65, pack_c: 0.73, pack_d: 0.68, perfect: 0.81, point: 0.65, poof_a: 1.28,
  poof_b: 1.29, rewind: 0.63, roll_loop: 0.59, skate_loop: 0.5, skate_push_a: 0.92, skate_push_b: 0.92, skate_push_c: 0.9, skate_push_d: 0.93, skid_a: 0.95,
  skid_b: 0.94, slide_loop: 0.68, steam_a: 0.89, steam_b: 0.93, step_in_a: 1.16, step_in_b: 1.17, step_out_a: 0.83, step_out_b: 0.82, step_turf_a: 0.85, step_turf_b: 0.93, step_turf_c: 0.84, step_turf_d: 0.91, step_turf_e: 0.87, step_turf_f: 0.95, stomp_a: 1.07,
  stomp_b: 1.12, stone_a: 1.15, stone_b: 1.17, stone_d: 1.2, stone_e: 1.27, throw_b: 1.05, throw_d: 1.07, tile_a: 1.11, tile_b: 1.45, tile_c: 1.27,
  tile_d: 1.17, time_go: 0.68, time_stop: 0.81, trick1: 0.72, trick2: 0.73, trick3: 0.71, trick4: 0.71, twirl_a: 0.92, twirl_b: 0.94, ui_back: 1.24,
  ui_ok: 1.22, unlock: 0.79, victory: 0.65, well_loop: 0.44, wind1: 1.22, wind2: 1.18, wind3: 1.18, wind4: 1.2, wind5: 1.2, wind_loop: 0.64, wood_a: 1.3,
  wood_b: 1.32, wood_break_a: 1.22, wood_break_b: 0.8, wood_break_c: 1.05, wood_c: 1.22, wood_d: 1.29, wood_e: 1.29, wood_f: 1.14,
  // The Worldfold Snowball, balanced against each other by tools/audio/fold.py: played with v = 1.
  fold_away: 0.71, fold_blow: 1.22, fold_breath: 0.42, fold_crease: 0.62, fold_days: 0.85, fold_fall: 0.76, fold_flake: 0.14, fold_form: 1.06, fold_hiss: 0.36, fold_leave_a: 0.4, fold_leave_b: 0.33, fold_leave_c: 0.39, fold_leave_d: 0.34, fold_light: 0.55, fold_moments: 0.42, fold_note: 0.39, fold_open: 0.91, fold_rise: 0.89, fold_strike: 1.17,
};
