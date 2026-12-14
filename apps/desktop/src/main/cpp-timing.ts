// Header emitted with new CMake projects. A trace is opt-in and does not
// require a system-wide profiler or installation of a debugging driver.
export const timingHeader = String.raw`#pragma once
#if defined(_MSC_VER)
#pragma warning(push)
#pragma warning(disable: 4996)
#endif
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>
#include <string_view>
#include <vector>

namespace sxclaw {
class Trace {
    using Clock = std::chrono::steady_clock;
    struct Event { char type; int frame; long long at; };
    std::vector<Event> events;
    std::map<std::string,int> ids;
    std::vector<std::string> labels;
    Clock::time_point start = Clock::now();
    bool enabled = false;
    int depth = 0;
    bool truncated = false;
    long long now() const {
        return std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now()-start).count();
    }
    static std::string escape(std::string_view label) {
        std::string out;
        for (unsigned char c : label.substr(0,160)) {
            if(c=='"' || c=='\\') out+='\\';
            out+=c<32 || c>126 ? '?' : static_cast<char>(c);
        }
        return out;
    }
public:
    Trace() {
        const char* flag = std::getenv("SXCLAW_PROFILE");
        enabled = flag && std::string_view(flag)=="1";
        if(enabled) events.reserve(40000);
    }
    Trace(const Trace&)=delete;
    Trace& operator=(const Trace&)=delete;
    // Create one Trace per thread. Scope objects must nest in stack order.
    class Scope {
        Trace& trace;
        int frame = -1;
    public:
        Scope(Trace& t, std::string_view name):trace(t) {
            if (!t.enabled) return;
            if (t.events.size()+t.depth+2>40000 || t.labels.size()>=1024) {
                t.truncated=true;
                return;
            }
            auto key=escape(name);
            auto entry=t.ids.emplace(key,static_cast<int>(t.labels.size()));
            if(entry.second)t.labels.push_back(key);
            frame=entry.first->second;
            ++t.depth;
            t.events.push_back({'O',frame,t.now()});
        }
        Scope(const Scope&)=delete;
        Scope& operator=(const Scope&)=delete;
        ~Scope() {
            if (frame<0) return;
            trace.events.push_back({'C',frame,trace.now()});
            --trace.depth;
        }
    };
    ~Trace() noexcept {
        if(!enabled || events.empty() || depth)return;
        char file[128];
        auto stamp=static_cast<long long>(Clock::now().time_since_epoch().count());
        std::FILE* out=nullptr;
        for (int i=0;i<16 && !out;i++) {
            std::snprintf(file,sizeof(file),"native-%lld-%d.speedscope.json",stamp,i);
            out=std::fopen(file,"wbx");
        }
        if (!out) { std::fputs("Cannot create native profile. Check folder permissions.\n",stderr); return; }
        std::fputs(R"({"shared":{"frames":[)",out);
        bool comma=false;
        for(const auto& name:labels){
            std::fprintf(out,R"(%s{"name":"%s"})",comma?",":"",name.c_str());
            comma=true;
        }
        std::fprintf(out,R"(]},"profiles":[{"type":"evented","name":"Native scopes%s","unit":"nanoseconds","startValue":0,"endValue":%lld,"events":[)",truncated?" (limited)":"",events.back().at);
        comma=false;
        for(const auto& e:events) {
            std::fprintf(out,R"(%s{"type":"%c","frame":%d,"at":%lld})",comma?",":"",e.type,e.frame,e.at);
            comma=true;
        }
        std::fputs("]}]}",out);
        bool failed=std::ferror(out)!=0;
        if (std::fclose(out)!=0 || failed) std::fputs("Native trace write failed.\n",stderr);
        else std::fprintf(stderr,"Native trace: %s\n",file);
    }
};
}
#if defined(_MSC_VER)
#pragma warning(pop)
#endif
`
