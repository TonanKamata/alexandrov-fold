// See bi_hp.hpp. Each operation is the arb call it performs (arb_add/sub/mul/div at the
// working precision, .mid() = midpoint with zero radius, comparisons definite), in a fixed
// order, so the midpoints are reproducible bit for bit.
#include "alex/bi_hp.hpp"

#include <cmath>
#include <cstdio>
#include <stdexcept>

#include <flint/acb.h>
#include <flint/arb.h>
#include <flint/arb_mat.h>

namespace alex {

namespace {

long g_prec = 53;  // working precision (bits)

class Arb {
public:
    Arb() { arb_init(v); }
    explicit Arb(long x) { arb_init(v); arb_set_si(v, x); }
    static Arb d(double x) { Arb a; arb_set_d(a.v, x); return a; }
    Arb(const Arb& o) { arb_init(v); arb_set(v, o.v); }
    Arb(Arb&& o) noexcept { arb_init(v); arb_swap(v, o.v); }
    Arb& operator=(const Arb& o) { arb_set(v, o.v); return *this; }
    Arb& operator=(Arb&& o) noexcept { arb_swap(v, o.v); return *this; }
    ~Arb() { arb_clear(v); }
    arb_t v;

    Arb mid() const { Arb a; arb_get_mid_arb(a.v, v); return a; }
    Arb sqrt() const { Arb a; arb_sqrt(a.v, v, g_prec); return a; }
    Arb acos() const { Arb a; arb_acos(a.v, v, g_prec); return a; }
    Arb abs() const { Arb a; arb_abs(a.v, v); return a; }
    double to_double() const { return arf_get_d(arb_midref(v), ARF_RND_NEAR); }
    static Arb pi() { Arb a; arb_const_pi(a.v, g_prec); return a; }
    static Arb pow2(long e) { Arb a; arb_one(a.v); arb_mul_2exp_si(a.v, a.v, e); return a; }
};
Arb operator+(const Arb& x, const Arb& y) { Arb z; arb_add(z.v, x.v, y.v, g_prec); return z; }
Arb operator-(const Arb& x, const Arb& y) { Arb z; arb_sub(z.v, x.v, y.v, g_prec); return z; }
Arb operator*(const Arb& x, const Arb& y) { Arb z; arb_mul(z.v, x.v, y.v, g_prec); return z; }
Arb operator/(const Arb& x, const Arb& y) { Arb z; arb_div(z.v, x.v, y.v, g_prec); return z; }
Arb operator-(const Arb& x) { Arb z; arb_neg(z.v, x.v); return z; }
// integer operands are converted to exact arb first
Arb operator*(long a, const Arb& y) { return Arb(a) * y; }
Arb operator/(const Arb& x, long b) { return x / Arb(b); }
Arb operator-(long a, const Arb& y) { return Arb(a) - y; }
bool operator<(const Arb& x, const Arb& y) { return arb_lt(x.v, y.v); }
bool operator>(const Arb& x, const Arb& y) { return arb_gt(x.v, y.v); }
bool gt0(const Arb& x) { return arb_is_positive(x.v); }  // x > 0

// min / max on arb: keep the first, replace when item < / > current
Arb min_of(const std::vector<Arb>& v) {
    const Arb* m = &v[0];
    for (size_t i = 1; i < v.size(); ++i)
        if (v[i] < *m) m = &v[i];
    return *m;
}
Arb max_of(const std::vector<Arb>& v) {
    const Arb* m = &v[0];
    for (size_t i = 1; i < v.size(); ++i)
        if (v[i] > *m) m = &v[i];
    return *m;
}

struct SolveError : std::runtime_error {
    using std::runtime_error::runtime_error;
};
struct HPStall : std::runtime_error {
    using std::runtime_error::runtime_error;
};

using A3 = std::array<Arb, 3>;
Arb dot(const A3& u, const A3& v) { return u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; }
A3 unit(const A3& v) {
    Arb n = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    return {v[0] / n, v[1] / n, v[2] / n};
}
Arb angle(const A3& p, const A3& q) {
    Arb c = (dot(p, q) / (dot(p, p) * dot(q, q)).sqrt()).mid();
    Arb one(1);
    if (c > one) c = one;
    else if (c < -one) c = -one;
    return c.acos();
}

struct HPMesh {
    long N, prec;
    int nv;
    Surface S;  // tail, twin, pos (and rot) of the current triangulation
    std::vector<Arb> len;
    std::vector<int> log;

    HPMesh(const Surface& S0, long N_, long prec_) : N(N_), prec(prec_), nv(S0.nv()), S(S0) {
        g_prec = prec;
        len.resize(S.nh());
        for (int h = 0; h < S.nh(); ++h) len[h] = length(h);
    }
    Arb length(int h) const {  // abs(K.ev(pos[nxt h] - pos[h], prec + 20)).mid()
        acb_t z;
        acb_init(z);
        bi_detail::ev(z, S.vec(h), N, prec + 20);
        Arb a;
        acb_abs(a.v, z, g_prec);
        acb_clear(z);
        return a.mid();
    }
    bool flip(int h) {
        int o = S.twin[h];
        try {
            S.flip(h);  // Surface::flip makes its checks before any change
        } catch (const std::logic_error&) {
            return false;
        }
        log.push_back(h);
        for (int t : {h / 3, o / 3})
            for (int g = 3 * t; g < 3 * t + 3; ++g) len[g] = length(g);
        return true;
    }
    struct Snap {
        Surface S;
        std::vector<Arb> len;
        std::vector<int> log;
    };
    Snap snapshot() const { return {S, len, log}; }
    void restore(const Snap& s) {
        S = s.S;
        len = s.len;
        log = s.log;
    }
};

// bi_hp.tetra -> om, al (per half-edge), z2 (per triangle)
// One triangle t; its values depend only on its lengths and the radii of its corners.
void tetra_tri(const HPMesh& M, const std::vector<Arb>& r, int t, std::vector<Arb>* om,
               std::vector<Arb>* al, std::vector<Arb>& z2s) {
    const Arb zero(0);
    {
        const Arb &a = M.len[3 * t], &b = M.len[3 * t + 1], &c = M.len[3 * t + 2];
        const Arb &r0 = r[M.S.tail[3 * t]], &r1 = r[M.S.tail[3 * t + 1]], &r2 = r[M.S.tail[3 * t + 2]];
        Arb x2 = (a * a + c * c - b * b) / (2 * a);
        Arb y2 = (c * c - x2 * x2).mid();
        y2 = y2 > zero ? y2.sqrt() : zero;
        Arb X = ((r0 - r1) * (r0 + r1) + a * a) / (2 * a);
        Arb Y = ((r0 - r2) * (r0 + r2) + c * c - 2 * X * x2) / (2 * y2);
        Arb z2 = (r0 * r0 - X * X - Y * Y).mid();
        Arb Z = z2 > zero ? z2.sqrt() : Arb::pow2(-M.prec);
        z2s[t] = z2;
        const std::array<A3, 3> P = {A3{zero, zero, zero}, A3{a, zero, zero}, A3{x2, y2, zero}};
        const A3 A = {X, Y, Z};
        for (int s = 0; s < 3; ++s) {
            const A3 &v = P[s], &w = P[(s + 1) % 3], &u = P[(s + 2) % 3];
            if (om) {
                A3 e = unit({v[0] - A[0], v[1] - A[1], v[2] - A[2]});
                A3 wa = {w[0] - A[0], w[1] - A[1], w[2] - A[2]};
                A3 ua = {u[0] - A[0], u[1] - A[1], u[2] - A[2]};
                A3 pw, pu;
                for (int d = 0; d < 3; ++d) pw[d] = wa[d] - dot(wa, e) * e[d];
                for (int d = 0; d < 3; ++d) pu[d] = ua[d] - dot(ua, e) * e[d];
                (*om)[3 * t + s] = angle(pw, pu).mid();
            }
            if (al) {
                A3 e = unit({w[0] - v[0], w[1] - v[1], w[2] - v[2]});
                A3 uv = {u[0] - v[0], u[1] - v[1], u[2] - v[2]};
                A3 av = {A[0] - v[0], A[1] - v[1], A[2] - v[2]};
                A3 qu, qa;
                for (int d = 0; d < 3; ++d) qu[d] = uv[d] - dot(uv, e) * e[d];
                for (int d = 0; d < 3; ++d) qa[d] = av[d] - dot(av, e) * e[d];
                (*al)[3 * t + s] = angle(qu, qa).mid();
            }
        }
    }
}

void tetra(const HPMesh& M, const std::vector<Arb>& r, std::vector<Arb>* om, std::vector<Arb>* al,
           std::vector<Arb>& z2s) {
    const int nT = M.S.nh() / 3;
    if (om) om->resize(3 * nT);
    if (al) al->resize(3 * nT);
    z2s.resize(nT);
    for (int t = 0; t < nT; ++t) tetra_tri(M, r, t, om, al, z2s);
}

// bi_hp.kappa -> (mids of k, min(z2))
Arb kappa(const HPMesh& M, const std::vector<Arb>& r, std::vector<Arb>& k) {
    std::vector<Arb> om, z2;
    tetra(M, r, &om, nullptr, z2);
    k.assign(M.nv, 2 * Arb::pi());
    for (size_t h = 0; h < om.size(); ++h) k[M.S.tail[h]] = k[M.S.tail[h]] - om[h];
    for (auto& x : k) x = x.mid();
    return min_of(z2);
}

long make_convex(HPMesh& M, const std::vector<Arb>& r, const Arb& tol, long maxflips = 10000) {
    long nflip = 0;
    const Arb pi_ = Arb::pi();
    std::vector<Arb> al, z2;
    while (true) {
        tetra(M, r, nullptr, &al, z2);
        int bad = -1;
        Arb worst = tol;
        for (int h = 0; h < M.S.nh(); ++h) {
            int t = M.S.twin[h];
            if (h < t) {
                Arb x = (al[h] + al[t] - pi_).mid();
                if (x > worst) {
                    worst = x;
                    bad = h;
                }
            }
        }
        if (bad < 0) return nflip;
        if (!M.flip(bad)) throw SolveError("non-flippable non-convex edge");
        nflip += 1;
        if (nflip > maxflips) throw SolveError("too many flips");
    }
}

Arb norm(const std::vector<Arb>& F) {  // max of abs(x) over F, as a midpoint
    std::vector<Arb> a;
    a.reserve(F.size());
    for (auto& x : F) a.push_back(x.abs());
    return max_of(a).mid();
}

// Jacobian, as an arb_mat. kappa(rp) differs from kappa(r) only on the triangles at
// vertex j, so only those are recomputed; the subtraction order over h is that of kappa,
// hence every entry is the same arb value as a full recomputation gives.
void jac(const HPMesh& M, const std::vector<Arb>& r, arb_mat_t J) {
    const int n = static_cast<int>(r.size());
    const int nT = M.S.nh() / 3;
    Arb d = Arb::pow2(-(M.prec / 3)) * max_of(r);
    Arb d2 = 2 * d;
    std::vector<Arb> om0, z20;
    tetra(M, r, &om0, nullptr, z20);
    std::vector<std::vector<int>> at(n);
    for (int t = 0; t < nT; ++t)
        for (int s = 0; s < 3; ++s) {
            int v = M.S.tail[3 * t + s];
            if (at[v].empty() || at[v].back() != t) at[v].push_back(t);
        }
    auto kap = [&](const std::vector<Arb>& rr, int j, std::vector<Arb>& k) {
        std::vector<Arb> om = om0, z2 = z20;
        for (int t : at[j]) tetra_tri(M, rr, t, &om, nullptr, z2);
        k.assign(M.nv, 2 * Arb::pi());
        for (size_t h = 0; h < om.size(); ++h) k[M.S.tail[h]] = k[M.S.tail[h]] - om[h];
        for (auto& x : k) x = x.mid();
    };
    std::vector<Arb> kp, km;
    for (int j = 0; j < n; ++j) {
        std::vector<Arb> rp = r, rm = r;
        rp[j] = (rp[j] + d).mid();
        rm[j] = (rm[j] - d).mid();
        kap(rp, j, kp);
        kap(rm, j, km);
        for (int i = 0; i < n; ++i) {
            Arb e = ((kp[i] - km[i]) / d2).mid();
            arb_set(arb_mat_entry(J, i, j), e.v);
        }
    }
}

}  // namespace

BIResult solve_bi_hp(const Surface& S0, long N, const std::vector<long>& tot) {
    BIResult R;
    const int nv = S0.nv();
    if (static_cast<int>(tot.size()) != nv) throw std::invalid_argument("solve_bi_hp: tot size");
    long prec;
    {
        HPMesh M0(S0, N, 64);
        double mx = M0.len[0].to_double(), mn = mx;
        for (auto& x : M0.len) {  // max / min of the float values
            double f = x.to_double();
            if (f > mx) mx = f;
            if (f < mn) mn = f;
        }
        double ratio = mx / mn;
        prec = 128 + 8 * static_cast<long>(std::ceil(std::log2(std::max(ratio, 2.0))));
    }
    R.prec = prec;
    HPMesh M(S0, N, prec);
    g_prec = prec;
    const Arb tol = Arb::pow2(-(prec / 2));
    const Arb Lmax = max_of(M.len);
    Arb R0 = Lmax;
    std::vector<Arb> r, k0, k, k2, F, dr, rn, rs, G;
    bool have_r = false;
    long steps = 0;
    try {
        while (true) {
            r.assign(nv, R0);
            auto snap = M.snapshot();
            try {
                make_convex(M, r, tol);
                Arb z2 = kappa(M, r, k0);
                if (gt0(z2) && gt0(min_of(k0))) break;
            } catch (const SolveError&) {
            }
            M.restore(snap);
            R0 = R0 * Arb(2);
            if (!(R0 < Lmax * Arb(1000000))) throw SolveError("no starting radius");
        }
        have_r = true;
        double t = 1.0, dt = 0.25;
        arb_mat_t J, B, Xs;
        arb_mat_init(J, nv, nv);
        arb_mat_init(B, nv, 1);
        arb_mat_init(Xs, nv, 1);
        struct MatGuard {
            arb_mat_struct *a, *b, *c;
            ~MatGuard() { arb_mat_clear(a); arb_mat_clear(b); arb_mat_clear(c); }
        } guard{J, B, Xs};
        const Arb thousandth = Arb(1) / Arb(1000);
        while (t > 0) {
            const double tn = std::max(0.0, t - dt);
            const Arb tna = Arb::d(tn);
            auto snap = M.snapshot();
            rs = r;
            bool ok = false;
            try {
                for (int it = 0; it < 30; ++it) {
                    kappa(M, r, k);
                    F.resize(nv);
                    for (int i = 0; i < nv; ++i) F[i] = (k[i] - tna * k0[i]).mid();
                    const Arb nF = norm(F);
                    if (nF < tol) {
                        ok = true;
                        break;
                    }
                    jac(M, r, J);
                    for (int i = 0; i < nv; ++i) arb_neg(arb_mat_entry(B, i, 0), F[i].v);
                    if (!arb_mat_solve(Xs, J, B, g_prec)) throw SolveError("singular matrix in solve()");
                    dr.resize(nv);
                    for (int i = 0; i < nv; ++i) arb_get_mid_arb(dr[i].v, arb_mat_entry(Xs, i, 0));
                    Arb lam(1);
                    bool found = false;
                    while (lam > thousandth) {
                        rn.resize(nv);
                        for (int i = 0; i < nv; ++i) rn[i] = (r[i] + lam * dr[i]).mid();
                        if (gt0(min_of(rn))) {
                            Arb z22 = kappa(M, rn, k2);
                            G.resize(nv);
                            for (int i = 0; i < nv; ++i) G[i] = k2[i] - tna * k0[i];
                            if (gt0(z22) && norm(G) < nF * (1 - lam / 4) + tol / 100) {
                                found = true;
                                break;
                            }
                        }
                        lam = lam / 2;
                    }
                    if (!found) break;
                    r = rn;
                    make_convex(M, r, tol);
                }
            } catch (const SolveError&) {
                ok = false;
            }
            if (ok) {
                t = tn;
                dt = std::min(dt * 1.5, 0.5);
                steps += 1;
                if (steps > 2000) throw HPStall("too many steps");
            } else {
                M.restore(snap);
                r = rs;
                dt /= 2;
                if (dt < 1e-6) {
                    char buf[96];
                    std::snprintf(buf, sizeof buf, "hp path following stalled at t=%g", t);
                    throw HPStall(buf);
                }
            }
        }
        R.status = BIResult::OK;
    } catch (const HPStall& e) {
        R.status = BIResult::STALL;
        R.message = e.what();
    } catch (const SolveError& e) {
        R.status = BIResult::FAILED;
        R.message = e.what();
        have_r = false;
    }
    R.steps = steps;
    R.flips = M.log;
    R.final_tail = M.S.tail;
    if (have_r) {
        R.r.resize(nv);
        for (int i = 0; i < nv; ++i) R.r[i] = r[i].to_double();
        // bi_hp.coordinates: numeric_mesh of the final triangulation (ctx.prec = prec)
        auto L = bi_detail::numeric_lengths(M.S, N, prec);
        bi_detail::coordinates(nv, M.S.tail, M.S.twin, L, R.r, R.X, R.close_err);
    }
    return R;
}

}  // namespace alex
