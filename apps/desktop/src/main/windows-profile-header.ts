export const windowsProfileHeader = String.raw`#pragma once
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>
#include <vector>
#include <memory_resource>
#include <mutex>
#include <unordered_map>
#ifdef SXCLAW_D3D12
#include <d3d12.h>
#include <wrl/client.h>
#endif
#ifdef SXCLAW_VULKAN
#include <vulkan/vulkan_core.h>
#endif
#ifdef SXCLAW_D3D11
#include <d3d11.h>
#include <wrl/client.h>
#endif

namespace sxclaw {
// Use on one thread. Snapshot only heaps owned by this program.
class WindowsProfile {
    friend class ThreadProfile;
    struct Reading {
        std::string name;
        std::string tags;
        SYSTEMTIME when;
        double value;
    };
    std::vector<Reading> samples;
    bool active=false, limited=false;
    static std::string label(std::string_view text) {
        std::string out;
        for (unsigned char c : text.substr(0,80))
            out+=c<32 || c>126 || c=='"' || c=='\\' ? '_' : static_cast<char>(c);
        return out;
    }
    bool room(size_t count) {
        if (!active) return false;
        if (samples.size()+count<=10000) return true;
        limited=true;
        return false;
    }
public:
    WindowsProfile() {
        char flag[2]={};
        active=GetEnvironmentVariableA("SXCLAW_PROFILE",flag,2)==1 && flag[0]=='1';
    }
    WindowsProfile(const WindowsProfile&)=delete;
    WindowsProfile& operator=(const WindowsProfile&)=delete;
    bool enabled() const {return active;}
    bool heap(HANDLE handle=GetProcessHeap(),std::string_view name="default") {
        if (!handle || !room(6)) return false;
        PROCESS_HEAP_ENTRY entry{};
        std::uint64_t used=0,blocks=0,smallBytes=0,mediumBytes=0,largeBytes=0,largest=0;
        // No allocation, formatting, logging or callbacks while holding a heap lock.
        if (!HeapLock(handle)) return false;
        while (HeapWalk(handle,&entry)) {
            if ((entry.wFlags & PROCESS_HEAP_ENTRY_BUSY)==0) continue;
            auto bytes=entry.cbData;
            ++blocks;
            used+=bytes;
            if (bytes>largest) largest=bytes;
            if (bytes<1024) smallBytes+=bytes;
            else if (bytes<65536) mediumBytes+=bytes;
            else largeBytes+=bytes;
        }
        const auto end=GetLastError();
        if (!HeapUnlock(handle) || end!=ERROR_NO_MORE_ITEMS) return false;
        SYSTEMTIME now{};
        GetSystemTime(&now);
        const auto tag="heap="+label(name);
        auto add=[&](const char* key,std::uint64_t value){
            samples.push_back({key,tag,now,static_cast<double>(value)});
        };
        add("Heap live bytes",used);
        add("Heap busy blocks",blocks);
        add("Heap largest block (bytes)",largest);
        add("Heap below 1 KiB (bytes)",smallBytes);
        add("Heap 1 to 64 KiB (bytes)",mediumBytes);
        add("Heap 64 KiB and above (bytes)",largeBytes);
        return true;
    }
#ifdef SXCLAW_D3D11
    // Issue the commands exactly once, including when timing is unavailable.
    template<class Draw> bool gpu(ID3D11DeviceContext* context,std::string_view name,Draw draw) {
        using Microsoft::WRL::ComPtr;
        if(!context || !room(1) || context->GetType()!=D3D11_DEVICE_CONTEXT_IMMEDIATE) {
            draw();
            return false;
        }
        ComPtr<ID3D11Device> device;
        context->GetDevice(&device);
        ComPtr<ID3D11Query> frequency,start,end;
        D3D11_QUERY_DESC rate{D3D11_QUERY_TIMESTAMP_DISJOINT,0};
        D3D11_QUERY_DESC tick{D3D11_QUERY_TIMESTAMP,0};
        if(FAILED(device->CreateQuery(&rate,&frequency)) || FAILED(device->CreateQuery(&tick,&start))
            || FAILED(device->CreateQuery(&tick,&end))) {
            draw();
            return false;
        }
        context->Begin(frequency.Get());
        context->End(start.Get());
        try { draw(); }
        catch (...) { context->End(frequency.Get()); throw; }
        context->End(end.Get());
        context->End(frequency.Get());
        context->Flush();
        auto until=std::chrono::steady_clock::now()+std::chrono::seconds(2);
        auto read=[&](ID3D11Query* q,void* data,UINT size){
            for (;;) {
                HRESULT hr=context->GetData(q,data,size,D3D11_ASYNC_GETDATA_DONOTFLUSH);
                if(hr!=S_FALSE) return hr==S_OK;
                if(std::chrono::steady_clock::now()>=until)return false;
                Sleep(1);
            }
        };
        D3D11_QUERY_DATA_TIMESTAMP_DISJOINT freq{};
        UINT64 a=0,b=0;
        if(!read(frequency.Get(),&freq,sizeof(freq)) || freq.Disjoint || !freq.Frequency
            || !read(start.Get(),&a,sizeof(a)) || !read(end.Get(),&b,sizeof(b)) || b<a)return false;
        SYSTEMTIME now{};
        GetSystemTime(&now);
        samples.push_back({"GPU elapsed (ms)","pass="+label(name),now,
            static_cast<double>(b-a)*1000.0/static_cast<double>(freq.Frequency)});
        return true;
    }
#endif
    bool timing(std::string_view api,std::string_view name,double ms){
        if(!room(1)||!(ms>=0 && ms<1e12))return false;
        SYSTEMTIME now{};
        GetSystemTime(&now);
        samples.push_back({label(api)+" GPU elapsed (ms)","pass="+label(name),now,ms});
        return true;
    }
    ~WindowsProfile() noexcept {
        if(samples.empty())return;
        char path[128];
        std::FILE* out=nullptr;
        const auto stamp=static_cast<long long>(std::chrono::steady_clock::now().time_since_epoch().count());
        for(int i=0;i<16 && !out;++i){
            std::snprintf(path,sizeof(path),"native-%lld-%d.counters.json",stamp,i);
#ifdef _MSC_VER
            fopen_s(&out,path,"wbx");
#else
            out=std::fopen(path,"wbx");
#endif
        }
        if(!out){std::fputs("Cannot create native counters file.\n",stderr);return;}
        std::fprintf(out,"{\"Limited\":%s,\"Events\":[",limited?"true":"false");
        bool comma=false;
        for(const auto& s:samples) {
            const auto& t=s.when;
            char value[64];
            std::snprintf(value,sizeof(value),"%.6f",s.value);
            for(char* c=value;*c;++c)if(*c==',')*c='.';
            std::fprintf(out,R"(%s{"timestamp":"%04d-%02d-%02dT%02d:%02d:%02d.%03dZ","provider":"Native Windows","name":"%s","tags":"%s","value":%s})",
                comma?",":"",t.wYear,t.wMonth,t.wDay,t.wHour,t.wMinute,t.wSecond,t.wMilliseconds,
                s.name.c_str(),s.tags.c_str(),value);
            comma=true;
        }
        std::fputs("]}",out);
        const bool failed=std::ferror(out)!=0;
        if(std::fclose(out)!=0 || failed)std::fputs("Native counters write failed.\n",stderr);
        else std::fprintf(stderr,"Native counters: %s\n",path);
    }
};
// Share one recorder. Flush on the owner thread after joining all workers.
// Steady-clock durations are independent of wall clock and include preemption.
class ThreadProfile {
    using Clock=std::chrono::steady_clock;
    struct Interval { DWORD thread; std::string name; const char *kind; double ms; SYSTEMTIME end; };
    std::mutex guard;
    std::vector<Interval> samples;
    // Use recording-local IDs. Raw addresses never enter a counter file.
    std::unordered_map<const std::mutex*,size_t> mutexIds;
    void order(const std::mutex* outer,const std::mutex* inner,std::string_view held,std::string_view requested) noexcept {
        try {
            SYSTEMTIME end{}; GetSystemTime(&end);
            std::lock_guard<std::mutex> lock(guard);
            if(samples.size()>=10000){limited=true;return;}
            const size_t a=mutexIds.emplace(outer,mutexIds.size()+1).first->second;
            const size_t b=mutexIds.emplace(inner,mutexIds.size()+1).first->second;
            // A zero thread marks an order edge rather than a timing sample.
            samples.push_back({0,"from="+std::to_string(a)+", to="+std::to_string(b)+", "+WindowsProfile::label(held)+" -> "+WindowsProfile::label(requested),"Lock order",1.0,end});
        } catch (...) {
            try {std::lock_guard<std::mutex> lock(guard);limited=true;} catch(...) {}
        }
    }
    bool enabled=false,limited=false;
    void record(std::string_view name,const char *kind,Clock::time_point start,Clock::time_point finish) noexcept {
        if(!enabled) return;
        try {
            SYSTEMTIME end{}; GetSystemTime(&end);
            std::lock_guard<std::mutex> lock(guard);
            if(samples.size()>=10000){limited=true;return;}
            samples.push_back({GetCurrentThreadId(),WindowsProfile::label(name),kind,
                std::chrono::duration<double,std::milli>(finish-start).count(),end});
        } catch(...) {
            // Profiling must never throw from a user's scope destructor.
            try {std::lock_guard<std::mutex> lock(guard);limited=true;} catch(...) {}
        }
    }
public:
    explicit ThreadProfile(const WindowsProfile& owner):enabled(owner.active){}
    class Scope {
        ThreadProfile& profile;
        std::string name;
        Clock::time_point start;
    public:
        Scope(ThreadProfile& log,std::string_view label):profile(log),name(label.substr(0,80)),start(Clock::now()){}
        Scope(const Scope&)=delete;
        ~Scope() noexcept {profile.record(name,"Worker scope (ms)",start,Clock::now());}
    };
    // Only link the guard on acquisition. Submit samples after releasing this lock.
    // Keep each guard on its originating thread, as with std::lock_guard.
    class Lock {
        ThreadProfile& profile;
        std::string name;
        Clock::time_point before;
        std::unique_lock<std::mutex> lock;
        Clock::time_point acquired;
        inline static thread_local Lock* top=nullptr;
        Lock* parent=nullptr;
        Lock* child=nullptr;
    public:
        Lock(ThreadProfile& log,std::mutex& mutex,std::string_view label)
            :profile(log),name(label.substr(0,80)),before(Clock::now()),lock(mutex),acquired(Clock::now()){
            if(profile.enabled){
                parent=top;
                if(parent)parent->child=this;
                top=this;
            }
        }
        Lock(const Lock&)=delete;
        ~Lock() noexcept {
            const auto end=Clock::now();
            const auto inner=lock.mutex();
            lock.unlock();
            if(!profile.enabled) return;
            if(child)child->parent=parent;
            else top=parent;
            if(parent)parent->child=child;
            for(auto* p=parent;p;p=p->parent)
                if(&p->profile==&profile)profile.order(p->lock.mutex(),inner,p->name,name);
            profile.record(name,"Lock wait (ms)",before,acquired);
            profile.record(name,"Lock held (ms)",acquired,end);
        }
    };
    void flush(WindowsProfile& owner){
        std::lock_guard<std::mutex> lock(guard);
        for(const auto& row:samples){
            if(!owner.room(1))break;
            owner.samples.push_back({row.kind,row.thread==0?row.name:"thread="+std::to_string(row.thread)+", scope="+row.name,row.end,row.ms});
        }
        owner.limited=owner.limited||limited;
        samples.clear(); mutexIds.clear(); limited=false;
    }
};

// Use one resource per allocation category. Upstream must be thread safe when shared.
class AllocationLog final: public std::pmr::memory_resource {
    using Clock=std::chrono::steady_clock;
    struct Row {size_t bytes;long long allocated;long long freed=-1;};
    std::pmr::memory_resource* upstream;
    std::vector<Row> rows;
    std::unordered_map<void*,size_t> live;
    std::mutex lock;
    std::string name;
    const Clock::time_point start=Clock::now();
    bool enabled=false,limited=false;
    long long now()const{
        return std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now()-start).count();
    }
    void* do_allocate(size_t bytes,size_t alignment) override {
        void* ptr=upstream->allocate(bytes,alignment);
        if(!enabled)return ptr;
        try {
            std::lock_guard<std::mutex> guard(lock);
            if(rows.size()>=30000){limited=true;return ptr;}
            // Roll back the row if allocating the lookup entry fails.
            rows.push_back({bytes,now()});
            try { live.emplace(ptr,rows.size()-1); }
            catch(...) { rows.pop_back(); throw; }
        } catch(...) {
            upstream->deallocate(ptr,bytes,alignment);
            throw;
        }
        return ptr;
    }
    void do_deallocate(void* ptr,size_t bytes,size_t alignment) override {
        if(enabled){
            std::lock_guard<std::mutex> guard(lock);
            auto match=live.find(ptr);
            if(match!=live.end()){
                rows[match->second].freed=now();
                live.erase(match);
            }
        }
        upstream->deallocate(ptr,bytes,alignment);
    }
    bool do_is_equal(const std::pmr::memory_resource& other) const noexcept override {
        return this==&other;
    }
public:
    explicit AllocationLog(std::string_view category,std::pmr::memory_resource* parent=std::pmr::new_delete_resource())
        :upstream(parent?parent:std::pmr::new_delete_resource()){
        char flag[2]={};
        enabled=GetEnvironmentVariableA("SXCLAW_PROFILE",flag,2)==1 && flag[0]=='1';
        if(enabled){
            rows.reserve(30000);
            for(unsigned char c:category.substr(0,80))name+=c<32||c>126||c=='"'||c=='\\'?'_':static_cast<char>(c);
        }
    }
    bool snapshot(){
        if(!enabled)return false;
        std::vector<Row> copy;
        bool truncated=false;
        long long stamp=0;
        {
            std::lock_guard<std::mutex> guard(lock);
            if(rows.empty())return false;
            copy=rows;truncated=limited;stamp=now();
        }
        char path[128];
        std::FILE* out=nullptr;
        for(int i=0;i<16&&!out;i++){
            std::snprintf(path,sizeof(path),"alloc-%lu-%lld-%d.allocations.json",GetCurrentProcessId(),stamp,i);
#ifdef _MSC_VER
            fopen_s(&out,path,"wbx");
#else
            out=std::fopen(path,"wbx");
#endif
        }
        if(!out)return false;
        std::fprintf(out,R"({"name":"%s","limited":%s,"at":%lld,"blocks":[)",name.c_str(),truncated?"true":"false",stamp);
        bool comma=false;
        for(const auto& row:copy){
            std::fprintf(out,"%s[%zu,%lld,%lld]",comma?",":"",row.bytes,row.allocated,row.freed);
            comma=true;
        }
        std::fputs("]}",out);
        const bool bad=std::ferror(out)!=0;
        if(std::fclose(out) || bad)return false;
        std::fprintf(stderr,"Allocation recording: %s\n",path);
        return true;
    }
};

#ifdef SXCLAW_D3D12
// One timer per in-flight range. The caller owns submission and the fence.
class DirectTimer {
    Microsoft::WRL::ComPtr<ID3D12QueryHeap> queries;
    Microsoft::WRL::ComPtr<ID3D12Resource> buffer;
    Microsoft::WRL::ComPtr<ID3D12CommandQueue> queue;
    ID3D12GraphicsCommandList* active=nullptr;
    ID3D12GraphicsCommandList* recorded=nullptr;
    bool pending=false;
public:
    DirectTimer()=default;
    DirectTimer(const DirectTimer&)=delete;
    DirectTimer& operator=(const DirectTimer&)=delete;
    bool init(ID3D12CommandQueue* q){
        if(queue || !q || q->GetDesc().Type!=D3D12_COMMAND_LIST_TYPE_DIRECT)return false;
        Microsoft::WRL::ComPtr<ID3D12Device> device;
        if(FAILED(q->GetDevice(IID_PPV_ARGS(&device))))return false;
        D3D12_QUERY_HEAP_DESC spec{D3D12_QUERY_HEAP_TYPE_TIMESTAMP,2,0};
        if(FAILED(device->CreateQueryHeap(&spec,IID_PPV_ARGS(&queries))))return false;
        D3D12_HEAP_PROPERTIES heap{};
        heap.Type=D3D12_HEAP_TYPE_READBACK;
        heap.CreationNodeMask=heap.VisibleNodeMask=1;
        D3D12_RESOURCE_DESC desc{};
        desc.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;
        desc.Width=16;desc.Height=1;desc.DepthOrArraySize=1;desc.MipLevels=1;
        desc.SampleDesc.Count=1;desc.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
        if(FAILED(device->CreateCommittedResource(&heap,D3D12_HEAP_FLAG_NONE,&desc,
            D3D12_RESOURCE_STATE_COPY_DEST,nullptr,IID_PPV_ARGS(&buffer))))return false;
        queue=q;
        return true;
    }
    bool begin(ID3D12GraphicsCommandList* cmd){
        if(!queue || !cmd || active || pending || cmd->GetType()!=D3D12_COMMAND_LIST_TYPE_DIRECT)return false;
        recorded=nullptr;active=cmd;
        cmd->EndQuery(queries.Get(),D3D12_QUERY_TYPE_TIMESTAMP,0);
        return true;
    }
    bool end(ID3D12GraphicsCommandList* cmd){
        if(!cmd || cmd!=active)return false;
        cmd->EndQuery(queries.Get(),D3D12_QUERY_TYPE_TIMESTAMP,1);
        cmd->ResolveQueryData(queries.Get(),D3D12_QUERY_TYPE_TIMESTAMP,0,2,buffer.Get(),0);
        recorded=cmd;active=nullptr;
        pending=true;
        return true;
    }
    // Resubmit the same closed, completed list. Caller keeps the allocator, list and
    // referenced resources unchanged, owns the fence and waits before collecting.
    bool replay(ID3D12GraphicsCommandList* cmd,ID3D12Fence* fence,UINT64 next){
        if(!queue || pending || active || !cmd || cmd!=recorded || !fence ||
           !next || next==UINT64_MAX || fence->GetCompletedValue()>=next)return false;
        ID3D12CommandList* work[]={cmd};
        queue->ExecuteCommandLists(1,work);
        pending=true;
        return SUCCEEDED(queue->Signal(fence,next));
    }
    bool collect(WindowsProfile& metrics,std::string_view label,ID3D12Fence* fence,UINT64 value){
        if(!pending || !fence || !value)return false;
        UINT64 done=fence->GetCompletedValue();
        if(done==UINT64_MAX || done<value)return false;
        UINT64 frequency=0;
        if(FAILED(queue->GetTimestampFrequency(&frequency))|| !frequency)return false;
        D3D12_RANGE range{0,16},written{0,0};
        void* mapped=nullptr;
        if(FAILED(buffer->Map(0,&range,&mapped)))return false;
        const auto data=static_cast<const UINT64*>(mapped);
        auto a=data[0],b=data[1];
        buffer->Unmap(0,&written);
        pending=false;
        return b>=a && metrics.timing("D3D12",label,double(b-a)*1000.0/double(frequency));
    }
};
#endif

#ifdef SXCLAW_VULKAN
// Destroy before the logical device, after the last submission has completed.
class VulkanTimer {
    VkQueryPool pool=VK_NULL_HANDLE;
    VkDevice device=VK_NULL_HANDLE;
    VkCommandBuffer active=VK_NULL_HANDLE;
    VkCommandBuffer recorded=VK_NULL_HANDLE;
    double period=0;
    uint64_t mask=0;
    bool pending=false;
public:
    VulkanTimer()=default;
    VulkanTimer(const VulkanTimer&)=delete;
    VulkanTimer& operator=(const VulkanTimer&)=delete;
    ~VulkanTimer(){if(pool)vkDestroyQueryPool(device,pool,nullptr);}
    bool init(VkPhysicalDevice physical,VkDevice logical,uint32_t family){
        if(pool || !physical || !logical)return false;
        VkPhysicalDeviceProperties properties{};
        vkGetPhysicalDeviceProperties(physical,&properties);
        uint32_t count=0;
        vkGetPhysicalDeviceQueueFamilyProperties(physical,&count,nullptr);
        if(family>=count)return false;
        std::vector<VkQueueFamilyProperties> queues(count);
        vkGetPhysicalDeviceQueueFamilyProperties(physical,&count,queues.data());
        auto bits=queues[family].timestampValidBits;
        if(!bits || bits>64 || !(queues[family].queueFlags&(VK_QUEUE_GRAPHICS_BIT|VK_QUEUE_COMPUTE_BIT)))return false;
        mask=UINT64_MAX>>(64-bits);
        period=properties.limits.timestampPeriod;
        if(!(period>0))return false;
        VkQueryPoolCreateInfo desc{};
        desc.sType=VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO;
        desc.queryType=VK_QUERY_TYPE_TIMESTAMP;
        desc.queryCount=2;
        VkQueryPool created=VK_NULL_HANDLE;
        if(vkCreateQueryPool(logical,&desc,nullptr,&created)!=VK_SUCCESS)return false;
        pool=created;device=logical;
        return true;
    }
    bool begin(VkCommandBuffer cmd){
        if(!cmd || !pool || active || pending)return false;
        recorded=VK_NULL_HANDLE;active=cmd;
        vkCmdResetQueryPool(cmd,pool,0,2);
        vkCmdWriteTimestamp(cmd,VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT,pool,0);
        return true;
    }
    bool end(VkCommandBuffer cmd){
        if(!cmd || active!=cmd)return false;
        vkCmdWriteTimestamp(cmd,VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT,pool,1);
        recorded=cmd;active=VK_NULL_HANDLE;pending=true;
        return true;
    }
    // Use a reusable primary command buffer, its original queue and a signaled
    // dedicated fence. One-time submissions and external semaphore waits are not supported.
    bool replay(VkCommandBuffer cmd,VkQueue queue,VkFence fence){
        if(pending || active || !cmd || cmd!=recorded || !queue || !fence ||
           vkGetFenceStatus(device,fence)!=VK_SUCCESS)return false;
        VkSubmitInfo batch{};
        batch.sType=VK_STRUCTURE_TYPE_SUBMIT_INFO;
        batch.commandBufferCount=1;
        batch.pCommandBuffers=&cmd;
        if(vkResetFences(device,1,&fence)!=VK_SUCCESS)return false;
        if(vkQueueSubmit(queue,1,&batch,fence)!=VK_SUCCESS){recorded=VK_NULL_HANDLE;return false;}
        pending=true;
        return true;
    }
    bool collect(WindowsProfile& metrics,std::string_view name,VkFence fence){
        if(!pending || !fence || vkGetFenceStatus(device,fence)!=VK_SUCCESS)return false;
        uint64_t ticks[2]={};
        if(vkGetQueryPoolResults(device,pool,0,2,sizeof(ticks),ticks,sizeof(uint64_t),VK_QUERY_RESULT_64_BIT)!=VK_SUCCESS)return false;
        pending=false;
        return metrics.timing("Vulkan",name,double((ticks[1]-ticks[0])&mask)*period/1000000.0);
    }
};
#endif

}

#ifdef SXCLAW_TRACK_NEW
// Define in only one translation unit. Incompatible with another replacement allocator.
#include <new>
#include <cstdlib>
#include <malloc.h>
namespace sxclaw::new_trace {
struct Block {void* address;size_t size;long long start,end;unsigned next;};
constexpr unsigned capacity=30000;
static SRWLOCK lock=SRWLOCK_INIT;
static Block blocks[capacity];
static unsigned buckets[65536],count;
static bool recording,limited;
static LARGE_INTEGER origin,frequency;
static unsigned hash(void* p) noexcept {
    return static_cast<unsigned>(((reinterpret_cast<uintptr_t>(p)>>3)*2654435761u)>>8)&65535u;
}
static long long elapsed() noexcept {
    LARGE_INTEGER now{};
    QueryPerformanceCounter(&now);
    auto ticks=now.QuadPart-origin.QuadPart;
    return ticks/frequency.QuadPart*1000000000LL + ticks%frequency.QuadPart*1000000000LL/frequency.QuadPart;
}
static void* allocate(size_t n,size_t align=0){
    void* ptr;
    for(;;){
        const auto size=n?n:1;
        ptr=align?_aligned_malloc(size,align):std::malloc(size);
        if(ptr)break;
        auto retry=std::get_new_handler();
        if(!retry)throw std::bad_alloc();
        retry();
    }
    AcquireSRWLockExclusive(&lock);
    if(recording){
        if(count==capacity)limited=true;
        else{
            auto& head=buckets[hash(ptr)];
            blocks[count]={ptr,n,elapsed(),-1,head};
            head=++count;
        }
    }
    ReleaseSRWLockExclusive(&lock);
    return ptr;
}
static void release(void* ptr,bool aligned=false) noexcept {
    if(!ptr)return;
    AcquireSRWLockExclusive(&lock);
    if(recording){
        unsigned* link=&buckets[hash(ptr)];
        while(*link){
            auto& row=blocks[*link-1];
            if(row.address==ptr){
                row.end=elapsed();
                *link=row.next;
                row.address=nullptr;
                break;
            }
            link=&row.next;
        }
    }
    ReleaseSRWLockExclusive(&lock);
    if(aligned)_aligned_free(ptr);else std::free(ptr);
}
}
// Begin one measurement interval. No allocation or callbacks inside the lock.
namespace sxclaw {
bool beginNewTrace() noexcept {
    using namespace new_trace;
    char flag[2]={};
    if(GetEnvironmentVariableA("SXCLAW_PROFILE",flag,2)!=1 || flag[0]!='1')return false;
    AcquireSRWLockExclusive(&lock);
    bool ok=!recording && QueryPerformanceFrequency(&frequency) && QueryPerformanceCounter(&origin);
    if(ok){
        ZeroMemory(buckets,sizeof(buckets));
        count=0;limited=false;recording=true;
    }
    ReleaseSRWLockExclusive(&lock);
    return ok;
}
bool endNewTrace() noexcept {
    using namespace new_trace;
    auto copy=static_cast<Block*>(std::malloc(sizeof(blocks)));
    if(!copy)return false;
    AcquireSRWLockExclusive(&lock);
    if(!recording){ReleaseSRWLockExclusive(&lock);std::free(copy);return false;}
    recording=false;
    auto stamp=elapsed();
    const auto used=count;
    const bool truncated=limited;
    CopyMemory(copy,blocks,sizeof(Block)*used);
    ReleaseSRWLockExclusive(&lock);
    char path[128];
    std::FILE* file=nullptr;
    for(int i=0;i<16&&!file;i++){
        std::snprintf(path,sizeof(path),"new-%lu-%lld-%d.allocations.json",GetCurrentProcessId(),stamp,i);
#ifdef _MSC_VER
        fopen_s(&file,path,"wbx");
#else
        file=std::fopen(path,"wbx");
#endif
    }
    if(!file){std::free(copy);return false;}
    std::fprintf(file,"{\"name\":\"C++ new and delete\",\"at\":%lld,\"limited\":%s,\"blocks\":[",stamp,truncated?"true":"false");
    for(unsigned i=0;i<used;i++){
        const auto& r=copy[i];
        std::fprintf(file,"%s[%zu,%lld,%lld]",i?",":"",r.size,r.start,r.end);
    }
    std::free(copy);
    std::fputs("]}",file);
    const bool bad=std::ferror(file)!=0;
    return std::fclose(file)==0 && !bad;
}
}
void* operator new(size_t n){return sxclaw::new_trace::allocate(n);}
void* operator new(size_t n,const std::nothrow_t&) noexcept {
    try{return sxclaw::new_trace::allocate(n);}catch(...){return nullptr;}
}
void operator delete(void* p) noexcept {sxclaw::new_trace::release(p);}
void operator delete(void* p,size_t) noexcept {sxclaw::new_trace::release(p);}
void operator delete(void* p,const std::nothrow_t&) noexcept {sxclaw::new_trace::release(p);}
void* operator new(size_t n,std::align_val_t a){return sxclaw::new_trace::allocate(n,static_cast<size_t>(a));}
void* operator new(size_t n,std::align_val_t a,const std::nothrow_t&) noexcept {
    try{return sxclaw::new_trace::allocate(n,static_cast<size_t>(a));}catch(...){return nullptr;}
}
void operator delete(void* p,std::align_val_t) noexcept {sxclaw::new_trace::release(p,true);}
void operator delete(void* p,size_t,std::align_val_t) noexcept {sxclaw::new_trace::release(p,true);}
void operator delete(void* p,std::align_val_t,const std::nothrow_t&) noexcept {sxclaw::new_trace::release(p,true);}
void* operator new[](size_t n){return sxclaw::new_trace::allocate(n);}
void* operator new[](size_t n,const std::nothrow_t&) noexcept {
    try{return sxclaw::new_trace::allocate(n);}catch(...){return nullptr;}
}
void operator delete[](void* p) noexcept {sxclaw::new_trace::release(p);}
void operator delete[](void* p,size_t) noexcept {sxclaw::new_trace::release(p);}
void operator delete[](void* p,const std::nothrow_t&) noexcept {sxclaw::new_trace::release(p);}
void* operator new[](size_t n,std::align_val_t a){return sxclaw::new_trace::allocate(n,static_cast<size_t>(a));}
void* operator new[](size_t n,std::align_val_t a,const std::nothrow_t&) noexcept {
    try{return sxclaw::new_trace::allocate(n,static_cast<size_t>(a));}catch(...){return nullptr;}
}
void operator delete[](void* p,std::align_val_t) noexcept {sxclaw::new_trace::release(p,true);}
void operator delete[](void* p,size_t,std::align_val_t) noexcept {sxclaw::new_trace::release(p,true);}
void operator delete[](void* p,std::align_val_t,const std::nothrow_t&) noexcept {sxclaw::new_trace::release(p,true);}
#endif
#endif
`
