// finalize, edge_list, refine_positions, gram_rank3, realize_and_verify,
// faces_from_flat_edges, certify, with the two-tier guess of certify_exact.
#include "alex/certify.hpp"

#include <algorithm>
#include <cmath>
#include <set>
#include <stdexcept>
#include <tuple>
#include <unordered_map>

#include <flint/acb.h>
#include <flint/arb_fmpz_poly.h>
#include <flint/arb_mat.h>
#include <flint/fmpq.h>
#include <flint/fmpq_mat.h>
#include <flint/fmpz_poly_factor.h>

#include "alex/recognize.hpp"

namespace alex {

using rec::Arb;
using rec::Fmpz;
using rec::QPoly;
using rec::ZPoly;

namespace {

struct VerifyFail : std::runtime_error {
    using std::runtime_error::runtime_error;
};

[[noreturn]] void fail(const std::string& m) { throw VerifyFail(m); }

// ---- the exact triangulation T (finalize) ----------------------------------------
struct Tri {
    const Field* K;
    int nv, nh;
    std::vector<int> tail, twin;
    std::vector<Elem> L2;
    std::vector<std::array<int, 3>> tri;
};

Tri finalize(const Surface& S) {
    Tri T{&S.field(), S.nv(), S.nh(), S.tail, S.twin, {}, {}};
    for (int h = 0; h < T.nh; ++h)
        if (T.twin[T.twin[h]] != h || T.tail[T.twin[h]] != T.tail[Surface::nxt(h)])
            throw std::logic_error("finalize: half-edge structure");
    T.L2.reserve(T.nh);
    for (int h = 0; h < T.nh; ++h) T.L2.push_back(S.len2(h));
    for (int h = 0; h < T.nh; ++h)
        if (T.L2[h] != T.L2[T.twin[h]]) throw std::logic_error("finalize: twin lengths differ");
    for (int t = 0; t < T.nh / 3; ++t) T.tri.push_back({T.tail[3 * t], T.tail[3 * t + 1], T.tail[3 * t + 2]});
    return T;
}

struct Edge {
    int u, v, h;
};

std::vector<Edge> edge_list(const Tri& T) {
    std::vector<Edge> out;
    std::set<std::pair<int, int>> seen;
    for (int h = 0; h < T.nh; ++h) {
        int u = T.tail[h], v = T.tail[T.twin[h]];
        if (h < T.twin[h]) {
            if (u == v) throw std::logic_error("loop in T");
            if (!seen.insert({std::min(u, v), std::max(u, v)}).second)
                throw std::logic_error("multiple edge in T");
            out.push_back({u, v, h});
        }
    }
    return out;
}

// ---- small arb helpers -----------------------------------------------------------
void real_part(arb_t out, const Field& K, const Elem& x, long prec) {
    acb_t z;
    acb_init(z);
    K.embed(z, x, prec);
    arb_set(out, acb_realref(z));
    acb_clear(z);
}

// p(I) for p in Q[x] (rigorous)
void evalq(arb_t out, const fmpq_poly_t p, const arb_t I, long prec) {
    if (fmpq_poly_is_zero(p)) {
        arb_zero(out);
        return;
    }
    _arb_fmpz_poly_evaluate_arb(out, fmpq_poly_numref(p), fmpq_poly_length(p), I, prec);
    arb_div_fmpz(out, out, fmpq_poly_denref(p), prec);
}

void mulmod(QPoly& out, const QPoly& a, const QPoly& b, const QPoly& f) {
    fmpq_poly_mul(out.v, a.v, b.v);
    fmpq_poly_rem(out.v, out.v, f.v);
}

// g(p) mod f by Horner (certify.compose_mod), g in Z[x]
void compose_mod(QPoly& acc, const ZPoly& g, const QPoly& p, const QPoly& f) {
    fmpq_poly_zero(acc.v);
    Fmpz c;
    QPoly t;
    for (slong i = fmpz_poly_degree(g.v); i >= 0; --i) {
        mulmod(t, acc, p, f);
        fmpz_poly_get_coeff_fmpz(c.v, g.v, i);
        fmpq_poly_add_fmpz(acc.v, t.v, c.v);
    }
    fmpq_poly_rem(acc.v, acc.v, f.v);
}

// ---- refine_positions ------------------------------------------------------------
std::vector<std::array<Arb, 3>> refine_positions(const Tri& T, const std::vector<std::array<double, 3>>& X0in,
                                                 long bits) {
    const int nv = T.nv;
    const auto edges = edge_list(T);
    const int a = T.tri[0][0], b = T.tri[0][1], c = T.tri[0][2];
    // gauge: a at 0, b on the x-axis, c in the xy-plane (doubles)
    std::vector<std::array<double, 3>> X0(nv);
    for (int v = 0; v < nv; ++v)
        for (int d = 0; d < 3; ++d) X0[v][d] = X0in[v][d] - X0in[a][d];
    auto dot = [](const std::array<double, 3>& x, const std::array<double, 3>& y) {
        return x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    };
    std::array<double, 3> e1 = X0[b], e2, e3;
    double nb = std::sqrt(dot(e1, e1));
    for (auto& x : e1) x /= nb;
    double pc = dot(X0[c], e1);
    for (int d = 0; d < 3; ++d) e2[d] = X0[c][d] - pc * e1[d];
    double n2 = std::sqrt(dot(e2, e2));
    for (auto& x : e2) x /= n2;
    e3 = {e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]};
    for (int v = 0; v < nv; ++v) {
        std::array<double, 3> x = X0[v];
        X0[v] = {dot(x, e1), dot(x, e2), dot(x, e3)};
    }
    std::vector<int> col(3 * nv, -1);
    auto fixed = [&](int v, int d) {
        return (v == a) || (v == b && d >= 1) || (v == c && d == 2);
    };
    int n = 0;
    std::vector<std::pair<int, int>> fr;
    for (int v = 0; v < nv; ++v)
        for (int d = 0; d < 3; ++d)
            if (!fixed(v, d)) {
                col[3 * v + d] = n++;
                fr.push_back({v, d});
            }
    if ((int)edges.size() != n || n != 3 * nv - 6) throw std::logic_error("refine: not 3V-6 edges");
    std::vector<Arb> z(n);
    for (int i = 0; i < n; ++i) arb_set_d(z[i].v, X0[fr[i].first][fr[i].second]);
    std::vector<Arb> Tg(n);
    arb_mat_t J, F, dz;
    arb_mat_init(J, n, n);
    arb_mat_init(F, n, 1);
    arb_mat_init(dz, n, 1);
    std::vector<std::array<Arb, 3>> X(nv);
    auto load = [&]() {
        for (int v = 0; v < nv; ++v)
            for (int d = 0; d < 3; ++d) arb_zero(X[v][d].v);
        for (int i = 0; i < n; ++i) arb_set(X[fr[i].first][fr[i].second].v, z[i].v);
    };
    long prec = 120;
    Arb dif[3], acc, t;
    while (true) {
        for (int i = 0; i < n; ++i) real_part(Tg[i].v, *T.K, T.L2[edges[i].h], prec + 20);
        for (int it = 0; it < 3; ++it) {
            load();
            arb_mat_zero(J);
            for (int i = 0; i < n; ++i) {
                const int u = edges[i].u, v = edges[i].v;
                arb_zero(acc.v);
                for (int d = 0; d < 3; ++d) {
                    arb_sub(dif[d].v, X[u][d].v, X[v][d].v, prec);
                    arb_addmul(acc.v, dif[d].v, dif[d].v, prec);
                }
                arb_sub(acc.v, acc.v, Tg[i].v, prec);
                arb_get_mid_arb(arb_mat_entry(F, i, 0), acc.v);
                for (int d = 0; d < 3; ++d) {
                    arb_mul_2exp_si(t.v, dif[d].v, 1);
                    arb_get_mid_arb(t.v, t.v);
                    if (col[3 * u + d] >= 0) arb_add(arb_mat_entry(J, i, col[3 * u + d]), arb_mat_entry(J, i, col[3 * u + d]), t.v, prec);
                    if (col[3 * v + d] >= 0) arb_sub(arb_mat_entry(J, i, col[3 * v + d]), arb_mat_entry(J, i, col[3 * v + d]), t.v, prec);
                }
            }
            arb_mat_approx_solve(dz, J, F, prec);
            for (int i = 0; i < n; ++i) {
                arb_sub(z[i].v, z[i].v, arb_mat_entry(dz, i, 0), prec);
                arb_get_mid_arb(z[i].v, z[i].v);
            }
        }
        if (prec >= bits) break;
        prec = std::min(2 * prec, bits);
    }
    arb_mat_clear(J);
    arb_mat_clear(F);
    arb_mat_clear(dz);
    load();
    return X;
}

// ---- minimal polynomial over Q of x in Q(zeta_N) (Cyc.real_minpoly) ----------------
ZPoly real_minpoly(const Field& K, const Elem& x) {
    const long d = K.degree();
    fmpq_mat_t M;
    fmpq_mat_init(M, d, d);
    Elem basis = K.one();
    const Elem g = K.gen();
    fmpq_t q;
    fmpq_init(q);
    QPoly pv;
    for (long j = 0; j < d; ++j) {
        Elem v = x * basis;
        nf_elem_get_fmpq_poly(pv.v, v.raw(), K.nf());
        for (long i = 0; i < d; ++i) {
            fmpq_poly_get_coeff_fmpq(q, pv.v, i);
            fmpq_set(fmpq_mat_entry(M, i, j), q);
        }
        basis = basis * g;
    }
    fmpq_clear(q);
    QPoly chi;
    fmpq_mat_charpoly(chi.v, M);
    fmpq_mat_clear(M);
    ZPoly z;
    fmpq_poly_get_numerator(z.v, chi.v);
    fmpz_poly_primitive_part(z.v, z.v);
    fmpz_poly_factor_t fac;
    fmpz_poly_factor_init(fac);
    fmpz_poly_factor(fac, z.v);
    if (fac->num != 1) {
        fmpz_poly_factor_clear(fac);
        throw std::logic_error("real_minpoly: charpoly not a power of one irreducible");
    }
    ZPoly out;
    fmpz_poly_set(out.v, fac->p + 0);
    fmpz_poly_factor_clear(fac);
    return out;
}

// ---- isolate ---------------------------------------------------------------------
// Rational interval [l, r] around theta with a sign change of f and f' bounded away from
// 0 on it (a ball I containing [l, r]); then f has exactly one root theta* in [l, r].
void isolate(arb_t I, const QPoly& f, const arb_t theta, long bits, long prec) {
    fmpq_t w, a, l, r, fl, fr;
    fmpq_init(w); fmpq_init(a); fmpq_init(l); fmpq_init(r); fmpq_init(fl); fmpq_init(fr);
    fmpz_one(fmpq_numref(w));
    fmpz_one(fmpq_denref(w));
    fmpz_mul_2exp(fmpq_denref(w), fmpq_denref(w), bits / 2);
    {
        Arb t;
        arb_mul_2exp_si(t.v, theta, bits);
        arf_get_fmpz(fmpq_numref(a), arb_midref(t.v), ARF_RND_FLOOR);
        fmpz_one(fmpq_denref(a));
        fmpz_mul_2exp(fmpq_denref(a), fmpq_denref(a), bits);
        fmpq_canonicalise(a);
    }
    fmpq_sub(l, a, w);
    fmpq_add(r, a, w);
    fmpq_poly_evaluate_fmpq(fl, f.v, l);
    fmpq_poly_evaluate_fmpq(fr, f.v, r);
    const bool change = fmpq_sgn(fl) * fmpq_sgn(fr) < 0;
    Arb L, R;
    arb_set_fmpq(L.v, l, prec);
    arb_set_fmpq(R.v, r, prec);
    arb_union(I, L.v, R.v, prec);
    fmpq_clear(w); fmpq_clear(a); fmpq_clear(l); fmpq_clear(r); fmpq_clear(fl); fmpq_clear(fr);
    if (!change) fail("no sign change");
    QPoly fd;
    fmpq_poly_derivative(fd.v, f.v);
    Arb dv;
    evalq(dv.v, fd.v, I, prec);
    if (arb_contains_zero(dv.v)) fail("derivative may vanish");
}

void orient4(arb_t out, const std::array<Arb, 3>& p, const std::array<Arb, 3>& q,
             const std::array<Arb, 3>& s, const std::array<Arb, 3>& t, long prec) {
    Arb u[3], v[3], w[3], m, acc;
    for (int d = 0; d < 3; ++d) {
        arb_sub(u[d].v, q[d].v, p[d].v, prec);
        arb_sub(v[d].v, s[d].v, p[d].v, prec);
        arb_sub(w[d].v, t[d].v, p[d].v, prec);
    }
    // u0 (v1 w2 - v2 w1) - u1 (v0 w2 - v2 w0) + u2 (v0 w1 - v1 w0)
    arb_zero(acc.v);
    arb_mul(m.v, v[1].v, w[2].v, prec); arb_submul(m.v, v[2].v, w[1].v, prec); arb_addmul(acc.v, u[0].v, m.v, prec);
    arb_mul(m.v, v[0].v, w[2].v, prec); arb_submul(m.v, v[2].v, w[0].v, prec); arb_submul(acc.v, u[1].v, m.v, prec);
    arb_mul(m.v, v[0].v, w[1].v, prec); arb_submul(m.v, v[1].v, w[0].v, prec); arb_addmul(acc.v, u[2].v, m.v, prec);
    arb_swap(out, acc.v);
}

// det of a 3x3 matrix over Q[x]/(f)
QPoly det3(const QPoly (&M)[3][3], const QPoly& f) {
    QPoly a, b, t, acc;
    auto minor = [&](int r0, int c0, int r1, int c1, int r2, int c2, int r3, int c3) {
        QPoly x, y;
        mulmod(x, M[r0][c0], M[r1][c1], f);
        mulmod(y, M[r2][c2], M[r3][c3], f);
        fmpq_poly_sub(x.v, x.v, y.v);
        return x;
    };
    QPoly m0 = minor(1, 1, 2, 2, 1, 2, 2, 1), m1 = minor(1, 0, 2, 2, 1, 2, 2, 0), m2 = minor(1, 0, 2, 1, 1, 1, 2, 0);
    mulmod(t, M[0][0], m0, f);
    fmpq_poly_add(acc.v, acc.v, t.v);
    mulmod(t, M[0][1], m1, f);
    fmpq_poly_sub(acc.v, acc.v, t.v);
    mulmod(t, M[0][2], m2, f);
    fmpq_poly_add(acc.v, acc.v, t.v);
    return acc;
}

// ---- realize_and_verify ----------------------------------------------------------
struct Verified {
    std::set<std::pair<int, int>> zeros;  // (triangle, vertex) on the plane of the triangle
};

Verified realize_and_verify(const Tri& T, const QPoly& fq, const arb_t theta,
                            const std::vector<QPoly>& polys_in, const std::vector<int>& key_of,
                            long s, long prec, arb_t I) {
    const int nv = T.nv;
    const Field& K = *T.K;
    isolate(I, fq, theta, s, prec);
    // identities mod f and values at theta* are unchanged by reducing mod f
    std::vector<QPoly> polys(polys_in.size());
    for (size_t k = 0; k < polys.size(); ++k) fmpq_poly_rem(polys[k].v, polys_in[k].v, fq.v);
    std::vector<Arb> val(polys.size());
    for (size_t k = 0; k < polys.size(); ++k) evalq(val[k].v, polys[k].v, I, prec);
    QPoly zero;
    auto dp = [&](int a, int b) -> const QPoly& {
        if (a == b) return zero;
        return polys[key_of[std::min(a, b) * nv + std::max(a, b)]];
    };
    // (4) edges of T
    struct MinInfo {
        ZPoly g;
        QPoly gq;
        Arb xv, sep;
    };
    std::unordered_map<std::string, MinInfo> mins;
    QPoly comp;
    Arb diff, half;
    for (const Edge& e : edge_list(T)) {
        const Elem& x = T.L2[e.h];
        const std::string kx = x.str();
        auto it = mins.find(kx);
        if (it == mins.end()) {
            MinInfo mi;
            mi.g = real_minpoly(K, x);
            fmpq_poly_set_fmpz_poly(mi.gq.v, mi.g.v);
            real_part(mi.xv.v, K, x, prec);
            const slong dg = mi.g.degree();
            acb_ptr rts = _acb_vec_init(dg);
            arb_fmpz_poly_complex_roots(rts, mi.g.v, 0, prec);
            std::vector<Arb> dist(dg);
            acb_t xz, dd;
            acb_init(xz);
            acb_init(dd);
            acb_set_arb(xz, mi.xv.v);
            for (slong i = 0; i < dg; ++i) {
                acb_sub(dd, rts + i, xz, prec);
                acb_abs(dist[i].v, dd, prec);
            }
            acb_clear(xz);
            acb_clear(dd);
            _acb_vec_clear(rts, dg);
            std::stable_sort(dist.begin(), dist.end(), [](const Arb& p, const Arb& q) {
                return arf_get_d(arb_midref(p.v), ARF_RND_NEAR) < arf_get_d(arb_midref(q.v), ARF_RND_NEAR);
            });
            Arb tiny;
            arb_one(tiny.v);
            arb_mul_2exp_si(tiny.v, tiny.v, -20);
            if (!arb_lt(dist[0].v, tiny.v)) fail("edge length: no root of the minimal polynomial near l^2");
            // separation: min over the other roots of a lower bound of the distance
            // (glue_certify uses dist[1].lower(); the minimum is never larger)
            if (dg > 1) {
                arf_t lo, best;
                arf_init(lo);
                arf_init(best);
                for (slong i = 1; i < dg; ++i) {
                    arb_get_lbound_arf(lo, dist[i].v, prec);
                    if (i == 1 || arf_cmp(lo, best) < 0) arf_set(best, lo);
                }
                arb_set_arf(mi.sep.v, best);
                arf_clear(lo);
                arf_clear(best);
            } else {
                arb_set_ui(mi.sep.v, 1000000000);
            }
            it = mins.emplace(kx, std::move(mi)).first;
        }
        const MinInfo& mi = it->second;
        const QPoly& p = dp(e.u, e.v);
        compose_mod(comp, mi.g, p, fq);
        if (!fmpq_poly_is_zero(comp.v))
            fail("edge length " + std::to_string(e.u) + "," + std::to_string(e.v));
        arb_sub(diff.v, val[key_of[std::min(e.u, e.v) * nv + std::max(e.u, e.v)]].v, mi.xv.v, prec);
        arb_abs(diff.v, diff.v);
        arb_mul_2exp_si(half.v, mi.sep.v, -1);
        if (!arb_lt(diff.v, half.v)) fail("wrong conjugate " + std::to_string(e.u) + "," + std::to_string(e.v));
    }
    // distinct points
    for (int a = 0; a < nv; ++a)
        for (int b = a + 1; b < nv; ++b)
            if (!arb_is_positive(val[key_of[a * nv + b]].v))
                fail("coincide " + std::to_string(a) + "," + std::to_string(b));
    // (5) rank 3, PSD (gram_rank3), origin o = 0
    const int o = 0;
    auto G = [&](int a, int b) {
        QPoly r;
        fmpq_poly_add(r.v, dp(o, a).v, dp(o, b).v);
        fmpq_poly_sub(r.v, r.v, dp(a, b).v);
        fmpq_poly_scalar_div_si(r.v, r.v, 2);
        return r;
    };
    std::vector<int> others;
    for (int a = 1; a < nv; ++a) others.push_back(a);
    auto Gval = [&](arb_t out, int a, int b) {
        QPoly g = G(a, b);
        evalq(out, g.v, I, prec);
    };
    int B[3] = {-1, -1, -1};
    {
        // extend {} by the first vertex that keeps the leading minors certified positive.
        // The Gram rows form a matroid, so this is the lexicographically first basis and
        // it fails only if all points are coplanar (or the precision does not decide).
        arb_mat_t M;
        arb_mat_init(M, 3, 3);
        Arb minor;
        int nb = 0;
        for (int v : others) {
            if (nb == 3) break;
            B[nb] = v;
            for (int c = 0; c <= nb; ++c) {
                Gval(arb_mat_entry(M, nb, c), B[nb], B[c]);
                arb_set(arb_mat_entry(M, c, nb), arb_mat_entry(M, nb, c));
            }
            if (nb == 0) arb_set(minor.v, arb_mat_entry(M, 0, 0));
            else if (nb == 1) {
                arb_mul(minor.v, arb_mat_entry(M, 0, 0), arb_mat_entry(M, 1, 1), prec);
                arb_submul(minor.v, arb_mat_entry(M, 0, 1), arb_mat_entry(M, 1, 0), prec);
            } else arb_mat_det(minor.v, M, prec);
            if (arb_is_positive(minor.v)) ++nb;
        }
        const bool found = nb == 3;
        arb_mat_clear(M);
        if (!found) fail("no positive definite basis triple");
    }
    QPoly GB[3][3];
    for (int r = 0; r < 3; ++r)
        for (int c = 0; c < 3; ++c) {
            GB[r][c] = G(B[r], B[c]);
            fmpq_poly_rem(GB[r][c].v, GB[r][c].v, fq.v);
        }
    const QPoly dB = det3(GB, fq);
    QPoly adj[3][3];
    for (int i = 0; i < 3; ++i)
        for (int j = 0; j < 3; ++j) {
            // adj[i][j] = (-1)^(i+j) det(GB without row j and column i)
            int rr[2], cc[2], nr = 0, nc = 0;
            for (int r = 0; r < 3; ++r)
                if (r != j) rr[nr++] = r;
            for (int c = 0; c < 3; ++c)
                if (c != i) cc[nc++] = c;
            QPoly x, y;
            mulmod(x, GB[rr[0]][cc[0]], GB[rr[1]][cc[1]], fq);
            mulmod(y, GB[rr[0]][cc[1]], GB[rr[1]][cc[0]], fq);
            fmpq_poly_sub(adj[i][j].v, x.v, y.v);
            if ((i + j) % 2) fmpq_poly_neg(adj[i][j].v, adj[i][j].v);
        }
    std::vector<std::array<QPoly, 3>> rowB(nv);
    for (int a : others)
        for (int c = 0; c < 3; ++c) {
            rowB[a][c] = G(a, B[c]);
            fmpq_poly_rem(rowB[a][c].v, rowB[a][c].v, fq.v);
        }
    {
        QPoly t, lhs, rhs;
        for (size_t ia = 0; ia < others.size(); ++ia) {
            const int a = others[ia];
            QPoly ua[3];
            for (int c = 0; c < 3; ++c)
                for (int r = 0; r < 3; ++r) {
                    mulmod(t, rowB[a][r], adj[r][c], fq);
                    fmpq_poly_add(ua[c].v, ua[c].v, t.v);
                }
            for (size_t ib = ia; ib < others.size(); ++ib) {
                const int b = others[ib];
                QPoly gab = G(a, b);
                mulmod(lhs, dB, gab, fq);
                fmpq_poly_zero(rhs.v);
                for (int c = 0; c < 3; ++c) {
                    mulmod(t, ua[c], rowB[b][c], fq);
                    fmpq_poly_add(rhs.v, rhs.v, t.v);
                }
                if (!fmpq_poly_equal(lhs.v, rhs.v)) fail("rank " + std::to_string(a) + "," + std::to_string(b));
            }
        }
    }
    // interval Cholesky of G_BB and coordinates
    std::vector<std::array<Arb, 3>> Y(nv);
    {
        Arb M[3][3];
        for (int r = 0; r < 3; ++r)
            for (int c = 0; c < 3; ++c) Gval(M[r][c].v, B[r], B[c]);
        Arb L11, L21, L31, L22, L32, L33, t;
        arb_sqrt(L11.v, M[0][0].v, prec);
        arb_div(L21.v, M[1][0].v, L11.v, prec);
        arb_div(L31.v, M[2][0].v, L11.v, prec);
        arb_mul(t.v, L21.v, L21.v, prec);
        arb_sub(t.v, M[1][1].v, t.v, prec);
        arb_sqrt(L22.v, t.v, prec);
        arb_mul(t.v, L31.v, L21.v, prec);
        arb_sub(t.v, M[2][1].v, t.v, prec);
        arb_div(L32.v, t.v, L22.v, prec);
        arb_mul(t.v, L31.v, L31.v, prec);
        arb_sub(t.v, M[2][2].v, t.v, prec);
        arb_submul(t.v, L32.v, L32.v, prec);
        arb_sqrt(L33.v, t.v, prec);
        Arb g[3];
        for (int a = 0; a < nv; ++a) {
            if (a == o) continue;  // Y[o] = 0
            for (int c = 0; c < 3; ++c) Gval(g[c].v, a, B[c]);
            arb_div(Y[a][0].v, g[0].v, L11.v, prec);
            arb_submul(g[1].v, L21.v, Y[a][0].v, prec);
            arb_div(Y[a][1].v, g[1].v, L22.v, prec);
            arb_submul(g[2].v, L31.v, Y[a][0].v, prec);
            arb_submul(g[2].v, L32.v, Y[a][1].v, prec);
            arb_div(Y[a][2].v, g[2].v, L33.v, prec);
        }
    }
    // (6) closed supporting planes, one orientation for all triangles
    // gram_det_zero(a, b, c, d): det of the Gram matrix of x_b - x_a, x_c - x_a, x_d - x_a
    // is 0 mod f. It is symmetric in b, c, d, so it is cached on (a, sorted b c d).
    std::map<std::array<int, 4>, bool> gz_cache;
    auto gram_det_zero = [&](int a, int b, int c, int d) {
        std::array<int, 3> bcd = {b, c, d};
        std::sort(bcd.begin(), bcd.end());
        std::array<int, 4> key = {a, bcd[0], bcd[1], bcd[2]};
        auto it = gz_cache.find(key);
        if (it != gz_cache.end()) return it->second;
        QPoly M[3][3];
        for (int i = 0; i < 3; ++i)
            for (int j = 0; j < 3; ++j) {
                const int x = bcd[i], y = bcd[j];
                fmpq_poly_add(M[i][j].v, dp(a, x).v, dp(a, y).v);
                fmpq_poly_sub(M[i][j].v, M[i][j].v, dp(x, y).v);
                fmpq_poly_scalar_div_si(M[i][j].v, M[i][j].v, 2);
            }
        const bool z = fmpq_poly_is_zero(det3(M, fq).v);
        gz_cache.emplace(key, z);
        return z;
    };
    Verified out;
    int sign = 0;
    Arb o3;
    for (int ti = 0; ti < (int)T.tri.size(); ++ti) {
        const auto& tr = T.tri[ti];
        for (int d = 0; d < nv; ++d) {
            if (d == tr[0] || d == tr[1] || d == tr[2]) continue;
            orient4(o3.v, Y[tr[0]], Y[tr[1]], Y[tr[2]], Y[d], prec);
            if (arb_contains_zero(o3.v)) {
                if (!gram_det_zero(tr[0], tr[1], tr[2], d))
                    fail("undecided side " + std::to_string(ti) + "," + std::to_string(d));
                out.zeros.insert({ti, d});
                continue;
            }
            const int sg = arb_is_positive(o3.v) ? 1 : -1;
            if (sign != 0 && sg != sign) fail("both sides " + std::to_string(ti) + "," + std::to_string(d));
            sign = sg;
        }
    }
    return out;
}

std::pair<std::vector<int>, int> faces_from_flat_edges(const Tri& T, const std::set<std::pair<int, int>>& zeros) {
    const int nt = T.nh / 3;
    std::vector<int> par(nt);
    for (int i = 0; i < nt; ++i) par[i] = i;
    auto find = [&](int x) {
        while (par[x] != x) x = par[x] = par[par[x]];
        return x;
    };
    int nflat = 0;
    for (int h = 0; h < T.nh; ++h) {
        const int o = T.twin[h];
        if (h < o) {
            const int opp = T.tail[3 * (o / 3) + (o % 3 + 2) % 3];
            if (zeros.count({h / 3, opp})) {
                ++nflat;
                par[find(h / 3)] = find(o / 3);
            }
        }
    }
    std::map<int, std::set<int>> groups;
    for (int t = 0; t < nt; ++t) groups[find(t)].insert(T.tri[t].begin(), T.tri[t].end());
    std::vector<int> sizes;
    for (auto& kv : groups) sizes.push_back((int)kv.second.size());
    std::sort(sizes.begin(), sizes.end());
    return {sizes, T.nh / 2 - nflat};
}

thread_local cert_test::LastCandidate g_last;

// ---- interval proof for simplicial polyhedra ---------------------------------------
// Checks (a) and (b) of certify.hpp for the approximate coordinates X (exact dyadic numbers,
// zero in the gauge coordinates). Returns "" if both hold, else the failed check; margin is
// the least |determinant| at X.
std::string interval_checks(const Tri& T, const std::vector<std::array<Arb, 3>>& X, long bits, double& margin) {
    const int nv = T.nv;
    const long prec = bits + 64;
    const auto edges = edge_list(T);
    // with three vertices (b) would be empty
    if (nv < 4 || (int)edges.size() != 3 * nv - 6 || (int)X.size() != nv) return "size";
    const int n = 3 * nv - 6;
    const int a = T.tri[0][0], b = T.tri[0][1], c = T.tri[0][2];
    std::vector<int> col(3 * nv, -1);
    int k = 0;
    for (int v = 0; v < nv; ++v)
        for (int d = 0; d < 3; ++d) {
            if (!arb_is_exact(X[v][d].v)) return "coordinates";
            if ((v == a) || (v == b && d >= 1) || (v == c && d == 2)) {
                if (!arb_is_zero(X[v][d].v)) return "gauge";
            } else col[3 * v + d] = k++;
        }
    struct Mat {
        arb_mat_t m;
        Mat(slong r, slong c) { arb_mat_init(m, r, c); }
        ~Mat() { arb_mat_clear(m); }
    };
    Mat J(n, n), Y(n, n), JB(n, n), E(n, n), Id(n, n), F(n, 1), z(n, 1), K(n, 1);
    Arb t, s, l;
    auto jacobian = [&](arb_mat_t M, const std::vector<std::array<Arb, 3>>& P) {
        arb_mat_zero(M);
        for (int i = 0; i < n; ++i) {
            const int u = edges[i].u, v = edges[i].v;
            for (int d = 0; d < 3; ++d) {
                arb_sub(t.v, P[u][d].v, P[v][d].v, prec);
                arb_mul_2exp_si(t.v, t.v, 1);
                if (col[3 * u + d] >= 0) arb_set(arb_mat_entry(M, i, col[3 * u + d]), t.v);
                if (col[3 * v + d] >= 0) arb_neg(arb_mat_entry(M, i, col[3 * v + d]), t.v);
            }
        }
    };
    // Y: any point matrix; the closer to the inverse of the Jacobian at X the better
    jacobian(J.m, X);
    if (!arb_mat_inv(Y.m, J.m, prec)) return "singular";
    arb_mat_get_mid(Y.m, Y.m);
    for (int i = 0; i < n; ++i) {
        const int u = edges[i].u, v = edges[i].v;
        arb_zero(s.v);
        for (int d = 0; d < 3; ++d) {
            arb_sub(t.v, X[u][d].v, X[v][d].v, prec);
            arb_addmul(s.v, t.v, t.v, prec);
        }
        real_part(l.v, *T.K, T.L2[edges[i].h], prec + 20);
        arb_sub(arb_mat_entry(F.m, i, 0), s.v, l.v, prec);
    }
    Arb r;
    arb_one(r.v);
    arb_mul_2exp_si(r.v, r.v, -bits / 2);
    auto B = X;
    for (int v = 0; v < nv; ++v)
        for (int d = 0; d < 3; ++d)
            if (col[3 * v + d] >= 0) arb_add_error(B[v][d].v, r.v);
    // K = (I - Y J(B)) [-r, r]^n - Y F(X), relative to X
    jacobian(JB.m, B);
    arb_mat_mul(E.m, Y.m, JB.m, prec);
    arb_mat_one(Id.m);
    arb_mat_sub(E.m, Id.m, E.m, prec);
    for (int i = 0; i < n; ++i) arb_add_error(arb_mat_entry(z.m, i, 0), r.v);
    arb_mat_mul(K.m, E.m, z.m, prec);
    arb_mat_mul(F.m, Y.m, F.m, prec);
    arb_mat_sub(K.m, K.m, F.m, prec);
    for (int i = 0; i < n; ++i) {
        arb_abs(t.v, arb_mat_entry(K.m, i, 0));
        if (!arb_lt(t.v, r.v)) return "krawczyk";
    }
    margin = HUGE_VAL;
    int sign = 0;
    for (const auto& f : T.tri)
        for (int v = 0; v < nv; ++v) {
            if (v == f[0] || v == f[1] || v == f[2]) continue;
            orient4(t.v, B[f[0]], B[f[1]], B[f[2]], B[v], prec);
            const int q = arb_is_positive(t.v) ? 1 : arb_is_negative(t.v) ? -1 : 0;
            if (q == 0) return "side undecided";
            if (sign != 0 && q != sign) return "both sides";
            sign = q;
            margin = std::min(margin, std::fabs(arf_get_d(arb_midref(t.v), ARF_RND_NEAR)));
        }
    return "";
}

// Is some vertex on the plane of a triangle not containing it, as far as the refined
// coordinates tell (2^-(3 bits/4) against their error of about 2^-bits)? Only used to stop
// early: then (b) will not hold.
bool looks_coplanar(const Tri& T, const std::vector<std::array<Arb, 3>>& X, long bits) {
    Arb t, tol;
    arb_one(tol.v);
    arb_mul_2exp_si(tol.v, tol.v, -3 * bits / 4);
    for (const auto& f : T.tri)
        for (int v = 0; v < T.nv; ++v) {
            if (v == f[0] || v == f[1] || v == f[2]) continue;
            orient4(t.v, X[f[0]], X[f[1]], X[f[2]], X[v], bits + 64);
            arb_get_mid_arb(t.v, t.v);
            arb_abs(t.v, t.v);
            if (arb_lt(t.v, tol.v)) return true;
        }
    return false;
}

std::string arb_decimal(const arb_t x, long prec) {
    Arb m;
    arb_get_mid_arb(m.v, x);
    const long digits = (long)(prec * 0.30103) + 10;
    char* c = arb_get_str(m.v, digits, ARB_STR_NO_RADIUS);
    std::string s(c);
    flint_free(c);
    return s;
}

std::vector<std::string> qpoly_strings(const fmpq_poly_t p) {
    std::vector<std::string> out;
    fmpq_t c;
    fmpq_init(c);
    for (slong i = 0; i < fmpq_poly_length(p); ++i) {
        fmpq_poly_get_coeff_fmpq(c, p, i);
        char* s = fmpq_get_str(nullptr, 10, c);
        out.emplace_back(s);
        flint_free(s);
    }
    fmpq_clear(c);
    return out;
}

void parse_qpoly(QPoly& p, const std::vector<std::string>& c) {
    fmpq_t q;
    fmpq_init(q);
    fmpq_poly_zero(p.v);
    for (size_t k = 0; k < c.size(); ++k) {
        if (fmpq_set_str(q, c[k].c_str(), 10) != 0) throw std::invalid_argument("bad rational " + c[k]);
        fmpq_canonicalise(q);
        fmpq_poly_set_coeff_fmpq(p.v, (slong)k, q);
    }
    fmpq_clear(q);
}

}  // namespace

CertResult certify_exact(const Surface& E, long /*N*/, const std::vector<long>& /*tot*/,
                         const std::vector<std::array<double, 3>>& X0,
                         std::chrono::steady_clock::time_point deadline, long smax) {
    const Tri T = finalize(E);
    const int nv = T.nv;
    CertResult R;
    for (long s = 256; s <= smax; s *= 2) {
        if (std::chrono::steady_clock::now() > deadline) {
            R.status = "gave-up";
            R.reason = "time budget";
            return R;
        }
        const long prec = s + 64;
        auto X = refine_positions(T, X0, s + 64);
        std::vector<Arb> reps;
        std::vector<int> key_of(nv * nv, -1);
        {
            Arb tol, v, t, dlt;
            arb_one(tol.v);
            arb_mul_2exp_si(tol.v, tol.v, -(s / 2));
            for (int a = 0; a < nv; ++a)
                for (int c = a + 1; c < nv; ++c) {
                    arb_zero(v.v);
                    for (int d = 0; d < 3; ++d) {
                        arb_sub(t.v, X[a][d].v, X[c][d].v, prec);
                        arb_addmul(v.v, t.v, t.v, prec);
                    }
                    int k = -1;
                    for (size_t i = 0; i < reps.size() && k < 0; ++i) {
                        arb_sub(dlt.v, reps[i].v, v.v, prec);
                        arb_abs(dlt.v, dlt.v);
                        if (arb_lt(dlt.v, tol.v)) k = (int)i;
                    }
                    if (k < 0) {
                        k = (int)reps.size();
                        reps.push_back(v);
                    }
                    key_of[a * nv + c] = k;
                }
        }
        bool certified = false;
        for (int tier = 0; tier < 2 && !certified; ++tier) {
            rec::Guess g;
            bool ok;
            try {
                ok = tier == 0 ? rec::hguess(reps, s, prec, g) : rec::guess(reps, s, prec, g, &deadline);
            } catch (const rec::Timeout&) {
                R.tries.push_back(std::to_string(s) + " " + std::to_string(tier) + " time budget");
                R.status = "gave-up";
                R.reason = "time budget";
                return R;
            }
            std::string status = "guess-failed";
            if (ok) {
                QPoly fq;
                fmpq_poly_set_fmpz_poly(fq.v, g.f.v);
                Arb I;
                try {
                    Verified V = realize_and_verify(T, fq, g.theta.v, g.polys, key_of, s, prec, I.v);
                    status = "certified";
                    certified = true;
                    auto fe = faces_from_flat_edges(T, V.zeros);
                    R.status = status;
                    R.s = s;
                    R.minpoly = rec::coeff_strings(g.f.v);
                    R.field_degree = g.f.degree();
                    R.face_sizes = fe.first;
                    R.n_edges = fe.second;
                    Arb dv;
                    for (int a = 0; a < nv; ++a)
                        for (int c = a + 1; c < nv; ++c) {
                            evalq(dv.v, g.polys[key_of[a * nv + c]].v, I.v, prec);
                            R.D[{a, c}] = arf_get_d(arb_midref(dv.v), ARF_RND_NEAR);
                        }
                    g_last.f = R.minpoly;
                    g_last.theta = arb_decimal(g.theta.v, prec);
                    g_last.polys.clear();
                    for (auto& p : g.polys) g_last.polys.push_back(qpoly_strings(p.v));
                    g_last.key_of = key_of;
                    g_last.s = s;
                } catch (const VerifyFail& e) {
                    status = std::string("verify-failed ") + std::string(e.what()).substr(0, 60);
                }
            }
            R.tries.push_back(std::to_string(s) + " " + std::to_string(tier) + " " + status);
        }
        if (certified) return R;
    }
    R.status = "gave-up";
    return R;
}

IntervalResult certify_interval(const Surface& E, const std::vector<std::array<double, 3>>& X0,
                                std::chrono::steady_clock::time_point deadline) {
    const Tri T = finalize(E);
    const int nv = T.nv;
    IntervalResult R;
    R.status = "gave-up";
    const auto edges = edge_list(T);
    if (nv < 4) return R;
    for (long bits = 128; bits <= 1024; bits *= 2) {
        if (std::chrono::steady_clock::now() > deadline) return R;
        auto X = refine_positions(T, X0, bits);
        if (looks_coplanar(T, X, bits)) {
            R.status = "coplanar";
            return R;
        }
        // multiples of 2^-bits, written out as integers
        std::vector<std::array<std::string, 3>> xs(nv);
        Fmpz z;
        for (int v = 0; v < nv; ++v)
            for (int d = 0; d < 3; ++d) {
                if (!arf_is_finite(arb_midref(X[v][d].v))) return R;
                arb_mul_2exp_si(X[v][d].v, X[v][d].v, bits);
                arf_get_fmpz(z.v, arb_midref(X[v][d].v), ARF_RND_NEAR);
                char* c = fmpz_get_str(nullptr, 10, z.v);
                xs[v][d] = c;
                flint_free(c);
                arb_set_fmpz(X[v][d].v, z.v);
                arb_mul_2exp_si(X[v][d].v, X[v][d].v, -bits);
            }
        double margin = 0;
        const std::string bad = interval_checks(T, X, bits, margin);
        if (bad == "both sides") return R;
        if (!bad.empty()) continue;
        R.status = "certified";
        R.cert.bits = bits;
        R.cert.tri = T.tri;
        R.cert.x = std::move(xs);
        R.cert.margin = margin;
        QPoly p;
        for (const Edge& e : edges) {
            nf_elem_get_fmpq_poly(p.v, T.L2[e.h].raw(), T.K->nf());
            R.cert.edges.push_back({e.u, e.v, qpoly_strings(p.v)});
        }
        R.face_sizes.assign(T.tri.size(), 3);
        R.n_edges = (int)edges.size();
        Arb s, t;
        for (int a = 0; a < nv; ++a)
            for (int c = a + 1; c < nv; ++c) {
                arb_zero(s.v);
                for (int d = 0; d < 3; ++d) {
                    arb_sub(t.v, X[a][d].v, X[c][d].v, bits + 64);
                    arb_addmul(s.v, t.v, t.v, bits + 64);
                }
                R.D[{a, c}] = arf_get_d(arb_midref(s.v), ARF_RND_NEAR);
            }
        return R;
    }
    return R;
}

namespace cert_test {

std::string verify_interval(const Surface& E, const IntervalCert& cert) {
    const Tri T = finalize(E);
    std::vector<std::array<Arb, 3>> X(cert.x.size());
    Fmpz z;
    for (size_t v = 0; v < X.size(); ++v)
        for (int d = 0; d < 3; ++d) {
            if (fmpz_set_str(z.v, cert.x[v][d].c_str(), 10) != 0) throw std::invalid_argument("bad integer");
            arb_set_fmpz(X[v][d].v, z.v);
            arb_mul_2exp_si(X[v][d].v, X[v][d].v, -cert.bits);
        }
    double margin;
    return interval_checks(T, X, cert.bits, margin);
}

std::string verify_candidate(const Surface& E, const std::vector<std::string>& f,
                             const std::string& theta,
                             const std::vector<std::vector<std::string>>& polys,
                             const std::vector<int>& key_of, long s) {
    const Tri T = finalize(E);
    const long prec = s + 64;
    QPoly fq;
    parse_qpoly(fq, f);
    std::vector<QPoly> ps(polys.size());
    for (size_t k = 0; k < polys.size(); ++k) parse_qpoly(ps[k], polys[k]);
    Arb th, I;
    if (arb_set_str(th.v, theta.c_str(), prec) != 0) throw std::invalid_argument("bad theta");
    try {
        realize_and_verify(T, fq, th.v, ps, key_of, s, prec, I.v);
    } catch (const VerifyFail& e) {
        return e.what();
    }
    return "";
}

const LastCandidate& last_candidate() { return g_last; }

}  // namespace cert_test

}  // namespace alex
