#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
export SDL_AUDIODRIVER=dummy ALSOFT_DRIVERS=null
bash pipeline/bootstrap.sh
run_blender() {
  blender -b --factory-startup -noaudio --python-exit-code 1 -P "pipeline/$1.py"
}
# Decode the checked-in chassis without rebuilding its meshes or textures.
export ACTIVE_MODULE=01_chassis_frame
node pipeline/audit.cjs
for map in albedo normal orm finish; do node pipeline/texture.cjs "$map"; done

export ACTIVE_MODULE=02_powertrain_tr400
run_blender build_02_powertrain_tr400
run_blender bake_02_powertrain_tr400
python3 pipeline/powertrain_maps.py
bash pipeline/encode.sh
run_blender compile_glb
run_blender studio
python3 pipeline/rig_animations.py
node pipeline/test_inspection.mjs
node pipeline/test_loaders.mjs
run_blender verify_subassembly
cp "pipeline/dist/$ACTIVE_MODULE/validation.json" "qa/${ACTIVE_MODULE}_validation.json"
echo "Review qa/${ACTIVE_MODULE}_contact_sheet.png at full size."
