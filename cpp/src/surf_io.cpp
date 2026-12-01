#include "alex/surf_io.hpp"

#include <cmath>
#include <complex>
#include <fstream>
#include <map>
#include <sstream>
#include <stdexcept>

namespace alex {

SurfFile read_surf(const std::string& path) {
    std::ifstream in(path);
    if (!in) throw std::runtime_error("cannot read " + path);
    std::map<std::string, std::string> kv;
    std::string line;
    while (std::getline(in, line) && line != "pos") {
        auto sp = line.find(' ');
        kv[line.substr(0, sp)] = sp == std::string::npos ? "" : line.substr(sp + 1);
    }
    if (line != "pos") throw std::runtime_error(path + ": no pos section");
    SurfFile F;
    F.name = kv.at("name");
    F.N = std::stol(kv.at("N"));
    const long nh = std::stol(kv.at("nh"));
    auto ints = [&](const std::string& key) {
        std::vector<int> v;
        std::istringstream ss(kv.at(key));
        for (int x; ss >> x;) v.push_back(x);
        if (static_cast<long>(v.size()) != nh) throw std::runtime_error(path + ": bad " + key);
        return v;
    };
    std::vector<int> tail = ints("tail"), twin = ints("twin");
    F.K = Field::cyclotomic(static_cast<unsigned long>(F.N));
    std::vector<Elem> pos;
    pos.reserve(nh);
    for (long h = 0; h < nh; ++h) {
        if (!std::getline(in, line)) throw std::runtime_error(path + ": short pos section");
        std::istringstream ss(line);
        std::vector<std::string> c;
        for (std::string w; ss >> w;) c.push_back(w);
        pos.push_back(F.K->from_coeffs(c));
    }
    F.S = std::make_unique<Surface>(Surface::from_triangles(*F.K, F.K->gen(), F.N, std::move(pos),
                                                            std::move(twin), std::move(tail)));
    if (std::stol(kv.at("nv")) != F.S->nv()) throw std::runtime_error(path + ": nv mismatch");
    return F;
}

std::vector<long> cone_units(const Surface& S, long N) {
    const Field& K = S.field();
    std::vector<std::complex<double>> z(S.nh());
    acb_t t;
    acb_init(t);
    for (int h = 0; h < S.nh(); ++h) {
        K.embed(t, S.pos[h], 80);
        z[h] = {arf_get_d(arb_midref(acb_realref(t)), ARF_RND_NEAR),
                arf_get_d(arb_midref(acb_imagref(t)), ARF_RND_NEAR)};
    }
    acb_clear(t);
    std::vector<double> ang(S.nv(), 0.0);
    for (int h = 0; h < S.nh(); ++h) {
        auto a = z[Surface::nxt(h)] - z[h], b = z[Surface::prv(h)] - z[h];
        ang[S.tail[h]] += std::abs(std::arg(b / a));
    }
    std::vector<long> tot;
    for (double a : ang) {
        double u = a * N / (2 * M_PI);
        if (std::abs(u - std::round(u)) > 1e-6) throw std::runtime_error("cone angle not a multiple of 2 pi / N");
        tot.push_back(std::lround(u));
    }
    return tot;
}

}  // namespace alex
