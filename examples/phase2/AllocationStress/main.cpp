#include "sxclaw_windows.hpp"
#include <thread>
#include <array>
#include <iostream>

int main() {
    sxclaw::AllocationLog storage("Eight worker threads");
    std::array<std::thread,8> workers;
    // Keep one allocation live across the entire workload and release it afterward.
    auto* shared = storage.allocate(65536, 64);
    for (auto& worker : workers) {
        worker = std::thread([&storage] {
            for (int i=0; i<4096; ++i) {
                void* ptr = storage.allocate(128, 32);
                storage.deallocate(ptr, 128, 32);
            }
        });
    }
    for (auto& worker : workers) worker.join();
    const bool first = storage.snapshot();
    storage.deallocate(shared, 65536, 64);
    const bool last = storage.snapshot();
    if (!first || !last) {
        std::cerr << "Enable SXCLAW_PROFILE=1 and run in a writable directory.\n";
        return 1;
    }
    return 0;
}
