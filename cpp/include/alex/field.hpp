// Number field K = Q[x]/(f) with a fixed complex embedding and complex conjugation.
//
// Assumption (checked at construction): K is closed under complex conjugation in the
// chosen embedding, i.e. there is a field automorphism `conj` of K with
// embed(conj(a)) = complex-conjugate(embed(a)). This covers Q(i), Q(zeta_N) and every
// field with a real embedding (conj = identity).
//
// Under this assumption every sign we need is decided exactly:
//   * x == 0 is the exact test in K;
//   * if x != 0 then embed(x) != 0 (embeddings are injective), so evaluating embed(x)
//     with ball arithmetic at doubling precision eventually excludes 0.
// Real and imaginary parts are reached through conj: Re z = (z + conj z)/2 and
// Im z = 0 iff z == conj z.
#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include <flint/acb.h>
#include <flint/fmpq.h>
#include <flint/fmpq_poly.h>
#include <flint/nf.h>
#include <flint/nf_elem.h>

namespace alex {

class Elem;

// Counters of the operations in K and of the work spent on sign decisions (read by
// tests and measurements).
struct OpCount {
    std::uint64_t add = 0, mul = 0, div = 0, conj = 0;
    std::uint64_t sign_calls = 0;        // calls that needed a numerical evaluation
    std::uint64_t sign_zero = 0;         // calls answered by the exact zero test
    std::int64_t max_prec = 0;           // largest working precision used (bits)
    void reset() { *this = OpCount{}; }
};

class Field {
public:
    // Q(zeta_N), zeta_N = exp(2 pi i / N), conj(zeta) = zeta^(N-1).
    static std::unique_ptr<Field> cyclotomic(unsigned long N);

    // Q[x]/(f) for irreducible f (coefficients low to high, rationals as "p/q"),
    // embedding at the root of f nearest to (re, im), and conj given by the image of
    // the generator as a polynomial in x (empty = identity, only for a real root).
    static std::unique_ptr<Field> from_poly(const std::vector<std::string>& f,
                                            double re, double im,
                                            const std::vector<std::string>& conj_image = {});

    ~Field();
    Field(const Field&) = delete;
    Field& operator=(const Field&) = delete;

    long degree() const;
    const nf_struct* nf() const { return nf_; }
    std::string name() const { return name_; }

    Elem zero() const;
    Elem one() const;
    Elem gen() const;
    Elem from_int(long c) const;
    Elem from_rational(const std::string& pq) const;           // "p/q" or "p"
    Elem from_coeffs(const std::vector<std::string>& c) const;  // sum c_k gen^k

    // Enclosure of the embedding of the generator with accuracy about `prec` bits.
    void gen_enclosure(acb_t out, long prec) const;
    // Enclosure of embed(a).
    void embed(acb_t out, const Elem& a, long prec) const;

    mutable OpCount count;
    long max_prec_limit = 1L << 20;  // guard; reaching it means a bug, not a hard input

private:
    Field() = default;
    void init_conj(const std::vector<std::string>& conj_image);
    nf_struct* nf_ = nullptr;
    std::string name_;
    std::function<void(acb_t, long)> gen_enc_;
    std::vector<Elem>* conj_basis_ = nullptr;  // conj(gen^k), k < degree
    bool conj_identity_ = false;
    friend class Elem;
};

class Elem {
public:
    explicit Elem(const Field& K);
    Elem(const Elem& o);
    Elem(Elem&& o) noexcept;
    Elem& operator=(const Elem& o);
    Elem& operator=(Elem&& o) noexcept;
    ~Elem();

    const Field& field() const { return *K_; }
    nf_elem_struct* raw() { return a_; }
    const nf_elem_struct* raw() const { return a_; }

    Elem operator+(const Elem& b) const;
    Elem operator-(const Elem& b) const;
    Elem operator*(const Elem& b) const;
    Elem operator/(const Elem& b) const;  // throws on division by zero
    Elem operator-() const;
    Elem& operator+=(const Elem& b);
    Elem& operator-=(const Elem& b);
    Elem& operator*=(const Elem& b);
    Elem pow(unsigned long e) const;

    bool is_zero() const;
    bool operator==(const Elem& b) const;
    bool operator!=(const Elem& b) const { return !(*this == b); }

    Elem conj() const;
    bool is_real() const { return *this == conj(); }

    // Coefficients in the power basis as "p/q" strings, low to high (length = degree).
    std::vector<std::string> coeffs() const;
    std::string str(const char* var = "z") const;
    // Size measure: max bits of the integer numerator coefficients and the denominator.
    long bits() const;

private:
    const Field* K_;
    nf_elem_struct* a_;
};

// ---- exact sign predicates --------------------------------------------------------
// sign of a real element (throws std::domain_error if x is not real)
int sign(const Elem& x);
int sign_re(const Elem& z);
int sign_im(const Elem& z);
// compare two real elements: sign(x - y)
int cmp(const Elem& x, const Elem& y);
// orientation of the plane points a, b, c in K (subset of C): sign of Im(conj(b-a)(c-a)),
// +1 for counter-clockwise
int orient(const Elem& a, const Elem& b, const Elem& c);
// |z|^2 = z conj(z), a real element
Elem norm2(const Elem& z);

}  // namespace alex
