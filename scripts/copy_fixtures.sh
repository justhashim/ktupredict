#!/usr/bin/env bash
# Copy the data files of five real predictor folders into tests/fixtures/.
# Usage: scripts/copy_fixtures.sh [STUDY_DIR]   (read-only on STUDY_DIR)
set -euo pipefail
STUDY="${1:-$HOME/Documents/Study Materials}"
DEST="$(cd "$(dirname "$0")/.." && pwd)/tests/fixtures"
for rel in S5/CNW/predictor S5/DAA/predictor S5/AI/predictor S5/PCEOT501/predictor S3/GAMAT301/predictor; do
  src="$STUDY/$rel"
  out="$DEST/$rel"
  mkdir -p "$out"
  for f in results.json topics.json subject.json papers.json materials.json FORECAST.md; do
    [ -f "$src/$f" ] && cp "$src/$f" "$out/$f"
  done
  if compgen -G "$src/notes/*.txt" >/dev/null; then
    mkdir -p "$out/notes"
    cp "$src"/notes/*.txt "$out/notes/"
  fi
done
