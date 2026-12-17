#define SXCLAW_TRACK_NEW
#include "sxclaw_windows.hpp"
#include <array>
#include <thread>
struct alignas(128) Tile { char pixels[384]; };

int main(){
    if(!sxclaw::beginNewTrace() || sxclaw::beginNewTrace())return 1;
    auto live=new(std::nothrow) char[77777];
    if(!live)return 2;
    {
        std::array<std::thread, 8> threads;
        for(auto& t:threads)t=std::thread([]{
            for(unsigned n=0;n<1024;n++){
                auto tile=new Tile;
                if(reinterpret_cast<uintptr_t>(tile)%128!=0)std::abort();
                tile->pixels[0]=static_cast<char>(n);
                delete tile;
                auto buffer=new(std::nothrow) char[913];
                if(!buffer)std::abort();
                delete[] buffer;
            }
        });
        for(auto& t:threads)t.join();
    }
    if(!sxclaw::endNewTrace() || sxclaw::endNewTrace())return 3;
    delete[] live;
    if(!sxclaw::beginNewTrace())return 4;
    std::vector<int> values(512);
    return sxclaw::endNewTrace()?0:5;
}
