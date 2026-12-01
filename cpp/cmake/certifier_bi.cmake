# The Bobenko-Izmestiev deformation, solved numerically (it only proposes a candidate); no fused
# multiply-add, so that the double-precision results depend less on the compiler.
target_sources(alex PRIVATE ${CMAKE_CURRENT_LIST_DIR}/../src/bi.cpp ${CMAKE_CURRENT_LIST_DIR}/../src/bi_hp.cpp)
set_source_files_properties(${CMAKE_CURRENT_LIST_DIR}/../src/bi.cpp ${CMAKE_CURRENT_LIST_DIR}/../src/bi_hp.cpp
  PROPERTIES COMPILE_OPTIONS "-ffp-contract=off")

add_executable(test_bi ${CMAKE_CURRENT_LIST_DIR}/../tests/test_bi.cpp)
target_link_libraries(test_bi PRIVATE alex)
add_test(NAME bi COMMAND test_bi ${CMAKE_CURRENT_LIST_DIR}/../tests/golden/surf/box_1x1x1.surf)
