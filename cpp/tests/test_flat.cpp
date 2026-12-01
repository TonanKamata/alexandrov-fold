// Flat certificates (alex/flat.hpp): a known flat input, a box (not flat), float repr.
#include "check.hpp"

#include "alex/flat.hpp"
#include "alex/surf_io.hpp"

using namespace alex;

static const std::string SURF = std::string(ALEX_SOURCE_DIR) + "/cpp/tests/golden/surf/";

int main() {
    CHECK(shortest_repr(1.0) == "1.0");
    CHECK(shortest_repr(1.4142135623730951) == "1.4142135623730951");
    CHECK(shortest_repr(0.1) == "0.1");
    CHECK(shortest_repr(1e16) == "1e+16");
    CHECK(shortest_repr(1.5e-5) == "1.5e-05");
    CHECK(shortest_repr(0.0001) == "0.0001");
    CHECK(shortest_repr(-2.5) == "-2.5");
    CHECK(shortest_repr(123456789012345.0) == "123456789012345.0");

    {  // square_8_2 is flat (reference: order [0, 1, 2, 5, 4, 3], side2 ["2","1","2","2","1","2"])
        SurfFile F = read_surf(SURF + "square_8_2.surf");
        const auto R = detect_flat(*F.S, F.N, cone_units(*F.S, F.N));
        CHECK(R.certified);
        CHECK(R.rim_loops == 1);
        CHECK(R.fields.at("order") == "[0, 1, 2, 5, 4, 3]");
        CHECK(R.fields.at("side2") == "[\"2\", \"1\", \"2\", \"2\", \"1\", \"2\"]");
        const auto C = detect_flat(*F.S, F.N, cone_units(*F.S, F.N), true);
        CHECK(C.certified);
        CHECK(C.fields.count("cross_side2") == 1);
    }
    {  // a box is not flat: no rim, and no top/bottom split of its triangles is a polygon
        SurfFile F = read_surf(SURF + "box_1x2x3.surf");
        const auto R = detect_flat(*F.S, F.N, cone_units(*F.S, F.N));
        CHECK(!R.certified);
        CHECK(R.message == "not flat");
        std::vector<std::array<double, 3>> X(F.S->nv(), {0, 0, 0});
        for (int v = 0; v < F.S->nv(); ++v) X[v] = {double(v & 1), double((v >> 1) & 1), double((v >> 2) & 1)};
        CHECK(!certify_flat(*F.S, F.N, X).certified);
        std::vector<int> half;
        for (int t = 0; t < F.S->nh() / 6; ++t) half.push_back(t);
        CHECK(!certify_flat_top(*F.S, F.N, half).certified);
    }
    TEST_MAIN_END();
}
