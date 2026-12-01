// detect_flat and certify_flat. See alex/flat.hpp.
//
// Floats. The shortest-path search of detect_flat orders its heap by a float distance computed with a fixed
// evaluation order (complex products with fused multiply-adds, libm hypot and pow), so
// that the order of the shortest paths, and hence of the bisecting loops, is reproducible.
// This file is compiled with -ffp-contract=off so that no other
// contraction changes those floats. Floats never decide a predicate.
#include "alex/flat.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <set>
#include <sstream>
#include <utility>

#include <flint/acb.h>
#include <flint/arb.h>
#include <flint/arf.h>
#include <flint/fmpq.h>
#include <flint/fmpq_poly.h>

namespace alex {

namespace {

// ---- assertions ------------------------------------------------------------

struct AssertFail : std::runtime_error {
    using std::runtime_error::runtime_error;
};
inline void req(bool c, const std::string& msg) {
    if (!c) throw AssertFail(msg);
}

inline int nxt(int h) { return Surface::nxt(h); }
inline int prv(int h) { return Surface::prv(h); }

// ---- floats with a fixed evaluation order ----------------------------------------------

struct C2 {
    double re = 0.0, im = 0.0;
};
// complex product with fused multiply-adds (fixed evaluation order)
inline C2 cmul(C2 a, C2 b) { return {std::fma(a.re, b.re, -(a.im * b.im)), std::fma(a.re, b.im, a.im * b.re)}; }
inline C2 csub(C2 a, C2 b) { return {a.re - b.re, a.im - b.im}; }
inline C2 cadd(C2 a, C2 b) { return {a.re + b.re, a.im + b.im}; }

double (*volatile pow_fn)(double, double) = ::pow;      // float ** float
double (*volatile hypot_fn)(double, double) = ::hypot;  // abs(complex)

inline double cabs(C2 a) { return hypot_fn(a.re, a.im); }

// float(fmpq): correctly rounded
double q_to_double(const fmpq_t q) {
    arf_t a, b;
    arf_init(a);
    arf_init(b);
    arf_set_fmpz(a, fmpq_numref(q));
    arf_set_fmpz(b, fmpq_denref(q));
    arf_div(a, a, b, 53, ARF_RND_NEAR);
    double d = arf_get_d(a, ARF_RND_NEAR);
    arf_clear(a);
    arf_clear(b);
    return d;
}

struct QPoly {
    fmpq_poly_t p;
    QPoly() { fmpq_poly_init(p); }
    ~QPoly() { fmpq_poly_clear(p); }
    QPoly(const QPoly&) = delete;
    QPoly& operator=(const QPoly&) = delete;
};

// String form of an fmpq_poly: "5/7*x^3 + 3*x^2 + (-1/2)"
std::string poly_str(const Elem& a) {
    QPoly P;
    nf_elem_get_fmpq_poly(P.p, a.raw(), a.field().nf());
    const long len = fmpq_poly_length(P.p);
    if (len == 0) return "0";
    std::string out;
    fmpq_t c;
    fmpq_init(c);
    for (long k = len - 1; k >= 0; --k) {
        fmpq_poly_get_coeff_fmpq(c, P.p, k);
        if (fmpq_is_zero(c)) continue;
        char* s = fmpq_get_str(nullptr, 10, c);
        std::string cs(s);
        flint_free(s);
        if (fmpq_sgn(c) < 0) cs = "(" + cs + ")";
        std::string term;
        if (k == 0)
            term = cs;
        else {
            std::string mono = k == 1 ? "x" : "x^" + std::to_string(k);
            term = fmpq_is_one(c) ? mono : cs + "*" + mono;
        }
        if (!out.empty()) out += " + ";
        out += term;
    }
    fmpq_clear(c);
    return out;
}

std::string json_str(const std::string& s) {
    std::string o = "\"";
    for (char ch : s) {
        if (ch == '"' || ch == '\\') o += '\\';
        o += ch;
    }
    return o + "\"";
}

template <class T, class F>
std::string json_list(const std::vector<T>& v, F f) {
    std::string o = "[";
    for (std::size_t i = 0; i < v.size(); ++i) o += (i ? ", " : "") + f(v[i]);
    return o + "]";
}

// ---- the field context ------------------------------------------------------------

long pmod(long r, long n) {
    r %= n;
    return r < 0 ? r + n : r;
}

class Ctx {
public:
    Ctx(const Field& K_, long N_) : K(K_), N(N_), zero(K_.zero()), one(K_.one()), half(K_.from_rational("1/2")),
                                    quarter(K_.from_rational("1/4")) {
        if (N < 1) throw std::invalid_argument("N must be positive");
        zp.push_back(one);
        const Elem g = K.gen();
        for (long k = 1; k < N; ++k) zp.push_back(zp.back() * g);
        if (zp.back() * g != one) throw std::invalid_argument("the generator is not an N-th root of unity");
        acb_t t;
        acb_init(t);
        ev(t, zeta(1), 64);
        zf = {arf_get_d(arb_midref(acb_realref(t)), ARF_RND_NEAR), arf_get_d(arb_midref(acb_imagref(t)), ARF_RND_NEAR)};
        acb_clear(t);
    }
    const Elem& zeta(long k) const { return zp[pmod(k, N)]; }

    // Cyc.ev: Horner in acb at precision prec, zeta = exp(pi i 2/N)
    void ev(acb_t out, const Elem& a, long prec) const {
        acb_t z, c;
        acb_init(z);
        acb_init(c);
        fmpq_t q;
        fmpq_init(q);
        fmpq_set_si(q, 2, N);
        acb_set_fmpq(z, q, prec);
        acb_exp_pi_i(z, z, prec);
        QPoly P;
        nf_elem_get_fmpq_poly(P.p, a.raw(), K.nf());
        arb_t den;
        arb_init(den);
        acb_zero(out);
        for (long k = fmpq_poly_length(P.p) - 1; k >= 0; --k) {
            fmpq_poly_get_coeff_fmpq(q, P.p, k);
            acb_mul(out, out, z, prec);
            acb_zero(c);
            arb_set_fmpz(acb_realref(c), fmpq_numref(q));
            arb_set_fmpz(den, fmpq_denref(q));
            arb_div(acb_realref(c), acb_realref(c), den, prec);
            acb_add(out, out, c, prec);
        }
        arb_clear(den);
        fmpq_clear(q);
        acb_clear(z);
        acb_clear(c);
    }

    // flatrim._fl: float value (search order and the keep-filter only)
    C2 fl(const Elem& a) const {
        QPoly P;
        nf_elem_get_fmpq_poly(P.p, a.raw(), K.nf());
        C2 acc;
        fmpq_t q;
        fmpq_init(q);
        for (long k = fmpq_poly_length(P.p) - 1; k >= 0; --k) {
            fmpq_poly_get_coeff_fmpq(q, P.p, k);
            acc = cmul(acc, zf);
            acc.re = acc.re + q_to_double(q);
            acc.im = acc.im + 0.0;
        }
        fmpq_clear(q);
        return acc;
    }

    double ev_re_double(const Elem& a) const {  // float(K.ev(a, 64).real)
        acb_t t;
        acb_init(t);
        ev(t, a, 64);
        double d = arf_get_d(arb_midref(acb_realref(t)), ARF_RND_NEAR);
        acb_clear(t);
        return d;
    }
    // float(abs(K.ev(a, 64))). The absolute value is taken at a fixed precision of 128
    // bits. Informational float only.
    double ev_abs_double(const Elem& a) const {
        acb_t t;
        arb_t r;
        acb_init(t);
        arb_init(r);
        ev(t, a, 64);
        acb_abs(r, t, 128);
        double d = arf_get_d(arb_midref(r), ARF_RND_NEAR);
        arb_clear(r);
        acb_clear(t);
        return d;
    }

    const Field& K;
    long N;
    std::vector<Elem> zp;
    C2 zf;
    Elem zero, one, half, quarter;
};

// exact sign predicates (flatrim._sign_im, _cr, sign_real)
inline int cr(const Elem& x, const Elem& y) { return sign_im(x.conj() * y); }
inline int sgn(const Elem& x) {
    if (!x.is_real()) throw AssertFail("not real");
    return sign(x);
}
inline Elem n2(const Elem& z) { return z * z.conj(); }

// ---- the triangulation (tail / twin / pos lists) -------------------------

struct Tri {
    const Ctx* C;
    std::vector<int> tail, twin;
    std::vector<Elem> pos;
    std::vector<int> rk;  // vec(h) = zeta^rk[h] * (-vec(twin h)), found from the positions
    std::vector<C2> pf;   // float positions (cache of _fl(pos[h]))

    Tri(const Ctx& c, const Surface& S) : C(&c), tail(S.tail), twin(S.twin), pos(S.pos) {
        rk.assign(nh(), 0);
        pf.resize(nh());
        for (int h = 0; h < nh(); ++h) {
            set_rk(h);
            pf[h] = C->fl(pos[h]);
        }
    }
    int nh() const { return static_cast<int>(tail.size()); }
    Elem vec(int h) const { return pos[nxt(h)] - pos[h]; }
    // the root of unity r with vec(h) = r * (-vec(twin h))
    const Elem& rot(int h) const { return C->zp[rk[h]]; }
    void set_rk(int h) {
        const Elem u = vec(h), w = pos[twin[h]] - pos[nxt(twin[h])];
        for (long k = 0; k < C->N; ++k)
            if (u == C->zp[k] * w) {
                rk[h] = static_cast<int>(k);
                return;
            }
        throw AssertFail("no rotation");
    }
};

// _turn: the next corner ccw around tail[g], with d re-expressed in its chart
void turn(const Tri& T, int& g, Elem& d) {
    const int g2 = T.twin[prv(g)];
    d = T.rot(g2) * d;
    g = g2;
}

bool in_corner(const Tri& T, int g, const Elem& d) {
    const Elem a = T.vec(g), b = T.pos[prv(g)] - T.pos[g];
    return cr(a, d) >= 0 && cr(d, b) > 0;
}

void locate(const Tri& T, int& g, Elem& d) {
    for (int i = 0; i <= T.nh(); ++i) {
        if (in_corner(T, g, d)) return;
        turn(T, g, d);
    }
    throw AssertFail("direction not found around the vertex");
}

// _cross_into for one point: chart of e's triangle -> chart of twin[e]'s triangle
inline Elem cross_pt(const Tri& T, int e, const Elem& z) {
    const int o = T.twin[e];
    return T.pos[o] + T.rot(o) * (z - T.pos[nxt(e)]);
}

struct TraceRes {
    bool edge = false;
    int g = -1;                // edge: the half-edge
    std::vector<int> crossed;  // path
    int end = -1;
    Elem back;
    explicit TraceRes(const Field& K) : back(K.zero()) {}
};

TraceRes trace(const Tri& T, int g, const Elem& d, int maxsteps = 100000) {
    TraceRes R(T.C->K);
    const Elem a = T.vec(g);
    if (cr(a, d) == 0) {
        req(d == a, "segment along an edge does not end at its vertex");
        R.edge = true;
        R.g = g;
        return R;
    }
    Elem A = T.pos[g], B = T.pos[g] + d;
    int e = nxt(g);
    req(orient(T.pos[e], T.pos[nxt(e)], B) < 0, "segment ends inside a triangle");
    for (int step = 0; step < maxsteps; ++step) {
        R.crossed.push_back(e);
        const int o = T.twin[e];
        A = cross_pt(T, e, A);
        B = cross_pt(T, e, B);
        const Elem& r = T.pos[prv(o)];
        const int s = orient(A, B, r);
        if (s == 0) {
            req(B == r, "segment meets a cone point in its interior");
            R.end = prv(o);
            R.back = A - r;
            return R;
        }
        const int x = s > 0 ? nxt(o) : prv(o);
        req(orient(T.pos[x], T.pos[nxt(x)], B) < 0, "segment ends off a vertex");
        e = x;
    }
    throw AssertFail("segment too long");
}

// ---- shortest paths ------------------------------------------------------------------

// _edge_dist: float distance from A to the segment of edge x (search order only)
double edge_dist(const Tri& T, int x, C2 Af) {
    const C2 p = csub(T.pf[x], Af), q = csub(T.pf[nxt(x)], Af);
    const C2 u = csub(q, p);
    const C2 pc{p.re, -p.im};
    const double den = std::max(pow_fn(cabs(u), 2.0), 1e-300);
    double t = -(cmul(pc, u).re) / den;
    t = std::max(t, 0.0);  // clamp to [0, 1] (zero signs do not matter here)
    t = std::min(t, 1.0);
    return cabs(cadd(p, cmul(C2{t, 0.0}, u)));
}

// far: exact, the squared distance from A to the closed segment of edge x is > D2
bool far(const Tri& T, int x, const Elem& A, C2 Af, const Elem& D2, double D2f) {
    if (pow_fn(edge_dist(T, x, Af), 2.0) < D2f * (1 - 1e-6)) return false;
    const Ctx& C = *T.C;
    const Elem p = T.pos[x] - A, q = T.pos[nxt(x)] - A;
    const Elem u = q - p;
    const Elem uu = n2(u);
    const Elem w = p.conj() * u;
    const Elem re = (w + w.conj()) * C.half;
    if (sign(re) <= 0 && sign(-re - uu) <= 0) {
        const Elem dw = w - w.conj();
        const Elem im2 = -(dw * dw) * C.quarter;
        return sign(im2 - D2 * uu) > 0;
    }
    return sign(n2(p) - D2) > 0 && sign(n2(q) - D2) > 0;
}

struct Found {
    int w, g;
    Elem d, L2;
};

struct Wedge {
    double key;
    long cnt;
    int e, g;
    Elem A, lo, hi, Rt;
};
struct WedgeLess {  // min-heap on (key, cnt) as heapq on tuples
    bool operator()(const Wedge& a, const Wedge& b) const {
        if (a.key != b.key) return a.key > b.key;
        return a.cnt > b.cnt;
    }
};

std::vector<Found> geodesics(const Tri& T, int v, int nv, long maxpush = 1000000) {
    const Ctx& C = *T.C;
    std::vector<int> best_idx(nv, -1);  // index into found of the current best, per target
    std::vector<int> best_order;        // targets in order of first insertion (dict order)
    std::vector<Elem> best;             // by target (valid where best_idx >= 0)
    best.assign(nv, C.zero);
    std::vector<Found> found;
    std::vector<Wedge> heap;
    long cnt = 0;
    bool cache_ok = false;
    Elem cacheD2 = C.zero;
    double cacheD2f = 0.0;

    auto record = [&](int w, int g, Elem d) {
        Elem L2 = n2(d);
        const bool better = best_idx[w] < 0 || sgn(L2 - best[w]) < 0;
        found.push_back({w, g, std::move(d), L2});
        if (better) {
            if (best_idx[w] < 0) best_order.push_back(w);
            best_idx[w] = static_cast<int>(found.size()) - 1;
            best[w] = std::move(L2);
            cache_ok = false;
        }
    };
    auto bound = [&]() -> bool {
        if (static_cast<int>(best_order.size()) < nv - 1) return false;
        if (!cache_ok) {
            bool have = false;
            for (int w : best_order) {
                if (!have || sgn(best[w] - cacheD2) > 0) {
                    cacheD2 = best[w];
                    have = true;
                }
            }
            cacheD2f = C.fl(cacheD2).re;
            cache_ok = true;
        }
        return true;
    };
    auto push = [&](double key, int e, int g, Elem A, Elem lo, Elem hi, Elem Rt) {
        heap.push_back(Wedge{key, cnt, e, g, std::move(A), std::move(lo), std::move(hi), std::move(Rt)});
        std::push_heap(heap.begin(), heap.end(), WedgeLess{});
        ++cnt;
    };

    for (int g = 0; g < T.nh(); ++g) {
        if (T.tail[g] != v) continue;
        Elem a = T.vec(g), b = T.pos[prv(g)] - T.pos[g];
        const int w = T.tail[nxt(g)];
        if (w != v) record(w, g, a);
        push(0.0, nxt(g), g, T.pos[g], std::move(a), std::move(b), C.zeta(0));
    }
    while (!heap.empty()) {
        std::pop_heap(heap.begin(), heap.end(), WedgeLess{});
        Wedge W = std::move(heap.back());
        heap.pop_back();
        if (bound() && far(T, W.e, W.A, C.fl(W.A), cacheD2, cacheD2f)) continue;
        req(cnt < maxpush, "geodesic search too large");
        const int e = W.e;
        const int o = T.twin[e];
        const Elem& R = T.rot(o);
        Elem A2 = cross_pt(T, e, W.A);
        Elem lo2 = R * W.lo, hi2 = R * W.hi, Rt2 = R * W.Rt;
        const Elem& r = T.pos[prv(o)];
        Elem dr = r - A2;
        const int cl = cr(lo2, dr), ch = cr(dr, hi2);
        struct Sub {
            int x;
            Elem l, h;
        };
        std::vector<Sub> subs;
        if (cl > 0 && ch > 0) {
            const int w = T.tail[prv(o)];
            if (w != v) record(w, W.g, Rt2.conj() * dr);
            subs.push_back({nxt(o), lo2, dr});
            subs.push_back({prv(o), dr, hi2});
        } else if (cl <= 0) {
            subs.push_back({prv(o), lo2, hi2});
        } else {
            subs.push_back({nxt(o), lo2, hi2});
        }
        const bool have = bound();
        const C2 A2f = C.fl(A2);
        for (auto& s : subs) {
            if (have && far(T, s.x, A2, A2f, cacheD2, cacheD2f)) continue;
            push(edge_dist(T, s.x, A2f), s.x, W.g, A2, std::move(s.l), std::move(s.h), Rt2);
        }
    }
    req(static_cast<int>(best_order.size()) == nv - 1, "some vertex not reached");
    std::vector<Found> out;
    for (auto& f : found)
        if (f.L2 == best[f.w]) out.push_back(std::move(f));
    return out;
}

// ---- rim segments and bisecting loops ---------------------------------------------

struct Seg {
    int v, g, w, ge;
    Elem d, de, L;
};

bool bisects(const Tri& T, int gout, const Elem& dout, int gback, const Elem& dback, long tot) {
    const Ctx& C = *T.C;
    int g = gout, steps = 0;
    Elem R = C.zeta(0);
    while (!(g == gback && (steps > 0 || cr(dout, dback) >= 0))) {
        const int g2 = T.twin[prv(g)];
        R = T.rot(g2) * R;
        g = g2;
        ++steps;
        req(steps <= T.nh() + 1, "");
    }
    const Elem x = R.conj() * dback * dout.conj();  // ~ exp(i angle)
    const Elem y = x * x * C.zeta(-tot);
    return y == y.conj() && sgn(y) > 0;
}

std::vector<std::vector<Seg>> rim_segments(const Tri& T, int nv) {
    std::vector<std::vector<Seg>> segs(nv);
    for (int v = 0; v < nv; ++v) {
        for (auto& f : geodesics(T, v, nv)) {
            int g = f.g;
            Elem d = f.d;
            locate(T, g, d);
            TraceRes res = trace(T, g, d);
            int ge;
            Elem de = T.C->zero;
            if (res.edge) {
                ge = T.twin[g];
                de = T.vec(ge);
            } else {
                ge = res.end;
                de = res.back;
            }
            locate(T, ge, de);
            req(T.tail[ge] == f.w, "");
            segs[v].push_back(Seg{v, g, f.w, ge, std::move(d), std::move(de), f.L2});
        }
    }
    return segs;
}

// all bisecting loops through all nv vertices starting at vertex 0, in a fixed order;
// visit(loop) returns true to stop
void bisecting_loops(const Tri& T, int nv, const std::vector<long>& tot, const std::vector<std::vector<Seg>>& segs,
                     const std::function<bool(const std::vector<const Seg*>&)>& visit) {
    std::vector<const Seg*> path;
    std::vector<char> seen(nv, 0);
    std::function<bool()> dfs = [&]() -> bool {
        const Seg& s = *path.back();
        const int w = s.w;
        for (const Seg& s2 : segs[w]) {
            if (!bisects(T, s2.g, s2.d, s.ge, s.de, tot[w])) continue;
            if (s2.w == 0) {
                if (static_cast<int>(path.size()) + 1 == nv &&
                    bisects(T, path[0]->g, path[0]->d, s2.ge, s2.de, tot[0])) {
                    path.push_back(&s2);
                    const bool stop = visit(path);
                    path.pop_back();
                    if (stop) return true;
                }
            } else if (!seen[s2.w]) {
                seen[s2.w] = 1;
                path.push_back(&s2);
                const bool stop = dfs();
                path.pop_back();
                seen[s2.w] = 0;
                if (stop) return true;
            }
        }
        return false;
    };
    for (const Seg& s : segs[0]) {
        std::fill(seen.begin(), seen.end(), 0);
        seen[0] = 1;
        seen[s.w] = 1;
        path.assign(1, &s);
        if (dfs()) return;
    }
}

// ---- certify_rim ------------------------------------------------------------------

struct Key {
    int j;
    Elem s;
};
inline bool key_eq(const Key& a, const Key& b) { return a.j == b.j && a.s == b.s; }
inline bool key_lt(const Key& a, const Key& b) {
    if (a.j != b.j) return a.j < b.j;
    return sgn(b.s - a.s) > 0;
}
struct Piece {
    int t;
    Key k0, k1;
};

struct ChordRes {
    bool edge = false;
    int g = -1;
    std::vector<Piece> pieces;
    std::vector<std::pair<int, Elem>> points;  // (undirected edge, s)
    int end = -1;
};

// _ratio_im: Im(z1) / Im(z2) as an element of K
inline Elem ratio_im(const Elem& z1, const Elem& z2) { return (z1 - z1.conj()) / (z2 - z2.conj()); }

ChordRes chords(const Tri& T, int g, const Elem& d) {
    const Ctx& C = *T.C;
    ChordRes R;
    const Elem a = T.vec(g);
    if (cr(a, d) == 0) {
        req(d == a, "segment along an edge does not end at its vertex");
        R.edge = true;
        R.g = g;
        return R;
    }
    Elem A = T.pos[g], B = T.pos[g] + d;
    int t = g / 3;
    Key key{g % 3, C.zero};
    int e = nxt(g);
    req(orient(T.pos[e], T.pos[nxt(e)], B) < 0, "segment ends inside a triangle");
    for (int step = 0; step < 100000; ++step) {
        const Elem u = T.vec(e);
        const Elem BA = (B - A).conj();
        Elem sp = ratio_im(BA * (A - T.pos[e]), BA * u);
        req(sgn(sp) > 0 && sgn(C.one - sp) > 0, "");
        R.pieces.push_back(Piece{t, key, Key{e % 3, sp}});
        int o = T.twin[e];
        if (e < o)
            R.points.emplace_back(e, sp);
        else
            R.points.emplace_back(o, C.one - sp);
        A = cross_pt(T, e, A);
        B = cross_pt(T, e, B);
        t = o / 3;
        key = Key{o % 3, C.one - sp};
        const Elem& r = T.pos[prv(o)];
        const int sg = orient(A, B, r);
        if (sg == 0) {
            req(B == r, "segment meets a cone point in its interior");
            R.pieces.push_back(Piece{t, key, Key{prv(o) % 3, C.zero}});
            R.end = prv(o);
            return R;
        }
        const int x = sg > 0 ? nxt(o) : prv(o);
        req(orient(T.pos[x], T.pos[nxt(x)], B) < 0, "segment ends off a vertex");
        e = x;
    }
    throw AssertFail("segment too long");
}

bool cross_in_triangle(const Piece& p1, const Piece& p2) {
    const Key* a = &p1.k0;
    const Key* b = &p1.k1;
    if (key_lt(*b, *a)) std::swap(a, b);
    const Key& c = p2.k0;
    const Key& d = p2.k1;
    const int same = (key_eq(c, *a) || key_eq(c, *b)) + (key_eq(d, *a) || key_eq(d, *b));
    if (same == 2) return true;  // the same chord
    if (same) return false;      // one shared boundary point: straight chords meet only there
    auto between = [&](const Key& x) { return key_lt(*a, x) && key_lt(x, *b); };
    return between(c) != between(d);
}

void disjoint_segments(const Tri& T, const std::vector<const Seg*>& rim) {
    std::set<int> occupied;
    std::map<int, std::vector<std::pair<int, Elem>>> pts;
    std::map<int, std::vector<Piece>> by_tri;
    for (std::size_t i = 0; i < rim.size(); ++i) {
        ChordRes res = chords(T, rim[i]->g, rim[i]->d);
        if (res.edge) {
            const int ed = std::min(res.g, T.twin[res.g]);
            req(!occupied.count(ed), "two rim segments on one edge");
            occupied.insert(ed);
            continue;
        }
        for (auto& pt : res.points) {
            auto& lst = pts[pt.first];
            for (auto& q : lst) req(q.second != pt.second, "rim segments meet on an edge");
            lst.emplace_back(static_cast<int>(i), pt.second);
        }
        for (auto& pc : res.pieces) by_tri[pc.t].push_back(pc);
    }
    for (int ed : occupied) req(!pts.count(ed), "a rim segment crosses a rim edge");
    for (auto& kv : by_tri) {
        const auto& pcs = kv.second;
        for (std::size_t x = 0; x < pcs.size(); ++x)
            for (std::size_t y = x + 1; y < pcs.size(); ++y)
                req(!cross_in_triangle(pcs[x], pcs[y]), "rim segments cross");
    }
}

struct Polygon {
    std::vector<int> order;
    std::vector<std::string> side2;
    std::vector<double> side;
};

Polygon certify_rim(const Tri& T, int nv, const std::vector<long>& tot, const std::vector<const Seg*>& rim) {
    std::vector<int> vs;
    for (auto* s : rim) vs.push_back(s->v);
    std::sort(vs.begin(), vs.end());
    bool all = static_cast<int>(vs.size()) == nv;
    for (int i = 0; all && i < nv; ++i) all = vs[i] == i;
    req(all, "loop does not visit every vertex once");
    for (int i = 0; i < nv; ++i) {
        const Seg& s = *rim[i];
        const Seg& nx = *rim[(i + 1) % nv];
        req(nx.v == s.w, "");
        req(bisects(T, nx.g, nx.d, s.ge, s.de, tot[s.w]), "not bisecting");
    }
    disjoint_segments(T, rim);
    Polygon P;
    for (auto* s : rim) {
        P.order.push_back(s->v);
        P.side2.push_back(poly_str(s->L));
        P.side.push_back(pow_fn(T.C->ev_re_double(s->L), 0.5));
    }
    return P;
}

// ---- insert_rim (cross check only) ------------------------------------------------

bool flip_ok(const Tri& T, int h) {
    const int t = T.twin[h];
    if (h / 3 == t / 3) return false;
    const Elem &Pi = T.pos[h], &Pj = T.pos[nxt(h)], &Pk = T.pos[prv(h)];
    const Elem &Qi = T.pos[nxt(t)], &Ql = T.pos[prv(t)];
    const Elem Pl = Pi + T.rot(h) * (Ql - Qi);
    return orient(Pl, Pj, Pk) > 0 && orient(Pk, Pi, Pl) > 0;
}

// Flips the edge of h in T, with the checks of Surface::flip
void replay_flip(Tri& T, int h) {
    const int t = T.twin[h];
    req(h / 3 != t / 3, "");
    const int h1 = nxt(h), h2 = prv(h), t1 = nxt(t), t2 = prv(t);
    const Elem Pi = T.pos[h], Pj = T.pos[h1], Pk = T.pos[h2];
    const Elem Qi = T.pos[t1], Ql = T.pos[t2];
    const Elem Pl = Pi + T.rot(h) * (Ql - Qi);
    req(orient(Pl, Pj, Pk) > 0 && orient(Pk, Pi, Pl) > 0, "flip of a non-convex quad");
    const int i = T.tail[h], j = T.tail[h1], k = T.tail[h2], l = T.tail[t2];
    const int TA = h / 3, TB = t / 3;
    const int sA[3] = {3 * TA, 3 * TA + 1, 3 * TA + 2}, sB[3] = {3 * TB, 3 * TB + 1, 3 * TB + 2};
    const int olds[4] = {t1, h2, t2, h1};
    const int slots[4] = {sA[0], sA[2], sB[0], sB[1]};
    int oldtw[4];
    for (int x = 0; x < 4; ++x) oldtw[x] = T.twin[olds[x]];
    auto mapped = [&](int g) {
        for (int x = 0; x < 4; ++x)
            if (olds[x] == g) return slots[x];
        return g;
    };
    const int nt[6] = {i, l, k, l, j, k};
    const Elem* np[6] = {&Pi, &Pl, &Pk, &Pl, &Pj, &Pk};
    const int ns[6] = {sA[0], sA[1], sA[2], sB[0], sB[1], sB[2]};
    for (int x = 0; x < 6; ++x) {
        T.tail[ns[x]] = nt[x];
        T.pos[ns[x]] = *np[x];
    }
    std::vector<int> touched;
    for (int x = 0; x < 4; ++x) {
        const int s = slots[x], o = mapped(oldtw[x]);
        T.twin[s] = o;
        T.twin[o] = s;
        touched.push_back(o);
    }
    T.twin[sA[1]] = sB[2];
    T.twin[sB[2]] = sA[1];
    for (int x = 0; x < 6; ++x) {
        touched.push_back(ns[x]);
        T.pf[ns[x]] = T.C->fl(T.pos[ns[x]]);
    }
    for (int g : touched) T.set_rk(g);
}

struct Anchor {
    int g;
    Elem d;
};

void flip_tracking(Tri& T, int e, std::vector<Anchor>& anchors) {
    const int h = e, t = T.twin[e];
    const int h1 = nxt(h), h2 = prv(h), t1 = nxt(t), t2 = prv(t);
    const Elem rot = T.rot(h);
    const int TA = h / 3, TB = t / 3;
    for (auto& an : anchors) {
        req(an.g != h && an.g != t, "");
        if (an.g == t1 || an.g == t2) an.d = rot * an.d;
        if (an.g == t1)
            an.g = 3 * TA;
        else if (an.g == h2)
            an.g = 3 * TA + 2;
        else if (an.g == t2)
            an.g = 3 * TB;
        else if (an.g == h1)
            an.g = 3 * TB + 1;
    }
    replay_flip(T, e);
}

void flip_step(Tri& T, std::vector<Anchor>& anchors, const std::vector<char>& done, int e) {
    for (std::size_t j = 0; j < anchors.size(); ++j) {
        auto& an = anchors[j];
        while (an.g == e || an.g == T.twin[e]) {
            req(!done[j], "rim segments cross");
            turn(T, an.g, an.d);
        }
    }
    flip_tracking(T, e, anchors);
}

std::pair<std::vector<int>, int> insert_rim(Tri& T, const std::vector<const Seg*>& rim, int maxflips = 10000) {
    std::vector<Anchor> anchors;
    for (auto* s : rim) anchors.push_back({s->g, s->d});
    std::vector<char> done(rim.size(), 0);
    int nflips = 0;
    for (std::size_t i = 0; i < rim.size(); ++i) {
        while (true) {
            locate(T, anchors[i].g, anchors[i].d);
            TraceRes res = trace(T, anchors[i].g, anchors[i].d);
            if (res.edge) {
                done[i] = 1;
                break;
            }
            std::vector<int> cands;
            for (int x : res.crossed)
                if (flip_ok(T, x)) cands.push_back(x);
            req(!cands.empty(), "no convex flip along a rim segment");
            int pick = -1;
            for (int x : cands) {  // prefer a flip that lowers the number of crossings
                Tri T2 = T;
                std::vector<Anchor> A = anchors;
                bool ok = true;
                TraceRes r2(T.C->K);
                try {
                    flip_step(T2, A, done, x);
                    locate(T2, A[i].g, A[i].d);
                    r2 = trace(T2, A[i].g, A[i].d);
                } catch (const AssertFail&) {
                    ok = false;
                }
                if (!ok) continue;
                if (r2.edge || r2.crossed.size() < res.crossed.size()) {
                    pick = x;
                    break;
                }
            }
            if (pick < 0) pick = cands[nflips % cands.size()];
            flip_step(T, anchors, done, pick);
            ++nflips;
            req(nflips < maxflips, "too many flips");
        }
    }
    std::vector<int> hs;
    for (std::size_t i = 0; i < rim.size(); ++i) {
        const int h = anchors[i].g;
        req(T.tail[h] == rim[i]->v && T.tail[nxt(h)] == rim[i]->w, "");
        hs.push_back(h);
    }
    return {hs, nflips};
}

std::vector<int> side_of(const Tri& T, const std::vector<int>& rim_h) {
    std::set<int> cut(rim_h.begin(), rim_h.end());
    for (int h : rim_h) cut.insert(T.twin[h]);
    std::set<int> seen;
    for (int h : rim_h) seen.insert(h / 3);
    std::vector<int> stack(seen.begin(), seen.end());
    while (!stack.empty()) {
        const int t = stack.back();
        stack.pop_back();
        for (int h = 3 * t; h < 3 * t + 3; ++h) {
            if (cut.count(h)) continue;
            const int u = T.twin[h] / 3;
            if (seen.insert(u).second) stack.push_back(u);
        }
    }
    return {seen.begin(), seen.end()};
}

// ---- certify_flat -------------------------------------------------------------------

std::vector<int> disk_boundary(int nv, const Tri& T, const std::vector<int>& tris, const std::vector<char>& in) {
    std::vector<int> bd;
    for (int t : tris)
        for (int h = 3 * t; h < 3 * t + 3; ++h)
            if (!in[T.twin[h] / 3]) bd.push_back(h);
    req(static_cast<int>(bd.size()) == nv,
        "boundary has " + std::to_string(bd.size()) + " edges, nv = " + std::to_string(nv));
    req(static_cast<int>(tris.size()) == nv - 2, "not a triangulated polygon");
    std::map<int, int> start;
    for (int h : bd) start[T.tail[h]] = h;
    req(static_cast<int>(start.size()) == nv, "boundary not simple");
    std::vector<int> cyc{bd[0]};
    while (true) {
        const int h = start.at(T.tail[nxt(cyc.back())]);
        if (h == cyc[0]) break;
        cyc.push_back(h);
        req(static_cast<int>(cyc.size()) <= nv, "boundary is several cycles");  // guard
    }
    req(static_cast<int>(cyc.size()) == nv, "boundary is several cycles");
    return cyc;
}

// _develop: exact developing maps z -> A + R (z - B) of the triangles `tris`
struct Dev {
    std::map<int, std::array<Elem, 3>> F;  // t -> (A, R, B)
    Elem img(int t, const Elem& z) const {
        const auto& f = F.at(t);
        return f[0] + f[1] * (z - f[2]);
    }
};

Dev develop(const Tri& T, const std::vector<int>& tris, const std::vector<char>& in) {
    Dev D;
    const int t0 = *std::min_element(tris.begin(), tris.end());
    D.F.emplace(t0, std::array<Elem, 3>{T.pos[3 * t0], T.C->one, T.pos[3 * t0]});
    std::vector<int> queue{t0};
    while (!queue.empty()) {
        const int t = queue.back();
        queue.pop_back();
        for (int h = 3 * t; h < 3 * t + 3; ++h) {
            const int o = T.twin[h], u = o / 3;
            if (!in[u]) continue;
            Elem R = D.F.at(t)[1] * T.rot(h);  // -vec(h) = rot(h) * vec(o)
            Elem A = D.img(t, T.pos[nxt(h)]);
            auto it = D.F.find(u);
            if (it != D.F.end()) {
                req(it->second[1] == R && D.img(u, T.pos[o]) == A, "development not consistent");
            } else {
                D.F.emplace(u, std::array<Elem, 3>{A, R, T.pos[o]});
                queue.push_back(u);
            }
        }
    }
    req(D.F.size() == tris.size(), "not connected");
    return D;
}

Polygon certify_flat_impl(const Tri& T, int nv, std::vector<int> top) {
    const int nT = T.nh() / 3;
    std::sort(top.begin(), top.end());
    top.erase(std::unique(top.begin(), top.end()), top.end());
    std::vector<char> inT(nT, 0), inB(nT, 0);
    for (int t : top) {
        if (t < 0 || t >= nT) throw std::invalid_argument("certify_flat: triangle index out of range");
        inT[t] = 1;
    }
    std::vector<int> bot;
    for (int t = 0; t < nT; ++t)
        if (!inT[t]) {
            bot.push_back(t);
            inB[t] = 1;
        }
    // (a)
    const std::vector<int> ct = disk_boundary(nv, T, top, inT);
    const std::vector<int> cb = disk_boundary(nv, T, bot, inB);
    std::vector<int> x, y(cb);
    for (int h : ct) x.push_back(T.twin[h]);
    std::sort(x.begin(), x.end());
    std::sort(y.begin(), y.end());
    req(x == y, "top and bottom boundaries differ");
    // (b)
    const Dev ft = develop(T, top, inT), fb = develop(T, bot, inB);
    std::vector<int> order;
    std::map<int, Elem> P, Q;
    for (int h : ct) {
        order.push_back(T.tail[h]);
        P.emplace(T.tail[h], ft.img(h / 3, T.pos[h]));
    }
    for (int i = 0; i < nv; ++i) {
        const Elem& a = P.at(order[(i - 1 + nv) % nv]);
        const Elem& b = P.at(order[i]);
        const Elem& c = P.at(order[(i + 1) % nv]);
        req(orient(a, b, c) > 0, "top polygon not strictly convex");
    }
    // (c)
    for (int h : cb) Q.emplace(T.tail[h], fb.img(h / 3, T.pos[h]));
    std::vector<Elem> d, e;
    for (int i = 0; i < nv; ++i) {
        d.push_back(Q.at(order[(i + 1) % nv]) - Q.at(order[i]));
        e.push_back((P.at(order[(i + 1) % nv]) - P.at(order[i])).conj());
    }
    req(n2(d[0]) == n2(e[0]), "bottom not congruent");
    for (int i = 0; i < nv; ++i) req(d[i] * e[0] == d[0] * e[i], "bottom not congruent");
    Polygon out;
    out.order = order;
    for (const Elem& z : e) {
        out.side2.push_back(poly_str(n2(z)));
        out.side.push_back(T.C->ev_abs_double(z));
    }
    return out;
}

void put_polygon(FlatResult& R, const Polygon& P, int nv) {
    R.fields["order"] = json_list(P.order, [](int v) { return std::to_string(v); });
    R.fields["side2"] = json_list(P.side2, [](const std::string& s) { return json_str(s); });
    R.fields["side"] = json_list(P.side, [](double v) { return shortest_repr(v); });
    R.fields["n_faces"] = "2";
    R.fields["face_sizes"] = "[" + std::to_string(nv) + ", " + std::to_string(nv) + "]";
    R.fields["n_edges"] = std::to_string(nv);
}

}  // namespace

// ---- public -----------------------------------------------------------------------

std::string shortest_repr(double x) {
    if (std::isnan(x)) return "NaN";
    if (std::isinf(x)) return x > 0 ? "Infinity" : "-Infinity";
    if (x == 0) return std::signbit(x) ? "-0.0" : "0.0";
    char buf[64];
    int p = 1;
    for (; p <= 17; ++p) {
        std::snprintf(buf, sizeof buf, "%.*e", p - 1, x);
        if (std::strtod(buf, nullptr) == x) break;
    }
    // buf = [-]d[.ddd]e[+-]XX
    std::string s(buf);
    std::string sign;
    if (s[0] == '-') {
        sign = "-";
        s = s.substr(1);
    }
    const auto epos = s.find('e');
    std::string mant = s.substr(0, epos);
    const int ex = std::atoi(s.c_str() + epos + 1);
    std::string digits;
    for (char c : mant)
        if (c != '.') digits += c;
    const int decpt = ex + 1;  // position of the decimal point after the first digit
    std::string out;
    if (decpt > -4 && decpt <= 16) {
        if (decpt <= 0)
            out = "0." + std::string(-decpt, '0') + digits;
        else if (decpt >= static_cast<int>(digits.size()))
            out = digits + std::string(decpt - digits.size(), '0') + ".0";
        else
            out = digits.substr(0, decpt) + "." + digits.substr(decpt);
    } else {
        out = digits.substr(0, 1);
        if (digits.size() > 1) out += "." + digits.substr(1);
        char eb[16];
        std::snprintf(eb, sizeof eb, "e%c%02d", ex < 0 ? '-' : '+', std::abs(ex));
        out += eb;
    }
    return sign + out;
}

FlatResult detect_flat(const Surface& S, long N, const std::vector<long>& tot) {
    return detect_flat(S, N, tot, false);
}

FlatResult detect_flat(const Surface& S, long N, const std::vector<long>& tot, bool cross_check) {
    const int nv = S.nv();
    if (static_cast<int>(tot.size()) != nv) throw std::invalid_argument("detect_flat: tot has the wrong size");
    FlatResult R;
    try {
        Ctx C(S.field(), N);
        const Tri T(C, S);
        const auto segs = rim_segments(T, nv);
        long nseg = 0;
        for (auto& x : segs) nseg += static_cast<long>(x.size());
        long tried = 0;
        bisecting_loops(T, nv, tot, segs, [&](const std::vector<const Seg*>& rim) {
            ++tried;
            Polygon P;
            try {
                P = certify_rim(T, nv, tot, rim);
            } catch (const AssertFail&) {
                return false;
            }
            R.certified = true;
            put_polygon(R, P, nv);
            R.fields["rim_loops"] = std::to_string(tried);
            R.fields["n_segments"] = std::to_string(nseg);
            if (cross_check) {
                Tri T2 = T;
                auto ins = insert_rim(T2, rim);
                const Polygon G = certify_flat_impl(T2, nv, side_of(T2, ins.first));
                R.fields["cross_side2"] = json_list(G.side2, [](const std::string& s) { return json_str(s); });
                R.fields["cross_order"] = json_list(G.order, [](int v) { return std::to_string(v); });
                R.fields["rim_flips"] = std::to_string(ins.second);
            }
            return true;
        });
        R.rim_loops = tried;
        if (!R.certified) R.message = "not flat";
    } catch (const AssertFail& e) {
        throw FlatError(e.what());
    }
    return R;
}

FlatResult certify_flat_top(const Surface& E, long N, const std::vector<int>& top) {
    FlatResult R;
    try {
        Ctx C(E.field(), N);
        const Tri T(C, E);
        const Polygon P = certify_flat_impl(T, E.nv(), top);
        R.certified = true;
        put_polygon(R, P, E.nv());
    } catch (const AssertFail& e) {
        R.certified = false;
        R.message = e.what();
    }
    return R;
}

// eigenvalues A[k][k] and eigenvectors (columns of V) of the scatter matrix of X (Jacobi);
// returns the centred points
static std::vector<std::array<double, 3>> scatter_eigen(const std::vector<std::array<double, 3>>& X,
                                                        double (&A)[3][3], double (&V)[3][3]) {
    const int nv = static_cast<int>(X.size());
    std::array<double, 3> m{0, 0, 0};
    for (auto& x : X)
        for (int k = 0; k < 3; ++k) m[k] += x[k];
    for (int k = 0; k < 3; ++k) m[k] /= nv;
    std::vector<std::array<double, 3>> Y(X);
    for (auto& y : Y)
        for (int k = 0; k < 3; ++k) y[k] -= m[k];
    for (int a = 0; a < 3; ++a)
        for (int b = 0; b < 3; ++b) {
            A[a][b] = 0;
            V[a][b] = a == b;
        }
    for (auto& y : Y)
        for (int a = 0; a < 3; ++a)
            for (int b = 0; b < 3; ++b) A[a][b] += y[a] * y[b];
    for (int sweep = 0; sweep < 100; ++sweep) {
        double off = std::fabs(A[0][1]) + std::fabs(A[0][2]) + std::fabs(A[1][2]);
        if (off == 0) break;
        for (int p = 0; p < 3; ++p)
            for (int q = p + 1; q < 3; ++q) {
                if (A[p][q] == 0) continue;
                const double th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
                const double t = (th >= 0 ? 1 : -1) / (std::fabs(th) + std::sqrt(th * th + 1));
                const double c = 1 / std::sqrt(t * t + 1), s = t * c;
                for (int k = 0; k < 3; ++k) {
                    const double akp = A[k][p], akq = A[k][q];
                    A[k][p] = c * akp - s * akq;
                    A[k][q] = s * akp + c * akq;
                }
                for (int k = 0; k < 3; ++k) {
                    const double apk = A[p][k], aqk = A[q][k];
                    A[p][k] = c * apk - s * aqk;
                    A[q][k] = s * apk + c * aqk;
                }
                for (int k = 0; k < 3; ++k) {
                    const double vkp = V[k][p], vkq = V[k][q];
                    V[k][p] = c * vkp - s * vkq;
                    V[k][q] = s * vkp + c * vkq;
                }
            }
    }
    return Y;
}

double planarity(const std::vector<std::array<double, 3>>& X) {
    double A[3][3], V[3][3];
    scatter_eigen(X, A, V);
    std::array<double, 3> w{A[0][0], A[1][1], A[2][2]};
    std::sort(w.begin(), w.end());
    return std::sqrt(std::max(0.0, w[0]) / w[1]);
}

std::vector<int> flat_top_from_coordinates(const Surface& E, const std::vector<std::array<double, 3>>& X) {
    const int nv = E.nv();
    if (static_cast<int>(X.size()) != nv) throw std::invalid_argument("certify_flat: X has the wrong size");
    // least-variance direction: eigenvector for the smallest eigenvalue
    double A[3][3], V[3][3];
    const auto Y = scatter_eigen(X, A, V);
    int kmin = 0;
    for (int k = 1; k < 3; ++k)
        if (A[k][k] < A[kmin][kmin]) kmin = k;
    const double nu[3] = {V[0][kmin], V[1][kmin], V[2][kmin]};
    std::vector<int> top;
    for (int t = 0; t < E.nh() / 3; ++t) {
        const auto& a = Y[E.tail[3 * t]];
        const auto& b = Y[E.tail[3 * t + 1]];
        const auto& c = Y[E.tail[3 * t + 2]];
        const double u[3] = {b[0] - a[0], b[1] - a[1], b[2] - a[2]};
        const double w[3] = {c[0] - a[0], c[1] - a[1], c[2] - a[2]};
        const double n[3] = {u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]};
        if (n[0] * nu[0] + n[1] * nu[1] + n[2] * nu[2] > 0) top.push_back(t);
    }
    return top;
}

FlatResult certify_flat(const Surface& E, long N, const std::vector<std::array<double, 3>>& X) {
    return certify_flat_top(E, N, flat_top_from_coordinates(E, X));
}

}  // namespace alex
