// Minimal test helpers (no external framework).
#pragma once
#include <cstdio>
#include <cstdlib>
#include <stdexcept>

inline int& alex_failures() { static int n = 0; return n; }

#define CHECK(cond)                                                              \
    do {                                                                         \
        if (!(cond)) {                                                           \
            std::fprintf(stderr, "%s:%d: CHECK failed: %s\n", __FILE__, __LINE__, \
                         #cond);                                                 \
            ++alex_failures();                                                   \
        }                                                                        \
    } while (0)

#define CHECK_THROWS(expr, Exc)                                                  \
    do {                                                                         \
        bool thrown_ = false;                                                    \
        try { (void)(expr); } catch (const Exc&) { thrown_ = true; }             \
        if (!thrown_) {                                                          \
            std::fprintf(stderr, "%s:%d: expected %s from: %s\n", __FILE__,       \
                         __LINE__, #Exc, #expr);                                 \
            ++alex_failures();                                                   \
        }                                                                        \
    } while (0)

#define TEST_MAIN_END()                                                          \
    do {                                                                         \
        if (alex_failures()) {                                                   \
            std::fprintf(stderr, "%d check(s) failed\n", alex_failures());        \
            return 1;                                                            \
        }                                                                        \
        std::printf("all checks passed\n");                                      \
        return 0;                                                                \
    } while (0)
