// Bobenko-Izmestiev path following in arbitrary precision: arb midpoints at a working
// precision chosen from the edge-length ratio, lengths from the exact surface, every flip
// the exact Surface::flip. The arb operations are performed in a fixed order, so the flip
// choices are reproducible. Numerical only: proposes a candidate.
#pragma once
#include <vector>

#include "alex/bi.hpp"
#include "alex/surface.hpp"

namespace alex {

// bi_hp.solve (prec from the length ratio, max_steps = 2000) + bi_hp.coordinates.
// HPStall (stalled or too many steps) gives STALL with r, X from the last accepted radii.
BIResult solve_bi_hp(const Surface& S, long N, const std::vector<long>& tot);

}  // namespace alex
