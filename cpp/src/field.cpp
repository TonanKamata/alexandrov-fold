#include "alex/field.hpp"

#include <cmath>
#include <stdexcept>

#include <flint/acb_poly.h>
#include <flint/arb.h>
#include <flint/arb_fmpz_poly.h>
#include <flint/fmpz_poly.h>
#include <flint/fmpz_poly_factor.h>
#include <flint/fmpz_vec.h>

namespace alex {

namespace {

struct AcbBox {
    acb_t v;
    AcbBox() { acb_init(v); }
    ~AcbBox() { acb_clear(v); }
    AcbBox(const AcbBox& o) { acb_init(v); acb_set(v, o.v); }
    AcbBox& operator=(const AcbBox& o) { acb_set(v, o.v); return *this; }
};

struct FmpqPoly {
    fmpq_poly_t p;
    FmpqPoly() { fmpq_poly_init(p); }
    ~FmpqPoly() { fmpq_poly_clear(p); }
};

void parse_fmpq(fmpq_t q, const std::string& s) {
    if (fmpq_set_str(q, s.c_str(), 10) != 0) throw std::invalid_argument("bad rational: " + s);
    fmpq_canonicalise(q);
}

void parse_poly(fmpq_poly_t p, const std::vector<std::string>& c) {
    fmpq_t q;
    fmpq_init(q);
    fmpq_poly_zero(p);
    for (size_t k = 0; k < c.size(); ++k) {
        parse_fmpq(q, c[k]);
        fmpq_poly_set_coeff_fmpq(p, (slong)k, q);
    }
    fmpq_clear(q);
}

// Root of f tracked across precisions: at each precision all roots are isolated by
// arb_fmpz_poly_complex_roots (pairwise disjoint balls, one root each), and the ball
// overlapping the previous enclosure is kept.
struct RootTracker {
    fmpz_poly_t f;
    AcbBox cur;
    long cur_prec = 0;
    RootTracker(const fmpq_poly_t fq) {
        fmpz_poly_init(f);
        fmpq_poly_get_numerator(f, fq);
    }
    ~RootTracker() { fmpz_poly_clear(f); }
    RootTracker(const RootTracker&) = delete;

    // all isolated roots at precision prec
    std::vector<AcbBox> roots(long prec) const {
        slong d = fmpz_poly_degree(f);
        acb_ptr r = _acb_vec_init(d);
        arb_fmpz_poly_complex_roots(r, f, 0, prec);
        std::vector<AcbBox> out(d);
        for (slong i = 0; i < d; ++i) acb_set(out[i].v, r + i);
        _acb_vec_clear(r, d);
        return out;
    }

    void select(double re, double im) {
        long prec = 128;
        auto rs = roots(prec);
        int best = -1;
        double bd = INFINITY, second = INFINITY;
        for (size_t i = 0; i < rs.size(); ++i) {
            double x = arf_get_d(arb_midref(acb_realref(rs[i].v)), ARF_RND_NEAR);
            double y = arf_get_d(arb_midref(acb_imagref(rs[i].v)), ARF_RND_NEAR);
            double dd = std::hypot(x - re, y - im);
            if (dd < bd) { second = bd; bd = dd; best = (int)i; }
            else if (dd < second) second = dd;
        }
        if (best < 0 || !(bd < 0.5 * second))
            throw std::invalid_argument("embedding hint does not single out a root");
        cur = rs[best];
        cur_prec = prec;
    }

    void get(acb_t out, long prec) {
        while (cur_prec < prec) {
            long p = 2 * cur_prec;
            auto rs = roots(p);
            int hit = -1, nhit = 0;
            for (size_t i = 0; i < rs.size(); ++i)
                if (acb_overlaps(rs[i].v, cur.v)) { hit = (int)i; ++nhit; }
            if (nhit != 1) throw std::runtime_error("root tracking lost uniqueness");
            cur = rs[hit];
            cur_prec = p;
        }
        acb_set_round(out, cur.v, prec);
    }
};

}  // namespace

// ---- Field -------------------------------------------------------------------------

Field::~Field() {
    delete conj_basis_;
    if (nf_) {
        nf_clear(nf_);
        delete nf_;
    }
}

long Field::degree() const { return fmpq_poly_degree(nf_->pol); }

std::unique_ptr<Field> Field::cyclotomic(unsigned long N) {
    if (N == 0) throw std::invalid_argument("N must be positive");
    std::unique_ptr<Field> K(new Field());
    fmpz_poly_t fz;
    fmpz_poly_init(fz);
    fmpz_poly_cyclotomic(fz, N);
    FmpqPoly fq;
    fmpq_poly_set_fmpz_poly(fq.p, fz);
    fmpz_poly_clear(fz);
    K->nf_ = new nf_struct;
    nf_init(K->nf_, fq.p);
    K->name_ = "Q(zeta_" + std::to_string(N) + ")";
    K->gen_enc_ = [N](acb_t out, long prec) {
        // exp(2 pi i / N) = cos(pi * 2/N) + i sin(pi * 2/N)
        fmpq_t x;
        fmpq_init(x);
        fmpq_set_si(x, 2, N);
        arb_sin_cos_pi_fmpq(acb_imagref(out), acb_realref(out), x, prec);
        fmpq_clear(x);
    };
    // conj(zeta) = zeta^(N-1); for N <= 2 the field is Q and conj is the identity.
    if (N <= 2) {
        K->conj_identity_ = true;
    } else {
        std::vector<std::string> img(N, "0");
        img[N - 1] = "1";  // x^(N-1), reduced modulo f inside from_coeffs
        K->init_conj(img);
    }
    return K;
}

std::unique_ptr<Field> Field::from_poly(const std::vector<std::string>& f, double re,
                                        double im,
                                        const std::vector<std::string>& conj_image) {
    std::unique_ptr<Field> K(new Field());
    FmpqPoly fq;
    parse_poly(fq.p, f);
    if (fmpq_poly_degree(fq.p) < 1) throw std::invalid_argument("degree must be >= 1");
    {
        fmpz_poly_t fz;
        fmpz_poly_init(fz);
        fmpq_poly_get_numerator(fz, fq.p);
        fmpz_poly_factor_t fac;
        fmpz_poly_factor_init(fac);
        fmpz_poly_factor(fac, fz);
        bool irred = fac->num == 1 && fac->exp[0] == 1;
        fmpz_poly_factor_clear(fac);
        fmpz_poly_clear(fz);
        if (!irred) throw std::invalid_argument("defining polynomial is not irreducible");
    }
    K->nf_ = new nf_struct;
    nf_init(K->nf_, fq.p);
    K->name_ = "Q[x]/(f), deg " + std::to_string(fmpq_poly_degree(fq.p));
    auto tr = std::make_shared<RootTracker>(fq.p);
    tr->select(re, im);
    K->gen_enc_ = [tr](acb_t out, long prec) { tr->get(out, prec); };

    if (conj_image.empty()) {
        // conj = identity needs a real root (certified by the root isolation)
        if (!acb_is_real(tr->cur.v))
            throw std::invalid_argument("identity conjugation needs a real embedding");
        K->conj_identity_ = true;
        return K;
    }
    K->init_conj(conj_image);

    // Certify that sigma(gen) = conj(gen) in the embedding: sigma(gen) is a root of f
    // (checked exactly in init_conj); its enclosure must meet the conjugate of the chosen
    // root's ball and no other isolated root ball.
    long prec = 128;
    AcbBox g, cg, s;
    K->gen_enclosure(g.v, prec);
    acb_conj(cg.v, g.v);
    K->embed(s.v, (*K->conj_basis_)[1 % K->degree()], prec);
    auto rs = tr->roots(prec);
    int nhit = 0;
    bool conj_hit = false;
    for (auto& r : rs)
        if (acb_overlaps(r.v, s.v)) {
            ++nhit;
            if (acb_overlaps(r.v, cg.v)) conj_hit = true;
        }
    if (nhit != 1 || !conj_hit)
        throw std::invalid_argument("conj image is not complex conjugation in this embedding");
    return K;
}

void Field::init_conj(const std::vector<std::string>& conj_image) {
    Elem c = from_coeffs(conj_image);
    // exact check: f(c) = 0 in K
    FmpqPoly fq;
    fmpq_poly_set(fq.p, nf_->pol);
    Elem acc = zero(), cp = one();
    fmpq_t q;
    fmpq_init(q);
    for (slong k = 0; k <= fmpq_poly_degree(fq.p); ++k) {
        fmpq_poly_get_coeff_fmpq(q, fq.p, k);
        Elem t(*this);
        nf_elem_scalar_mul_fmpq(t.raw(), cp.raw(), q, nf_);
        acc += t;
        cp *= c;
    }
    fmpq_clear(q);
    if (!acc.is_zero()) throw std::invalid_argument("conj image is not a root of f");
    conj_basis_ = new std::vector<Elem>();
    Elem p = one();
    for (long k = 0; k < degree(); ++k) {
        conj_basis_->push_back(p);
        p *= c;
    }
    if (degree() == 1) conj_basis_->push_back(c);  // so that index 1 % 1 == 0 is defined
    count.reset();
}

Elem Field::zero() const { return from_int(0); }
Elem Field::one() const { return from_int(1); }

Elem Field::gen() const {
    Elem e(*this);
    nf_elem_gen(e.raw(), nf_);
    return e;
}

Elem Field::from_int(long c) const {
    Elem e(*this);
    nf_elem_set_si(e.raw(), c, nf_);
    return e;
}

Elem Field::from_rational(const std::string& pq) const {
    Elem e(*this);
    fmpq_t q;
    fmpq_init(q);
    parse_fmpq(q, pq);
    nf_elem_set_fmpq(e.raw(), q, nf_);
    fmpq_clear(q);
    return e;
}

Elem Field::from_coeffs(const std::vector<std::string>& c) const {
    FmpqPoly p;
    parse_poly(p.p, c);
    fmpq_poly_rem(p.p, p.p, nf_->pol);
    Elem e(*this);
    nf_elem_set_fmpq_poly(e.raw(), p.p, nf_);
    return e;
}

void Field::gen_enclosure(acb_t out, long prec) const { gen_enc_(out, prec); }

void Field::embed(acb_t out, const Elem& a, long prec) const {
    FmpqPoly p;
    nf_elem_get_fmpq_poly(p.p, a.raw(), nf_);
    acb_poly_t ap;
    acb_poly_init(ap);
    acb_poly_set_fmpq_poly(ap, p.p, prec);
    AcbBox g;
    gen_enc_(g.v, prec);
    acb_poly_evaluate(out, ap, g.v, prec);
    acb_poly_clear(ap);
}

// ---- Elem --------------------------------------------------------------------------

Elem::Elem(const Field& K) : K_(&K), a_(new nf_elem_struct) { nf_elem_init(a_, K.nf_); }

Elem::Elem(const Elem& o) : K_(o.K_), a_(new nf_elem_struct) {
    nf_elem_init(a_, K_->nf_);
    nf_elem_set(a_, o.a_, K_->nf_);
}

Elem::Elem(Elem&& o) noexcept : K_(o.K_), a_(o.a_) { o.a_ = nullptr; }

Elem& Elem::operator=(const Elem& o) {
    if (this == &o) return *this;
    if (K_ != o.K_) throw std::logic_error("elements of different fields");
    if (!a_) {
        a_ = new nf_elem_struct;
        nf_elem_init(a_, K_->nf_);
    }
    nf_elem_set(a_, o.a_, K_->nf_);
    return *this;
}

Elem& Elem::operator=(Elem&& o) noexcept {
    std::swap(K_, o.K_);
    std::swap(a_, o.a_);
    return *this;
}

Elem::~Elem() {
    if (a_) {
        nf_elem_clear(a_, K_->nf_);
        delete a_;
    }
}

#define ALEX_SAME(b) \
    if (K_ != (b).K_) throw std::logic_error("elements of different fields")

Elem Elem::operator+(const Elem& b) const {
    ALEX_SAME(b);
    Elem r(*K_);
    nf_elem_add(r.a_, a_, b.a_, K_->nf_);
    ++K_->count.add;
    return r;
}
Elem Elem::operator-(const Elem& b) const {
    ALEX_SAME(b);
    Elem r(*K_);
    nf_elem_sub(r.a_, a_, b.a_, K_->nf_);
    ++K_->count.add;
    return r;
}
Elem Elem::operator*(const Elem& b) const {
    ALEX_SAME(b);
    Elem r(*K_);
    nf_elem_mul(r.a_, a_, b.a_, K_->nf_);
    ++K_->count.mul;
    return r;
}
Elem Elem::operator/(const Elem& b) const {
    ALEX_SAME(b);
    if (b.is_zero()) throw std::domain_error("division by zero in K");
    Elem r(*K_);
    nf_elem_div(r.a_, a_, b.a_, K_->nf_);
    ++K_->count.div;
    return r;
}
Elem Elem::operator-() const {
    Elem r(*K_);
    nf_elem_neg(r.a_, a_, K_->nf_);
    return r;
}
Elem& Elem::operator+=(const Elem& b) { return *this = *this + b; }
Elem& Elem::operator-=(const Elem& b) { return *this = *this - b; }
Elem& Elem::operator*=(const Elem& b) { return *this = *this * b; }

Elem Elem::pow(unsigned long e) const {
    Elem r(*K_);
    nf_elem_pow(r.a_, a_, e, K_->nf_);
    ++K_->count.mul;
    return r;
}

bool Elem::is_zero() const { return nf_elem_is_zero(a_, K_->nf_); }

bool Elem::operator==(const Elem& b) const {
    ALEX_SAME(b);
    return nf_elem_equal(a_, b.a_, K_->nf_);
}

Elem Elem::conj() const {
    ++K_->count.conj;
    if (K_->conj_identity_) return *this;
    FmpqPoly p;
    nf_elem_get_fmpq_poly(p.p, a_, K_->nf_);
    Elem r = K_->zero();
    fmpq_t q;
    fmpq_init(q);
    Elem t(*K_);
    for (slong k = 0; k <= fmpq_poly_degree(p.p); ++k) {
        fmpq_poly_get_coeff_fmpq(q, p.p, k);
        if (fmpq_is_zero(q)) continue;
        nf_elem_scalar_mul_fmpq(t.a_, (*K_->conj_basis_)[k].a_, q, K_->nf_);
        nf_elem_add(r.a_, r.a_, t.a_, K_->nf_);
    }
    fmpq_clear(q);
    return r;
}

std::vector<std::string> Elem::coeffs() const {
    FmpqPoly p;
    nf_elem_get_fmpq_poly(p.p, a_, K_->nf_);
    std::vector<std::string> out;
    fmpq_t q;
    fmpq_init(q);
    for (long k = 0; k < K_->degree(); ++k) {
        fmpq_poly_get_coeff_fmpq(q, p.p, k);
        char* s = fmpq_get_str(nullptr, 10, q);
        out.emplace_back(s);
        flint_free(s);
    }
    fmpq_clear(q);
    return out;
}

std::string Elem::str(const char* var) const {
    char* s = nf_elem_get_str_pretty(a_, var, K_->nf_);
    std::string r(s);
    flint_free(s);
    return r;
}

long Elem::bits() const {
    FmpqPoly p;
    nf_elem_get_fmpq_poly(p.p, a_, K_->nf_);
    slong len = fmpq_poly_length(p.p);
    long b = len ? std::labs((long)_fmpz_vec_max_bits(fmpq_poly_numref(p.p), len)) : 0;
    return std::max(b, (long)fmpz_bits(fmpq_poly_denref(p.p)));
}

// ---- sign predicates ---------------------------------------------------------------

namespace {

// sign of Re(embed(x)) (part = 0) or Im(embed(x)) (part = 1), given that it is nonzero
int numeric_sign(const Elem& x, int part) {
    const Field& K = x.field();
    ++K.count.sign_calls;
    AcbBox v;
    for (long prec = 64;; prec *= 2) {
        if (prec > K.max_prec_limit) throw std::runtime_error("sign: precision limit reached");
        if (prec > K.count.max_prec) K.count.max_prec = prec;
        K.embed(v.v, x, prec);
        const arb_struct* r = part ? acb_imagref(v.v) : acb_realref(v.v);
        if (arb_is_positive(r)) return 1;
        if (arb_is_negative(r)) return -1;
    }
}

}  // namespace

int sign(const Elem& x) {
    if (x.is_zero()) {
        ++x.field().count.sign_zero;
        return 0;
    }
    if (!x.is_real()) throw std::domain_error("sign of a non-real element");
    return numeric_sign(x, 0);
}

int sign_re(const Elem& z) { return sign(z + z.conj()); }

int sign_im(const Elem& z) {
    if (z == z.conj()) {
        ++z.field().count.sign_zero;
        return 0;
    }
    return numeric_sign(z, 1);
}

int cmp(const Elem& x, const Elem& y) { return sign(x - y); }

int orient(const Elem& a, const Elem& b, const Elem& c) {
    return sign_im((b - a).conj() * (c - a));
}

Elem norm2(const Elem& z) { return z * z.conj(); }

}  // namespace alex
