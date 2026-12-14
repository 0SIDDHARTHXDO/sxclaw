// Produce an isolated, reproducible native + managed workload. No existing folder is reused.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
const root=resolve(process.argv[2])
mkdirSync(root)
const write=(file,body)=>writeFileSync(join(root,file),body,{flag:'wx'})
const ids=Array.from({length:64},(_,i)=>i+1)
const lines=(fn)=>ids.map(fn).join('\n')
const policy=i=>`
    int rate = units >= ${40+i} ? ${200+i*10} : ${100+i};
    long gross = units * (price + ${i*2});
    long net = gross - (gross * rate / 10000);
    return net + (net * ${300+5*i} / 10000) + (units < 5 ? 499 : 0);`
mkdirSync(join(root,'native'))
mkdirSync(join(root,'rules'))
for(const i of ids){
  write('native/rule'+i+'.cpp', 'long long quote'+i+'(int units, int price) {' + policy(i).replaceAll('long ','long long ')+'\n}\n')
  mkdirSync(join(root,'rules','region'+i))
  write('rules/region'+i+'/Region'+i+'.csproj','<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>')
  write('rules/region'+i+'/Rate.cs', 'public static class Region'+i+' { public static long Quote(int units, int price) {'+policy(i)+'\n}}\n')
}
write('native/Quotes.h',lines(i=>'long long quote'+i+'(int, int);')+'\n')
write('Quotes.cpp', `#include "native/Quotes.h"
extern "C" __declspec(dllexport) long long Quote(int region, int units, int price) {
    long long subtotal = 0;
    switch (region) {
${lines(i=>'    case '+i+': subtotal = quote'+i+'(units, price); break;')}
    default: return -1;
    }
    long long total = subtotal + 25;
    return total;
}
`)
let sum=0
for(let n=0;n<100000;n++){
  const i=n%64+1, q=n%137+1, p=n%2999+120
  const gross=q*(p+i*2), rate=q>=40+i ? 200+i*10 : 100+i
  const net=gross-Math.floor(gross*rate/10000)
  sum+=net+Math.floor(net*(300+5*i)/10000)+(q<5?499:0)+25
}
write('native/verify.cpp',`#include <iostream>
extern "C" __declspec(dllimport) long long Quote(int,int,int);
int main(){
  long long sum=0;
  for(int n=0;n<100000;n++) sum+=Quote(n%64+1,n%137+1,n%2999+120);
  std::cout << sum << std::endl;
  return sum==${sum}LL && Quote(-1,1,1)==-1 ? 0 : 1;
}`)
write('CMakeLists.txt',`cmake_minimum_required(VERSION 3.23)
project(OrderLedger LANGUAGES CXX)
add_library(Quotes SHARED Quotes.cpp
${lines(i=>'  native/rule'+i+'.cpp')}
)
add_executable(validate native/verify.cpp)
target_link_libraries(validate PRIVATE Quotes)
enable_testing()
add_test(NAME check_all_regions COMMAND validate)
`)
write('Orders.csproj',`<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
    <PlatformTarget>x64</PlatformTarget><UseAppHost>true</UseAppHost>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="Program.cs"/>
    <None Include="build/Debug/Quotes.dll" Link="Quotes.dll" CopyToOutputDirectory="PreserveNewest"/>
    <None Include="build/Debug/Quotes.pdb" Link="Quotes.pdb" CopyToOutputDirectory="PreserveNewest"/>
${lines(i=>'    <ProjectReference Include="rules/region'+i+'/Region'+i+'.csproj"/>')}
  </ItemGroup>
</Project>`)
write('Program.cs',`using System;
using System.Runtime.InteropServices;
using System.Runtime.CompilerServices;
using System.Diagnostics;
class Orders {
    [DllImport("Quotes.dll")] static extern long Quote(int region, int units, int price);
    static int Main(string[] args) {
        int region = 2;
        long first = Quote(1, 1, 120);
        long second = Quote(region, 2, 121);
        Console.WriteLine("Quotes "+first+" "+second);
        Console.WriteLine("Args "+System.Text.Json.JsonSerializer.Serialize(args));
        if(args.Length>0) return 0;
        var clock = Stopwatch.StartNew();
        int batches=0;
        do {
            long sum=CalculateTotals();
            if(sum!=${sum}L) throw new Exception("Unexpected total");
            batches++;
        } while(clock.ElapsedMilliseconds < 2200);
        Console.WriteLine("Verified "+batches+" batches of 100000 orders at ${sum}");
        return 0;
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static long CalculateTotals(){
        long sum=0;
        for(int n=0;n<100000;n++){
            int region=n%64+1, units=n%137+1, price=n%2999+120;
            long amount=Quote(region,units,price);
            if(amount!=Managed(region, units, price)+25) throw new Exception("Native mismatch "+n);
            sum+=amount;
        }
        return sum;
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static long Managed(int region,int units,int price) => region switch {
${lines(i=>'        '+i+' => Region'+i+'.Quote(units,price),')}
        _ => throw new ArgumentException()
    };
}
`)
const run=(tool,...args)=>execFileSync(tool,args,{cwd:root, windowsHide:true,stdio:'inherit',timeout:600000,env:{...process.env,MSBUILDDISABLENODEREUSE:'1',DOTNET_PROCESSOR_COUNT:'4'}})
run('cmake','-S','.','-B','build','-G','Visual Studio 17 2022','-A','x64')
run('cmake','--build','build','--parallel','4','--config','Debug')
run('ctest','--test-dir','build','-C','Debug','--output-on-failure')
run('dotnet','build','Orders.csproj','--disable-build-servers','-p:NuGetAudit=false','-m:4')
run(join(root,'bin','Debug','net10.0','Orders.exe'))
