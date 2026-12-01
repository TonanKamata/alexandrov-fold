#include "alex/surface.hpp"

#include <algorithm>
#include <map>
#include <stdexcept>
#include <string>
#include <utility>

namespace alex {

namespace {

[[noreturn]] void fail_arg(const std::string& msg) { throw std::invalid_argument(msg); }
[[noreturn]] void fail_logic(const std::string& msg) { throw std::logic_error(msg); }

long mod(long r, long n) {
    r %= n;
    return r < 0 ? r + n : r;
}

}  // namespace

const Elem& Surface::omega_pow(long r) const { return wpow_[mod(r, order_)]; }

void Surface::set_omega(const Elem& omega, long order) {
    if (order < 1) fail_arg("order must be positive");
    const Field& K = *K_;
    order_ = order;
    wpow_.assign(1, K.one());
    for (long r = 1; r < order; ++r) wpow_.push_back(wpow_.back() * omega);
    if (wpow_.back() * omega != K.one()) fail_arg("omega^order != 1");
    for (long r = 1; r < order; ++r)
        if (wpow_[r] == K.one()) fail_arg("omega has smaller order");
}

Surface Surface::from_triangles(const Field& K, const Elem& omega, long order,
                                std::vector<Elem> pos, std::vector<int> twin,
                                std::vector<int> tail, bool sphere) {
    Surface S(K);
    S.set_omega(omega, order);
    const int n = static_cast<int>(pos.size());
    if (n == 0 || n % 3 != 0 || static_cast<int>(twin.size()) != n ||
        static_cast<int>(tail.size()) != n)
        fail_arg("from_triangles: array sizes");
    S.pos = std::move(pos);
    S.twin = std::move(twin);
    S.tail = std::move(tail);
    S.nv_ = 0;
    for (int h = 0; h < n; ++h) {
        if (S.twin[h] < 0 || S.twin[h] >= n) fail_arg("from_triangles: twin out of range");
        if (S.tail[h] < 0) fail_arg("from_triangles: negative tail");
        S.nv_ = std::max(S.nv_, S.tail[h] + 1);
    }
    S.rot.assign(n, 0);
    for (int h = 0; h < n; ++h) {
        const int t = S.twin[h];
        const Elem w = S.pos[t] - S.pos[nxt(t)];
        const Elem v = S.vec(h);
        long found = -1;
        for (long r = 0; r < order && found < 0; ++r)
            if (S.wpow_[r] * w == v) found = r;
        if (found < 0) fail_arg("from_triangles: half-edges " + std::to_string(h) + " and " +
                                std::to_string(t) + " are not related by a power of omega");
        S.rot[h] = found;
    }
    S.check(sphere);
    S.update_bits();
    return S;
}

Surface Surface::from_net(const Field& K, const Elem& omega, long order,
                          const std::vector<Elem>& P, const std::vector<int>& partner,
                          const std::vector<std::array<int, 3>>& tris) {
    Surface S(K);
    S.set_omega(omega, order);

    const int m = static_cast<int>(P.size());
    if (m < 3 || static_cast<int>(partner.size()) != m) fail_arg("bad net size");
    for (int i = 0; i < m; ++i) {
        int p = partner[i];
        if (p < 0 || p >= m || p == i || partner[p] != i) fail_arg("partner is not a fixed-point-free involution");
    }
    // vertex classes: P[i] ~ P[partner[i]+1], P[i+1] ~ P[partner[i]]
    std::vector<int> par(m);
    for (int i = 0; i < m; ++i) par[i] = i;
    auto find = [&](int x) {
        while (par[x] != x) x = par[x] = par[par[x]];
        return x;
    };
    for (int i = 0; i < m; ++i) {
        int p = partner[i];
        int a = find(i), b = find((p + 1) % m);
        if (a != b) par[a] = b;
        a = find((i + 1) % m), b = find(p);
        if (a != b) par[a] = b;
    }
    // vertices numbered by increasing root index (as bi.Cone does)
    std::map<int, int> root_id;
    for (int i = 0; i < m; ++i) root_id.emplace(find(i), 0);
    int next_id = 0;
    for (auto& kv : root_id) kv.second = next_id++;
    std::vector<int> vert(m);
    for (int i = 0; i < m; ++i) vert[i] = root_id.at(find(i));
    S.nv_ = static_cast<int>(root_id.size());

    // triangles of the disk
    std::map<std::pair<int, int>, int> own;  // directed corner pair -> half-edge
    std::vector<std::pair<int, int>> pair_of;
    for (const auto& t : tris) {
        for (int s = 0; s < 3; ++s)
            if (t[s] < 0 || t[s] >= m) fail_arg("corner index out of range");
        if (t[0] == t[1] || t[1] == t[2] || t[0] == t[2]) fail_arg("degenerate triangle");
        if (orient(P[t[0]], P[t[1]], P[t[2]]) <= 0) fail_arg("triangle not ccw");
        for (int s = 0; s < 3; ++s) {
            int p = t[s], q = t[(s + 1) % 3];
            if (!own.emplace(std::make_pair(p, q), static_cast<int>(S.tail.size())).second)
                fail_arg("directed pair used twice");
            S.tail.push_back(vert[p]);
            S.pos.push_back(P[p]);
            pair_of.emplace_back(p, q);
        }
    }
    for (const auto& kv : own) {
        int p = kv.first.first, q = kv.first.second;
        bool interior = own.count({q, p}) > 0;
        bool side = (q == (p + 1) % m);
        if (interior == side) fail_arg("not a triangulation of the disk by diagonals");
    }
    for (int i = 0; i < m; ++i)
        if (!own.count({i, (i + 1) % m})) fail_arg("side not covered");

    const int nh = S.nh();
    S.twin.assign(nh, -1);
    S.rot.assign(nh, 0);
    for (int h = 0; h < nh; ++h) {
        int p = pair_of[h].first, q = pair_of[h].second;
        auto it = own.find({q, p});
        if (it != own.end()) {
            S.twin[h] = it->second;
            S.rot[h] = 0;
            continue;
        }
        int s = partner[p];
        int t = own.at({s, (s + 1) % m});
        S.twin[h] = t;
        Elem w = P[s] - P[(s + 1) % m];
        Elem v = P[q] - P[p];
        long found = -1;
        for (long r = 0; r < order && found < 0; ++r)
            if (S.wpow_[r] * w == v) found = r;
        if (found < 0) fail_arg("sides " + std::to_string(p) + " and " + std::to_string(s) +
                                " are not related by a power of omega");
        S.rot[h] = found;
    }
    S.check(true);
    S.update_bits();
    return S;
}

Elem Surface::developed_apex(int h) const {
    int t = twin[h];
    return pos[h] + omega_pow(rot[h]) * (pos[prv(t)] - pos[nxt(t)]);
}

void Surface::flip(int h) {
    const int t = twin[h];
    const int TA = h / 3, TB = t / 3;
    if (TA == TB) fail_logic("flip: edge with the same triangle on both sides");
    const int h1 = nxt(h), h2 = prv(h), t1 = nxt(t), t2 = prv(t);
    const long k = rot[h];
    Elem Pi = pos[h], Pj = pos[h1], Pk = pos[h2];
    Elem Pl = developed_apex(h);
    if (orient(Pl, Pj, Pk) <= 0 || orient(Pk, Pi, Pl) <= 0)
        fail_logic("flip: developed quadrilateral is not strictly convex");
    const int i = tail[h], j = tail[h1], kk = tail[h2], l = tail[t2];

    auto shift = [&](int g) -> long { return (g == t || g == t1 || g == t2) ? k : 0; };
    const int sA[3] = {3 * TA, 3 * TA + 1, 3 * TA + 2};
    const int sB[3] = {3 * TB, 3 * TB + 1, 3 * TB + 2};
    // old outer half-edge -> new slot
    const int old_outer[4] = {t1, h2, t2, h1};
    const int new_slot[4] = {sA[0], sA[2], sB[0], sB[1]};
    auto mapped = [&](int g) {
        for (int x = 0; x < 4; ++x)
            if (old_outer[x] == g) return new_slot[x];
        return g;
    };
    int old_tw[4];
    long old_rot[4];
    for (int x = 0; x < 4; ++x) {
        old_tw[x] = twin[old_outer[x]];
        old_rot[x] = rot[old_outer[x]];
    }

    // new triangles, both in the chart of TA
    tail[sA[0]] = i;  pos[sA[0]] = Pi;
    tail[sA[1]] = l;  pos[sA[1]] = Pl;
    tail[sA[2]] = kk; pos[sA[2]] = Pk;
    tail[sB[0]] = l;  pos[sB[0]] = Pl;
    tail[sB[1]] = j;  pos[sB[1]] = Pj;
    tail[sB[2]] = kk; pos[sB[2]] = Pk;

    for (int x = 0; x < 4; ++x) {
        int g = old_outer[x], o = old_tw[x];
        int s = new_slot[x], so = mapped(o);
        long r = mod(old_rot[x] + shift(g) - shift(o), order_);
        twin[s] = so;
        twin[so] = s;
        rot[s] = r;
        rot[so] = mod(-r, order_);
    }
    twin[sA[1]] = sB[2];
    twin[sB[2]] = sA[1];
    rot[sA[1]] = rot[sB[2]] = 0;
    stats.flips++;
}

void Surface::update_bits() {
    long b = 0;
    for (const Elem& z : pos) b = std::max(b, z.bits());
    stats.max_pos_bits = std::max(stats.max_pos_bits, b);
}

void Surface::check(bool sphere) const {
    const int n = nh();
    if (n == 0 || n % 3 != 0) fail_logic("check: number of half-edges");
    if (static_cast<int>(twin.size()) != n || static_cast<int>(rot.size()) != n ||
        static_cast<int>(pos.size()) != n)
        fail_logic("check: array sizes");
    for (int h = 0; h < n; ++h) {
        int t = twin[h];
        if (t < 0 || t >= n || t == h || twin[t] != h) fail_logic("check: twin at " + std::to_string(h));
        if (tail[h] < 0 || tail[h] >= nv_) fail_logic("check: tail range");
        if (tail[t] != tail[nxt(h)]) fail_logic("check: vertex mismatch at " + std::to_string(h));
        if (rot[h] < 0 || rot[h] >= order_ || mod(rot[h] + rot[t], order_) != 0)
            fail_logic("check: rot at " + std::to_string(h));
        if (omega_pow(rot[h]) * (pos[t] - pos[nxt(t)]) != vec(h))
            fail_logic("check: gluing equation at " + std::to_string(h));
    }
    for (int T = 0; T < n / 3; ++T)
        if (orient(pos[3 * T], pos[3 * T + 1], pos[3 * T + 2]) <= 0)
            fail_logic("check: triangle " + std::to_string(T) + " not ccw");
    // each vertex link is one cycle: orbits of h -> twin(prv(h)) (same tail) number nv
    std::vector<char> seen(n, 0);
    int orbits = 0;
    for (int h = 0; h < n; ++h) {
        if (seen[h]) continue;
        ++orbits;
        int g = h;
        do {
            seen[g] = 1;
            g = twin[prv(g)];
        } while (g != h);
    }
    if (orbits != nv_) fail_logic("check: a vertex link is not a single cycle");
    // connected
    std::vector<char> tri_seen(n / 3, 0);
    std::vector<int> st{0};
    tri_seen[0] = 1;
    int cnt = 1;
    while (!st.empty()) {
        int T = st.back();
        st.pop_back();
        for (int s = 0; s < 3; ++s) {
            int U = twin[3 * T + s] / 3;
            if (!tri_seen[U]) {
                tri_seen[U] = 1;
                ++cnt;
                st.push_back(U);
            }
        }
    }
    if (cnt != n / 3) fail_logic("check: not connected");
    if (sphere && nv_ - n / 2 + n / 3 != 2) fail_logic("check: Euler characteristic != 2");
}

}  // namespace alex
