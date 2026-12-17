cmake_minimum_required(VERSION 3.20)
project(AllocationStress LANGUAGES CXX)
add_executable(AllocationStress main.cpp)
target_compile_features(AllocationStress PRIVATE cxx_std_20)
target_include_directories(AllocationStress PRIVATE ../GraphicsLab/src)
add_custom_target(sxclaw_profile
    COMMAND "${CMAKE_COMMAND}" -E env SXCLAW_PROFILE=1 "$<TARGET_FILE:AllocationStress>"
    DEPENDS AllocationStress
    WORKING_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}" VERBATIM)
