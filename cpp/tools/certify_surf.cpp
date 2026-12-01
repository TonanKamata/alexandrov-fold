// Certifier on .surf files. Its certificates are
// compared with stored ones by the ctest golden_certificates (tests/golden/compare.mjs).
//
//   certify_surf [--log OUT.jsonl] FILE.surf ...
//
// Per input: cone angles; BI in double precision (or high precision if the edge-length
// ratio exceeds HP_RATIO, or on a double stall); exact replay of the BI flips and the
// interval certificate (if all faces are triangles) or else the exact certificate over
// Q(theta); if none comes out, including when the exact step throws
// (on a doubly covered polygon BI can return OK with a triangulation that has a multiple
// edge), the flat tests (detect_flat on the input surface, then certify_flat from the
// stalled radii). If the numerical coordinates are nearly planar (planarity < FLAT_FIRST),
// detect_flat goes before the exact certificate, which can otherwise run to the time limit
// on a flat input; detect_flat on every input would double the median time.
// Every reported certificate is proved on its own, so the order only affects time.
// Prints one JSON record per input (minpoly is the coefficient list low to high, tries are strings; "proof" is "interval" or
// "field", and an interval certificate has no minpoly, field_degree and tries; bi_ms and total_ms add
// times in milliseconds with microsecond resolution). Env BUDGET (seconds per input for the
// certificate, default 1800); PROOF = auto (default: interval, then field) | field | interval;
// FLAT_FIRST (default 1e-3, 0 = detect_flat only at the end).
#include <algorithm>
#include <cmath>
#include <type_traits>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#include "alex/bi.hpp"
#include "alex/bi_hp.hpp"
#include "alex/certify.hpp"
#include "alex/flat.hpp"
#include "alex/surf_io.hpp"

using namespace alex;
using Clock = std::chrono::steady_clock;

static const double HP_RATIO = 1024;
static const long SMAX = 1L << 17;
static double flat_first = 1e-3;
static std::string proof = "auto";

static std::string esc(const std::string& s) {
    std::string o = "\"";
    for (char c : s) {
        if (c == '"' || c == '\\') o += '\\';
        if (c == '\n') { o += "\\n"; continue; }
        if (static_cast<unsigned char>(c) < 0x20) {   // other control characters, as JSON requires
            char u[8];
            std::snprintf(u, sizeof u, "\\u%04x", static_cast<unsigned char>(c));
            o += u;
            continue;
        }
        o += c;
    }
    return o + "\"";
}

static std::string num(double x) { return shortest_repr(x); }

// milliseconds with microsecond resolution (finer than the *_s fields)
static std::string ms(double seconds) {
    char b[32];
    std::snprintf(b, sizeof b, "%.3f", seconds * 1e3);
    return b;
}
static double secs_raw(Clock::time_point a) { return std::chrono::duration<double>(Clock::now() - a).count(); }

static double secs(Clock::time_point a) {
    return std::round(std::chrono::duration<double>(Clock::now() - a).count() * 100) / 100;
}

struct Rec {
    std::vector<std::pair<std::string, std::string>> kv;  // key, JSON value (insertion order)
    void set(const std::string& k, const std::string& v) {
        for (auto& p : kv)
            if (p.first == k) { p.second = v; return; }
        kv.emplace_back(k, v);
    }
    bool has(const std::string& k) const {
        for (auto& p : kv)
            if (p.first == k) return true;
        return false;
    }
    std::string json() const {
        std::string o = "{";
        for (std::size_t i = 0; i < kv.size(); ++i) o += (i ? ", " : "") + esc(kv[i].first) + ": " + kv[i].second;
        return o + "}";
    }
};

template <class T>
static std::string list(const std::vector<T>& v, bool quote = false) {
    std::ostringstream o;
    o << "[";
    for (std::size_t i = 0; i < v.size(); ++i) {
        if (i) o << ", ";
        if constexpr (std::is_same_v<T, std::string>) o << (quote ? esc(v[i]) : v[i]);
        else o << v[i];
    }
    o << "]";
    return o.str();
}

// The interval proof behind the last record with "proof": "interval".
[[maybe_unused]] static IntervalCert last_interval;

// Exact replay of the BI flips and the certificate; fills rec and returns true if certified.
static bool certify_from_bi(const SurfFile& F, const std::vector<long>& tot, const BIResult& B,
                            const std::string& method, Clock::time_point t0, double budget, double t_bi,
                            Rec& rec) {
    Surface E = *F.S;
    for (int h : B.flips) E.flip(h);
    if (E.tail != B.final_tail) throw std::logic_error("replay differs from the numerical run");
    auto deadline = t0 + std::chrono::duration_cast<Clock::duration>(std::chrono::duration<double>(budget));
    CertResult C;
    bool interval = false;
    if (proof != "field") {
        IntervalResult I = certify_interval(E, B.X, deadline);
        interval = I.status == "certified";
        C.status = I.status;
        if (interval) {
            C.face_sizes = std::move(I.face_sizes);
            C.n_edges = I.n_edges;
            C.D = std::move(I.D);
            C.s = I.cert.bits;
            last_interval = std::move(I.cert);
        } else {
            C.reason = "no interval proof";
        }
    }
    if (!interval && proof != "interval") C = certify_exact(E, F.N, tot, B.X, deadline, SMAX);
    const int nv = (int)tot.size();
    if (method == "bi" || C.status == "certified") {
        rec.set("status", esc(C.status));
        rec.set("method", esc(method));
        if (method == "bi-hp") rec.set("bi_prec", std::to_string(B.prec));
        rec.set("bi_steps", std::to_string(B.steps));
        rec.set("bi_flips", std::to_string(B.flips.size()));
        rec.set("bi_s", num(std::round(t_bi * 100) / 100));
        rec.set("bi_ms", ms(t_bi));
        if (!interval) rec.set("tries", list(C.tries, true));
        if (!C.reason.empty()) rec.set("reason", esc(C.reason));
    }
    if (C.status != "certified") return false;
    const int nf = (int)C.face_sizes.size();
    rec.set("proof", esc(interval ? "interval" : "field"));
    if (!interval) {
        rec.set("field_degree", std::to_string(C.field_degree));
        rec.set("minpoly", list(C.minpoly));
    }
    rec.set("face_sizes", list(C.face_sizes));
    rec.set("n_faces", std::to_string(nf));
    rec.set("n_edges", std::to_string(C.n_edges));
    rec.set("euler", std::to_string(nv - C.n_edges + nf));
    rec.set("cert_prec", std::to_string(C.s));
    std::string d = "{";
    bool first = true;
    for (auto& [ac, x] : C.D) {
        d += (first ? "" : ", ") + esc(std::to_string(ac.first) + "," + std::to_string(ac.second)) + ": " + num(x);
        first = false;
    }
    rec.set("D", d + "}");
    rec.set("total_s", num(secs(t0)));
    rec.set("total_ms", ms(secs_raw(t0)));
    return true;
}

static void add_flat(Rec& rec, const FlatResult& R) {
    for (auto& kv : R.fields) rec.set(kv.first, kv.second);
}

static Rec run(const SurfFile& F, double budget) {
    const auto t0 = Clock::now();
    const Surface& S = *F.S;
    const long N = F.N;
    std::vector<long> tot = cone_units(S, N);
    const int nv = (int)tot.size();
    long curv = 0;
    for (long t : tot) {
        if (!(0 < t && t < N)) throw std::logic_error("flat point or cone angle >= 2 pi");
        curv += N - t;
    }
    if (curv != 2 * N) throw std::logic_error("Gauss-Bonnet");
    Rec rec;
    rec.set("name", esc(F.name));
    rec.set("N", std::to_string(N));
    rec.set("cones", std::to_string(nv));
    std::vector<long> cu;
    for (long t : tot) cu.push_back(N - t);
    rec.set("curv_units", list(cu));

    const auto t_len = Clock::now();  // bi_ms includes the lengths, computed once here
    std::vector<double> len = bi_detail::numeric_lengths(S, N);
    const double s_len = secs_raw(t_len);
    // certify_from_bi throws before it writes to rec; the flat tests below start from the
    // input surface, so they apply whatever the numerical candidate was.
    auto exact_failed = [&](const std::logic_error& e) {
        rec.set("status", esc(std::string("exact-failed ") + e.what()));
        rec.set("exact_error", esc(e.what()));
    };
    // detect_flat is an exact decision on the input surface; it runs at most once
    bool rim_done = false;
    auto rim = [&]() -> bool {
        if (rim_done) return false;
        const auto t1 = Clock::now();
        FlatResult R = detect_flat(S, N, tot);
        rim_done = true;
        rec.set("rim_loops", std::to_string(R.rim_loops));
        rec.set("rim_s", num(secs(t1)));
        if (!R.certified) return false;
        rec.set("status", esc("flat-certified"));
        rec.set("method", esc("rim"));
        rec.set("n_faces", "2");
        rec.set("face_sizes", "[" + std::to_string(nv) + ", " + std::to_string(nv) + "]");
        rec.set("n_edges", std::to_string(nv));
        rec.set("total_s", num(secs(t0)));
        rec.set("total_ms", ms(secs_raw(t0)));
        add_flat(rec, R);
        return true;
    };
    // the same before the exact certificate, if the numerical coordinates are nearly planar;
    // a FlatError here leaves the decision to the flat tests at the end
    auto rim_if_planar = [&](const BIResult& B) -> bool {
        if (rim_done || !(flat_first > 0) || B.X.empty()) return false;
        const double p = planarity(B.X);
        if (!(p < flat_first)) return false;
        rec.set("planarity", num(p));
        try {
            return rim();
        } catch (const std::logic_error&) {
            return false;
        }
    };
    BIResult stall;
    bool have_stall = false, try_hp = true;
    if (*std::max_element(len.begin(), len.end()) <= HP_RATIO * *std::min_element(len.begin(), len.end())) {
        const auto t1 = Clock::now();
        BIResult B = solve_bi(S, N, tot, &len);
        const double t_bi = s_len + std::chrono::duration<double>(Clock::now() - t1).count();
        if (B.status != BIResult::OK) {
            rec.set("status", esc("bi-failed " + B.message));
            if (B.status == BIResult::STALL && rim_if_planar(B)) return rec;
            if (B.status == BIResult::STALL) { stall = std::move(B); have_stall = true; }
            else try_hp = false;
        } else {
            try_hp = false;
            if (rim_if_planar(B)) return rec;
            try {
                if (certify_from_bi(F, tot, B, "bi", t0, budget, t_bi, rec)) return rec;
            } catch (const std::logic_error& e) {
                exact_failed(e);
            }
        }
    }
    if (try_hp) {
        const auto t1 = Clock::now();
        BIResult H = solve_bi_hp(S, N, tot);
        const double t_bi = std::chrono::duration<double>(Clock::now() - t1).count();
        if (H.status == BIResult::OK) {
            if (rim_if_planar(H)) return rec;
            Rec tmp = rec;
            try {
                if (certify_from_bi(F, tot, H, "bi-hp", t0, budget, t_bi, tmp)) return tmp;
            } catch (const std::logic_error& e) {
                exact_failed(e);
            }
        }
        if (!rec.has("status")) rec.set("status", esc("bi-hp-failed"));
    }
    if (rim()) return rec;
    if (have_stall) {
        Surface E = S;
        try {
            for (int h : stall.flips) E.flip(h);
            if (E.tail != stall.final_tail) throw FlatError("replay differs from the numerical run");
            FlatResult Q = certify_flat(E, N, stall.X);
            if (!Q.certified) throw FlatError(Q.message);
            rec.set("status", esc("flat-certified"));
            rec.set("method", esc("bi-stall"));
            rec.set("n_faces", "2");
            rec.set("face_sizes", "[" + std::to_string(nv) + ", " + std::to_string(nv) + "]");
            rec.set("n_edges", std::to_string(nv));
            rec.set("bi_flips", std::to_string(stall.flips.size()));
            rec.set("total_s", num(secs(t0)));
            rec.set("total_ms", ms(secs_raw(t0)));
            add_flat(rec, Q);
        } catch (const std::logic_error& e) {
            rec.set("status", esc(std::string("flat-uncertified ") + e.what()));
            rec.set("total_s", num(secs(t0)));
        }
        return rec;
    }
    rec.set("total_s", num(secs(t0)));
    return rec;
}

int main(int argc, char** argv) {
    std::string log;
    std::vector<std::string> files;
    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        if (a == "--log" && i + 1 < argc) log = argv[++i];
        else files.push_back(a);
    }
    if (files.empty()) {
        std::fprintf(stderr, "usage: certify_surf [--log OUT.jsonl] FILE.surf ...\n");
        return 2;
    }
    const char* b = std::getenv("BUDGET");
    const double budget = b ? std::atof(b) : 1800.0;
    if (const char* f = std::getenv("FLAT_FIRST")) flat_first = std::atof(f);
    if (const char* p = std::getenv("PROOF")) proof = p;
    if (proof != "auto" && proof != "field" && proof != "interval") {
        std::fprintf(stderr, "PROOF has to be auto, field or interval\n");
        return 2;
    }
    for (const auto& path : files) {
        std::string line;
        try {
            SurfFile F = read_surf(path);
            try {
                line = run(F, budget).json();
            } catch (const std::logic_error& e) {
                line = "{\"name\": " + esc(F.name) + ", \"status\": " + esc(std::string("exact-failed ") + e.what()) + "}";
            }
        } catch (const std::exception& e) {
            line = "{\"name\": " + esc(path) + ", \"status\": " + esc(std::string("error ") + e.what()) + "}";
        }
        std::cout << line << std::endl;
        if (!log.empty()) std::ofstream(log, std::ios::app) << line << "\n";
    }
    return 0;
}
