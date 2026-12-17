#include "sxclaw_windows.hpp"
#include <array>
#include <thread>

// Reproduce opposing lock orders in sequence. There is no circular wait here.
// Define REPAIRED to exercise a single order and release buffers before capture.
int main() {
    sxclaw::WindowsProfile profile;
    sxclaw::ThreadProfile trace(profile);
    sxclaw::AllocationLog memory("Document buffers");
    std::mutex catalog, documents;
    auto publish = [&] {
        sxclaw::ThreadProfile::Lock a(trace, catalog, "Catalog");
        sxclaw::ThreadProfile::Lock b(trace, documents, "Documents");
    };
    publish();
#ifdef REPAIRED
    publish();
#else
    {
        sxclaw::ThreadProfile::Lock b(trace, documents, "Documents");
        sxclaw::ThreadProfile::Lock a(trace, catalog, "Catalog");
    }
#endif
    trace.flush(profile);
    constexpr std::size_t bytes = 16384;
    std::array<void*,16> buffers{};
    for (auto& ptr : buffers) {
        std::this_thread::sleep_for(std::chrono::milliseconds(16));
        ptr = memory.allocate(bytes);
    }
    auto release = [&] {
        for (auto ptr : buffers) memory.deallocate(ptr, bytes);
    };
#ifdef REPAIRED
    release();
#endif
    bool saved = !profile.enabled() || memory.snapshot();
#ifndef REPAIRED
    release();
#endif
    return saved ? 0 : 1;
}
