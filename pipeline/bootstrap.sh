#!/usr/bin/env bash
# Fetch the browser validator and the Basis transcoder. No bundled third-party source.
set -eu
cd "$(dirname "$0")"
mkdir -p dist
get() {
  if ! echo "$3  dist/$2" | sha256sum --check --status 2>/dev/null; then
    curl -fsSL "https://raw.githubusercontent.com/$1" -o "dist/$2"
  fi
  echo "$3  dist/$2" | sha256sum --check
}
basis=BinomialLLC/basis_universal/c9891ef68870d5e9e46b4ba73a9d7be960e2a019/webgl/encoder/build
get "$basis/basis_encoder.js" basis_encoder.cjs 9244d4b6b277ab4f2b4a411e6b19e9e6fdf15a1df0b0da171c4b4b542019d888
get "$basis/basis_encoder.wasm" basis_encoder.wasm 360b23bb28f9fe08e7078dfaaed7a3eaef3966e659942bab7137d99fa5291cc5
get KhronosGroup/glTF-Validator/gh-pages/scripts/validator.dart.js validator.dart.js ce5fcdef80bbb03d32eb31cb0340f89ded4fc22d12fcc8e0799e4d7c77a72f20
