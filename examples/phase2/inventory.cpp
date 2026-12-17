#define SXCLAW_D3D11
#include "sxclaw_windows.hpp"
#include <cstdio>
#include <thread>
#include <array>
#include <atomic>
#include <vector>


// Simulate a parallel inventory consolidation, measure contention on publication,
// then exercise an offscreen frame transfer on a real Direct3D device.
bool consolidate(sxclaw::WindowsProfile& metrics) {
    sxclaw::ThreadProfile timing(metrics);
    sxclaw::AllocationLog blocks("Batch buffers");
    std::array<std::thread,16> pool;
    std::mutex gate;
    long long checksum = 0;
    std::atomic<bool> start{false};
    std::atomic<int> ready{0};
    for (int worker=0; worker<16; ++worker) {
        pool[worker] = std::thread([&,worker] {
            ++ready;
            while (!start.load()) std::this_thread::yield();
            for(int batch=0;batch<48;++batch){
                sxclaw::ThreadProfile::Scope scope(timing,"Inventory");
                long long local = 0;
                for(int chunk=0;chunk<16;++chunk) {
                    std::pmr::vector<int> values(&blocks);
                    values.resize(512);
                    for (int i=0;i<512;i++) {
                        const int index = (((worker*48+batch)*16+chunk)*512+i);
                        values[i]=index%101+1;
                    }
                    for(int value:values)local += value;
                }
                sxclaw::ThreadProfile::Lock locked(timing,gate,"Inventory");
                checksum += local;
            }
        });
    }
    while(ready.load()!=16)std::this_thread::yield();
    start=true;
    for(auto& worker:pool) worker.join();
    timing.flush(metrics);
    std::pmr::vector<int> retained(&blocks);
    retained.resize(2048);
    constexpr long long items=16*48*16*512;
    constexpr long long expected=items/101*5151+items%101*(items%101+1)/2;
    std::printf("Records %lld, inventory checksum %lld\n",items,checksum);
    return checksum==expected && (!metrics.enabled() || blocks.snapshot());
}

int main(){
    using Microsoft::WRL::ComPtr;
    sxclaw::WindowsProfile recording;
    if(!consolidate(recording))return 9;
    if(!recording.enabled())return 0;
    HANDLE h=HeapCreate(0,0,0);
    if(!h || !recording.heap(h,"ledger"))return 2;
    void* memory=HeapAlloc(h,HEAP_ZERO_MEMORY,262144);
    if(!memory || !recording.heap(h,"ledger"))return 3;
    if(!HeapFree(h,0,memory) || !recording.heap(h,"ledger"))return 4;
    HeapDestroy(h);
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> ctx;
    if(FAILED(D3D11CreateDevice(nullptr,D3D_DRIVER_TYPE_HARDWARE,nullptr,0,nullptr,0,
       D3D11_SDK_VERSION,&device,nullptr,&ctx)))return 5;
    D3D11_TEXTURE2D_DESC spec{};
    spec.Width=1920; spec.Height=1080; spec.ArraySize=1; spec.MipLevels=1;
    spec.SampleDesc.Count=1; spec.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
    spec.BindFlags=D3D11_BIND_RENDER_TARGET;
    ComPtr<ID3D11Texture2D> image,copy;
    ComPtr<ID3D11RenderTargetView> view;
    if(FAILED(device->CreateTexture2D(&spec,nullptr,&image)) ||
       FAILED(device->CreateTexture2D(&spec,nullptr,&copy)) ||
       FAILED(device->CreateRenderTargetView(image.Get(),nullptr,&view)))return 6;
    int submissions=0;
    for(int frame=0;frame<120;++frame){
        if(!recording.gpu(ctx.Get(),"1080p clear + copy",[&]{
            ++submissions;
            for(int i=0;i<4;++i){
                const float rgba[]={i/16.f,frame/120.f,0.75f,1.f};
                ctx->ClearRenderTargetView(view.Get(),rgba);
                ctx->CopyResource(copy.Get(),image.Get());
            }
        }))return 7;
    }
    return submissions==120?0:8;
}
