# alexandrov-fold

Draw polygons, glue their edges, and see the convex polyhedron that Alexandrov's theorem
promises. The application checks Alexandrov's conditions exactly; when they hold, it computes the
edges of the polyhedron numerically, tries to prove them with a rigorous certifier (by interval
arithmetic or by exact computation in a number field), and animates the folding. Everything runs
in the browser, without any network access.

**[Open the application](https://tonankamata.github.io/alexandrov-fold/)** — nothing to install.

This repository contains

- the browser application (`index.html`, `src/`),
- the certifier (`cpp/`): a C++ implementation, built on FLINT, that turns a numerical candidate
  into a proof that the edges are those of the Alexandrov polyhedron. The application runs it as
  WebAssembly (`wasm/`); it also builds natively as a command line tool with its tests, and
- a Lean formalization (`formal/`) of the counting bound on which the complexity claim below
  rests.

Japanese: [README.ja.md](README.ja.md).

Author: Tonan Kamata. To cite this software, use the metadata in [CITATION.cff](CITATION.cff)
(GitHub shows it as "Cite this repository"): alexandrov-fold, version 1.3.0,
https://github.com/TonanKamata/alexandrov-fold, https://doi.org/10.5281/zenodo.24748153 (the DOI
of all versions; each version also has its own DOI on Zenodo).

## Input

- A worksheet has one integer k (2 ≤ k ≤ 60). All angles are integer multiples of π/k, and all
  lengths are real elements of the cyclotomic field **Q**(ζ₂ₖ); both are kept exactly.
- Polygons are entered by drawing an outline in one stroke on empty space, by clicking points in
  order, or by choosing a shape or one of 20 examples from "+" (the same cross folded into a
  cube, an octahedron and a pentahedron; nets of Platonic and Archimedean solids; one polygon
  folded into two different boxes, 1×1×5 and 1×2×3; and more). Drawn outlines are snapped to the
  grid of angles and lengths, whose fineness follows the zoom. Polygons are simple (no holes);
  any number of them is allowed.
- Lengths can be typed as sums, differences, products and quotients of numbers, square roots
  and cⱼ = 2cos(jπ/k) (written `c1` etc.), for example `3/2`, `1.5`, `√2`, `(1+√5)/2`. Square
  roots outside **Q**(ζ₂ₖ) (such as √2 for k = 2) are refused.
- There are two input modes, switched with the button at the bottom left; the choice is kept
  for the next visit.
- In the first mode, what you grab decides what happens.

  | Grab | Action |
  | --- | --- |
  | inside a polygon | move it; a click selects it and shows handles to rotate, move an edge, duplicate, flip, cut and delete, and the edge lengths (click to edit) |
  | drag from an edge to another edge | glue them (partially if the lengths differ) |
  | click inside a free edge | fold it onto itself at that point |
  | the round mark at a corner | glue the two edges at the corner (a double click goes on closing) |
  | a glued edge | shows its partner with an arc; a click shows marks to unglue and to merge the two polygons into one (below); a double click unglues |
  | two fingers, the wheel, or a drag with Space held | pan and zoom |

- In the other mode, five tools appear above the button at the bottom left. Only the chosen
  tool acts, so shapes can be edited without changing the gluing. With Select/move and Glue, a
  drag on empty space pans. Adding a shape from "+" switches to Select/move.

  | Tool | Key | Action |
  | --- | --- | --- |
  | Select/move | V | move and select polygons; on the selected polygon, drag an edge to move it parallel, click it to edit its length |
  | Points | D | join the clicked points in order; click the first point or press Enter to close; clicking a polygon edits it (below) |
  | Freehand | F | draw an outline in one stroke from empty space; clicking a polygon edits it (below) |
  | Glue | G | drag from edge to edge, click inside an edge or a corner mark, click a glued pair to unglue it or merge the two polygons |
  | Cut | C | drag from the boundary to the boundary of a polygon to cut it (below) |

- When a polygon is edited, marks appear at its vertices and at the midpoints of its edges.
  Clicking empty space or Esc ends the editing (with Points, a click on empty space starts a new
  polygon).

  | Grab | Action |
  | --- | --- |
  | a vertex (Points) | move it. For k ≥ 4 it goes to the nearest position (shown as dots) that keeps both neighbouring vertices fixed; for k ≤ 3, and when there is no such position, the two neighbouring edges move parallel, and at a straight vertex a new edge appears between them. Dropped onto a neighbour, it disappears |
  | a vertex (Freehand) | move it anywhere. The polygon closest to the dragged shape (dashed) with angles in multiples of π/k and lengths on the grid is chosen; the two neighbouring edges change direction and length, and other vertices move if needed to close the polygon. For small k there are few directions, so the result may lie away from the pointer. Dropped onto a neighbour, it disappears |
  | the mark at the midpoint of an edge | a click splits the edge with a new vertex; a drag moves the new vertex at once |

  Edges are moved parallel and their lengths edited with Select/move; the same polygon stays
  selected when the tool changes. Gluings that no longer fit a moved edge are removed.

- When exactly one way of gluing the remaining edges satisfies Alexandrov's conditions (all
  remaining edges glued, the angle sum around every point at most 2π, the whole a sphere), a
  coloured button (»|) appears to the right of the folding band. It glues all remaining edges,
  and one undo goes back; hovering over it shows the partners in colour. Uniqueness is decided by
  an exact search over all gluings. When about 3 seconds of computation do not decide it (for
  example with many mutually congruent separate polygons), the button does not appear even if the
  gluing is unique. In the other mode it appears with Glue.
- When edges of two different polygons are glued, clicking the gluing shows, next to the mark to
  unglue, a mark to merge the two polygons. It moves the polygon of smaller area by a rotation and
  a translation so that the glued edges coincide, giving one polygon (with equal areas, the side
  where the gluing starts stays). Further glued edges that then coincide in the plane are merged
  as well. The mark appears only when the result is a simple polygon (not when the two overlap,
  touch along unglued edges or at vertices, or enclose a hole); hovering over it shows where the
  polygon goes. The glued surface does not change.
- To cut a polygon, in the first mode click the scissors among the handles of a selected polygon
  (one cut, Esc, or a click on empty space ends cutting); in the other mode use Cut. A drag from a
  point of the boundary to another cuts straight; releasing inside the polygon makes a bend there,
  and further points can be clicked; clicking boundary points in order does the same. The
  directions of the cut are multiples of π/k, and the angles and lengths after the cut are exact.
  Backspace or undo goes back one point, Esc cancels.
- Right after a cut, the two sides of the cut stay glued, so the folded surface and the other
  gluings do not change. The cut is selected: × separates it completely, and the merge mark
  restores the polygon. A bent cut separates at once with ×.
- k is changed with "π/k" at the bottom. It can be changed to a multiple at any time; a change to
  a divisor is refused, with all angles and lengths outside the smaller field marked in red,
  unless only ratios of lengths lie outside, in which case the unit of length is rescaled.
- Save, open, undo/redo, language (English/Japanese) and theme are in the "…" menu. Shortcuts:
  undo ⌘Z / Ctrl+Z, redo ⇧⌘Z / Ctrl+Y, fit 0, zoom + and −, rotate the selected polygon [ and ],
  delete Delete.
- The document is kept in the browser and restored on the next visit. With two tabs open, the
  later change wins.

## Saving

"Save" in the "…" menu (or ⌘S / Ctrl+S) asks what to save and in which format. The gluing
diagram and the document can be saved once there is a polygon; the others when edges have
been found.

| What | Formats | Contents |
| --- | --- | --- |
| net with creases | PDF, SVG, FOLD | cuts as solid lines, folds (all mountain folds seen from outside) as dash-dotted lines; gluings that lie flat in the plane become folds instead of cuts; FOLD also holds the folded coordinates |
| gluing diagram | PDF, SVG | the pairs of glued edges, marked by the same letter and arrows of the same direction |
| folded solid | PDF, SVG, PNG, STL, OBJ | the solid seen from the present direction, and its shape; a flat doubly covered polygon has no STL or OBJ |
| data | JSON, certificate | the document, which "Open" reads back (a file with more than 10000 polygon edges or more than 10000 gluings is refused), and the certificate when the edges are certified |

Provisional edges are amber in PDF and SVG.

### Passing a document in the address

If the address of the page ends with `#doc=` and a document (JSON), the page reads that document when it opens. The string is the JSON compressed with deflate-raw and written in base64url; `linkOf` in `src/link.js` makes it. The part after `#` is not sent to any server, so a page opened as a file can receive it too. The document is removed from the address after it is read, so a reload keeps the edits. What was on the board before is set aside: the "…" menu swaps the two, also after the page is reloaded. Another page, such as an atlas of nets, can use this to open a gluing.

## What is checked and shown

1. **Conditions.** All edges glued, the angle sum around every point at most 2π, the surface a
   sphere, everything connected. Decided exactly; violations are marked in red on the drawing
   (points whose angle sum exceeds 2π, with the value; gluings that create genus; the parts
   that are not connected, in different colours). A click on a mark shows the reason in one line.
2. **Edges.** When the conditions hold, the Bobenko–Izmestiev deformation is solved numerically
   and its intermediate edge sets are drawn on the net and on the solid. These edges are
   **provisional** (amber): floating-point results, not a proof.
3. **Proof.** In parallel, the certifier (WebAssembly) proves the edges. It first tries a proof
   by interval arithmetic of the existence of a solution of the edge-length equations and of the
   convexity, which can succeed only when all faces of the polyhedron are triangles; when this
   gives no proof, the number field of the coordinates is found and the proof is an exact
   computation. A proved result becomes **certified** (green),
   and its certificate (JSON) can be saved. After certification, the edges shown are the proved
   ones. Without a proof within 10 minutes, or when no proof is obtained, the result stays
   provisional and the reason is shown. A surface that folds flat (a doubly covered polygon) is
   recognized exactly by the application itself, which then shows it as certified; this case
   rests on that test alone, and no certificate is checked for it.

   The proof is a computer proof. It relies on the correctness of the certifier and of the
   libraries it is built on (FLINT, GMP, MPFR, and the C and C++ libraries of Emscripten);
   of the conversion from the gluing to the triangulated surface; of the check in the page
   (`confirmed` in `src/certify.js`) that matches a certificate with the triangulation, by
   comparing the triangles named in the certificate with its own exactly and the edge lengths
   in floating point to a relative error of 10⁻⁹, and finds the edges from bounds on Gram
   determinants; and, for flat surfaces, of the exact test `flatRim` in
   `src/surface.js`. Interval certificates can be re-checked independently
   (`tools/check-certificate.mjs`, below); certificates by exact computation in a number field,
   the conversion from the gluing and the flat test cannot.
4. **Folding.** When edges are found, a knob appears on the band at the bottom. A click folds
   the net automatically and another click unfolds it; dragging the knob stops at an
   intermediate shape. The band is red for violations, striped while computing, amber when
   provisional and green when certified. Faces may intersect in intermediate positions.

## Scope and complexity

- **Scope.** For a sphere glued as described in Input, the application computes the convex
  polyhedron of Alexandrov's theorem (its combinatorial type and squared edge lengths)
  numerically and, when the certifier succeeds, with a computer proof.
- **Complexity.** The author has a proof of the following, to be published in a paper that has
  not yet been refereed. For polygons whose angles are multiples of π/k and whose edge lengths
  are rational, a combinatorial type of the polyhedron (its edges as arcs on the glued surface,
  with diagonals that triangulate the faces) and the squared lengths of these arcs can be
  computed exactly in 2^O(k)·poly(n, b) bit operations; a flat polyhedron is reported as such.
  Here n is the number of polygon vertices, including the points that divide an edge where a
  gluing ends, and b is the bit length of the rational numbers of the input, the lengths between
  consecutive vertices. The coordinates of the vertices of the polyhedron are not part of this
  output. The bound is polynomial for fixed k.
- **Formalized part of the complexity claim.** The algorithm searches over the crossing-free
  subsets of a set of shortest arcs between the cone points, and its running time is
  2^O(k)·poly(n, b) because there are at most 2^O(k) of them. This bound on the number of
  crossing-free subsets (not the running time) is proved in Lean 4 with Mathlib, in
  [formal/](formal/README.md), under the following conditions on the arcs and the cone points:
  each arc joins two distinct cone points; crossing is a symmetric relation; crossing arcs have
  no end point in common; a set of arcs no two of which cross has at most three times as many
  arcs as end points; and the curvatures at the cone points are positive integer multiples of
  π/k, at most 2π, summing to 4π.
  Under these conditions there are at most 2^(64m) crossing-free subsets, where m is the number
  of cone points, and at most 4k cone points, hence at most 2^(256k) subsets. That the shortest
  arcs of the glued surface satisfy these conditions, that the search visits at most as many
  candidates as there are crossing-free subsets, the exact test of each candidate and the bit
  complexity are proved in the paper and are not formalized; so the complexity claim itself is
  not formalized. The reference will be added
  when the paper is available. The application does not depend on this claim.
- **Relation to the implementation.** The certifier does not implement that algorithm: it proves
  the numerical candidate as in step 3 above. It has no running-time guarantee; when it runs out
  of time it reports the case as undecided, and it does not report as certified a result it has
  not proved.

## Running

The development server, the build and the tests need Node.js ≥ 22; there are no packages to
install.

```bash
node tools/serve.mjs
```

and open http://127.0.0.1:8791/ (the server listens only on this address, answers only
requests addressed to `localhost`, `127.0.0.1` or `[::1]` with its port, and serves only files
inside this directory). Proofs need
`dist/certify.cjs` and `dist/certify.wasm` (below); without them the application stops at the
provisional edges. The single-file version, which opens from the file system (by a double
click), is built into `dist/alexandrov-fold.html` by

```bash
npm run build
```

`wasm/build.sh` records the SHA-256 of every file the certifier is built from in
`dist/certify.sources`, and `npm run build` stops if one of them has changed or is missing, or if
the certifier is not built: `dist/` is not in the repository, so after cloning, build the
certifier first (below). For development, `npm run build -- --stale` builds the page from a
certifier that no longer matches the sources; do not distribute such a page, since it does not
correspond to the source code it names. `dist/certify.sources` also records the Emscripten version
(a comment line, not compared). The page carries the license texts; they are shown by "Licenses"
in the "…" menu. The version number shown comes from `package.json`.

The application is tested in Chromium and WebKit. The solid view needs WebGL and the proofs need
WebAssembly; without them, the rest still works.

## Building the certifier for WebAssembly

Requirements: Emscripten (tested with 6.0.8, the Homebrew build, whose `emcc --version` reports
6.0.8-git); on the host, bash, a C compiler `cc` (GMP builds helper programs with it), `make`,
`patch`, `tar` with xz support, `shasum` and `curl`. m4 is not needed: GMP's configure asks for it
only for the assembly code, which the build disables. The official release archives of GMP, MPFR
and FLINT go in `third_party/src/` and are checked against `wasm/SHA256SUMS`:

```bash
mkdir -p third_party/src
cd third_party/src
curl -fLO https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz
curl -fLO https://www.mpfr.org/mpfr-4.2.2/mpfr-4.2.2.tar.xz
curl -fLO https://github.com/flintlib/flint/releases/download/v3.6.0/flint-3.6.0.tar.xz
shasum -a 256 -c ../../wasm/SHA256SUMS
cd ../..
```

Then

```bash
bash wasm/build-deps.sh
```

```bash
bash wasm/build.sh
```

The first builds the three libraries for wasm64 (about ten minutes; the path of this directory
must not contain a space); the second builds the
certifier from `cpp/` and wraps its input and output in `wasm/certify_wasm.cpp`. FLINT is
patched for WebAssembly without changing any computation; see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Both `wasm/build.sh` and `npm run build` take
the C++ sources from `cpp/`; the environment variable `ALEX` names another directory to take
them from.

A release that includes the built page or the WebAssembly files attaches the source of the
libraries and the license texts as well (LGPL v3). After `npm run build`,

```bash
node tools/release-assets.mjs
```

stops unless the working copy is clean, the current commit has the tag `v<version>`,
`CITATION.cff` and this README name that version, and the page and the WebAssembly files were
built from the sources of this tree, without `--stale`. It then
checks the three archives against `wasm/SHA256SUMS` and collects them, the FLINT patch, the page,
the WebAssembly files, `LICENSE`, `THIRD-PARTY-NOTICES.md` and the texts of `licenses/` (in a
subdirectory `licenses/`) in `release/v<version>/`, the files to attach to the release.

## Building the certifier natively

See [cpp/README.md](cpp/README.md) (CMake, a C++17 compiler, FLINT 3, GMP, MPFR and Node.js).
The commands below assume the build directory `build/cpp`.

## Tests

```bash
npm test
```

The continuous integration runs `npm test` and the native tests of `cpp/` (`ctest`). It does not
build the page, since Emscripten and the built certifier `dist/certify.*` are not in the
repository.

The answers of the certifier that `npm test` compares with, `tests/data/answers.json`, map a name
to `{surf, answer}`: the surface in the `.surf` format and the output of `alex_certify` in
`wasm/certify_wasm.cpp` for it (budget 300 s). A native build of the same file prints that output
for each `.surf` file given (the times in the output vary from run to run):

```bash
c++ -O2 -std=c++17 -ffp-contract=off -DALEX_NATIVE_TEST \
  '-DALEX_CERTIFY_SURF="cpp/tools/certify_surf.cpp"' -I. -Icpp/include -Icpp/src \
  wasm/certify_wasm.cpp build/cpp/libalex.a -lflint -lmpfr -lgmp -o build/certify_native
ALEX_TMP=/tmp/af-input.surf build/certify_native a.surf b.surf
```

(add `-I` and `-L` for the directories of FLINT, MPFR and GMP if the compiler does not find them;
with Homebrew on macOS, `-I$(brew --prefix)/include -L$(brew --prefix)/lib`).
The answers for `square 0 1/3`, `tri 0 1/3` and `L 2 1/2` were made with `PROOF=field` in the
environment, which asks for the proof in a number field where the page would use the interval
proof, so that the tests cover both kinds of proof.

The interface checks (51 items: drawing, moving, gluing, violations, changing k, folding,
saving, response on a polygon of 118 edges, …) run in the browser. They overwrite the document
stored by the page, which belongs to the address it was opened from, so start a second server on
another port, `node tools/serve.mjs 8792`, open http://127.0.0.1:8792/#test and run in the
developer console

```js
(await import('/tools/check-ui.js')).run()
```

Further checks (long):

```bash
node tools/compare-cpp.mjs build/cpp/certify_surf cpp/tests/golden/surf /tmp/af-compare
```

compares the face structure that the application finds numerically with the proved results of
the native `certify_surf` (optional further arguments, as for `check-prover.mjs`: the seconds per
surface and a regular expression that selects surfaces by name);

```bash
printf '#!/bin/sh\nexec node third_party/wasm64/bin/certify_surf.cjs "$@"\n' > build/wrapper
chmod +x build/wrapper
node cpp/tests/golden/compare.mjs build/wrapper
```

compares the WebAssembly certifier with the stored certificates in `cpp/tests/golden`
(`wasm/build.sh` makes `third_party/wasm64/bin/certify_surf.cjs`);

```bash
node tools/check-prover.mjs dist/certify.cjs cpp/tests/golden/surf /tmp/af-prover 20
```

proves the stored surfaces through the same entry as the page (20 s per surface), compares
the polyhedra with numerical ones, and writes the certificates to `/tmp/af-prover/certificates`;
and

```bash
node tools/check-certificate.mjs --controls /tmp/af-prover/certificates/*.json
```

re-checks the interval certificates (those with `interval_proof`) independently, with exact
rational arithmetic in Node.js alone (no other modules) (`--controls` also checks that altered
certificates are refused, each for the reason it was altered for).

## Known limitations

- On extremely thin faces (a 1 × 100000 rectangle folded in two, or a 1 × 10000 rectangle
  folded back at 1/3, for example) the numerical stage stalls or lacks precision, and no edges
  are shown; the reason is shown instead.
- With about 120 vertices, snapping a stroke or moving a vertex can take about 0.1 s.
- Drawing and gluing need a pointer (mouse, pen or touch); buttons, π/k, saving and the slider
  work from the keyboard.
- Rejoining a cut right after cutting may remove vertices of angle π that lay on the boundary;
  the shape and the gluing do not change.

## Layout

The files directly in `src/` do not depend on the page and also run in Node; `src/ui/` is the
interface. No external libraries are used, apart from those in the WebAssembly certifier (GMP, MPFR,
FLINT and the Emscripten runtime).

| File | Contents |
| --- | --- |
| `index.html` | page structure and style |
| `src/field.js` | exact arithmetic in the cyclotomic field (BigInt), reading and printing lengths |
| `src/shape.js` | making polygons, snapping to the grid, moving vertices (including fitting a dragged shape), moving and splitting edges |
| `src/model.js` | the document, gluings, merging two polygons and cutting, the four conditions, changing k, the file format |
| `src/complete.js` | the search for the gluings of the remaining edges that satisfy the conditions |
| `src/surface.js` | triangulation of the glued surface, flips, pulling back to the net |
| `src/bi.js`, `src/solve.js` | the Bobenko–Izmestiev computation (yielding the intermediate steps) |
| `src/certify.js` | input to the certifier, reading the proved edges, certificates |
| `src/fold.js` | the folding motion |
| `src/export.js` | saved drawings (PDF, SVG) and data of the solid and the folds (STL, OBJ, FOLD) |
| `src/examples.js` | the examples |
| `src/link.js` | a document passed in the address as `#doc=` |
| `src/licenses.js` | the files of the licenses that the page shows and carries |
| `src/ui/main.js`, `app.js`, `document.js` | start of the page, state shared by the interface, changes to the document and undo |
| `src/ui/pointer.js`, `pick.js`, `keyboard.js` | pointer and keyboard input |
| `src/ui/draw.js`, `canvas.js`, `handles.js`, `geometry.js` | drawing the worksheet, handles, coordinates |
| `src/ui/chain.js`, `cutting.js`, `vertices.js`, `completion.js` | drawing by points, cutting, editing vertices, completing the gluing |
| `src/ui/live.js`, `prover.js` | the edge computation, and the Web Worker that runs the certifier |
| `src/ui/folding.js`, `gl.js`, `band.js` | the solid view (WebGL), the folding band |
| `src/ui/shapes.js`, `unit.js`, `marks.js`, `menu.js`, `popup.js`, `save.js`, `tools.js` | shapes and examples, π/k, marks of the selection, the "…" menu, saving and opening, tools |
| `src/ui/theme.js`, `i18n.js`, `dom.js` | colours, English and Japanese texts, interaction with the browser |
| `tests/` | the tests of `npm test` |
| `tools/` | development server, single-file build, release files, comparison tools |
| `wasm/` | the WebAssembly build of the certifier |
| `cpp/` | the certifier in C++ and its tests |
| `formal/` | the Lean formalization of the counting bound of the complexity claim |

## References

- A. D. Alexandrov, *Convex Polyhedra*, Springer, 2005 (the theorem).
- A. I. Bobenko and I. Izmestiev, Alexandrov's theorem, weighted Delaunay triangulations, and
  mixed volumes, *Ann. Inst. Fourier* 58(2) (2008) 447–505, arXiv:math/0609447 (the deformation
  solved numerically here).

Further reading:

- D. Kane, G. N. Price and E. D. Demaine, A pseudopolynomial algorithm for Alexandrov's theorem,
  WADS 2009, LNCS 5664, 435–446, arXiv:0812.5030.
- E. D. Demaine and J. O'Rourke, *Geometric Folding Algorithms*, Cambridge University Press,
  2007 (gluing polygons into convex polyhedra; the foldings of the Latin cross, three of which
  are among the examples).
- J. Mitani and R. Uehara, Polygons folding to plural incongruent orthogonal boxes, CCCG 2008
  (polygons that fold into the two boxes 1×1×5 and 1×2×3; the polygon of the example was found
  by a random search of our own).
- Alexandrov Polyhedron Editor by S. Sechelmann (TU Berlin), an earlier interactive
  implementation of the Bobenko–Izmestiev algorithm:
  https://www3.math.tu-berlin.de/geometrie/ps/software.shtml

The references of the certifier are in [cpp/README.md](cpp/README.md).

## License

MIT License (see [LICENSE](LICENSE)); the data made in this repository, such as the examples and
the test data, are under the same license. The WebAssembly build of the certifier contains GMP, MPFR
and FLINT, statically linked, which are under the GNU LGPL. See
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for these and the other components, how to
obtain the source of the libraries and relink, and what to distribute with the built files
(`LICENSE`, `THIRD-PARTY-NOTICES.md`, `licenses/`).
