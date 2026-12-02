# Third-party notices

The source code in this repository is under the MIT License (see `LICENSE`).
This file lists the software and data from others that the programs use or contain.

## Libraries used by the certifier

The certifier (`cpp/`) links against the following libraries. The native build (CMake) uses
the copies installed on the machine. The WebAssembly build (`wasm/build-deps.sh`,
`wasm/build.sh`) compiles them from the official release archives and links them
**statically** into `dist/certify.wasm`, which in turn is embedded in the single-file page
`dist/alexandrov-fold.html`.

| Library | Version | License | Official source |
| --- | --- | --- | --- |
| GNU MP (GMP) | 6.3.0 | GNU LGPL v3 or later, or GNU GPL v2 or later (used here under the LGPL v3) | https://gmplib.org/ |
| GNU MPFR | 4.2.2 | GNU LGPL v3 or later | https://www.mpfr.org/ |
| FLINT | 3.6.0 | GNU LGPL v3 or later | https://flintlib.org/ |

Copyright notices of the libraries (from the release archives above):

- GMP: Copyright 1991, 1993-1997, 1999-2016, 2020, 2021 Free Software Foundation, Inc.
- MPFR: Copyright 1999-2025 Free Software Foundation, Inc. Contributed by the Pascaline and
  Caramba projects, INRIA.
- FLINT: the archive has no single copyright line. Each source file carries the copyright
  notice of its authors, and the authors are listed in the file `AUTHORS` of the archive.

The SHA-256 checksums of the archives used are in `wasm/SHA256SUMS`. The texts of the
licenses are in `licenses/LGPL-3.0.txt` and `licenses/GPL-3.0.txt` (the LGPL v3 is a set of
additional permissions on top of the GPL v3).

**Modification.** FLINT is built with `wasm/flint-3.6.0-set-shallow.patch` (modified by Tonan
Kamata on 2026-11-25 for alexandrov-fold; the header of the patch says the same). WebAssembly traps
when a function is called through a pointer of a different type; the patch adds wrappers that
discard the return values of three functions called as functions without a result. It does not
change any computation. GMP and MPFR are used unmodified.

**Corresponding source and relinking (LGPL v3, section 4).** Anyone who receives
`dist/certify.wasm`, `dist/certify.cjs` or `dist/alexandrov-fold.html` can obtain the complete
corresponding source from the release of this repository with the same version number. The
source tree at the tag of the release holds the certifier and the application (all under the MIT
License), the build scripts in `wasm/`, the patch above, and the checksums of the unmodified
library archives; the archives themselves are not in the tree. They are attached to the
release, and are also available from the official sites listed above. A release that includes
the built page or the WebAssembly files attaches the three library archives (`gmp-6.3.0.tar.xz`, `mpfr-4.2.2.tar.xz`, `flint-3.6.0.tar.xz`) and the patch, so that
the corresponding source stays available from the same place as the binaries;
`node tools/release-assets.mjs` collects these files, after checking them against
`wasm/SHA256SUMS`, together with the built page, the WebAssembly files, `LICENSE`, this file
and the license texts of `licenses/` (in a subdirectory `licenses/`), so that the WebAssembly
files, which do not carry the texts themselves, are always accompanied by them. To use a modified
version of GMP, MPFR or FLINT, put its archive in `third_party/src/`, update `wasm/SHA256SUMS`
(and the version names in the scripts, if they change), and run `wasm/build-deps.sh`,
`wasm/build.sh` and `npm run build`. When you redistribute the built page or the WebAssembly
files, include this file, `LICENSE` and the `licenses/` directory with them.

## Emscripten runtime

The WebAssembly build is made with Emscripten. The generated JavaScript (`dist/certify.cjs`) and
the module contain parts of the Emscripten runtime and of its system libraries:

| Component | License |
| --- | --- |
| Emscripten runtime and JavaScript support code | MIT License or University of Illinois/NCSA Open Source License |
| musl libc | MIT License |
| LLVM libc++, libc++abi, libunwind, compiler-rt | Apache License 2.0 with LLVM Exceptions |
| dlmalloc (the memory allocator) | Public domain (CC0), by Doug Lea |

The full texts are in `licenses/Emscripten-LICENSE.txt` (Emscripten, version 6.0.8, the Homebrew build that reports itself as 6.0.8-git),
`licenses/musl-COPYRIGHT.txt` (musl) and `licenses/LLVM-LICENSE.txt` (libc++; libc++abi,
libunwind and compiler-rt carry the same Apache License 2.0 with LLVM Exceptions, and differ only in the name
of the library and the years in the legacy University of Illinois/NCSA notice at the end).

## Data

The test data of the Johnson solids (the 92 files in `cpp/tests/golden/surf/` named after
Johnson solids) are nets of unit-edge Johnson solids. Their
combinatorial types (the lists of faces) were read from the polyhedron files of David I.
McCooey's *Visual Polyhedra* (http://dmccooey.com/polyhedra/); the vertex coordinates of those
files were used only to cross-check our results. The nets, edge lengths and angles
were computed here, exactly or by our own numerical computation.
The files in this repository contain no coordinates copied from that site.

The JavaScript application has no third-party runtime dependencies.
