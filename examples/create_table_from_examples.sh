#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPUT_PATH="${ROOT_DIR}/table_output.json"

napkinview tablegen \
  --input-glob "${ROOT_DIR}/data/demo_experiment.*" \
  --query $'rows=__file_name__\nvalues=config/learning_rate\nagg=avg\n' \
  --output-format both \
  --output "${OUTPUT_PATH}"

echo "Wrote: ${OUTPUT_PATH}"
