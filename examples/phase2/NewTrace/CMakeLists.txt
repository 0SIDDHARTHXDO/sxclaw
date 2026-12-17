cmake_minimum_required(VERSION 3.20)
project(NewTrace LANGUAGES CXX)
add_executable(NewTrace main.cpp)
target_compile_features(NewTrace PRIVATE cxx_std_20)
target_include_directories(NewTrace PRIVATE ../GraphicsLab/src)
add_custom_target(sxclaw_profile
    COMMAND "${CMAKE_COMMAND}" -E env SXCLAW_PROFILE=1 "$<TARGET_FILE:NewTrace>"
    DEPENDS NewTrace
    WORKING_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}" VERBATIM)
