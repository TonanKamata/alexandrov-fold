# Common settings; source from the other scripts in this directory.
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
TP=$ROOT/third_party
PREFIX=$TP/wasm64
JOBS=${JOBS:-4}
export EM_CACHE=${EM_CACHE:-$TP/emcache}
# LP64 (long and pointers of 64 bits), as on the native platforms of the certifier.
# -fwasm-exceptions also selects the matching setjmp/longjmp.
ABI="-m64 -fwasm-exceptions -sSUPPORT_LONGJMP=wasm"
# Paths of this machine are not to be written into the libraries (file names in assertions).
MAP="-ffile-prefix-map=$TP/build/=third_party/build/"
unset CPPFLAGS LDFLAGS CFLAGS CXXFLAGS CPATH LIBRARY_PATH
