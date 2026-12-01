// See bi.hpp. The expressions are evaluated term by term in a fixed order, except for the
// Jacobian and the linear solve. Compiled with -ffp-contract=off so that no multiply-add is fused.
#include "alex/bi.hpp"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <limits>
#include <stdexcept>
#include <utility>

#include <flint/acb.h>
#include <flint/arb.h>
#include <flint/fmpq.h>
#include <flint/fmpq_poly.h>

namespace alex {

namespace {

const double PI = M_PI;

struct SolveError : std::runtime_error {  // non-convergence, failed assertion, singular matrix
    using std::runtime_error::runtime_error;
};
struct StallError : std::runtime_error {
    std::vector<double> r;
    double t;
    StallError(const std::string& m, std::vector<double> r_, double t_)
        : std::runtime_error(m), r(std::move(r_)), t(t_) {}
};

// NaN propagates through min / max / maximum
double maximum_nan(double x, double y) {
    if (std::isnan(x)) return x;
    if (std::isnan(y)) return y;
    return x >= y ? x : y;
}
double min_nan(const std::vector<double>& v) {
    double m = v[0];
    for (double x : v) {
        if (std::isnan(x)) return x;
        if (x < m) m = x;
    }
    return m;
}
double max_nan(const std::vector<double>& v) {
    double m = v[0];
    for (double x : v) {
        if (std::isnan(x)) return x;
        if (x > m) m = x;
    }
    return m;
}
double max_abs_nan(const std::vector<double>& v) {
    double m = std::fabs(v[0]);
    for (double x : v) {
        if (std::isnan(x)) return x;
        if (std::fabs(x) > m) m = std::fabs(x);
    }
    return m;
}
double clip1(double x) { return x < -1.0 ? -1.0 : (x > 1.0 ? 1.0 : x); }  // NaN passes

// pairwise summation, used for sums along a contiguous axis
double pairwise_sum(const double* a, long n) {
    if (n < 8) {
        double res = 0.0;
        for (long i = 0; i < n; ++i) res += a[i];
        return res;
    }
    if (n <= 128) {
        double r[8];
        for (int j = 0; j < 8; ++j) r[j] = a[j];
        long i = 8;
        for (; i < n - (n % 8); i += 8)
            for (int j = 0; j < 8; ++j) r[j] += a[i + j];
        double res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
        for (; i < n; ++i) res += a[i];
        return res;
    }
    long n2 = n / 2;
    n2 -= n2 % 8;
    return pairwise_sum(a, n2) + pairwise_sum(a + n2, n - n2);
}

using V3 = std::array<double, 3>;
double sum3(const V3& x) { return (x[0] + x[1]) + x[2]; }  // add.reduce over 3 entries
double dot3(const V3& x, const V3& y) { return sum3({x[0] * y[0], x[1] * y[1], x[2] * y[2]}); }
double norm3(const V3& x) { return std::sqrt(dot3(x, x)); }
V3 sub3(const V3& x, const V3& y) { return {x[0] - y[0], x[1] - y[1], x[2] - y[2]}; }

int nxt(int h) { return 3 * (h / 3) + (h % 3 + 1) % 3; }
int prv(int h) { return 3 * (h / 3) + (h % 3 + 2) % 3; }

struct FMesh {
    int nv = 0;
    std::vector<int> tail, twin, log;
    std::vector<double> len;
    int nT() const { return static_cast<int>(tail.size()) / 3; }
};

struct Tetra {
    std::vector<double> om, al, z2;
    std::vector<std::array<V3, 3>> P;
    std::vector<V3> A;
};

// The tetrahedron of one triangle t (every triangle is computed elementwise, so a
// triangle's values depend only on its own lengths and radii: recomputing a subset of the
// triangles gives the same bits as recomputing all of them)
void tetra_tri(const FMesh& M, const std::vector<double>& r, Tetra& T, int t, bool keep_frames,
               bool need_al = true) {
    {
        const double a = M.len[3 * t], b = M.len[3 * t + 1], c = M.len[3 * t + 2];
        const double r0 = r[M.tail[3 * t]], r1 = r[M.tail[3 * t + 1]], r2 = r[M.tail[3 * t + 2]];
        const double x2 = (a * a + c * c - b * b) / (2 * a);
        const double y2 = std::sqrt(maximum_nan(c * c - x2 * x2, 0.0));
        const double X = (r0 * r0 - r1 * r1 + a * a) / (2 * a);
        const double Y = (r0 * r0 - r2 * r2 + x2 * x2 + y2 * y2 - 2 * X * x2) / (2 * y2);
        const double z2 = r0 * r0 - X * X - Y * Y;
        const double Z = std::sqrt(maximum_nan(z2, 1e-300));
        T.z2[t] = z2;
        const std::array<V3, 3> P = {V3{0.0, 0.0, 0.0}, V3{a, 0.0, 0.0}, V3{x2, y2, 0.0}};
        const V3 A = {X, Y, Z};
        if (keep_frames) {
            T.P[t] = P;
            T.A[t] = A;
        }
        for (int s = 0; s < 3; ++s) {
            const V3 &v = P[s], &w = P[(s + 1) % 3], &u = P[(s + 2) % 3];
            V3 e = sub3(v, A);
            {
                double n = norm3(e);
                for (auto& x : e) x /= n;
            }
            V3 wa = sub3(w, A), ua = sub3(u, A), pw, pu;
            double dw = dot3(wa, e), du = dot3(ua, e);
            for (int d = 0; d < 3; ++d) {
                pw[d] = wa[d] - dw * e[d];
                pu[d] = ua[d] - du * e[d];
            }
            T.om[3 * t + s] = std::acos(clip1(dot3(pw, pu) / (norm3(pw) * norm3(pu))));
            if (!need_al) continue;  // om does not depend on al
            e = sub3(w, v);
            {
                double n = norm3(e);
                for (auto& x : e) x /= n;
            }
            V3 uv = sub3(u, v), av = sub3(A, v), qu, qa;
            double d1 = dot3(uv, e), d2 = dot3(av, e);
            for (int d = 0; d < 3; ++d) {
                qu[d] = uv[d] - d1 * e[d];
                qa[d] = av[d] - d2 * e[d];
            }
            T.al[3 * t + s] = std::acos(clip1(dot3(qu, qa) / (norm3(qu) * norm3(qa))));
        }
    }
}

// Forward-mode derivative of the dihedral angles om of one triangle with respect to its three
// corner radii (r0, r1, r2): the same formulas as tetra_tri, carried with a 3-component
// tangent. Gives the exact Jacobian of the floating-point kappa up to rounding (clip1 and the
// clamps of the square roots have derivative 0 where they are active).
struct D3 {
    double v;
    double d[3];
};
D3 dc(double v) { return {v, {0.0, 0.0, 0.0}}; }
D3 operator+(const D3& x, const D3& y) { return {x.v + y.v, {x.d[0] + y.d[0], x.d[1] + y.d[1], x.d[2] + y.d[2]}}; }
D3 operator-(const D3& x, const D3& y) { return {x.v - y.v, {x.d[0] - y.d[0], x.d[1] - y.d[1], x.d[2] - y.d[2]}}; }
D3 operator*(const D3& x, const D3& y) {
    return {x.v * y.v, {x.d[0] * y.v + x.v * y.d[0], x.d[1] * y.v + x.v * y.d[1], x.d[2] * y.v + x.v * y.d[2]}};
}
D3 operator*(double a, const D3& x) { return {a * x.v, {a * x.d[0], a * x.d[1], a * x.d[2]}}; }
D3 operator/(const D3& x, const D3& y) {
    const double q = x.v / y.v;
    return {q, {(x.d[0] - q * y.d[0]) / y.v, (x.d[1] - q * y.d[1]) / y.v, (x.d[2] - q * y.d[2]) / y.v}};
}
D3 dsqrt(const D3& x) {
    const double s = std::sqrt(x.v);
    return {s, {x.d[0] / (2 * s), x.d[1] / (2 * s), x.d[2] / (2 * s)}};
}
D3 dsqrt_clamp(const D3& x, double lo) { return x.v > lo ? dsqrt(x) : dc(std::sqrt(lo)); }
D3 dacos_clip(const D3& x) {
    if (!(x.v > -1.0 && x.v < 1.0)) return dc(std::acos(clip1(x.v)));
    const double g = -1.0 / std::sqrt(1.0 - x.v * x.v);
    return {std::acos(x.v), {g * x.d[0], g * x.d[1], g * x.d[2]}};
}
using DV3 = std::array<D3, 3>;
DV3 dsub(const DV3& x, const DV3& y) { return {x[0] - y[0], x[1] - y[1], x[2] - y[2]}; }
D3 ddot(const DV3& x, const DV3& y) { return (x[0] * y[0] + x[1] * y[1]) + x[2] * y[2]; }

// dom[3*s + q] = d om(corner s) / d r(corner q)
void tetra_tri_grad(const FMesh& M, const std::vector<double>& r, int t, double dom[9]) {
    const double a = M.len[3 * t], b = M.len[3 * t + 1], c = M.len[3 * t + 2];
    D3 r0 = {r[M.tail[3 * t]], {1, 0, 0}}, r1 = {r[M.tail[3 * t + 1]], {0, 1, 0}}, r2 = {r[M.tail[3 * t + 2]], {0, 0, 1}};
    const double x2 = (a * a + c * c - b * b) / (2 * a);
    const double y2 = std::sqrt(maximum_nan(c * c - x2 * x2, 0.0));
    const D3 X = (r0 * r0 - r1 * r1 + dc(a * a)) / dc(2 * a);
    const D3 Y = (r0 * r0 - r2 * r2 + dc(x2 * x2 + y2 * y2) - (2 * x2) * X) / dc(2 * y2);
    const D3 Z = dsqrt_clamp(r0 * r0 - X * X - Y * Y, 1e-300);
    const DV3 P[3] = {{dc(0), dc(0), dc(0)}, {dc(a), dc(0), dc(0)}, {dc(x2), dc(y2), dc(0)}};
    const DV3 A = {X, Y, Z};
    for (int s = 0; s < 3; ++s) {
        const DV3 &v = P[s], &w = P[(s + 1) % 3], &u = P[(s + 2) % 3];
        DV3 e = dsub(v, A);
        const D3 n = dsqrt(ddot(e, e));
        for (auto& x : e) x = x / n;
        DV3 wa = dsub(w, A), ua = dsub(u, A), pw, pu;
        const D3 dw = ddot(wa, e), du = ddot(ua, e);
        for (int d = 0; d < 3; ++d) {
            pw[d] = wa[d] - dw * e[d];
            pu[d] = ua[d] - du * e[d];
        }
        const D3 om = dacos_clip(ddot(pw, pu) / (dsqrt(ddot(pw, pw)) * dsqrt(ddot(pu, pu))));
        for (int q = 0; q < 3; ++q) dom[3 * s + q] = om.d[q];
    }
}

// The tetrahedra of all triangles
void tetra(const FMesh& M, const std::vector<double>& r, Tetra& T, bool keep_frames = false) {
    const int nT = M.nT();
    T.om.assign(3 * nT, 0.0);
    T.al.assign(3 * nT, 0.0);
    T.z2.assign(nT, 0.0);
    if (keep_frames) {
        T.P.assign(nT, {});
        T.A.assign(nT, {});
    }
    for (int t = 0; t < nT; ++t) tetra_tri(M, r, T, t, keep_frames);
}

// Curvatures k at the vertices and squared apex heights z2 of the triangles
void kappa(const FMesh& M, const std::vector<double>& r, std::vector<double>& k,
           std::vector<double>& z2, Tetra& T) {
    tetra(M, r, T);
    k.assign(M.nv, 2 * PI);
    for (size_t h = 0; h < M.tail.size(); ++h) k[M.tail[h]] -= T.om[h];
    z2 = T.z2;
}

// Mesh.angles()[h]
double corner_angle(const FMesh& M, int h) {
    const int t = h / 3, s = h % 3;
    const double a = M.len[3 * t], b = M.len[3 * t + 1], c = M.len[3 * t + 2];
    if (s == 0) return std::acos(clip1((a * a + c * c - b * b) / (2 * a * c)));
    if (s == 1) return std::acos(clip1((a * a + b * b - c * c) / (2 * a * b)));
    return std::acos(clip1((b * b + c * c - a * a) / (2 * b * c)));
}

// Mesh.flip (psi is not carried: numeric_mesh sets it to 0 and nothing reads it)
bool flip(FMesh& M, int h) {
    const int t = M.twin[h];
    if (h / 3 == t / 3) return false;
    const int h1 = nxt(h), h2 = prv(h), t1 = nxt(t), t2 = prv(t);
    const double ai = corner_angle(M, h) + corner_angle(M, t1);
    const double aj = corner_angle(M, h1) + corner_angle(M, t);
    if (ai >= PI - 1e-12 || aj >= PI - 1e-12) return false;
    const int k = M.tail[h2], l = M.tail[t2];
    const double lik = M.len[h2], lil = M.len[t1];
    double q = lik * lik + lil * lil - 2 * lik * lil * std::cos(ai);
    const double nw = std::sqrt(0.0 > q ? 0.0 : q);  // max(q, 0.0)
    const int TA = h / 3, TB = t / 3;
    const int sA[3] = {3 * TA, 3 * TA + 1, 3 * TA + 2}, sB[3] = {3 * TB, 3 * TB + 1, 3 * TB + 2};
    const int old6[6] = {h, h1, h2, t, t1, t2};
    int rtail[6], rtwin[6];
    double rlen[6];
    for (int x = 0; x < 6; ++x) {
        rtail[x] = M.tail[old6[x]];
        rlen[x] = M.len[old6[x]];
        rtwin[x] = M.twin[old6[x]];
    }
    auto idx = [&](int g) {
        for (int x = 0; x < 6; ++x)
            if (old6[x] == g) return x;
        return -1;
    };
    // new A = (t1, lk, h2), new B = (t2, h1, kl)
    const int LK = -1, KL = -2;
    const int itemsA[3] = {t1, LK, h2}, itemsB[3] = {t2, h1, KL};
    // mapping old -> slot, for the four outer half-edges and the two new ones
    const int outer[4] = {t1, h2, t2, h1};
    const int outer_slot[4] = {sA[0], sA[2], sB[0], sB[1]};
    auto mapped = [&](int g) {
        for (int x = 0; x < 4; ++x)
            if (outer[x] == g) return outer_slot[x];
        return g;
    };
    for (int side = 0; side < 2; ++side) {
        const int* slots = side ? sB : sA;
        const int* items = side ? itemsB : itemsA;
        for (int x = 0; x < 3; ++x) {
            int s = slots[x], it = items[x];
            if (it == LK) {
                M.tail[s] = l;
                M.len[s] = nw;
            } else if (it == KL) {
                M.tail[s] = k;
                M.len[s] = nw;
            } else {
                M.tail[s] = rtail[idx(it)];
                M.len[s] = rlen[idx(it)];
            }
        }
    }
    // tw in insertion order t1, h2, t2, h1, lk, kl; then twin[s] = o, twin[o] = s
    std::vector<std::pair<int, int>> tw;
    for (int x = 0; x < 4; ++x) {
        int o = rtwin[idx(outer[x])];
        int s = outer_slot[x], so = mapped(o);
        bool found = false;
        for (auto& p : tw)
            if (p.first == s) {
                p.second = so;
                found = true;
            }
        if (!found) tw.push_back({s, so});
    }
    tw.push_back({sA[1], sB[2]});
    tw.push_back({sB[2], sA[1]});
    for (auto& p : tw) {
        M.twin[p.first] = p.second;
        M.twin[p.second] = p.first;
    }
    M.log.push_back(h);
    return true;
}

// Flips until the weighted triangulation is convex
long make_convex(FMesh& M, const std::vector<double>& r, Tetra& T, double tol = 1e-11,
                 long maxflips = 10000) {
    long nflip = 0;
    tetra(M, r, T);
    while (true) {
        int bad = -1;
        double worst = tol;
        for (int h = 0; h < static_cast<int>(M.tail.size()); ++h) {
            int t = M.twin[h];
            if (h < t && T.al[h] + T.al[t] - PI > worst) {
                worst = T.al[h] + T.al[t] - PI;
                bad = h;
            }
        }
        if (bad < 0) return nflip;
        const int ta = bad / 3, tb = M.twin[bad] / 3;
        if (!flip(M, bad)) throw SolveError("non-flippable non-convex edge");
        tetra_tri(M, r, T, ta, false);  // flip rewrites exactly the slots of these two
        tetra_tri(M, r, T, tb, false);
        nflip += 1;
        if (nflip > maxflips) throw SolveError("too many flips");
    }
}

// The Jacobian; J row-major (n x n). Column j perturbs r[j], which changes only the triangles
// with a corner at j and hence only kappa at the corners of those triangles. Those entries
// are recomputed with the corner sum in the same order as kappa (increasing half-edge); all
// other entries are exactly 0 in a full recomputation as well (identical floats subtract to 0).
void jac_fd(const FMesh& M, const std::vector<double>& r, std::vector<double>& J, Tetra& T) {
    const int n = static_cast<int>(r.size());
    const int nh = static_cast<int>(M.tail.size());
    J.assign(static_cast<size_t>(n) * n, 0.0);
    tetra(M, r, T);
    std::vector<std::vector<int>> tris(n), corners(n);  // triangles at a vertex, corners of a vertex
    for (int h = 0; h < nh; ++h) {
        corners[M.tail[h]].push_back(h);
        auto& v = tris[M.tail[h]];
        if (v.empty() || v.back() != h / 3) v.push_back(h / 3);
    }
    std::vector<double> omp = T.om, omm = T.om;
    std::vector<int> touched;
    std::vector<char> mark(n, 0);
    Tetra Tp, Tm;
    Tp.om.assign(3 * M.nT(), 0.0);
    Tp.al = Tp.om;
    Tp.z2.assign(M.nT(), 0.0);
    Tm = Tp;
    std::vector<double> rp = r, rm = r;
    for (int j = 0; j < n; ++j) {
        double d = 1e-7 * r[j];
        rp[j] = r[j] + d;
        rm[j] = r[j] - d;
        touched.clear();
        for (int t : tris[j]) {
            tetra_tri(M, rp, Tp, t, false, false);
            tetra_tri(M, rm, Tm, t, false, false);
            for (int s = 0; s < 3; ++s) {
                omp[3 * t + s] = Tp.om[3 * t + s];
                omm[3 * t + s] = Tm.om[3 * t + s];
                int v = M.tail[3 * t + s];
                if (!mark[v]) { mark[v] = 1; touched.push_back(v); }
            }
        }
        for (int i : touched) {
            double kp = 2 * PI, km = 2 * PI;
            for (int h : corners[i]) {
                kp -= omp[h];
                km -= omm[h];
            }
            J[static_cast<size_t>(i) * n + j] = (kp - km) / (2 * d);
            mark[i] = 0;
        }
        for (int t : tris[j])
            for (int s = 0; s < 3; ++s) omp[3 * t + s] = omm[3 * t + s] = T.om[3 * t + s];
        rp[j] = rm[j] = r[j];
    }
}

// Analytic Jacobian: J[v_s][v_q] = -sum over triangles of d om_s / d r_q, at the corners
// (a vertex may be several corners of one triangle; the chain rule adds them up).
void jac_an(const FMesh& M, const std::vector<double>& r, std::vector<double>& J) {
    const int n = static_cast<int>(r.size());
    J.assign(static_cast<size_t>(n) * n, 0.0);
    double dom[9];
    for (int t = 0; t < M.nT(); ++t) {
        tetra_tri_grad(M, r, t, dom);
        for (int s = 0; s < 3; ++s)
            for (int q = 0; q < 3; ++q)
                J[static_cast<size_t>(M.tail[3 * t + s]) * n + M.tail[3 * t + q]] -= dom[3 * s + q];
    }
}

// BI_JAC=fd keeps the central-difference Jacobian, as a check on the
// default, the analytic one. The two differ in the
// last bits and hence may differ in the Newton path and the flips (every certificate is
// checked exactly).
bool use_fd_jac() {
    static const bool fd = [] {
        const char* e = std::getenv("BI_JAC");
        return e && std::string(e) == "fd";
    }();
    return fd;
}
void jac(const FMesh& M, const std::vector<double>& r, std::vector<double>& J, Tetra& T) {
    if (use_fd_jac()) jac_fd(M, r, J, T);
    else jac_an(M, r, J);
}

struct Snap {
    std::vector<int> tail, twin, log;
    std::vector<double> len;
};
Snap snapshot(const FMesh& M) { return {M.tail, M.twin, M.log, M.len}; }
void restore(FMesh& M, const Snap& s) {
    M.tail = s.tail;
    M.twin = s.twin;
    M.log = s.log;
    M.len = s.len;
}

// Solves the deformation on M; returns r and the number of steps; throws StallError / SolveError
std::vector<double> solve_mesh(FMesh& M, long& steps) {
    Tetra T;
    const int nv = M.nv;
    const double Lmax = max_nan(M.len);
    double R0 = Lmax;
    std::vector<double> r, k0, z2, k, F;
    while (true) {
        r.assign(nv, R0);
        try {
            make_convex(M, r, T);
            kappa(M, r, k0, z2, T);
            if (min_nan(z2) > 0 && min_nan(k0) > 0) break;
        } catch (const SolveError&) {
        }
        R0 *= 2;
        if (!(R0 < 1e6 * Lmax)) throw SolveError("no starting radius");
    }
    // The analytic-Jacobian run aims at kappa = 0 (t = 0) directly; a failed step halves dt, so
    // the path is followed as before when the jump does not converge.  BI_JAC=fd starts with
    // 0.25.
    double t = 1.0, dt = use_fd_jac() ? 0.25 : 1.0;
    steps = 0;
    const double eps = std::numeric_limits<double>::epsilon();
    while (t > 0) {
        const double tn = std::max(0.0, t - dt);
        Snap snap = snapshot(M);
        std::vector<double> rs = r;
        bool ok = false;
        double lam_prev = 1.0;
        try {
            for (int it = 0; it < 30; ++it) {
                kappa(M, r, k, z2, T);
                F.resize(nv);
                for (int i = 0; i < nv; ++i) F[i] = k[i] - tn * k0[i];
                const double nF = max_abs_nan(F);
                if (nF < 1e-11) {
                    ok = true;
                    break;
                }
                std::vector<double> J;
                jac(M, r, J, T);
                // max row sum of |J|
                std::vector<double> rows(nv), absrow(nv);
                for (int i = 0; i < nv; ++i) {
                    for (int j = 0; j < nv; ++j) absrow[j] = std::fabs(J[i * nv + j]);
                    rows[i] = pairwise_sum(absrow.data(), nv);
                }
                if (nF < 64 * eps * max_nan(rows) * max_nan(r)) {
                    ok = true;
                    break;
                }
                std::vector<double> mF(nv);
                for (int i = 0; i < nv; ++i) mF[i] = -F[i];
                // At t = 0 every kappa vanishes and J has a near-kernel (rank deficiency 3 on
                // the cases looked at, presumably the translations of the apex); the solve then
                // amplifies the rounding of F along it and the line search stalls.  For the
                // analytic Jacobian solve the Tikhonov system (J^T J + mu^2 I) dr = -J^T F there,
                // mu = 1e-7 max_i sum_j |J_ij| (with 1e-9, an LU solve found the matrix singular on
                // box_1x1x256, presumably because mu^2, about 1e-18 relative to J^T J, is lost in
                // rounding there).  BI_JAC=fd keeps the plain solve; only the
                // path changes, the certificate is checked exactly.
                std::vector<double> dr;
                if (tn == 0 && !use_fd_jac()) {
                    const double mu = 1e-7 * max_nan(rows);
                    std::vector<double> A(static_cast<size_t>(nv) * nv, 0.0), b(nv, 0.0);
                    for (int q = 0; q < nv; ++q) {
                        const double* Jq = &J[static_cast<size_t>(q) * nv];
                        for (int i = 0; i < nv; ++i) {
                            const double a = Jq[i];
                            if (a == 0) continue;
                            b[i] += a * mF[q];
                            double* Ai = &A[static_cast<size_t>(i) * nv];
                            for (int j = 0; j < nv; ++j) Ai[j] += a * Jq[j];
                        }
                    }
                    for (int i = 0; i < nv; ++i) A[static_cast<size_t>(i) * nv + i] += mu * mu;
                    dr = bi_detail::lin_solve(std::move(A), std::move(b));
                } else {
                    dr = bi_detail::lin_solve(std::move(J), std::move(mF));
                }
                double lam = 1.0;
                std::vector<double> rn(nv), k2, z22, G(nv);
                bool found = false;
                while (lam > 1e-3) {
                    for (int i = 0; i < nv; ++i) rn[i] = r[i] + lam * dr[i];
                    if (min_nan(rn) > 0) {
                        kappa(M, rn, k2, z22, T);
                        for (int i = 0; i < nv; ++i) G[i] = k2[i] - tn * k0[i];
                        if (min_nan(z22) > 0 &&
                            max_abs_nan(G) < max_abs_nan(F) * (1 - 0.25 * lam) + 1e-13) {
                            found = true;
                            break;
                        }
                    }
                    lam /= 2;
                }
                if (!found) break;
                // Step control for the jump to kappa = 0: on the cases looked at, most successful
                // jumps start with small lam and lam then grows (or stays at 0.25 for a while),
                // while the jumps that end in failure creep along z2 = 0 with shrinking lam.  Give
                // up such a jump early, as soon as lam decreases, and retry with half of dt.
                // Only the path changes.
                if (tn == 0 && !use_fd_jac() && it > 0 && lam <= 0.25 && lam < lam_prev) break;
                lam_prev = lam;
                r = rn;
                make_convex(M, r, T);
            }
        } catch (const SolveError&) {
            ok = false;
        }
        if (ok) {
            t = tn;
            dt = std::min(dt * 1.5, 0.5);
            steps += 1;
        } else {
            restore(M, snap);
            r = rs;
            dt /= 2;
            if (dt < 1e-6) {
                char buf[96];
                std::snprintf(buf, sizeof buf, "path following stalled at t=%g", t);
                throw StallError(buf, r, t);
            }
        }
    }
    return r;
}

}  // namespace

namespace bi_detail {

std::vector<double> lin_solve(std::vector<double> A, std::vector<double> x) {
    const size_t n = x.size();
    std::vector<double*> row(n);
    for (size_t i = 0; i < n; ++i) row[i] = &A[i * n];
    for (size_t c = 0; c < n; ++c) {
        size_t p = c;
        for (size_t i = c + 1; i < n; ++i)
            if (std::fabs(row[i][c]) > std::fabs(row[p][c])) p = i;
        std::swap(row[c], row[p]);
        std::swap(x[c], x[p]);
        const double* Rc = row[c];
        if (Rc[c] == 0) throw SolveError("Singular matrix");
        for (size_t i = c + 1; i < n; ++i) {
            double* Ri = row[i];
            const double f = Ri[c] / Rc[c];
            if (f == 0) continue;
            for (size_t j = c + 1; j < n; ++j) Ri[j] -= f * Rc[j];
            x[i] -= f * x[c];
        }
    }
    for (size_t c = n; c-- > 0;) {
        for (size_t j = c + 1; j < n; ++j) x[c] -= row[c][j] * x[j];
        x[c] /= row[c][c];
    }
    return x;
}

void ev(acb_t out, const Elem& a, long N, long prec) {
    fmpq_poly_t p;
    fmpq_poly_init(p);
    nf_elem_get_fmpq_poly(p, a.raw(), a.field().nf());
    fmpq_t q, c;
    fmpq_init(q);
    fmpq_init(c);
    fmpq_set_si(q, 2, N);
    arb_t x, num, den;
    arb_init(x);
    arb_init(num);
    arb_init(den);
    acb_t z, cc;
    acb_init(z);
    acb_init(cc);
    arb_set_fmpq(x, q, prec);  // exp_pi_i(2/N)
    acb_set_arb(z, x);
    acb_exp_pi_i(z, z, prec);
    acb_zero(out);
    for (slong k = fmpq_poly_length(p) - 1; k >= 0; --k) {
        fmpq_poly_get_coeff_fmpq(c, p, k);
        acb_mul(out, out, z, prec);
        arb_set_fmpz(num, fmpq_numref(c));
        arb_set_fmpz(den, fmpq_denref(c));
        arb_div(num, num, den, prec);
        acb_set_arb(cc, num);
        acb_add(out, out, cc, prec);
    }
    acb_clear(z);
    acb_clear(cc);
    arb_clear(x);
    arb_clear(num);
    arb_clear(den);
    fmpq_clear(q);
    fmpq_clear(c);
    fmpq_poly_clear(p);
}

std::vector<double> numeric_lengths(const Surface& S, long N, long abs_prec) {
    std::vector<double> L(S.nh());
    acb_t z;
    arb_t m;
    acb_init(z);
    arb_init(m);
    // Twin half-edges have equal exact length, so one evaluation per edge is enough; BI_JAC=fd
    // evaluates both (the rounded midpoints could differ in the last bit).
    const bool both = use_fd_jac();
    for (int h = 0; h < S.nh(); ++h) {
        if (!both && S.twin[h] < h) {
            L[h] = L[S.twin[h]];
            continue;
        }
        ev(z, S.vec(h), N, 80);
        acb_abs(m, z, abs_prec);
        L[h] = arf_get_d(arb_midref(m), ARF_RND_NEAR);  // rounded to double
    }
    acb_clear(z);
    arb_clear(m);
    return L;
}

// Vertex coordinates (accurate, but not bit-for-bit equal to BLAS-based evaluations)
void coordinates(int nv, const std::vector<int>& tail, const std::vector<int>& twin,
                 const std::vector<double>& len, const std::vector<double>& r,
                 std::vector<std::array<double, 3>>& X, double& err) {
    FMesh M;
    M.nv = nv;
    M.tail = tail;
    M.twin = twin;
    M.len = len;
    Tetra T;
    tetra(M, r, T, true);
    const int nT = M.nT();
    using Mat = std::array<V3, 3>;  // rows
    std::vector<Mat> loc(nT), glob(nT);
    std::vector<char> have(nT, 0);
    for (int t = 0; t < nT; ++t)
        for (int s = 0; s < 3; ++s) loc[t][s] = sub3(T.P[t][s], T.A[t]);
    auto cross = [](const V3& a, const V3& b) {
        return V3{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
    };
    // frame columns e1, e2, e3 stored as F[col]
    auto frame = [&](const V3& p, const V3& q) {
        Mat F;
        double np_ = norm3(p);
        V3 e1 = {p[0] / np_, p[1] / np_, p[2] / np_};
        double d = dot3(q, e1);
        V3 e2 = {q[0] - d * e1[0], q[1] - d * e1[1], q[2] - d * e1[2]};
        double n2 = norm3(e2);
        for (auto& x : e2) x /= n2;
        F[0] = e1;
        F[1] = e2;
        F[2] = cross(e1, e2);
        return F;
    };
    // apply Rm = Fd Fs^T to x: Fd (Fs^T x)
    auto apply = [&](const Mat& Fd, const Mat& Fs, const V3& x) {
        V3 c = {dot3(Fs[0], x), dot3(Fs[1], x), dot3(Fs[2], x)};
        V3 y;
        for (int i = 0; i < 3; ++i) y[i] = Fd[0][i] * c[0] + Fd[1][i] * c[1] + Fd[2][i] * c[2];
        return y;
    };
    glob[0] = loc[0];
    have[0] = 1;
    std::vector<int> queue = {0};
    while (!queue.empty()) {
        int t = queue.back();
        queue.pop_back();
        const Mat G = glob[t];
        for (int s = 0; s < 3; ++s) {
            int h = 3 * t + s, o = twin[h], u = o / 3;
            if (have[u]) continue;
            int so = o % 3;
            Mat Fs = frame(loc[u][(so + 1) % 3], loc[u][so]);
            Mat Fd = frame(G[s], G[(s + 1) % 3]);
            Mat cand;
            for (int i = 0; i < 3; ++i) cand[i] = apply(Fd, Fs, loc[u][i]);
            V3 nrm = cross(G[s], G[(s + 1) % 3]);
            if (dot3(nrm, cand[(so + 2) % 3]) * dot3(nrm, G[(s + 2) % 3]) > 0) {
                for (auto& x : Fd[2]) x = -x;
                for (int i = 0; i < 3; ++i) cand[i] = apply(Fd, Fs, loc[u][i]);
            }
            glob[u] = cand;
            have[u] = 1;
            queue.push_back(u);
        }
    }
    X.assign(nv, V3{0, 0, 0});
    std::vector<char> set(nv, 0);
    err = 0.0;
    for (int t = 0; t < nT; ++t)
        for (int s = 0; s < 3; ++s) {
            int v = tail[3 * t + s];
            if (!set[v]) {
                X[v] = glob[t][s];
                set[v] = 1;
            } else {
                err = std::max(err, norm3(sub3(X[v], glob[t][s])));
            }
        }
}

}  // namespace bi_detail

BIResult solve_bi(const Surface& S, long N, const std::vector<long>& tot,
                  const std::vector<double>* len) {
    BIResult R;
    R.prec = 53;
    FMesh M;
    M.nv = S.nv();
    if (static_cast<int>(tot.size()) != M.nv) throw std::invalid_argument("solve_bi: tot size");
    M.tail = S.tail;
    M.twin = S.twin;
    M.len = len ? *len : bi_detail::numeric_lengths(S, N, 53);
    bool have_r = false;
    try {
        R.r = solve_mesh(M, R.steps);
        R.status = BIResult::OK;
        have_r = true;
    } catch (const StallError& e) {
        R.status = BIResult::STALL;
        R.message = e.what();
        R.r = e.r;
        have_r = true;
    } catch (const SolveError& e) {
        R.status = BIResult::FAILED;
        R.message = e.what();
    }
    R.flips = M.log;
    R.final_tail = M.tail;
    if (have_r) bi_detail::coordinates(M.nv, M.tail, M.twin, M.len, R.r, R.X, R.close_err);
    return R;
}

}  // namespace alex
