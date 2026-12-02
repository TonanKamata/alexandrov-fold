# The certifier, as a command line tool.
add_executable(certify_surf ${CMAKE_CURRENT_LIST_DIR}/../tools/certify_surf.cpp)
target_link_libraries(certify_surf PRIVATE alex)

# A doubly covered pentagon on which BI returns OK with a multiple edge, so the exact
# certificate throws: with the early detection off (FLAT_FIRST=0) the driver has to go on
# to the flat detection at the end; by default the detection goes first.
set(flat_multi_edge ${CMAKE_CURRENT_LIST_DIR}/../tests/data/flat_multi_edge.surf)
add_test(NAME driver_flat_after_exact_failure COMMAND certify_surf ${flat_multi_edge})
set_tests_properties(driver_flat_after_exact_failure PROPERTIES
  ENVIRONMENT "FLAT_FIRST=0"
  PASS_REGULAR_EXPRESSION "\"status\": \"flat-certified\".*\"exact_error\": \"multiple edge in T\"")
add_test(NAME driver_flat_first COMMAND certify_surf ${flat_multi_edge})
set_tests_properties(driver_flat_first PROPERTIES
  PASS_REGULAR_EXPRESSION "\"planarity\": .*\"status\": \"flat-certified\"")

# A prism whose vertices 0..12 are the bottom face: the Gram basis has to contain a vertex
# beyond the first 13.
add_test(NAME driver_coplanar_first_vertices COMMAND certify_surf
  ${CMAKE_CURRENT_LIST_DIR}/../tests/data/prism_13_1_1.surf)
set_tests_properties(driver_coplanar_first_vertices PROPERTIES
  ENVIRONMENT "BUDGET=10"
  PASS_REGULAR_EXPRESSION "\"status\": \"certified\"")

# The certificates of 148 surfaces (boxes, roofed boxes, surfaces glued
# from pi/k polygons, and nets of the 92 Johnson solids)
# against the stored ones, with the field certificates only and with the interval
# certificates first (the default of the driver): see tests/golden/compare.mjs (Node.js).
find_program(NODE node REQUIRED)
add_test(NAME golden_certificates COMMAND ${NODE}
  ${CMAKE_CURRENT_LIST_DIR}/../tests/golden/compare.mjs $<TARGET_FILE:certify_surf>)
add_test(NAME golden_interval COMMAND ${NODE}
  ${CMAKE_CURRENT_LIST_DIR}/../tests/golden/compare.mjs $<TARGET_FILE:certify_surf> --auto)
set_tests_properties(golden_certificates golden_interval PROPERTIES TIMEOUT 1500)
