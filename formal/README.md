# Lean formalization of the counting bound

The algorithm behind the complexity claim in the main README (see
[Scope and complexity](../README.md#scope-and-complexity), where k, n and b are defined) takes
the edges of the polyhedron from a set of shortest arcs between the cone points of the glued
surface, and searches over the crossing-free subsets of these arcs. Its running time is
2^O(k)·poly(n, b) because the number of these subsets is at most 2^O(k). This directory
proves this bound on the number of subsets (not the running time) in Lean 4 with Mathlib, from
stated hypotheses on the arcs and the cone points. The rest of the
argument is in the paper, which is to be published.

## What is proved

An *arc system* (`AlexFormal.ArcSystem V A`, in `AlexFormal/CrossingFree.lean`) consists of a
finite set `V` of cone points, with m = |V|, and a type `A` of arcs, such that

- (H1) each arc has a set of two distinct end points in `V`;
- (H2) the relation "crosses" on arcs is symmetric;
- (H3) two crossing arcs have no end point in common;
- (H4) a set `U` of arcs no two of which cross has at most 3·|ends(U)| arcs, where ends(U) is the
  set of end points of the arcs of `U`.

From these hypotheses alone:

| Statement | Lean name | File |
| --- | --- | --- |
| If m > 0 and \|W\| ≥ 4m, then \|W\|³ ≤ 32m² · (number of ordered pairs of crossing arcs of W), that is, cr(W) ≥ \|W\|³ / (64m²), where cr(W) is the number of unordered pairs of crossing arcs of W | `ArcSystem.crossing_lemma` | `CrossingFree.lean` |
| Every finite set W of arcs has at most 2^(64m) crossing-free subsets (the empty set included) | `ArcSystem.ind_le` | `Count.lean` |
| If the cone points have curvatures (2k − j_v)·π/k with 0 ≤ j_v < 2k, summing to 4π, there are at most 4k of them | `cone_count_le` | `ConeCount.lean` |
| Under the same condition on the curvatures, every finite set of arcs has at most 2^(256k) crossing-free subsets | `ArcSystem.ind_le_of_curvature` | `Count.lean` |

Curvatures are written in units of π/k, as integers. `#print axioms` reports only the standard
axioms `propext`, `Classical.choice` and `Quot.sound` for these theorems, and no `sorry` is used.

## Where the hypotheses come from

| Hypothesis | Source in the application (proved in the paper, not here) |
| --- | --- |
| (H1) | the arcs are shortest paths between distinct cone points |
| (H2) | crossing is a symmetric relation by definition |
| (H3) | two of the chosen shortest arcs meet in at most one point, so arcs with a common end point do not cross |
| (H4) | there is one arc for each pair of cone points, so a crossing-free set of arcs is a simple graph embedded in the sphere, and Euler's formula bounds the number of its edges |
| curvatures | the angles of the polygons are multiples of π/k, and the curvatures sum to 4π by the Gauss–Bonnet theorem |

## What is not formalized

- the geometry of the shortest arcs, that is, the facts listed in the table above;
- that the search of the algorithm visits at most as many candidates as there are crossing-free
  subsets;
- the exact test of one candidate (infinitesimal rigidity, and the sign determination over a
  real algebraic number field), and its bit complexity;
- hence the complexity claim as a whole.

## Building

Install Lean with [elan](https://github.com/leanprover/elan); `lean-toolchain` selects
Lean v4.35.0-rc2, and `lakefile.toml` fetches Mathlib at tag v4.35.0-rc2 (Apache License 2.0;
it is downloaded at build time and not included in this repository).

```bash
cd formal
lake exe cache get
lake build
```

`lake exe cache get` downloads the compiled Mathlib; without it, `lake build` compiles Mathlib
from source, which takes hours.
