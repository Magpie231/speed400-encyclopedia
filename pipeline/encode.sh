#!/usr/bin/env bash
set -eu
export PATH="$PATH:$PWD/pipeline/dist"
out=public/assets/textures/01_chassis_frame
mkdir -p "$out" public/assets/models
for name in finish albedo orm normal; do
  options=(-uastc -uastc_level 2 -linear -mip_linear)
  if [[ $name == albedo ]]; then options=(-q 230 -comp_level 2); fi
  basisu -ktx2 -mipmap -mip_clamp "${options[@]}" -file "pipeline/dist/$name.png" -output_file "$out/$name.ktx2"
  node pipeline/texture.cjs "$name"
done
