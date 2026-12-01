// Exact certificate on two small surfaces (BI flip logs and float X0 recorded
// from a reference run), plus negative controls: every single perturbed squared distance, a wrong
// minimal polynomial and an expired deadline must not be certified. The same for the
// interval certificate, which must refuse the second surface (it has a square face).
// Usage: test_certify <triangle_12_1.surf> <Square_Pyramid.surf>
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <stdexcept>
#include <string>
#include <vector>

#include <flint/fmpq.h>
#include <flint/fmpz.h>

#include "alex/certify.hpp"
#include "alex/surf_io.hpp"
#include "check.hpp"

using namespace alex;

namespace {

struct Case {
    long N;
    std::vector<long> tot;
    std::vector<int> flips;
    std::vector<std::array<double, 3>> X0;
    long degree;
    std::vector<int> faces;
    int edges;
    long s;
};

const Case kTriangle = {12,
                        {8, 8, 10, 8, 6, 8},
                        {17, 2, 14},
                        {{{0.7822220187810235, -0.05076930684710612, 0.46106154251841347}},
                         {{0.11258767518633107, -0.7910784877547155, 0.40162954320457844}},
                         {{-0.38741232481366883, -0.5024033531599275, -0.41486703772315625}},
                         {{0.6125876751863312, -0.5024033531599275, -0.41486703772315625}},
                         {{-0.4610108921024567, 1.1021709965004924, 0.10736593014396584}},
                         {{-0.887412324813669, 0.36362205062451103, -0.41486703772315625}}},
                        4,
                        {3, 3, 3, 3, 3, 3, 3, 3},
                        12,
                        512};

const Case kSquarePyramid = {12,
                             {7, 7, 8, 7, 7},
                             {14, 13, 13},
                             {{{-0.4999999997620582, -0.3928444434853376, -0.3345894652687712}},
                              {{0.5000000002379418, -0.3928444434853376, -0.3345894652687712}},
                              {{2.3794177739233646e-10, 0.473180960299101, -0.3345894652687712}},
                              {{0.5000000002377402, 0.18450582570417168, 0.4819071156590371}},
                              {{-0.4999999997618577, 0.18450582570417234, 0.48190711565903666}}},
                             1,
                             {3, 3, 3, 3, 4},
                             8,
                             256};

Surface final_surface(const SurfFile& F, const Case& c) {
    Surface E = *F.S;
    for (int h : c.flips) E.flip(h);
    return E;
}

// Adds 1/10^6 to the constant coefficient (coefficients are FLINT rationals "p" or "p/q").
std::vector<std::string> perturbed(std::vector<std::string> p) {
    if (p.empty()) p.push_back("0");
    fmpq_t c, d;
    fmpq_init(c);
    fmpq_init(d);
    fmpq_set_str(c, p[0].c_str(), 10);
    fmpq_set_si(d, 1, 1000000);
    fmpq_add(c, c, d);
    char* t = fmpq_get_str(nullptr, 10, c);
    p[0] = t;
    flint_free(t);
    fmpq_clear(c);
    fmpq_clear(d);
    return p;
}

void run_case(const char* path, const Case& c, bool controls) {
    SurfFile F = read_surf(path);
    CHECK(F.N == c.N);
    const Surface E = final_surface(F, c);
    const auto far = std::chrono::steady_clock::now() + std::chrono::seconds(600);
    CertResult R = certify_exact(E, c.N, c.tot, c.X0, far);
    std::printf("%s: %s s=%ld degree=%ld edges=%d\n", F.name.c_str(), R.status.c_str(), R.s, R.field_degree,
                R.n_edges);
    CHECK(R.status == "certified");
    CHECK(R.field_degree == c.degree);
    CHECK(R.face_sizes == c.faces);
    CHECK(R.n_edges == c.edges);
    CHECK(R.s == c.s);
    for (auto& kv : R.D) CHECK(kv.second > 0);

    const cert_test::LastCandidate L = cert_test::last_candidate();
    CHECK(cert_test::verify_candidate(E, L.f, L.theta, L.polys, L.key_of, L.s).empty());
    if (!controls) return;

    // every single squared distance perturbed by 1e-6 must be rejected
    const int nv = (int)c.X0.size();
    int rejected = 0, pairs = 0;
    for (int a = 0; a < nv; ++a)
        for (int b = a + 1; b < nv; ++b) {
            auto polys = L.polys;
            auto key = L.key_of;
            polys.push_back(perturbed(polys[key[a * nv + b]]));
            key[a * nv + b] = (int)polys.size() - 1;
            const std::string msg = cert_test::verify_candidate(E, L.f, L.theta, polys, key, L.s);
            ++pairs;
            if (!msg.empty()) ++rejected;
            else std::fprintf(stderr, "perturbed D_%d,%d accepted\n", a, b);
        }
    std::printf("perturbed squared distances rejected: %d/%d\n", rejected, pairs);
    CHECK(rejected == pairs);

    // wrong minimal polynomial: constant coefficient + 1
    {
        auto f = L.f;
        fmpz_t z;
        fmpz_init(z);
        fmpz_set_str(z, f[0].c_str(), 10);
        fmpz_add_ui(z, z, 1);
        char* sz = fmpz_get_str(nullptr, 10, z);
        f[0] = sz;
        flint_free(sz);
        fmpz_clear(z);
        std::string msg;
        try {
            msg = cert_test::verify_candidate(E, f, L.theta, L.polys, L.key_of, L.s);
        } catch (const std::exception& e) {
            msg = std::string("exception ") + e.what();
        }
        std::printf("wrong f: %s\n", msg.c_str());
        CHECK(!msg.empty());
    }

    // expired deadline
    {
        CertResult G = certify_exact(E, c.N, c.tot, c.X0, std::chrono::steady_clock::now() - std::chrono::seconds(1));
        CHECK(G.status == "gave-up");
        CHECK(G.reason == "time budget");
    }
}

IntervalCert shifted(IntervalCert c, int v, int d, long by) {
    fmpz_t z;
    fmpz_init(z);
    fmpz_set_str(z, c.x[v][d].c_str(), 10);
    fmpz_t e;
    fmpz_init(e);
    fmpz_one_2exp(e, by);
    fmpz_add(z, z, e);
    char* s = fmpz_get_str(nullptr, 10, z);
    c.x[v][d] = s;
    flint_free(s);
    fmpz_clear(z);
    fmpz_clear(e);
    return c;
}

void run_interval(const char* path, const Case& c, bool simplicial) {
    SurfFile F = read_surf(path);
    const Surface E = final_surface(F, c);
    const auto far = std::chrono::steady_clock::now() + std::chrono::seconds(600);
    const IntervalResult R = certify_interval(E, c.X0, far);
    std::printf("%s: interval %s bits=%ld margin=%.3g\n", F.name.c_str(), R.status.c_str(), R.cert.bits,
                R.cert.margin);
    if (!simplicial) {
        CHECK(R.status == "coplanar");
        return;
    }
    CHECK(R.status == "certified");
    CHECK(R.n_edges == c.edges);
    CHECK(R.face_sizes == c.faces);
    const CertResult G = certify_exact(E, c.N, c.tot, c.X0, far);
    CHECK(R.D.size() == G.D.size());
    for (auto& [ac, x] : G.D) CHECK(std::fabs(R.D.at(ac) - x) <= 1e-12 * x);
    CHECK(cert_test::verify_interval(E, R.cert).empty());

    // a coordinate moved by r/4 may stay (the box still contains the solution); moved by 2 r
    // it may not, and a nonzero gauge coordinate never
    const int a = R.cert.tri[0][0], b = R.cert.tri[0][1], t = R.cert.tri[0][2];
    int moved = 0, refused = 0;
    for (int v = 0; v < (int)c.X0.size(); ++v)
        for (int d = 0; d < 3; ++d) {
            const bool gauge = v == a || (v == b && d >= 1) || (v == t && d == 2);
            ++moved;
            const std::string msg = cert_test::verify_interval(E, shifted(R.cert, v, d, R.cert.bits / 2 + 1));
            CHECK(msg == (gauge ? "gauge" : "krawczyk"));
            refused += !msg.empty();
        }
    std::printf("moved coordinates refused: %d/%d\n", refused, moved);
    // the same surface with one edge of the polyhedron flipped: another triangulation
    int others = 0;
    for (int h = 0; h < E.nh(); ++h) {
        if (E.twin[h] < h) continue;
        Surface G = E;
        try {
            G.flip(h);
            ++others;
            CHECK(certify_interval(G, c.X0, far).status != "certified");
        } catch (const std::logic_error& e) {
            std::printf("flip of %d: %s\n", h, e.what());
        }
    }
    CHECK(others > 0);
    // the vertices in another order: wrong lengths, whatever the gauge
    {
        IntervalCert other = R.cert;
        std::rotate(other.x.begin(), other.x.begin() + 1, other.x.end());
        CHECK(!cert_test::verify_interval(E, other).empty());
    }
    CHECK(certify_interval(E, c.X0, std::chrono::steady_clock::now() - std::chrono::seconds(1)).status == "gave-up");
}

}  // namespace

int main(int argc, char** argv) {
    if (argc < 3) {
        std::fprintf(stderr, "usage: test_certify triangle_12_1.surf Square_Pyramid.surf\n");
        return 2;
    }
    run_case(argv[1], kTriangle, true);
    run_case(argv[2], kSquarePyramid, true);
    run_interval(argv[1], kTriangle, true);
    run_interval(argv[2], kSquarePyramid, false);
    TEST_MAIN_END();
}
