// Reading a .surf file (the format is described in the README), and the cone angles of the
// surface.
#pragma once
#include <memory>
#include <string>
#include <vector>

#include "alex/field.hpp"
#include "alex/surface.hpp"

namespace alex {

// A triangulated surface over K = Q(zeta_N) whose vertices are the cone points. The Field is
// owned here; S points into it, so a SurfFile must not be copied (moving is fine).
struct SurfFile {
    std::string name;
    long N = 0;
    std::unique_ptr<Field> K;
    std::unique_ptr<Surface> S;
};

// Reads a .surf file; builds S with Surface::from_triangles
// (omega = zeta_N, order N), which checks every invariant exactly.
SurfFile read_surf(const std::string& path);

// Cone angle of every vertex in units of 2 pi / N, read off numerically from the corner
// angles and rounded. Throws std::runtime_error if a
// value is not within 1e-6 of an integer. Only steers BI and the Gauss-Bonnet check.
std::vector<long> cone_units(const Surface& S, long N);

}  // namespace alex
