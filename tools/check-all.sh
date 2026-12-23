#!/bin/sh
# Runs the simulation scenes, four at a time, each in its own process, and prints the results.
O="$1"; shift; mkdir -p "$O"; rm -f "$O"/*.txt
for s in "$@"; do
  ( timeout 200 node tools/check-sim.mjs $(echo $s | tr + ' ') > "$O/$s.txt" 2>&1 ) &
  while [ "$(jobs -r | wc -l)" -ge 4 ]; do sleep 0.3; done
done
wait
for s in "$@"; do grep -v "^built" "$O/$s.txt" | cut -c1-260; done
