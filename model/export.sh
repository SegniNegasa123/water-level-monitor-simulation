#!/usr/bin/env bash
# Rebuild the browser model. Needs Python with bpy + Pillow (PY) and gltfpack.
set -euo pipefail
cd "$(dirname "$0")/.."
PY=${PY:-python3}
mkdir -p build web/model
$PY model/device.py glb build/device_raw.glb
npx gltfpack -i build/device_raw.glb -o web/model/device.glb -cc -kn -km -vp 16
if [ "${1:-}" = "light" ]; then
  for j in board:{0..4} bench:{0..4}; do $PY model/device.py bake "$j"; done
  $PY model/device.py bake pack
fi
