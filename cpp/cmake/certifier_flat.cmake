# Flat (doubly covered polygon) detection and certificates.
target_sources(alex PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/src/flat.cpp)
# No fused multiply-add, so that the floating-point keys that order the shortest-path search of
# the flat detection, and hence the order of that search, do not depend on the compiler.
set_source_files_properties(${CMAKE_CURRENT_SOURCE_DIR}/src/flat.cpp PROPERTIES COMPILE_OPTIONS -ffp-contract=off)

add_executable(test_flat tests/test_flat.cpp)
target_link_libraries(test_flat PRIVATE alex)
target_compile_definitions(test_flat PRIVATE ALEX_SOURCE_DIR="${CMAKE_CURRENT_SOURCE_DIR}/..")
add_test(NAME flat COMMAND test_flat)
