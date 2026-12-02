# cpp/: the certifier

Exact computations on flat cone surfaces glued from polygons over a number field K, written
directly on FLINT, and the certifier `certify_surf`, which proves the convex polyhedron of
Alexandrov's theorem [Ale05] for a triangulated flat surface over **Q**(ζ_N), when it
succeeds. The certifier is not the algorithm, polynomial for fixed k, of the paper in preparation
mentioned in [Scope and complexity](../README.md#scope-and-complexity) (a result not established
here, on which nothing in this directory depends), and it has no running-time guarantee.

The browser application in the parent directory runs `certify_surf` as WebAssembly
(`../wasm/`). This directory also builds natively as a library, the command line tool and tests.

## What is here

- **Fields and signs** (`field.hpp`). `alex::Field` is K = **Q**[x]/(f) with a fixed complex
  embedding and the automorphism of K that is complex conjugation; `Field::cyclotomic(N)` gives
  **Q**(ζ_N). `alex::Elem` is an element of K with exact arithmetic. Signs (`sign`, `sign_re`,
  `sign_im`, `cmp`, `orient`) are decided by an exact zero test in K and then by ball
  arithmetic at increasing precision, which terminates on every nonzero element.
- **Surfaces** (`surface.hpp`). A triangulated flat cone surface whose triangles are drawn in
  their own charts with vertices in K; adjacent charts are related by z ↦ ωʳz + τ. Construction
  from a net checks every invariant exactly (lengths, orientation, closed sphere); edges are
  flipped exactly.
- **The certifier** (`bi.hpp`, `bi_hp.hpp`, `certify.hpp`, `recognize.hpp`, `flat.hpp`,
  `surf_io.hpp`, `tools/certify_surf.cpp`). For each input surface:
  1. the Bobenko–Izmestiev deformation [BI08] is solved numerically (in double precision, or with
     arb midpoints when the edge lengths are far apart or double precision stalls); this only
     produces a candidate;
  2. its flips are replayed exactly; if all faces of the candidate are triangles, an
     **interval proof** is tried: a Krawczyk test [Kra69] shows that a box contains exactly one
     solution of the edge-length equations, and every vertex is strictly on the same side of
     every triangle in the whole box, so the triangles are the faces of the convex hull, and by
     the uniqueness in Alexandrov's theorem this is the polyhedron;
  3. otherwise the number field of the coordinates is recognized (LLL [LLL82]) and the polyhedron is
     certified by **exact computation** in that field;
  4. if neither applies, the surface is tested for being **flat** (a doubly covered polygon),
     again exactly (cf. [O'R10]).

  Only the proofs of steps 2–4 are certificates; the numerical values are never used as one.
  They are computer proofs that rely on this code and on FLINT [FLINT, Joh17] (see
  [What is checked and shown](../README.md#what-is-checked-and-shown)).
  Each result is a JSON record: status, faces, the kind of proof (`interval` or `field`), the
  field degree and minimal polynomial for a proof in a number field, squared distances of all
  vertex pairs, and times. The data of an interval proof (the box) is not in the record; the
  WebAssembly entry `../wasm/certify_wasm.cpp` adds it for the page.

## Building and testing

Requirements: CMake ≥ 3.20, a C++17 compiler, FLINT ≥ 3.0 (tested with
3.6.0), GMP, MPFR, and Node.js ≥ 22 (CMake requires it: the two golden tests below run in Node.js).
From the parent directory:

```bash
cmake -S cpp -B build/cpp
```

```bash
cmake --build build/cpp -j 8
```

```bash
ctest --test-dir build/cpp --output-on-failure
```

All inputs of the tests are in `tests/` (no test framework is used). The build and all tests
pass on macOS (Apple clang, FLINT 3.6.0 from Homebrew) and, in continuous integration
(`../.github/workflows/ci.yml`), on Ubuntu 24.04 x86-64 (GCC, GMP and MPFR of the distribution,
FLINT 3.6.0 built from its release archive).

The longest tests are `golden_certificates` and `golden_interval` (each takes one to a few
minutes): they run `certify_surf` on the 148 stored surfaces in `tests/golden/surf/` (boxes,
roofed boxes, surfaces glued from π/k polygons, and nets of the 92 Johnson solids) and compare with
`tests/golden/certificates.jsonl`: status, face sizes, numbers of faces and edges, Euler
characteristic, field degree and minimal polynomial exactly, and the squared distances of all
vertex pairs to a relative error of 10⁻⁹. They then alter each stored item once and check that
the comparison notices it. Regenerate the stored certificates only when a change is intended:

```bash
node cpp/tests/golden/compare.mjs build/cpp/certify_surf --write
```

## The command line tool

```
certify_surf [--log OUT.jsonl] FILE.surf ...
```

Environment: `PROOF` = `auto` (default) / `field` / `interval`, `BUDGET` (seconds per input,
default 1800), `FLAT_FIRST`, `CERT_THREADS`, and `BI_JAC=fd` (central differences instead of
the analytic Jacobian in step 1, as a check; the numerical path and hence the time may change,
the certificates are checked in the same way).

## The `.surf` format

```
name <name>
N <N>                  the field is Q(zeta_N), zeta_N = exp(2 pi i / N)
nv <number of vertices>
nh <number of half-edges>
tail <nh integers>     the vertex at the tail of each half-edge
twin <nh integers>     the opposite half-edge
pos                    nh lines, each with phi(N) rationals: the coordinates of the tail of
                       half-edge h in the chart of its triangle (h / 3, counterclockwise), as
                       coefficients in the power basis of zeta_N
```

## References

- [Ale05] A. D. Alexandrov, *Convex Polyhedra*, Springer, 2005.
- [BI08] A. I. Bobenko and I. Izmestiev, Alexandrov's theorem, weighted Delaunay triangulations,
  and mixed volumes, *Ann. Inst. Fourier* 58(2) (2008) 447–505, doi:10.5802/aif.2358,
  arXiv:math/0609447.
- [Kra69] R. Krawczyk, Newton-Algorithmen zur Bestimmung von Nullstellen mit Fehlerschranken,
  *Computing* 4 (1969) 187–201.
- [LLL82] A. K. Lenstra, H. W. Lenstra and L. Lovász, Factoring polynomials with rational
  coefficients, *Math. Ann.* 261 (1982) 515–534.
- [O'R10] J. O'Rourke, On flat polyhedra deriving from Alexandrov's theorem, arXiv:1007.2016.
- [FLINT] The FLINT team, FLINT: Fast Library for Number Theory, https://flintlib.org/.
- [Joh17] F. Johansson, Arb: efficient arbitrary-precision midpoint-radius interval arithmetic,
  *IEEE Trans. Comput.* 66(8) (2017) 1281–1292.

## License

MIT License; see `../LICENSE` and, for FLINT, GMP and MPFR (GNU LGPL), `../THIRD-PARTY-NOTICES.md`.
