// Exact certificates of a flat (doubly covered convex polygon) Alexandrov polyhedron.
// detect_flat (a rim search without the Bobenko-Izmestiev
// step, after O'Rourke, On flat polyhedra deriving from Alexandrov's theorem,
// arXiv:1007.2016 v2, Sec. 3) and certify_flat (after a BI stall near a flat limit).
// Soundness does not depend on the search: every accepted certificate is checked exactly.
//
// The predicates are exact in K = Q(zeta_N); the search order is deterministic (the float
// keys of the heap of the shortest-path search are computed with a fixed evaluation order, so the list of rim
// segments, the order in which bisecting loops are tried and the count `rim_loops` are
// reproducible). Floats only order the search or propose the top/bottom split; every
// accepted certificate is checked exactly.
//
// Record fields (values JSON-encoded, floats in shortest round-trip form):
//   detect_flat:  order, side2, side, rim_loops, n_segments, n_faces=2,
//                 face_sizes=[nv,nv], n_edges=nv
//                 (+ cross_side2, cross_order, rim_flips with cross_check)
//   certify_flat: order, side2, side, n_faces=2, face_sizes=[nv,nv], n_edges=nv
// certify_flat starts the boundary cycle at the first boundary half-edge of the triangles
// in increasing index, so `order`/`side2`/`side` are determined only up to this choice of
// starting point (a cyclic rotation).
#pragma once

#include <array>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>

#include "alex/surface.hpp"

namespace alex {

struct FlatResult {
    bool certified = false;
    std::string message;                        // reason on failure
    std::map<std::string, std::string> fields;  // extra record fields (JSON)
    long rim_loops = 0;                         // `tried` from detect_flat
};

// An invariant violation that is not handled inside the search (the run then ends with
// "exact-failed <message>"): raised by detect_flat when its shortest-path search or the rim
// segments fail an invariant.
struct FlatError : std::logic_error {
    using std::logic_error::logic_error;
};

// Decide exactly whether the surface (vertices = cone points, tot[v] = cone angle in
// units 2 pi / N, all < N) is a doubly covered convex polygon. certified = false with
// message "not flat" means no bisecting loop passed certify_rim, which proves the
// surface is not flat. Throws FlatError when an invariant of the search fails.
FlatResult detect_flat(const Surface& S, long N, const std::vector<long>& tot);
// cross_check: also insert the accepted rim into the triangulation by exact flips and
// run certify_flat on one side of it (a consistency check of the accepted rim).
FlatResult detect_flat(const Surface& S, long N, const std::vector<long>& tot, bool cross_check);

// After a BI stall: E is the input surface with the BI flips replayed, X the float
// coordinates (per vertex) from the last accepted radii. X only proposes the top set
// (triangles whose normal agrees with the least-variance direction of X); the rest is
// exact. On failure, message is the text of the failed assertion.
FlatResult certify_flat(const Surface& E, long N, const std::vector<std::array<double, 3>>& X);
// The same with the top set of triangles given directly.
FlatResult certify_flat_top(const Surface& E, long N, const std::vector<int>& top);

// The top set certify_flat derives from X (exposed for testing).
std::vector<int> flat_top_from_coordinates(const Surface& E, const std::vector<std::array<double, 3>>& X);

// sqrt(least / middle eigenvalue) of the covariance of X: 0 when X is planar, NaN or inf
// when X is collinear. A float, used only to choose what to try first.
double planarity(const std::vector<std::array<double, 3>>& X);

// Shortest round-trip decimal representation of a float, as used in the JSON fields.
std::string shortest_repr(double x);

}  // namespace alex
