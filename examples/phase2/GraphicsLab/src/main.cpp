#define SXCLAW_D3D12
#define SXCLAW_VULKAN
#include "sxclaw_windows.hpp"
#include <dxgi1_4.h>
#include <stdexcept>
#include <iostream>
using Microsoft::WRL::ComPtr;
#define OK(e) do{if(!(e))throw std::runtime_error(#e);}while(0)
#ifdef SXCLAW_RENDERDOC
#include <renderdoc_app.h>
// Optional integration for a developer launching this fixture under RenderDoc.
static RENDERDOC_API_1_6_0* captureApi(){
    auto lib=GetModuleHandleW(L"renderdoc.dll");
    if(!lib)return nullptr;
    auto getApi=reinterpret_cast<pRENDERDOC_GetAPI>(GetProcAddress(lib,"RENDERDOC_GetAPI"));
    RENDERDOC_API_1_6_0* api=nullptr;
    OK(getApi && getApi(eRENDERDOC_API_Version_1_6_0,reinterpret_cast<void**>(&api)));
    return api;
}
static void capture(bool start,void* device){
    if(auto api=captureApi()){
        if(start){api->StartFrameCapture(device,nullptr);OK(api->IsFrameCapturing());}
        else OK(api->EndFrameCapture(device,nullptr));
    }
}
#else
static void capture(bool,void*){}
#endif
static bool replayRequested(){
    char flag[2]={};
    return GetEnvironmentVariableA("SXCLAW_REPLAY",flag,2)==1 && flag[0]=='1';
}
static void direct(sxclaw::WindowsProfile& profile,bool software=false){
    ComPtr<ID3D12Device> dev;
    ComPtr<IDXGIAdapter> adapter;
    if(software){
        ComPtr<IDXGIFactory4> factory;
        OK(SUCCEEDED(CreateDXGIFactory1(IID_PPV_ARGS(&factory))));
        OK(SUCCEEDED(factory->EnumWarpAdapter(IID_PPV_ARGS(&adapter))));
        DXGI_ADAPTER_DESC desc{};
        OK(SUCCEEDED(adapter->GetDesc(&desc)));
        std::wcout<<desc.Description<<std::endl;
    }
    OK(SUCCEEDED(D3D12CreateDevice(adapter.Get(),D3D_FEATURE_LEVEL_11_0,IID_PPV_ARGS(&dev))));
    D3D12_COMMAND_QUEUE_DESC q{};
    q.Type=D3D12_COMMAND_LIST_TYPE_DIRECT;
    ComPtr<ID3D12CommandQueue> queue;
    OK(SUCCEEDED(dev->CreateCommandQueue(&q,IID_PPV_ARGS(&queue))));
    sxclaw::DirectTimer timer;
    OK(timer.init(queue.Get()));
    ComPtr<ID3D12CommandAllocator> alloc;
    OK(SUCCEEDED(dev->CreateCommandAllocator(q.Type,IID_PPV_ARGS(&alloc))));
    ComPtr<ID3D12GraphicsCommandList> cmd;
    OK(SUCCEEDED(dev->CreateCommandList(0,q.Type,alloc.Get(),nullptr,IID_PPV_ARGS(&cmd))));
    ComPtr<ID3D12Fence> fence;
    OK(SUCCEEDED(dev->CreateFence(0,D3D12_FENCE_FLAG_NONE,IID_PPV_ARGS(&fence))));
    D3D12_HEAP_PROPERTIES props{};
    props.Type=D3D12_HEAP_TYPE_DEFAULT;
    props.CreationNodeMask=props.VisibleNodeMask=1;
    D3D12_RESOURCE_DESC image{};
    image.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;
    image.Width=1920;image.Height=1080;image.MipLevels=image.DepthOrArraySize=1;
    image.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
    image.SampleDesc.Count=1;image.Flags=D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET;
    ComPtr<ID3D12Resource> target;
    OK(SUCCEEDED(dev->CreateCommittedResource(&props,D3D12_HEAP_FLAG_NONE,&image,D3D12_RESOURCE_STATE_RENDER_TARGET,
      nullptr,IID_PPV_ARGS(&target))));
    D3D12_DESCRIPTOR_HEAP_DESC spec{};
    spec.Type=D3D12_DESCRIPTOR_HEAP_TYPE_RTV;
    spec.NumDescriptors=1;
    ComPtr<ID3D12DescriptorHeap> descriptors;
    OK(SUCCEEDED(dev->CreateDescriptorHeap(&spec,IID_PPV_ARGS(&descriptors))));
    auto view=descriptors->GetCPUDescriptorHandleForHeapStart();
    dev->CreateRenderTargetView(target.Get(),nullptr,view);
    for(UINT64 n=1;n<=6;n++){
        if(n==2)capture(true,dev.Get());
        if(n!=1){
            OK(SUCCEEDED(alloc->Reset()));
            OK(SUCCEEDED(cmd->Reset(alloc.Get(),nullptr)));
        }
        OK(timer.begin(cmd.Get()));
        OK(!timer.begin(cmd.Get()));
        for(int i=0;i<24;i++){
            float color[]={float(i)/24.f,0.25f,0.8f,1.f};
            cmd->ClearRenderTargetView(view,color,0,nullptr);
        }
        OK(timer.end(cmd.Get()));
        OK(!timer.collect(profile,"premature",fence.Get(),n));
        OK(SUCCEEDED(cmd->Close()));
        ID3D12CommandList* lists[]={cmd.Get()};
        queue->ExecuteCommandLists(1,lists);
        OK(SUCCEEDED(queue->Signal(fence.Get(),n)));
        HANDLE done=CreateEvent(nullptr,FALSE,FALSE,nullptr);
        OK(done && SUCCEEDED(fence->SetEventOnCompletion(n,done)));
        DWORD result=WaitForSingleObject(done,8000);CloseHandle(done);
        OK(result==WAIT_OBJECT_0);
        if(n==2)capture(false,dev.Get());
        OK(timer.collect(profile,"1080p preview",fence.Get(),n));
        OK(!timer.collect(profile,"duplicate",fence.Get(),n));
        if(n==6 && replayRequested()){
            OK(!timer.replay(cmd.Get(),fence.Get(),n));
            for(UINT64 pass=1;pass<=5;pass++){
                OK(timer.replay(cmd.Get(),fence.Get(),n+pass));
                OK(!timer.replay(cmd.Get(),fence.Get(),n+pass+1));
                HANDLE ready=CreateEvent(nullptr,FALSE,FALSE,nullptr);
                OK(ready && SUCCEEDED(fence->SetEventOnCompletion(n+pass,ready)));
                auto state=WaitForSingleObject(ready,8000);CloseHandle(ready);
                OK(state==WAIT_OBJECT_0);
                OK(timer.collect(profile,"Replay 1080p preview",fence.Get(),n+pass));
            }
        }
    }
}

static void vk(sxclaw::WindowsProfile& profile){
    VkInstanceCreateInfo info{};
    info.sType=VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO;
    VkInstance instance{};
    OK(vkCreateInstance(&info,nullptr,&instance)==VK_SUCCESS);
    uint32_t count=0;
    OK(vkEnumeratePhysicalDevices(instance,&count,nullptr)==VK_SUCCESS && count);
    std::vector<VkPhysicalDevice> devices(count);
    OK(vkEnumeratePhysicalDevices(instance,&count,devices.data())==VK_SUCCESS);
    auto gpu=devices.front();
    VkPhysicalDeviceProperties prop{};
    vkGetPhysicalDeviceProperties(gpu,&prop);
    std::cout<<prop.deviceName<<'\n';
    OK(prop.deviceType!=VK_PHYSICAL_DEVICE_TYPE_CPU);
    vkGetPhysicalDeviceQueueFamilyProperties(gpu,&count,nullptr);
    std::vector<VkQueueFamilyProperties> families(count);
    vkGetPhysicalDeviceQueueFamilyProperties(gpu,&count,families.data());
    uint32_t family=0;
    while(family<count && (!(families[family].queueFlags&VK_QUEUE_GRAPHICS_BIT)||!families[family].timestampValidBits))++family;
    OK(family<count);
    float priority=1;
    VkDeviceQueueCreateInfo q{};
    q.sType=VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO;q.queueFamilyIndex=family;q.queueCount=1;q.pQueuePriorities=&priority;
    VkDeviceCreateInfo spec{};
    spec.sType=VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO;spec.queueCreateInfoCount=1;spec.pQueueCreateInfos=&q;
    VkDevice device{};
    OK(vkCreateDevice(gpu,&spec,nullptr,&device)==VK_SUCCESS);
    VkQueue queue{};
    vkGetDeviceQueue(device,family,0,&queue);
    VkCommandPoolCreateInfo poolInfo{};
    poolInfo.sType=VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;poolInfo.queueFamilyIndex=family;
    poolInfo.flags=VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    VkCommandPool pool{};
    OK(vkCreateCommandPool(device,&poolInfo,nullptr,&pool)==VK_SUCCESS);
    VkCommandBufferAllocateInfo a{};
    a.sType=VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;a.commandPool=pool;a.commandBufferCount=1;
    VkCommandBuffer cmd{};
    OK(vkAllocateCommandBuffers(device,&a,&cmd)==VK_SUCCESS);
    VkBufferCreateInfo b{};
    b.sType=VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO;b.size=32*1024*1024;b.usage=VK_BUFFER_USAGE_TRANSFER_DST_BIT;
    VkBuffer buffer{};
    OK(vkCreateBuffer(device,&b,nullptr,&buffer)==VK_SUCCESS);
    VkMemoryRequirements requirements{};
    vkGetBufferMemoryRequirements(device,buffer,&requirements);
    VkMemoryAllocateInfo m{};
    m.sType=VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;m.allocationSize=requirements.size;
    OK(requirements.memoryTypeBits);
    while(!(requirements.memoryTypeBits&(1u<<m.memoryTypeIndex)))++m.memoryTypeIndex;
    VkDeviceMemory mem{};
    OK(vkAllocateMemory(device,&m,nullptr,&mem)==VK_SUCCESS);
    OK(vkBindBufferMemory(device,buffer,mem,0)==VK_SUCCESS);
    VkFenceCreateInfo fenceInfo{};
    fenceInfo.sType=VK_STRUCTURE_TYPE_FENCE_CREATE_INFO;
    VkFence fence{};
    OK(vkCreateFence(device,&fenceInfo,nullptr,&fence)==VK_SUCCESS);
    {
        sxclaw::VulkanTimer timer;
        OK(timer.init(gpu,device,family));
        for(uint32_t n=0;n<6;n++){
#ifdef SXCLAW_RENDERDOC
            if(n==1)capture(true,RENDERDOC_DEVICEPOINTER_FROM_VKINSTANCE(instance));
#endif
            OK(vkResetFences(device,1,&fence)==VK_SUCCESS);
            VkCommandBufferBeginInfo begin{};
            begin.sType=VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
            OK(vkBeginCommandBuffer(cmd,&begin)==VK_SUCCESS);
            OK(timer.begin(cmd));
            vkCmdFillBuffer(cmd,buffer,0,b.size,0xaabbcc00+n);
            OK(timer.end(cmd));
            OK(!timer.collect(profile,"premature",fence));
            OK(vkEndCommandBuffer(cmd)==VK_SUCCESS);
            VkSubmitInfo submit{};
            submit.sType=VK_STRUCTURE_TYPE_SUBMIT_INFO;submit.commandBufferCount=1;submit.pCommandBuffers=&cmd;
            OK(vkQueueSubmit(queue,1,&submit,fence)==VK_SUCCESS);
            OK(vkWaitForFences(device,1,&fence,VK_TRUE,8000000000ULL)==VK_SUCCESS);
#ifdef SXCLAW_RENDERDOC
            if(n==1)capture(false,RENDERDOC_DEVICEPOINTER_FROM_VKINSTANCE(instance));
#endif
            OK(timer.collect(profile,"32 MiB fill",fence));
            OK(!timer.collect(profile,"duplicate",fence));
            if(n==5 && replayRequested()){
                for(int i=0;i<5;i++){
                    OK(timer.replay(cmd,queue,fence));
                    OK(!timer.replay(cmd,queue,fence));
                    OK(vkWaitForFences(device,1,&fence,VK_TRUE,8000000000ULL)==VK_SUCCESS);
                    OK(timer.collect(profile,"Replay 32 MiB fill",fence));
                }
            }
        }
    }
    vkDestroyFence(device,fence,nullptr);vkDestroyCommandPool(device,pool,nullptr);
    vkDestroyBuffer(device,buffer,nullptr);vkFreeMemory(device,mem,nullptr);
    vkDestroyDevice(device,nullptr);vkDestroyInstance(instance,nullptr);
}
int main(int argc,char** argv){
    try {
        sxclaw::WindowsProfile profile;
        if(!profile.enabled()){std::cout<<"Run Profile native scopes to record metrics.\n";return 0;}
        sxclaw::AllocationLog log("Image cache");
        std::pmr::vector<unsigned char> live(&log);
        live.resize(4096);
        {
            std::pmr::vector<int> scratch(&log);
            scratch.resize(4096);
        }
        OK(log.snapshot());
        if(argc==2 && std::string(argv[1])=="d3d12"){direct(profile);return 0;}
        if(argc==2 && std::string(argv[1])=="warp"){direct(profile,true);return 0;}
        if(argc==2 && std::string(argv[1])=="vulkan"){vk(profile);return 0;}
        direct(profile);vk(profile);
        std::cout<<"Completed 6 D3D12 and 6 Vulkan batches\n";
        return 0;
    }catch(const std::exception& error){std::cerr<<error.what()<<'\n';return 1;}
}
