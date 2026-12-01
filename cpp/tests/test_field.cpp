#include <stdexcept>
#include <string>

#include "alex/field.hpp"
#include "check.hpp"

using namespace alex;

static void cyclotomic_5() {
    auto K = Field::cyclotomic(5);
    const Field& k = *K;
    Elem z = k.gen();
    CHECK(k.degree() == 4);
    CHECK((k.one() + z + z.pow(2) + z.pow(3) + z.pow(4)).is_zero());
    CHECK(z.conj() == z.pow(4));
    CHECK(z.conj().conj() == z);
    Elem s = z + z.pow(4);  // 2 cos(2 pi/5) = (sqrt5 - 1)/2
    CHECK(s.is_real());
    CHECK((s * s + s - k.one()).is_zero());
    CHECK(sign(s) == 1);
    CHECK(sign(z.pow(2) + z.pow(3)) == -1);  // 2 cos(4 pi/5)
    CHECK(cmp(s, k.from_rational("309/500")) == 1);   // 0.6180339...
    CHECK(cmp(s, k.from_rational("31/50")) == -1);
    CHECK(sign_im(z) == 1);
    CHECK(sign_im(z.pow(4)) == -1);
    CHECK(sign_re(z.pow(2)) == -1);
    Elem o = k.zero(), one = k.one();
    CHECK(orient(o, one, z) == 1);
    CHECK(orient(o, z, one) == -1);
    CHECK(orient(o, z, z * k.from_int(2)) == 0);
    CHECK(sign(norm2(z) - one) == 0);
    CHECK_THROWS(sign(z), std::domain_error);
    CHECK_THROWS(z / k.zero(), std::domain_error);
}

static void gaussian() {
    auto K = Field::cyclotomic(4);  // Q(i)
    const Field& k = *K;
    Elem i = k.gen();
    CHECK((i * i + k.one()).is_zero());
    Elem w = k.from_int(3) + k.from_int(4) * i;
    CHECK(norm2(w) == k.from_int(25));
    CHECK(sign_im(w) == 1);
    CHECK(sign_re(-w) == -1);
    CHECK(w.coeffs()[0] == "3" && w.coeffs()[1] == "4");
}

static void cyclotomic_7_and_60() {
    auto K = Field::cyclotomic(7);
    Elem z = K->gen();
    Elem c = z + z.pow(6);  // 2 cos(2 pi/7) = 1.2469796...
    CHECK(cmp(c, K->from_rational("6/5")) == 1);
    CHECK(cmp(c, K->from_rational("5/4")) == -1);

    auto L = Field::cyclotomic(60);
    Elem u = L->gen();
    // three consecutive 60th roots of unity are counter-clockwise
    CHECK(orient(u, u.pow(2), u.pow(3)) == 1);
    CHECK(orient(u.pow(3), u.pow(2), u) == -1);
    // i = zeta_60^15, sqrt3 = zeta_12 + zeta_12^-1 = u^5 + u^55
    Elem s3 = u.pow(5) + u.pow(55);
    CHECK(s3 * s3 == L->from_int(3));
    CHECK(sign(s3) == 1);
}

// sqrt2 against its 60-digit truncation: the difference is about 1e-61, so the sign
// needs more than the first working precision.
static void near_zero() {
    auto K = Field::from_poly({"-2", "0", "1"}, 1.4, 0.0);
    const Field& k = *K;
    Elem r = k.gen();
    std::string t = "1414213562373095048801688724209698078569671875376948073176679";
    std::string den = "1" + std::string(60, '0');
    Elem lo = k.from_rational(t + "/" + den);
    k.count.reset();
    CHECK(cmp(r, lo) == 1);
    CHECK(k.count.max_prec >= 256);
    CHECK(cmp(r, k.from_rational(t.substr(0, t.size() - 1) + "9/" + den)) == 1);
    Elem up = k.from_rational("1414213562373095048801688724209698078569671875376948073176680/" + den);
    CHECK(cmp(r, up) == -1);
    auto M = Field::from_poly({"-2", "0", "1"}, -1.4, 0.0);
    CHECK(sign(M->gen()) == -1);
}

static void general_fields() {
    // plastic number: real root of x^3 - x - 1
    auto P = Field::from_poly({"-1", "-1", "0", "1"}, 1.32, 0.0);
    CHECK(cmp(P->gen(), P->one()) == 1);
    CHECK(cmp(P->gen(), P->from_rational("4/3")) == -1);
    // identity conjugation on a complex root is rejected
    CHECK_THROWS(Field::from_poly({"-1", "-1", "0", "1"}, -0.66, 0.56), std::invalid_argument);
    // Q(sqrt -3) via x^2 + x + 1, conj x -> -1 - x
    auto E = Field::from_poly({"1", "1", "1"}, -0.5, 0.87, {"-1", "-1"});
    CHECK(sign_im(E->gen()) == 1);
    CHECK(E->gen().conj() == E->gen() * E->gen());
    CHECK_THROWS(Field::from_poly({"1", "1", "1"}, -0.5, 0.87, {"0", "1"}),
                 std::invalid_argument);  // identity is not conjugation here
    // x^3 - 2 at a complex root: K is not closed under conjugation; x -> x is not a fix
    CHECK_THROWS(Field::from_poly({"-2", "0", "0", "1"}, -0.63, 1.09, {"0", "1"}),
                 std::invalid_argument);
    // reducible polynomial
    CHECK_THROWS(Field::from_poly({"-1", "0", "1"}, 1.0, 0.0), std::invalid_argument);
    // ambiguous hint
    CHECK_THROWS(Field::from_poly({"-2", "0", "1"}, 0.0, 0.0), std::invalid_argument);
}

static void counters_and_bits() {
    auto K = Field::cyclotomic(12);
    const Field& k = *K;
    k.count.reset();
    Elem z = k.gen();
    Elem a = z * z + z;
    (void)a;
    CHECK(k.count.mul == 1 && k.count.add == 1);
    Elem b = k.from_rational("1/1024") * z;
    CHECK(b.bits() == 11);
}

int main() {
    cyclotomic_5();
    gaussian();
    cyclotomic_7_and_60();
    near_zero();
    general_fields();
    counters_and_bits();
    TEST_MAIN_END();
}
