// Exact combinatorial-type certificate (steps (4)-(6) of the gluing certificate and
// certify_exact).
//
// Input: the final exact triangulation T over Q(zeta_N) (the input surface after
// replaying the BI flips) and float vertex positions X0 from BI. At precisions
// s = 256, 512, ... the positions are refined numerically, the squared distances are
// guessed in a number field Q(theta) = Q[x]/(f) (two tiers: hguess, then the provable
// guess), and each candidate is verified:
//  (4) every edge uv of T: g(p_uv(theta)) = 0 mod f, g the minimal polynomial of the
//      exact l^2_uv in Q(zeta_N), and p_uv(theta*) is within half the root separation
//      of l^2_uv (theta* the real root of f isolated in a rational interval);
//      all D_ab = p_ab(theta*) > 0;
//  (5) Gram matrix rank 3 (exact identities mod f) and positive definite basis triple;
//  (6) for every triangle every other point on one closed side, one orientation for all
//      triangles (interval signs, zeros exactly by the Gram determinant mod f).
// Only candidates passing all checks are reported "certified".
//
// certify_interval is a second, independent proof, for the case that all faces are
// triangles. It needs no number field: with the vertices a, b, c of the first triangle put
// at 0, on the x-axis and in the xy-plane, the edge lengths are 3V-6 equations
// |x_u - x_v|^2 = l^2_uv in the 3V-6 remaining coordinates. For approximate coordinates x and
// r = 2^-(bits/2) it checks with ball arithmetic that
//   (a) the Krawczyk operator maps the box B = x + [-r, r]^n into its interior, so that B
//       contains exactly one solution;
//   (b) for all points of B, every vertex lies strictly on one and the same side of every
//       triangle not containing it.
// By (b) the triangles of the solution are all the faces of a strictly convex polyhedron,
// and by (a) its edges have the given lengths; by Alexandrov's theorem it is the polyhedron
// of the surface. If two triangles are coplanar, (b) cannot hold and nothing is reported.
#pragma once

#include <array>
#include <chrono>
#include <map>
#include <string>
#include <utility>
#include <vector>

#include "alex/surface.hpp"

namespace alex {

struct CertResult {
    std::string status;                 // "certified" | "gave-up"
    std::string reason;                 // e.g. "time budget"
    long s = 0;                         // working precision at success
    std::vector<std::string> minpoly;   // coefficients of f (low to high), integers
    long field_degree = 0;
    std::vector<int> face_sizes;        // sorted
    int n_edges = 0;
    std::map<std::pair<int, int>, double> D;  // certified squared distances (midpoints), a<c
    std::vector<std::string> tries;     // one line per (s, tier): "s tier status"
};

// The proof of certify_interval, complete enough to be checked by other means: the squared
// edge lengths are sums of coefficient * zeta_N^k, the coordinates are integers / 2^bits,
// the gauge vertices are those of tri[0], r = 2^-(bits/2).
struct IntervalCert {
    long bits = 0;
    std::vector<std::array<int, 3>> tri;
    struct E { int u, v; std::vector<std::string> l2; };
    std::vector<E> edges;
    std::vector<std::array<std::string, 3>> x;
    double margin = 0;                  // least |determinant| in (b), for information
};
struct IntervalResult {
    std::string status;                 // "certified" | "coplanar" | "gave-up"
    IntervalCert cert;                  // if certified
    std::vector<int> face_sizes;        // all 3
    int n_edges = 0;
    std::map<std::pair<int, int>, double> D;  // squared distances (midpoints), a<c
};
IntervalResult certify_interval(const Surface& E, const std::vector<std::array<double, 3>>& X0,
                                std::chrono::steady_clock::time_point deadline);

// E: the final exact triangulation (input surface after replaying the BI flips), X0: float
// vertex coordinates from BI. tot: cone angles in units of 2 pi / N (as finalize; not used
// by the certificate). deadline: steady_clock time point; smax default 1<<17.
CertResult certify_exact(const Surface& E, long N, const std::vector<long>& tot,
                         const std::vector<std::array<double, 3>>& X0,
                         std::chrono::steady_clock::time_point deadline, long smax = 1L << 17);

namespace cert_test {
// Test hook: run the verification (4)-(6) on a given candidate. f, polys as coefficient
// strings (low to high), key_of[a * nv + c] (a < c) the index into polys, theta a decimal
// approximation of the root (accurate to well below 2^-(s/2)). Returns "" if certified, else the failure message.
std::string verify_candidate(const Surface& E, const std::vector<std::string>& f,
                             const std::string& theta,
                             const std::vector<std::vector<std::string>>& polys,
                             const std::vector<int>& key_of, long s);
// The checks (a), (b) of certify_interval on the given proof, with the squared lengths of E
// (the lengths, triangles and margin stored in the proof are not used). "" if they hold.
std::string verify_interval(const Surface& E, const IntervalCert& cert);
// Last certified candidate of certify_exact in the same thread (for negative controls).
struct LastCandidate {
    std::vector<std::string> f;
    std::string theta;
    std::vector<std::vector<std::string>> polys;
    std::vector<int> key_of;
    long s = 0;
};
const LastCandidate& last_candidate();
}  // namespace cert_test

}  // namespace alex
