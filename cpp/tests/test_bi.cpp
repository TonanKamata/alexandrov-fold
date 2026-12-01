// Smoke test of the Bobenko-Izmestiev stage on .surf files given on the command line,
// and of its linear solver. For both the double and the high-precision run: status OK, the
// flip log replays with Surface::flip to final_tail, the tetrahedra close up, and every final
// edge length equals the distance of its end points in X.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <random>
#include <stdexcept>

#include "alex/bi.hpp"
#include "alex/bi_hp.hpp"
#include "alex/surf_io.hpp"
#include "check.hpp"

static void check_run(const alex::SurfFile& F, const alex::BIResult& R) {
    CHECK(R.status == alex::BIResult::OK);
    if (R.status != alex::BIResult::OK) return;
    alex::Surface S = *F.S;
    for (int h : R.flips) S.flip(h);
    CHECK(S.tail == R.final_tail);
    CHECK(R.close_err < 1e-8);
    auto L = alex::bi_detail::numeric_lengths(S, F.N);
    double worst = 0;
    for (int h = 0; h < S.nh(); ++h) {
        const auto &a = R.X[S.tail[h]], &b = R.X[S.tail[alex::Surface::nxt(h)]];
        double d = std::sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) +
                             (a[2] - b[2]) * (a[2] - b[2]));
        worst = std::max(worst, std::abs(d - L[h]));
    }
    CHECK(worst < 1e-8);
}

// Linear solver: random systems with a known solution, a system that needs a row exchange,
// a singular one.
static void check_lin_solve() {
    std::mt19937 gen(1);
    for (size_t n : {1, 2, 5, 40, 120}) {
        std::vector<double> A(n * n), x(n), b(n, 0.0);
        for (double& a : A) a = static_cast<double>(gen()) / 4294967296.0 - 0.5;
        for (double& v : x) v = static_cast<double>(gen()) / 4294967296.0 - 0.5;
        for (size_t i = 0; i < n; ++i)
            for (size_t j = 0; j < n; ++j) b[i] += A[i * n + j] * x[j];
        const auto y = alex::bi_detail::lin_solve(A, b);
        double worst = 0;
        for (size_t i = 0; i < n; ++i) {
            double s = -b[i];
            for (size_t j = 0; j < n; ++j) s += A[i * n + j] * y[j];
            worst = std::max(worst, std::abs(s));
        }
        CHECK(worst < 1e-11);
    }
    CHECK((alex::bi_detail::lin_solve({0, 2, 4, 1}, {6, 11}) == std::vector<double>{2, 3}));
    bool thrown = false;
    try {
        alex::bi_detail::lin_solve({1, 2, 2, 4}, {1, 1});
    } catch (const std::runtime_error&) {
        thrown = true;
    }
    CHECK(thrown);
}

int main(int argc, char** argv) {
    check_lin_solve();
    int ran = 0;
    for (int i = 1; i < argc; ++i) {
        alex::SurfFile F = alex::read_surf(argv[i]);
        auto tot = alex::cone_units(*F.S, F.N);
        check_run(F, alex::solve_bi(*F.S, F.N, tot));
        check_run(F, alex::solve_bi_hp(*F.S, F.N, tot));
        ++ran;
    }
    std::printf("test_bi: %d file(s)\n", ran);
    TEST_MAIN_END();
}
