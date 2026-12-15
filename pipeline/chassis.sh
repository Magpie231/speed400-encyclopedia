#!/usr/bin/env bash
set -eu
export ACTIVE_MODULE=01_chassis_frame
export SDL_AUDIODRIVER=dummy ALSOFT_DRIVERS=null
cd "$(dirname "$0")/.."
bash pipeline/bootstrap.sh
run_blender() {
  blender -b --factory-startup -noaudio --python-exit-code 1 -P "pipeline/$1.py"
}
run_blender build_01_chassis_frame
run_blender bake_01_chassis_frame
bash pipeline/encode.sh
run_blender compile_glb
run_blender studio
python3 pipeline/rig_animations.py
node pipeline/test_inspection.mjs
node pipeline/test_loaders.mjs
run_blender verify_subassembly
cp pipeline/dist/validation.json qa/01_chassis_frame_validation.json
echo "Review qa/01_chassis_frame_contact_sheet.png at full size."
