cmake_minimum_required(VERSION 3.20)
project(Inventory LANGUAGES CXX)
if(NOT WIN32)
  message(FATAL_ERROR "Use a Windows machine with a Direct3D 11 device.")
endif()
add_executable(Inventory src/main.cpp)
target_compile_features(Inventory PRIVATE cxx_std_20)
target_link_libraries(Inventory PRIVATE d3d11)
add_custom_target(sxclaw_profile
  COMMAND "${CMAKE_COMMAND}" -E env SXCLAW_PROFILE=1 "$<TARGET_FILE:Inventory>"
  DEPENDS Inventory
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" VERBATIM)
