# Exact certificates: recognition of the number field of the coordinates (LLL) and the
# certificate by exact computation in that field.
target_sources(alex PRIVATE ${CMAKE_CURRENT_LIST_DIR}/../src/recognize.cpp
                            ${CMAKE_CURRENT_LIST_DIR}/../src/certify.cpp)

add_executable(test_certify ${CMAKE_CURRENT_LIST_DIR}/../tests/test_certify.cpp)
target_link_libraries(test_certify PRIVATE alex)
add_test(NAME certify COMMAND test_certify
         ${CMAKE_CURRENT_LIST_DIR}/../tests/golden/surf/triangle_12_1.surf
         ${CMAKE_CURRENT_LIST_DIR}/../tests/golden/surf/Square_Pyramid.surf)
