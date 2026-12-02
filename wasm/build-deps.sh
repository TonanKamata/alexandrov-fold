#!/bin/bash
# Build GMP, MPFR and FLINT as static wasm64 libraries in third_party/wasm64.
# Sources: third_party/src/*.tar.xz, checked against wasm/SHA256SUMS (see README).
# An interrupted run can simply be repeated: a source tree appears in third_party/build only
# unpacked and patched, and a library counts as built only after its installation.
set -euo pipefail
source "$(dirname "$0")/env.sh"
# The configure scripts and makefiles of the libraries split CFLAGS and the prefix into words, so
# a path with a space cannot reach them as one word (wasm/build.sh itself does not mind spaces).
case $TP in *[[:space:]]*)
  echo "$TP contains a space, which the configure scripts of GMP, MPFR and FLINT cannot take: build in a path without spaces" >&2
  exit 1;;
esac
(cd "$TP/src" && shasum -a 256 --strict -c "$ROOT/wasm/SHA256SUMS")
mkdir -p "$TP/build" "$PREFIX" "$EM_CACHE"

unpack() {                                         # unpack NAME
  local p=$1 tmp f
  grep -q "  $p\.tar\.xz\$" "$ROOT/wasm/SHA256SUMS" || { echo "$p.tar.xz is not in SHA256SUMS" >&2; exit 1; }
  if [ ! -d "$TP/build/$p" ]; then
    tmp=$(mktemp -d "$TP/build/$p.XXXXXX")
    tar xf "$TP/src/$p.tar.xz" -C "$tmp"
    for f in "$ROOT/wasm/$p"-*.patch; do
      [ ! -f "$f" ] || patch -d "$tmp/$p" -p1 < "$f"
    done
    mv "$tmp/$p" "$TP/build/$p"
    rmdir "$tmp"
  fi
  for f in "$ROOT/wasm/$p"-*.patch; do             # also in a tree that was there before
    if [ -f "$f" ] && ! patch -d "$TP/build/$p" -p1 -R -f -s --dry-run < "$f" > /dev/null; then
      echo "$TP/build/$p does not contain $f: move that directory away and run this again" >&2
      exit 1
    fi
  done
}
# built NAME: is the library installed, from this source and these patches?
stamp() { (cd "$ROOT/wasm"; grep "  $1\.tar\.xz\$" SHA256SUMS; cat "$1"-*.patch 2>/dev/null || true; echo "$ABI ${MAP#*=}" | sed "s|$TP/||g") | shasum -a 256; }
built() { [ -f "$PREFIX/lib/.$1.built" ] && [ "$(cat "$PREFIX/lib/.$1.built")" = "$(stamp "$1")" ]; }
installed() { stamp "$1" > "$PREFIX/lib/.$1.built"; }

for p in gmp-6.3.0 mpfr-4.2.2 flint-3.6.0; do unpack $p; done
HOST=wasm64-unknown-emscripten
BUILD=$("$TP/build/gmp-6.3.0/config.guess")
# (no && between the steps: set -e does not see a failure on its left side)
if ! built gmp-6.3.0; then
  cd "$TP/build/gmp-6.3.0"
  emconfigure ./configure CFLAGS="-O2 $ABI $MAP" CC_FOR_BUILD=cc --build="$BUILD" --host=$HOST \
    --disable-assembly --disable-shared --enable-static --prefix="$PREFIX"
  emmake make -j"$JOBS"
  emmake make install
  installed gmp-6.3.0
fi
if ! built mpfr-4.2.2; then
  cd "$TP/build/mpfr-4.2.2"
  emconfigure ./configure CFLAGS="-O2 $ABI $MAP" --build="$BUILD" --host=$HOST --with-gmp="$PREFIX" \
    --disable-thread-safe --disable-shared --enable-static --prefix="$PREFIX"
  emmake make -j"$JOBS"
  emmake make install
  installed mpfr-4.2.2
fi
if ! built flint-3.6.0; then
  cd "$TP/build/flint-3.6.0"
  # its configure links without CFLAGS, so the ABI is part of the compiler command
  emconfigure ./configure CC="emcc $ABI" CXX="em++ $ABI" CFLAGS="-O2 $MAP" --build="$BUILD" --host=$HOST --with-gmp="$PREFIX" \
    --with-mpfr="$PREFIX" --disable-assembly --disable-pthread --disable-thread-safe \
    --disable-shared --enable-static --prefix="$PREFIX"
  emmake make -j"$JOBS" LD="emcc -m64" library
  emmake make LD="emcc -m64" install
  installed flint-3.6.0
fi
