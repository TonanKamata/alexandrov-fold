// Tests for alex::Surface: gluing a net, edge flips, rejected nets.
#include <algorithm>
#include <array>
#include <stdexcept>
#include <vector>

#include "alex/surface.hpp"
#include "check.hpp"

using namespace alex;

namespace {

Elem gauss(const Field& Ki, long x, long y) { return Ki.from_int(x) + Ki.from_int(y) * Ki.gen(); }

// sorted squared lengths of the edges (one per twin pair)
std::vector<std::string> edge_len2(const Surface& S) {
    std::vector<std::string> v;
    for (int h = 0; h < S.nh(); ++h)
        if (h < S.twin[h]) v.push_back(S.len2(h).str());
    std::sort(v.begin(), v.end());
    return v;
}

// Regular tetrahedron: equilateral triangle of side 2 in Q(zeta_6), folded at the midpoints
// of its sides (the three corners become one vertex).
void test_tetrahedron() {
    auto K = Field::cyclotomic(6);
    Elem z = K->gen();
    std::vector<Elem> P = {K->zero(), K->from_int(1), K->from_int(2),
                           K->from_int(1) + z, K->from_int(2) * z, z};
    std::vector<int> partner = {1, 0, 3, 2, 5, 4};
    std::vector<std::array<int, 3>> tris = {{0, 1, 5}, {1, 2, 3}, {3, 4, 5}, {1, 3, 5}};
    Surface S = Surface::from_net(*K, z, 6, P, partner, tris);
    CHECK(S.nv() == 4 && S.nh() == 12);
    for (int h = 0; h < S.nh(); ++h) CHECK(S.len2(h) == K->one());
}

// Doubled 4x1 rectangle, unfolded along its long side into [0,4] x [-1,1] (Q(i)). Flipping
// the seam y = 0 (length 4) creates the long diagonal (0,-1)-(4,1) (length^2 20).
void test_doubled_rectangle() {
    auto K = Field::cyclotomic(4);  // Q(i)
    Elem i = K->gen();
    std::vector<Elem> P = {gauss(*K, 0, -1), gauss(*K, 4, -1), gauss(*K, 4, 0),
                           gauss(*K, 4, 1),  gauss(*K, 0, 1),  gauss(*K, 0, 0)};
    std::vector<int> partner = {3, 2, 1, 0, 5, 4};
    std::vector<std::array<int, 3>> tris = {{0, 1, 2}, {0, 2, 5}, {5, 2, 3}, {5, 3, 4}};
    Surface S = Surface::from_net(*K, i, 4, P, partner, tris);
    CHECK(S.nv() == 4);
    std::vector<std::string> want = {"1", "1", "16", "16", "17", "17"};
    std::sort(want.begin(), want.end());
    CHECK(edge_len2(S) == want);
    int seam = -1;
    for (int h = 0; h < S.nh(); ++h)
        if (S.pos[h] == K->from_int(4) && S.pos[S.nxt(h)] == K->zero() && S.twin[h] / 3 != h / 3)
            seam = h;
    CHECK(seam >= 0);
    S.flip(seam);
    S.check(true);
    CHECK(S.nv() == 4);
    std::vector<std::string> flipped = {"1", "1", "16", "17", "17", "20"};
    std::sort(flipped.begin(), flipped.end());
    CHECK(edge_len2(S) == flipped);
    CHECK(S.stats.flips == 1);
}

void test_rejections() {
    auto K = Field::cyclotomic(4);
    Elem i = K->gen();
    // side lengths differ: 3 vs 4
    std::vector<Elem> P = {gauss(*K, 0, -1), gauss(*K, 3, -1), gauss(*K, 4, 0),
                           gauss(*K, 4, 1),  gauss(*K, 0, 1),  gauss(*K, 0, 0)};
    std::vector<int> partner = {3, 2, 1, 0, 5, 4};
    std::vector<std::array<int, 3>> tris = {{0, 1, 2}, {0, 2, 5}, {5, 2, 3}, {5, 3, 4}};
    CHECK_THROWS(Surface::from_net(*K, i, 4, P, partner, tris), std::invalid_argument);
    // clockwise triangle
    std::vector<Elem> Q = {gauss(*K, 0, -1), gauss(*K, 4, -1), gauss(*K, 4, 0),
                           gauss(*K, 4, 1),  gauss(*K, 0, 1),  gauss(*K, 0, 0)};
    std::vector<std::array<int, 3>> bad = {{0, 2, 1}, {0, 2, 5}, {5, 2, 3}, {5, 3, 4}};
    CHECK_THROWS(Surface::from_net(*K, i, 4, Q, partner, bad), std::invalid_argument);
    // omega of the wrong order
    CHECK_THROWS(Surface::from_net(*K, i, 2, Q, partner, tris), std::invalid_argument);
}

}  // namespace

int main() {
    test_tetrahedron();
    test_doubled_rectangle();
    test_rejections();
    TEST_MAIN_END();
}
