// Input and output around the certifier (cpp/tools/certify_surf.cpp)
// for the browser. The computation is that file, unchanged; the hooks only remember the
// triangulation each result belongs to, so that the page can show it and save it.
//
//   alex_certify(surf text, budget in seconds) -> JSON
//     {"record": the record of certify_surf,
//      "bi_flips": flips made by the Bobenko-Izmestiev run that gave the candidate,
//      "nv": number of cone points,
//      "certificate": {"f", "theta", "polys", "key_of", "s", "triangles"}   (if certified in a number field)
//      "interval": {"bits", "triangles", "edges", "coordinates"}}         (if certified by the interval proof)
//
// The certificate: D_ac = polys[key_of[a * nv + c]](theta) for a < c, where theta is the root
// of f next to the given decimal; the half-edges are those of the input after the flips.
// triangles, in both cases: the vertices of the half-edges 3t, 3t + 1, 3t + 2 of the surface the
// proof is about (the input after the flips), so that a reader can compare it with its own.
// The interval proof: one point with the given edge lengths, and no other, lies within
// 2^(-bits/2) of the coordinates (integers, over 2^bits); see alex/certify.hpp.
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <type_traits>
#include <vector>

#include "alex/bi.hpp"
#include "alex/bi_hp.hpp"
#include "alex/certify.hpp"
#include "alex/flat.hpp"
#include "alex/surf_io.hpp"

static std::vector<int> hook_flips, hook_tail;   // hook_tail: the tail after the flips

static alex::BIResult hook_bi(const alex::Surface& S, long N, const std::vector<long>& tot, const std::vector<double>* len) {
    alex::BIResult B = alex::solve_bi(S, N, tot, len);
    hook_flips = B.flips;
    hook_tail = B.final_tail;
    return B;
}
static alex::BIResult hook_bi_hp(const alex::Surface& S, long N, const std::vector<long>& tot) {
    alex::BIResult B = alex::solve_bi_hp(S, N, tot);
    hook_flips = B.flips;
    hook_tail = B.final_tail;
    return B;
}

#define main certify_surf_main
#define solve_bi hook_bi
#define solve_bi_hp hook_bi_hp
#include ALEX_CERTIFY_SURF
#undef main
#undef solve_bi
#undef solve_bi_hp

// The record of certify_surf for the input, or a record with the status of the error. The
// caller reads the status and the kind of proof from the fields of the record, not from its text.
static Rec guarded(const std::string& path, double budget, int& nv) {
    Rec err;
    try {
        SurfFile F = read_surf(path);
        nv = F.S->nv();
        try {
            return run(F, budget);
        } catch (const std::logic_error& e) {
            err.set("name", esc(F.name));
            err.set("status", esc(std::string("exact-failed ") + e.what()));
        }
    } catch (const std::exception& e) {
        err = Rec{};
        err.set("name", esc(""));
        err.set("status", esc(std::string("error ") + e.what()));
    }
    return err;
}

// The value of a field of a record (JSON text, e.g. "\"interval\""), or "" if it is absent.
static std::string field(const Rec& r, const std::string& key) {
    for (const auto& p : r.kv)
        if (p.first == key) return p.second;
    return "";
}

extern "C" const char* alex_certify(const char* text, double budget) {
    static std::string out;
    const std::string path = std::getenv("ALEX_TMP") ? std::getenv("ALEX_TMP") : "/input.surf";
    std::ofstream(path) << text;
    hook_flips.clear();
    hook_tail.clear();
    last_interval = {};
    setenv("CERT_THREADS", "1", 1);
    int nv = 0;
    const Rec rec = guarded(path, budget, nv);
    const bool certified = field(rec, "status") == esc("certified");
    const std::string proof_kind = field(rec, "proof");   // set only on a certified record
    std::string s = "{\"record\": " + rec.json() + ", \"nv\": " + std::to_string(nv) + ", \"bi_flips\": " + list(hook_flips);
    if (certified && proof_kind == esc("interval")) {
        std::vector<std::string> tri, edges, x;
        for (auto& t : last_interval.tri) tri.push_back(list(std::vector<int>(t.begin(), t.end())));
        for (auto& e : last_interval.edges)
            edges.push_back("[" + std::to_string(e.u) + ", " + std::to_string(e.v) + ", " + list(e.l2, true) + "]");
        for (auto& p : last_interval.x) x.push_back(list(std::vector<std::string>(p.begin(), p.end()), true));
        s += ", \"interval\": {\"bits\": " + std::to_string(last_interval.bits) + ", \"triangles\": " + list(tri) +
             ", \"edges\": " + list(edges) + ", \"coordinates\": " + list(x) + "}";
    } else if (certified && proof_kind == esc("field")) {
        // certify_from_bi has checked that the exact replay of the flips gives this tail
        const auto& c = cert_test::last_candidate();
        std::vector<std::string> polys, tri;
        for (auto& p : c.polys) polys.push_back(list(p, true));
        for (std::size_t h = 0; h + 2 < hook_tail.size(); h += 3)
            tri.push_back(list(std::vector<int>(hook_tail.begin() + h, hook_tail.begin() + h + 3)));
        s += ", \"certificate\": {\"f\": " + list(c.f, true) + ", \"theta\": " + esc(c.theta) + ", \"polys\": " + list(polys) +
             ", \"key_of\": " + list(c.key_of) + ", \"s\": " + std::to_string(c.s) + ", \"triangles\": " + list(tri) + "}";
    }
    out = s + "}";
    return out.c_str();
}

#ifdef ALEX_NATIVE_TEST  // the same output from a native build, to compare the two
int main(int argc, char** argv) {
    // PROOF=field asks for the proof in a number field even where the interval proof would do,
    // as for certify_surf (the page always uses auto)
    if (const char* p = std::getenv("PROOF")) proof = p;
    if (proof != "auto" && proof != "field" && proof != "interval") {
        std::fprintf(stderr, "PROOF has to be auto, field or interval\n");
        return 2;
    }
    for (int i = 1; i < argc; ++i) {
        std::ifstream f(argv[i]);
        std::stringstream b;
        b << f.rdbuf();
        std::puts(alex_certify(b.str().c_str(), 300));
    }
}
#endif
