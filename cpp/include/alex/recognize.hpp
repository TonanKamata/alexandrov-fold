// Number-field guess from high-precision approximations (two-tier guess).
//
// Given approximations reps[i] of real algebraic numbers alpha_i, a guess is a polynomial
// f in Z[x], an approximation theta of a real root of f, and p_i in Q[x] with
// deg p_i < deg f such that alpha_i ~ p_i(theta). Nothing here is a proof: every guess is
// a candidate that certify.cpp verifies exactly.
//   * guess  : the main rule (LLL on the approximations at increasing precision);
//   * hguess : a cheaper heuristic first tier.
// Neither needs to be right: a wrong guess only fails the exact verification.
#pragma once

#include <chrono>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include <flint/arb.h>
#include <flint/fmpq_poly.h>
#include <flint/fmpz.h>
#include <flint/fmpz_poly.h>

namespace alex {
namespace rec {

// ---- RAII holders for the FLINT types used by the certificate --------------------
struct Arb {
    arb_t v;
    Arb() { arb_init(v); }
    Arb(const Arb& o) { arb_init(v); arb_set(v, o.v); }
    Arb(Arb&& o) noexcept { arb_init(v); arb_swap(v, o.v); }
    Arb& operator=(const Arb& o) { if (this != &o) arb_set(v, o.v); return *this; }
    Arb& operator=(Arb&& o) noexcept { arb_swap(v, o.v); return *this; }
    ~Arb() { arb_clear(v); }
};

struct Fmpz {
    fmpz_t v;
    Fmpz() { fmpz_init(v); }
    explicit Fmpz(long x) { fmpz_init_set_si(v, x); }
    Fmpz(const Fmpz& o) { fmpz_init_set(v, o.v); }
    Fmpz(Fmpz&& o) noexcept { fmpz_init(v); fmpz_swap(v, o.v); }
    Fmpz& operator=(const Fmpz& o) { if (this != &o) fmpz_set(v, o.v); return *this; }
    Fmpz& operator=(Fmpz&& o) noexcept { fmpz_swap(v, o.v); return *this; }
    ~Fmpz() { fmpz_clear(v); }
};

struct ZPoly {
    fmpz_poly_t v;
    ZPoly() { fmpz_poly_init(v); }
    ZPoly(const ZPoly& o) { fmpz_poly_init(v); fmpz_poly_set(v, o.v); }
    ZPoly(ZPoly&& o) noexcept { fmpz_poly_init(v); fmpz_poly_swap(v, o.v); }
    ZPoly& operator=(const ZPoly& o) { if (this != &o) fmpz_poly_set(v, o.v); return *this; }
    ZPoly& operator=(ZPoly&& o) noexcept { fmpz_poly_swap(v, o.v); return *this; }
    ~ZPoly() { fmpz_poly_clear(v); }
    long degree() const { return fmpz_poly_degree(v); }
};

struct QPoly {
    fmpq_poly_t v;
    QPoly() { fmpq_poly_init(v); }
    QPoly(const QPoly& o) { fmpq_poly_init(v); fmpq_poly_set(v, o.v); }
    QPoly(QPoly&& o) noexcept { fmpq_poly_init(v); fmpq_poly_swap(v, o.v); }
    QPoly& operator=(const QPoly& o) { if (this != &o) fmpq_poly_set(v, o.v); return *this; }
    QPoly& operator=(QPoly&& o) noexcept { fmpq_poly_swap(v, o.v); return *this; }
    ~QPoly() { fmpq_poly_clear(v); }
    long degree() const { return fmpq_poly_degree(v); }
};

struct Timeout : std::runtime_error {
    Timeout() : std::runtime_error("time budget") {}
};

// A guessed field Q(theta) = Q[x]/(f) and coordinates alpha_i ~ polys[i](theta).
struct Guess {
    ZPoly f;
    Arb theta;
    std::vector<QPoly> polys;
};

// Provable guess (recognize.guess). reps are evaluated at working precision prec
// (s + 64 is a typical choice). Throws Timeout once `deadline` is passed inside the
// field-extension scan (as recognize.guess with a deadline). Returns false if no guess.
bool guess(const std::vector<Arb>& reps, long s, long prec, Guess& out,
           const std::chrono::steady_clock::time_point* deadline = nullptr);

// Heuristic guess (recognize.hguess, tmax = 8).
bool hguess(const std::vector<Arb>& reps, long s, long prec, Guess& out, int tmax = 8);

// Integer polynomial printed as coefficients low to high.
std::vector<std::string> coeff_strings(const fmpz_poly_t f);

}  // namespace rec
}  // namespace alex
