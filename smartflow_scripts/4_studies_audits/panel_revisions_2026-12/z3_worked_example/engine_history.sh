#!/usr/bin/env bash
# Z3: run the manuscript's worked-example set-up on the engine as committed on 16 Oct, 17 Nov and now, and the per-lane
# queue diagnostic on 17 Nov and now. Read-only for git: `git show <commit>:<path>` only writes into the work folder
# given as $1 (default: a fresh temp folder), never into the repo.
#
#   bash smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example/engine_history.sh [workDir]
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../../../.." && pwd)"
HERE="$REPO/smartflow_scripts/4_studies_audits/panel_revisions_2026-12/z3_worked_example"
WORK="${1:-$(mktemp -d)}"
SB=Front-End-Dashboard/app/dashboard/scenario-sandbox

materialise() { # tag simulationCommit facilitiesCommit
  mkdir -p "$WORK/$1"
  git -C "$REPO" show "$2:$SB/simulation.ts" > "$WORK/$1/simulation.ts"
  git -C "$REPO" show "$3:$SB/facilities.ts" > "$WORK/$1/facilities.ts"
}
# simulation.ts commits: 5e13ce7 (16 Oct, the last before the 22 Oct 2026 run), 98aee48 (17 Nov), 13c45b6 (26 Nov = HEAD).
# facilities.ts: 8ca8692 (21 Oct) was current on 22 Oct and until 13c45b6.
materialise e1_oct16 5e13ce7 8ca8692
materialise e3_nov17 98aee48 8ca8692

cd "$REPO/Back-End"
TSX=./node_modules/.bin/tsx
for e in e1_oct16 e3_nov17; do
  "$TSX" "$HERE/engine_history.ts" "$WORK/$e" "$e" "$HERE/repro_engine_$e.csv"
done
"$TSX" "$HERE/engine_history.ts" "$REPO/$SB" current "$HERE/repro_engine_current.csv"
"$TSX" "$HERE/diag_two_lane_queue.ts" "$WORK/e3_nov17" e3_nov17 > "$HERE/diag_two_lane_queue_e3_nov17.csv"
"$TSX" "$HERE/diag_two_lane_queue.ts" "$REPO/$SB" current > "$HERE/diag_two_lane_queue_current.csv"
echo "engines materialised in $WORK"
