// Guesser, HeuristicGuesser, guess, hguess.
#include "alex/recognize.hpp"

#include <algorithm>
#include <atomic>
#include <cstdlib>
#include <exception>
#include <mutex>
#include <optional>
#include <thread>

#include <flint/arb_fmpz_poly.h>
#include <flint/fmpq.h>
#include <flint/fmpz_lll.h>
#include <flint/fmpz_mat.h>
#include <flint/fmpz_poly_factor.h>

namespace alex {
namespace rec {

namespace {

using Vec = std::vector<Fmpz>;

// Independent LLL calls (one per value) run on several threads; results are stored per
// index, so the outcome is the same as that of a sequential loop.
// Env CERT_THREADS (default: hardware concurrency, at most 8).
int n_threads() {
    static const int n = [] {
        if (const char* e = std::getenv("CERT_THREADS")) return std::max(1, std::atoi(e));
        return (int)std::max(1u, std::min(8u, std::thread::hardware_concurrency()));
    }();
    return n;
}

template <class Fn>
void parallel_for(const std::vector<size_t>& idx, Fn fn) {
    const int nt = std::min<int>(n_threads(), (int)idx.size());
    if (nt <= 1) {
        for (size_t i : idx) fn(i);
        return;
    }
    std::atomic<size_t> next{0};
    std::exception_ptr err;
    std::mutex mu;
    std::vector<std::thread> th;
    for (int t = 0; t < nt; ++t)
        th.emplace_back([&] {
            for (size_t k; (k = next++) < idx.size();) {
                try {
                    fn(idx[k]);
                } catch (...) {
                    std::lock_guard<std::mutex> lk(mu);
                    if (!err) err = std::current_exception();
                }
            }
            flint_cleanup();
        });
    for (auto& x : th) x.join();
    if (err) std::rethrow_exception(err);
}

// Guesser (heur = false) or HeuristicGuesser (heur = true) at working precision s.
struct Guesser {
    long s, D, cap, prec;
    bool heur;
    // heuristic tier: membership via f'(theta) * alpha
    bool has_field = false;
    const std::vector<Arb>* field_powers = nullptr;
    Arb dth;
    QPoly fq, inv;

    Guesser(long s_, long prec_, bool heur_) : s(s_), prec(prec_), heur(heur_) {
        D = 1;
        while ((D + 1) * (D + 1) * (D + 1) <= s) ++D;  // floor(s^(1/3)), >= 1
        cap = s / (4 * D);
        if (heur) D = std::max(1L, std::min(256L, s / (2 * (200 + 16)) - 2));
    }

    // Integer relation u with acceptance tests of Guesser.relation.
    std::optional<Vec> relation(const std::vector<const arb_struct*>& vals) {
        const long m = static_cast<long>(vals.size());
        // HeuristicGuesser.relation: cap per call (kept local so that calls may run in parallel)
        const long cap = heur ? std::max(1L, s / (2 * m) - 16) : this->cap;
        Vec a(m);
        {
            Arb t, half;
            arb_set_d(half.v, 0.5);
            arf_t mid;
            arf_init(mid);
            for (long i = 0; i < m; ++i) {
                arb_mul_2exp_si(t.v, vals[i], s);
                arb_add(t.v, t.v, half.v, prec);
                arf_set(mid, arb_midref(t.v));
                arf_get_fmpz(a[i].v, mid, ARF_RND_FLOOR);
            }
            arf_clear(mid);
        }
        fmpz_mat_t L;
        fmpz_mat_init(L, m, m + 1);
        for (long i = 0; i < m; ++i) {
            fmpz_one(fmpz_mat_entry(L, i, i));
            fmpz_set(fmpz_mat_entry(L, i, m), a[i].v);
        }
        fmpz_lll_t fl;
        fmpz_lll_context_init(fl, 0.99, 0.51, Z_BASIS, APPROX);
        fmpz_lll(L, nullptr, fl);
        Vec u(m);
        bool allzero = true;
        for (long i = 0; i < m; ++i) {
            fmpz_set(u[i].v, fmpz_mat_entry(L, 0, i));
            if (!fmpz_is_zero(u[i].v)) allzero = false;
        }
        fmpz_mat_clear(L);
        if (allzero) return std::nullopt;
        Fmpz n2, r, t, lim;
        for (long i = 0; i < m; ++i) {
            fmpz_addmul(n2.v, u[i].v, u[i].v);
            fmpz_addmul(r.v, u[i].v, a[i].v);
        }
        fmpz_one(lim.v);
        fmpz_mul_2exp(lim.v, lim.v, 2 * cap);
        if (fmpz_cmp(n2.v, lim.v) > 0) return std::nullopt;
        // r <= sqrt(m) ||u|| + 1  as  r^2 <= m n2 + 2 isqrt(m n2) + 1
        fmpz_abs(r.v, r.v);
        fmpz_mul(r.v, r.v, r.v);
        fmpz_mul_si(t.v, n2.v, m);
        fmpz_sqrt(lim.v, t.v);
        fmpz_mul_2exp(lim.v, lim.v, 1);
        fmpz_add(lim.v, lim.v, t.v);
        fmpz_add_ui(lim.v, lim.v, 1);
        if (fmpz_cmp(r.v, lim.v) > 0) return std::nullopt;
        return u;
    }

    static std::vector<const arb_struct*> ptrs(const std::vector<Arb>& v, size_t n) {
        std::vector<const arb_struct*> p;
        for (size_t i = 0; i < n; ++i) p.push_back(v[i].v);
        return p;
    }

    static ZPoly zpoly(const Vec& u) {
        ZPoly f;
        for (size_t i = 0; i < u.size(); ++i) fmpz_poly_set_coeff_fmpz(f.v, (slong)i, u[i].v);
        return f;
    }

    // Guesser.minpoly
    std::optional<ZPoly> minpoly_base(const arb_t x, long step) {
        std::vector<Arb> pw(1);
        arb_one(pw[0].v);
        for (long d = 1; d <= D; ++d) {
            pw.emplace_back();
            arb_mul(pw.back().v, pw[d - 1].v, x, prec);
            if (d % step) continue;
            auto u = relation(ptrs(pw, pw.size()));
            if (u && !fmpz_is_zero(u->back().v)) {
                ZPoly f = zpoly(*u);
                Fmpz c;
                fmpz_poly_content(c.v, f.v);
                if (!fmpz_is_one(c.v)) fmpz_poly_scalar_divexact_fmpz(f.v, f.v, c.v);
                if (step > 1) {
                    fmpz_poly_factor_t fac;
                    fmpz_poly_factor_init(fac);
                    fmpz_poly_factor(fac, f.v);
                    bool ok = fac->num == 1 && fac->exp[0] == 1;
                    fmpz_poly_factor_clear(fac);
                    if (!ok) return std::nullopt;
                }
                return f;
            }
        }
        return std::nullopt;
    }

    // HeuristicGuesser.minpoly
    std::optional<ZPoly> minpoly_heur(const arb_t x, long step) {
        std::vector<Arb> pw(1);
        arb_one(pw[0].v);
        Arb thr;
        arb_one(thr.v);
        arb_mul_2exp_si(thr.v, thr.v, -(s / 2));
        for (long d = step; d <= D; d *= 2) {
            while ((long)pw.size() <= d) {
                pw.emplace_back();
                arb_mul(pw.back().v, pw[pw.size() - 2].v, x, prec);
            }
            auto u = relation(ptrs(pw, d + 1));
            if (!u) continue;
            bool any = false;
            for (size_t i = 1; i < u->size(); ++i)
                if (!fmpz_is_zero((*u)[i].v)) any = true;
            if (!any) continue;
            ZPoly U = zpoly(*u);
            fmpz_poly_factor_t fac;
            fmpz_poly_factor_init(fac);
            fmpz_poly_factor(fac, U.v);
            int best = -1;
            Arb bestv, val;
            for (slong k = 0; k < fac->num; ++k) {
                slong dg = fmpz_poly_degree(fac->p + k);
                if (dg < 1 || dg % step) continue;
                arb_fmpz_poly_evaluate_arb(val.v, fac->p + k, x, prec);
                arb_abs(val.v, val.v);
                arb_get_mid_arb(val.v, val.v);
                if (best < 0 || arb_lt(val.v, bestv.v)) {
                    best = (int)k;
                    bestv = val;
                }
            }
            std::optional<ZPoly> res;
            if (best >= 0 && arb_lt(bestv.v, thr.v)) {
                ZPoly p;
                fmpz_poly_set(p.v, fac->p + best);
                res = std::move(p);
            }
            fmpz_poly_factor_clear(fac);
            if (res) return res;
        }
        return std::nullopt;
    }

    // The sign of a relation returned by LLL depends on the FLINT build (observed: macOS and
    // Linux differ on the same integers), so the leading coefficient is made positive here.
    std::optional<ZPoly> minpoly(const arb_t x, long step = 1) {
        auto f = heur ? minpoly_heur(x, step) : minpoly_base(x, step);
        if (f && fmpz_sgn(fmpz_poly_lead(f->v)) < 0) fmpz_poly_neg(f->v, f->v);
        return f;
    }

    // Guesser.in_field
    std::optional<QPoly> in_field_plain(const arb_t alpha, const std::vector<Arb>& powers) {
        auto p = ptrs(powers, powers.size());
        p.push_back(alpha);
        auto u = relation(p);
        if (!u || fmpz_is_zero(u->back().v)) return std::nullopt;
        QPoly q;
        fmpq_t c;
        fmpq_init(c);
        for (size_t i = 0; i + 1 < u->size(); ++i) {
            fmpz_neg(fmpq_numref(c), (*u)[i].v);
            fmpz_set(fmpq_denref(c), u->back().v);
            fmpq_canonicalise(c);
            fmpq_poly_set_coeff_fmpq(q.v, (slong)i, c);
        }
        fmpq_clear(c);
        return q;
    }

    // HeuristicGuesser.set_field
    void set_field(const ZPoly& f, const std::vector<Arb>& powers) {
        fmpq_poly_set_fmpz_poly(fq.v, f.v);
        QPoly df, g, t;
        fmpq_poly_derivative(df.v, fq.v);
        arb_zero(dth.v);
        Arb term;
        fmpq_t c;
        fmpq_init(c);
        for (slong i = 0; i <= fmpq_poly_degree(df.v) && i < (slong)powers.size(); ++i) {
            fmpq_poly_get_coeff_fmpq(c, df.v, i);
            arb_mul_fmpz(term.v, powers[i].v, fmpq_numref(c), prec);
            arb_div_fmpz(term.v, term.v, fmpq_denref(c), prec);
            arb_add(dth.v, dth.v, term.v, prec);
        }
        fmpq_clear(c);
        fmpq_poly_xgcd(g.v, inv.v, t.v, df.v, fq.v);
        if (!fmpq_poly_is_one(g.v)) throw std::logic_error("hguess: f not squarefree");
        field_powers = &powers;
        has_field = true;
    }

    // Guesser.in_field / HeuristicGuesser.in_field (powers identical to the field's)
    std::optional<QPoly> in_field(const arb_t alpha, const std::vector<Arb>& powers) {
        if (!heur || !has_field || &powers != field_powers || powers.size() < 2)
            return in_field_plain(alpha, powers);
        Arb y;
        arb_mul(y.v, dth.v, alpha, prec);
        auto p = in_field_plain(y.v, powers);
        if (!p) return std::nullopt;
        fmpq_poly_mul(p->v, p->v, inv.v);
        fmpq_poly_rem(p->v, p->v, fq.v);
        return p;
    }
};

std::vector<Arb> powers_of(const arb_t th, long d, long prec) {
    std::vector<Arb> pw(1);
    arb_one(pw[0].v);
    for (long i = 0; i + 1 < d; ++i) {
        pw.emplace_back();
        arb_mul(pw.back().v, pw[i].v, th, prec);
    }
    return pw;
}

// recognize._coordinates; `theta_set` false means all values rational. memo[i], if set,
// is g.in_field(reps[i], powers) already computed for the final field.
bool coordinates(Guesser& g, const std::vector<Arb>& reps, bool theta_set, const Arb& theta,
                 const ZPoly& f, const std::vector<Arb>& powers, Guess& out,
                 std::vector<std::optional<std::optional<QPoly>>>* memo = nullptr) {
    out.polys.clear();
    if (!theta_set) {
        fmpz_poly_zero(out.f.v);
        fmpz_poly_set_coeff_si(out.f.v, 1, 1);
        arb_zero(out.theta.v);
    } else {
        out.f = f;
        out.theta = theta;
    }
    const size_t n = reps.size();
    std::vector<std::optional<QPoly>> res(n);
    std::vector<size_t> todo;
    for (size_t i = 0; i < n; ++i) {
        if (out.f.degree() != 1 && memo && (*memo)[i]) res[i] = *(*memo)[i];
        else todo.push_back(i);
    }
    Arb one;
    arb_one(one.v);
    parallel_for(todo, [&](size_t i) {
        if (out.f.degree() == 1) {
            auto u = g.relation({one.v, reps[i].v});
            if (!u || fmpz_is_zero((*u)[1].v)) return;
            QPoly q;
            fmpq_t c;
            fmpq_init(c);
            fmpz_neg(fmpq_numref(c), (*u)[0].v);
            fmpz_set(fmpq_denref(c), (*u)[1].v);
            fmpq_canonicalise(c);
            fmpq_poly_set_fmpq(q.v, c);
            fmpq_clear(c);
            res[i] = std::move(q);
        } else {
            res[i] = g.in_field(reps[i].v, powers);
        }
    });
    for (size_t i = 0; i < n; ++i) {
        if (!res[i]) return false;
        out.polys.push_back(std::move(*res[i]));
    }
    return true;
}

}  // namespace

std::vector<std::string> coeff_strings(const fmpz_poly_t f) {
    std::vector<std::string> out;
    Fmpz c;
    for (slong i = 0; i <= fmpz_poly_degree(f); ++i) {
        fmpz_poly_get_coeff_fmpz(c.v, f, i);
        char* str = fmpz_get_str(nullptr, 10, c.v);
        out.emplace_back(str);
        flint_free(str);
    }
    return out;
}

namespace {

// Runs fn on idx in batches of n_threads() (in order) and stops after the first batch in
// which fn returned false; returns false then. The answer and every stored result agree
// with the sequential loop that stops at the first failure.
template <class Fn>
bool parallel_until(const std::vector<size_t>& idx, Fn fn) {
    const size_t nt = n_threads();
    for (size_t b = 0; b < idx.size(); b += nt) {
        std::vector<size_t> batch(idx.begin() + b, idx.begin() + std::min(idx.size(), b + nt));
        std::vector<char> ok(batch.size(), 0);
        std::vector<size_t> pos(batch.size());
        for (size_t k = 0; k < batch.size(); ++k) pos[k] = k;
        parallel_for(pos, [&](size_t k) { ok[k] = fn(batch[k]) ? 1 : 0; });
        for (char c : ok)
            if (!c) return false;
    }
    return true;
}

using Memo = std::vector<std::optional<std::optional<QPoly>>>;

// g.in_field(reps[order[k]], powers) for the current field, filled lazily in parallel
// batches starting at position k (only for indices with need[i]).
const std::optional<QPoly>& member(Guesser& g, const std::vector<Arb>& reps, const std::vector<Arb>& powers,
                                   const std::vector<size_t>& order, size_t k, const std::vector<char>& need,
                                   Memo& memo) {
    const size_t i = order[k];
    if (!memo[i]) {
        std::vector<size_t> batch;
        for (size_t q = k; q < order.size() && batch.size() < (size_t)n_threads(); ++q)
            if (need[order[q]] && !memo[order[q]]) batch.push_back(order[q]);
        std::vector<std::optional<QPoly>> res(reps.size());
        parallel_for(batch, [&](size_t j) { res[j] = g.in_field(reps[j].v, powers); });
        for (size_t j : batch) memo[j] = std::move(res[j]);
    }
    return *memo[i];
}

// One candidate extension theta + t alpha: its minimal polynomial and, if usable, the
// two membership tests.
struct Ext {
    std::optional<ZPoly> ff;
    std::vector<Arb> pw;
    bool members = false;
};

Ext try_extension(Guesser& g, const Arb& theta, const Arb& alpha, long t, const ZPoly& f, bool provable) {
    Ext e;
    Arb th;
    arb_mul_si(th.v, alpha.v, t, g.prec);
    arb_add(th.v, th.v, theta.v, g.prec);
    e.ff = g.minpoly(th.v, f.degree());
    if (!e.ff) return e;
    if (provable ? e.ff->degree() <= f.degree() : e.ff->degree() == f.degree()) return e;
    e.pw = powers_of(th.v, e.ff->degree(), g.prec);
    e.members = g.in_field(theta.v, e.pw).has_value() && g.in_field(alpha.v, e.pw).has_value();
    return e;
}

}  // namespace

bool hguess(const std::vector<Arb>& reps, long s, long prec, Guess& out, int tmax) {
    Guesser g(s, prec, true);
    const size_t n = reps.size();
    std::vector<std::optional<ZPoly>> mres(n);
    std::vector<size_t> all(n);
    for (size_t i = 0; i < n; ++i) all[i] = i;
    if (!parallel_until(all, [&](size_t i) {
            mres[i] = g.minpoly(reps[i].v);
            return mres[i].has_value();
        }))
        return false;
    std::vector<ZPoly> mins;
    for (auto& m : mres) mins.push_back(std::move(*m));
    std::vector<size_t> order(all);
    std::stable_sort(order.begin(), order.end(),
                     [&](size_t a, size_t b) { return mins[a].degree() > mins[b].degree(); });
    std::vector<char> need(n);
    for (size_t i = 0; i < n; ++i) need[i] = mins[i].degree() != 1;
    bool theta_set = false;
    Arb theta;
    ZPoly f;
    std::vector<Arb> powers;
    Memo memo(n);
    if (!order.empty() && mins[order[0]].degree() > 1) {
        size_t i = order[0];
        theta = reps[i];
        f = mins[i];
        powers = powers_of(theta.v, f.degree(), prec);
        theta_set = true;
        g.set_field(f, powers);
    }
    for (size_t k = 1; k < order.size(); ++k) {
        const size_t i = order[k];
        const Arb& alpha = reps[i];
        if (mins[i].degree() == 1 || member(g, reps, powers, order, k, need, memo)) continue;
        if (2 * f.degree() > g.D) return false;
        std::vector<Ext> ext(tmax + 1);
        std::vector<size_t> ts;
        for (int t = 1; t <= tmax; ++t) ts.push_back(t);
        parallel_for(ts, [&](size_t t) { ext[t] = try_extension(g, theta, alpha, (long)t, f, false); });
        bool found = false;
        for (int t = 1; t <= tmax && !found; ++t) {
            Ext& e = ext[t];
            // same degree: alpha most likely in Q(theta) beyond the cap; needs higher s
            if (e.ff && e.ff->degree() == f.degree()) return false;
            if (!e.ff || !e.members) continue;
            Arb th;
            arb_mul_si(th.v, alpha.v, t, prec);
            arb_add(th.v, th.v, theta.v, prec);
            theta = th;
            found = true;
            f = std::move(*e.ff);
            powers = std::move(e.pw);
        }
        if (!found) return false;
        g.set_field(f, powers);
        memo.assign(n, std::nullopt);
    }
    return coordinates(g, reps, theta_set, theta, f, powers, out, &memo);
}

bool guess(const std::vector<Arb>& reps, long s, long prec, Guess& out,
           const std::chrono::steady_clock::time_point* deadline) {
    Guesser g(s, prec, false);
    const size_t n = reps.size();
    std::vector<size_t> order(n);
    for (size_t i = 0; i < n; ++i) order[i] = i;
    std::vector<char> need(n, 1);
    bool theta_set = false;
    Arb theta;
    ZPoly f;
    std::vector<Arb> powers;
    Memo memo(n);
    for (size_t k = 0; k < n; ++k) {
        const Arb& alpha = reps[k];
        if (theta_set && member(g, reps, powers, order, k, need, memo)) continue;
        if (!theta_set) {
            auto mu = g.minpoly(alpha.v);
            if (!mu) return false;
            if (mu->degree() == 1) continue;
            theta = alpha;
            f = std::move(*mu);
            powers = powers_of(theta.v, f.degree(), prec);
            theta_set = true;
            memo.assign(n, std::nullopt);
            continue;
        }
        // alpha is not in Q(theta), so the field generated by both has degree
        // [Q(theta, alpha) : Q(theta)] * deg f >= 2 deg f; beyond the bound D there is nothing to find
        if (2 * f.degree() > g.D) return false;
        // alpha is in the field searched for, so it has to have a minimal polynomial within
        // the same bounds; if none is found the D^2 extensions below will not succeed
        if (!g.minpoly(alpha.v)) return false;
        bool found = false;
        const long tmax = g.D * g.D;
        for (long t0 = 1; t0 <= tmax && !found; t0 += n_threads()) {
            if (deadline && std::chrono::steady_clock::now() > *deadline) throw Timeout();
            std::vector<size_t> ts;
            for (long t = t0; t <= tmax && t < t0 + n_threads(); ++t) ts.push_back((size_t)t);
            std::vector<Ext> ext(ts.size());
            std::vector<size_t> pos(ts.size());
            for (size_t q = 0; q < pos.size(); ++q) pos[q] = q;
            parallel_for(pos, [&](size_t q) { ext[q] = try_extension(g, theta, alpha, (long)ts[q], f, true); });
            for (size_t q = 0; q < ts.size() && !found; ++q) {
                Ext& e = ext[q];
                if (!e.ff || e.ff->degree() <= f.degree() || !e.members) continue;
                Arb th;
                arb_mul_si(th.v, alpha.v, (long)ts[q], prec);
                arb_add(th.v, th.v, theta.v, prec);
                theta = th;
                f = std::move(*e.ff);
                powers = std::move(e.pw);
                found = true;
            }
        }
        if (!found) return false;
        memo.assign(n, std::nullopt);
    }
    return coordinates(g, reps, theta_set, theta, f, powers, out, &memo);
}

}  // namespace rec
}  // namespace alex
