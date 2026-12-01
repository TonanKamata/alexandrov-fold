// Bobenko-Izmestiev path following (Mesh.flip, tetra, kappa, make_convex, jac, solve_mesh,
// coordinates; the float mesh is built by numeric_mesh).
//
// The Jacobian is analytic unless BI_JAC=fd (central differences), and the linear solve is
// an own LU with partial pivoting. The two Jacobians differ in the last bits, so the Newton
// path and the flips may differ. Numerical only: the output proposes a candidate.
#pragma once
#include <array>
#include <string>
#include <vector>

#include "alex/surface.hpp"

namespace alex {

struct BIResult {
    // OK: path following reached t = 0. STALL: path following stalled (bi.Stall /
    // bi_hp.HPStall); r, X are from the last accepted radii. FAILED: any other failure
    // (non-convergence, failed assertion, singular matrix, division by zero).
    enum Status { OK, STALL, FAILED } status = FAILED;
    std::string message;
    std::vector<int> flips;               // half-edges flipped, in order (Surface::flip replay)
    std::vector<int> final_tail;          // tail after all flips
    std::vector<double> r;                // final radii (last accepted radii on STALL)
    std::vector<std::array<double, 3>> X; // vertex coordinates
    long steps = 0;
    long prec = 53;                       // working precision (53 for the double run)
    double close_err = 0.0;               // closing error of the coordinates
};

// Builds the numeric mesh, solves the deformation and computes the coordinates. tot: cone angles in units of 2 pi / N
// (cone_units); only the vertex count is used by the double run.  len: numeric_lengths(S, N)
// if the caller already has them (nullptr: computed here).
BIResult solve_bi(const Surface& S, long N, const std::vector<long>& tot,
                  const std::vector<double>* len = nullptr);

namespace bi_detail {
// Solves A x = b (A square, row-major) by LU with partial pivoting; throws std::runtime_error
// on a zero pivot.
std::vector<double> lin_solve(std::vector<double> A, std::vector<double> b);
// Cyc.ev: Horner in zeta_N = exp_pi_i(2/N) at `prec` bits, with a fixed sequence of arb
// operations (so midpoints are reproducible bit for bit).
void ev(acb_t out, const Elem& a, long N, long prec);
// float(abs(K.ev(pos[nxt(h)] - pos[h], 80))) for every half-edge, the absolute value taken
// at `abs_prec` bits. One evaluation per edge
// unless BI_JAC=fd.
std::vector<double> numeric_lengths(const Surface& S, long N, long abs_prec = 53);
// bi.coordinates on the float mesh (tail, twin, len) with radii r.
void coordinates(int nv, const std::vector<int>& tail, const std::vector<int>& twin,
                 const std::vector<double>& len, const std::vector<double>& r,
                 std::vector<std::array<double, 3>>& X, double& err);
}  // namespace bi_detail

}  // namespace alex
