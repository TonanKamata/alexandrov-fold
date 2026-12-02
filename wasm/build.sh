#!/bin/bash
# Build the certifier (the C++ sources in cpp/) for WebAssembly (after build-deps.sh):
#   dist/certify.wasm, dist/certify.cjs   for the page (input and output through memory)
#   dist/certify.sources   the compiler (a comment line: the first line of emcc --version), and the
#                          SHA-256 of the sources and of these two files; tools/build.mjs compares
#                          the checksums and skips the comment
#   third_party/wasm64/bin/certify_surf.cjs   the original command line tool, for node
# OUT=DIR: write everything below DIR instead (to compare a fresh build with the present one).
set -euo pipefail
source "$(dirname "$0")/env.sh"
# the C++ sources: ALEX, else cpp/ of this tree
ALEX=${ALEX:-$ROOT/cpp}
ALEX=$(cd "$ALEX" && pwd)
if [ -n "${OUT:-}" ]; then OBJ=$OUT/obj; BIN=$OUT/bin; DIST=$OUT/dist; else OBJ=$TP/obj; BIN=$PREFIX/bin; DIST=$ROOT/dist; fi
mkdir -p "$OBJ" "$BIN" "$DIST" "$EM_CACHE"
# arrays, so that paths with spaces stay one word ($ABI and $LINK hold flags only)
CXXFLAGS=(-O2 -std=c++17 -ffp-contract=off $ABI "-ffile-prefix-map=$ALEX/=cpp/" "-ffile-prefix-map=$ROOT/=" "-I$ALEX/include" "-I$ALEX/src" "-I$PREFIX/include")
UNITS="field surface surf_io bi bi_hp recognize certify flat"

# taken before the compilation: a source that changes meanwhile is noticed later
SUMS=$OBJ/certify.sources
(
  echo "# toolchain: $(emcc --version | head -n 1)"
  cd "$ROOT"
  shasum -a 256 wasm/certify_wasm.cpp wasm/build.sh wasm/env.sh wasm/*.patch wasm/SHA256SUMS
  (cd "$TP" && shasum -a 256 wasm64/lib/*.a | sed 's|  |  third_party/|')
  cd "$ALEX"
  shasum -a 256 $(printf 'src/%s.cpp include/alex/%s.hpp ' $(for u in $UNITS; do echo "$u $u"; done)) tools/certify_surf.cpp | sed 's|  |  cpp/|'
) > "$SUMS"

objs=(); pids=()
for s in $UNITS; do
  rm -f "$OBJ/$s.o"
  em++ "${CXXFLAGS[@]}" -c "$ALEX/src/$s.cpp" -o "$OBJ/$s.o" &
  pids+=($!)
  objs+=("$OBJ/$s.o")
  while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do sleep 0.2; done
done
for p in "${pids[@]}"; do wait "$p"; done          # a plain wait would hide a failed compilation

LIBS=("$PREFIX/lib/libflint.a" "$PREFIX/lib/libmpfr.a" "$PREFIX/lib/libgmp.a")
# MEMORY64=2: pointers are lowered to 32 bits at the memory instructions, so that the module
# also runs in engines without the memory64 extension.
LINK="-O2 $ABI -sMEMORY64=${MEMORY64:-2} -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=16MB"
LINK="$LINK -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=2GB"
em++ "${CXXFLAGS[@]}" "$ALEX/tools/certify_surf.cpp" "${objs[@]}" "${LIBS[@]}" $LINK \
  -sENVIRONMENT=node -sNODERAWFS -sEXIT_RUNTIME --pre-js "$ROOT/wasm/node-pre.js" -o "$BIN/certify_surf.cjs"
em++ "${CXXFLAGS[@]}" "-DALEX_CERTIFY_SURF=\"$ALEX/tools/certify_surf.cpp\"" "$ROOT/wasm/certify_wasm.cpp" "${objs[@]}" "${LIBS[@]}" $LINK \
  --no-entry -sENVIRONMENT=worker,node -sMODULARIZE -sEXPORT_NAME=createCertifier -sINCOMING_MODULE_JS_API=wasmBinary \
  -sEXPORTED_FUNCTIONS=_alex_certify,_malloc,_free -sEXPORTED_RUNTIME_METHODS=ccall -o "$DIST/certify.cjs"
(cd "$DIST" && shasum -a 256 certify.cjs certify.wasm | sed 's|  |  dist/|') >> "$SUMS"
cp "$SUMS" "$DIST/certify.sources"
ls -l "$DIST"/certify.*
