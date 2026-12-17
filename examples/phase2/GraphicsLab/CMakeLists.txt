cmake_minimum_required(VERSION 3.20)
project(Captures LANGUAGES CXX)
add_executable(Captures src/main.cpp)
target_compile_features(Captures PRIVATE cxx_std_20)
target_link_libraries(Captures PRIVATE dxgi)
if(DEFINED RENDERDOC_INCLUDE)
  target_include_directories(Captures PRIVATE "${RENDERDOC_INCLUDE}")
  target_compile_definitions(Captures PRIVATE SXCLAW_RENDERDOC)
endif()
if(DEFINED VULKAN_INCLUDE AND MSVC)
  add_custom_command(OUTPUT "${CMAKE_CURRENT_BINARY_DIR}/vulkan-1.lib"
    COMMAND "${CMAKE_AR}" /nologo /machine:x64 "/def:${CMAKE_CURRENT_SOURCE_DIR}/loader.def" "/out:${CMAKE_CURRENT_BINARY_DIR}/vulkan-1.lib"
    DEPENDS loader.def VERBATIM)
  target_sources(Captures PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/vulkan-1.lib")
  target_include_directories(Captures PRIVATE "${VULKAN_INCLUDE}")
  target_link_libraries(Captures PRIVATE d3d12 "${CMAKE_CURRENT_BINARY_DIR}/vulkan-1.lib")
else()
  find_package(Vulkan REQUIRED)
  target_link_libraries(Captures PRIVATE d3d12 Vulkan::Vulkan)
endif()
add_custom_target(sxclaw_profile
  COMMAND "${CMAKE_COMMAND}" -E env SXCLAW_PROFILE=1 "$<TARGET_FILE:Captures>"
  DEPENDS Captures
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" VERBATIM)

add_custom_target(sxclaw_replay
  COMMAND "${CMAKE_COMMAND}" -E env SXCLAW_PROFILE=1 SXCLAW_REPLAY=1 "$<TARGET_FILE:Captures>"
  DEPENDS Captures
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" VERBATIM)
