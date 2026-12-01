// Flat cone surfaces of the rational-angle class over a number field K (triangles with
// vertices in K, glued by maps z -> omega^r z + tau with omega a root of unity in K and tau in
// K), and edge flips.
//
// Representation. A triangulated surface is a list of triangles, each drawn in its own
// chart: half-edge h (triangle h/3, slot h%3) runs from pos[h] to pos[nxt(h)], all three
// triangles ccw. The gluing across the edge of h and its twin t is the map from the chart
// of t to the chart of h
//     z  |->  pos[h] + omega^rot[h] * (z - pos[nxt(t)]),
// so it sends the segment of t onto the segment of h with opposite direction:
//     omega^rot[h] * (pos[t] - pos[nxt(t)]) = pos[nxt(h)] - pos[h].
// omega is a fixed root of unity of order `order` in K. Edges may join a vertex to itself
// and two triangles may share more than one edge; a triangle glued to itself along an
// edge is rejected by flip().
//
// Exactness. Every predicate is a sign of an element of K (alex::orient, alex::sign_im),
// decided exactly by field.hpp; nothing is rounded.
#pragma once

#include <array>
#include <cstdint>
#include <vector>

#include "alex/field.hpp"

namespace alex {

struct SurfaceStats {
    std::uint64_t flips = 0;
    long max_pos_bits = 0;  // max over current chart coordinates of Elem::bits()
};

class Surface {
public:
    // Glue a polygon net: corners P[0..m-1] in K (the polygon may be immersed), side i
    // runs P[i] -> P[i+1], side i is glued to side partner[i] with opposite orientation
    // (P[i] ~ P[partner[i]+1], P[i+1] ~ P[partner[i]]), and `tris` is a triangulation of
    // the disk by diagonals (ccw triples of corner indices). Throws std::invalid_argument
    // if a check fails (sides of different lengths or directions not related by a power
    // of omega, triangles not ccw, not a closed surface).
    static Surface from_net(const Field& K, const Elem& omega, long order,
                            const std::vector<Elem>& P, const std::vector<int>& partner,
                            const std::vector<std::array<int, 3>>& tris);

    // Glue triangles drawn in their own charts: triangle T has corners pos[3T..3T+2] (ccw),
    // twin is the matching of half-edges, tail the vertex id of every half-edge (ids
    // 0 .. nv-1, nv = 1 + max tail). rot is found from the side vectors. Checks everything
    // with check(sphere); throws std::invalid_argument if no power of omega fits a pair of
    // sides, std::logic_error if a check fails.
    static Surface from_triangles(const Field& K, const Elem& omega, long order,
                                  std::vector<Elem> pos, std::vector<int> twin,
                                  std::vector<int> tail, bool sphere = true);

    const Field& field() const { return *K_; }
    int nh() const { return static_cast<int>(tail.size()); }
    int nv() const { return nv_; }
    static int nxt(int h) { return 3 * (h / 3) + (h % 3 + 1) % 3; }
    static int prv(int h) { return 3 * (h / 3) + (h % 3 + 2) % 3; }
    const Elem& omega_pow(long r) const;  // omega^r, any integer r
    Elem vec(int h) const { return pos[nxt(h)] - pos[h]; }

    // Apex of the triangle across the edge of h, developed into the chart of h.
    Elem developed_apex(int h) const;
    // Flip the edge of h. Requires the two triangles to be distinct and the developed
    // quadrilateral to be strictly convex (throws std::logic_error otherwise). The new
    // triangles are (i, l, k) in slots of triangle h/3 and (l, j, k) in slots of
    // twin(h)/3, both in the chart of h/3 (this fixes the slot layout, so that
    // half-edge numbering is deterministic).
    void flip(int h);

    // Exact check of all invariants (twin involution, vertex consistency, gluing
    // equations, ccw triangles, Euler characteristic 2 if `sphere`). Throws
    // std::logic_error with a description on failure.
    void check(bool sphere = true) const;

    // squared length of every half-edge (a real element of K)
    Elem len2(int h) const { return norm2(vec(h)); }
    SurfaceStats stats;
    void update_bits();

    std::vector<int> tail, twin;
    std::vector<long> rot;  // in [0, order)
    std::vector<Elem> pos;

private:
    explicit Surface(const Field& K) : K_(&K) {}
    void set_omega(const Elem& omega, long order);
    const Field* K_;
    long order_ = 1;
    std::vector<Elem> wpow_;
    int nv_ = 0;
};

}  // namespace alex
