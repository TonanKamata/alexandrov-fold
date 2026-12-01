cmake_minimum_required(VERSION 3.20)
project(alexandrov_cpp CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE RelWithDebInfo)
endif()

find_path(FLINT_INCLUDE_DIR flint/flint.h HINTS /opt/homebrew/include /usr/local/include)
find_library(FLINT_LIBRARY flint HINTS /opt/homebrew/lib /usr/local/lib)
find_path(GMP_INCLUDE_DIR gmp.h HINTS /opt/homebrew/include /usr/local/include)
find_library(GMP_LIBRARY gmp HINTS /opt/homebrew/lib /usr/local/lib)
find_library(MPFR_LIBRARY mpfr HINTS /opt/homebrew/lib /usr/local/lib)
if(NOT FLINT_INCLUDE_DIR OR NOT FLINT_LIBRARY)
  message(FATAL_ERROR "FLINT (>= 3.0) not found")
endif()
if(NOT GMP_INCLUDE_DIR OR NOT GMP_LIBRARY OR NOT MPFR_LIBRARY)
  message(FATAL_ERROR "GMP or MPFR not found")
endif()
find_package(Threads REQUIRED)

add_library(alex src/field.cpp src/surface.cpp src/surf_io.cpp)
target_include_directories(alex PUBLIC include ${FLINT_INCLUDE_DIR} ${GMP_INCLUDE_DIR})
target_link_libraries(alex PUBLIC ${FLINT_LIBRARY} ${MPFR_LIBRARY} ${GMP_LIBRARY} Threads::Threads)
target_compile_options(alex PRIVATE -Wall -Wextra)

enable_testing()
add_executable(test_field tests/test_field.cpp)
target_link_libraries(test_field PRIVATE alex)
add_test(NAME field COMMAND test_field)

add_executable(test_surface tests/test_surface.cpp)
target_link_libraries(test_surface PRIVATE alex)
add_test(NAME surface COMMAND test_surface)

# the certifier: one fragment per module, each adds its sources to `alex` with
# target_sources and its own tests
include(cmake/certifier_bi.cmake)
include(cmake/certifier_certify.cmake)
include(cmake/certifier_flat.cmake)
include(cmake/certifier_driver.cmake)
