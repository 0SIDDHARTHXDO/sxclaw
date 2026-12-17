"""Generate a self-contained Windows x64 order pricing lab. Use an empty destination."""
from pathlib import Path
from sys import argv
import json

root = Path(argv[1]).resolve()
root.mkdir(parents=True, exist_ok=False)

def put(name, text):
    target = root / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")

put("sxclaw.build.json", json.dumps({"version": 1, "steps": [
    {"tool": "rust", "folder": "discount"},
    {"tool": "cpp", "folder": "freight"},
    {"tool": "dotnet", "folder": "orders"},
    {"tool": "python", "folder": "audit"}
]}, indent=2))
put("discount/Cargo.toml", '[package]\nname = "discount"\nversion = "1.0.0"\nedition = "2021"\n[lib]\ncrate-type = ["cdylib"]\n')
put("freight/CMakeLists.txt", """cmake_minimum_required(VERSION 3.20)
project(freight LANGUAGES CXX)
file(GLOB zones CONFIGURE_DEPENDS "zones/*.cpp")
add_library(freight SHARED freight.cpp ${zones})
set_target_properties(freight PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/$<CONFIG>")
""")
put("orders/NuGet.Config", '<configuration><packageSources><clear/></packageSources></configuration>')
put("orders/Orders.csproj", """<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
  </PropertyGroup>
  <ItemGroup>
    <None Include="../freight/build/Debug/freight.dll" Link="freight.dll" CopyToOutputDirectory="PreserveNewest" />
    <None Include="../discount/target/debug/discount.dll" Link="discount.dll" CopyToOutputDirectory="PreserveNewest" />
  </ItemGroup>
</Project>
""")
put("orders/Program.cs", """using System.Runtime.InteropServices;
long total = Orders.All.Sum(order => (long)order.Price - Native.Discount(order.Region,order.Price) + Native.Freight(order.Region,order.Weight));
do {
    string result = $"{Environment.ProcessId} {total + Pricing.Adjustment()}";
    Console.WriteLine(result);
    if (Environment.GetEnvironmentVariable("DOTNET_WATCH") != "1") break;
    File.WriteAllText("quote.txt",result);
    Thread.Sleep(350);
} while (true);
static class Native {
    [DllImport("discount", EntryPoint = "discount")] public static extern int Discount(int id,int price);
    [DllImport("freight", EntryPoint = "freight")] public static extern int Freight(int id,int weight);
}
""")
put("orders/Pricing.cs", "static class Pricing { public static int Adjustment() => 0; }\n")
put("audit/pyproject.toml", '[project]\nname="quote-audit"\nversion="1.0.0"\n')
put("audit/main.py", """from pathlib import Path
import subprocess
root = Path(__file__).resolve().parents[1]
output = subprocess.check_output([root / 'orders/bin/Debug/net10.0/Orders.exe'],text=True)
total = int(output.split()[1])
expected = sum(10000+i - (10000+i)*(i%100%11)//100 + (i%100+1)*(1+i%17) for i in range(200))
if total != expected:
    raise ValueError((total,expected))
print("Verified 200 orders across 100 regions",total)
""")
rust, cpp, orders = [], [], []
for i in range(100):
    put(f"discount/src/r{i}.rs", f"pub fn discount(p:i32)->i32 {{ p * {i%11} / 100 }}\n")
    put(f"freight/zones/z{i}.cpp", f"int z{i}(int weight) {{ return weight * {i+1}; }}\n")
    rust.append(f"mod r{i};\n")
    cpp.append(f"int z{i}(int);\n")
for i in range(200):
    put(f"orders/data/Order{i}.cs",f"static class Order{i} {{ public static Order Value => new({i%100},{10000+i},{1+i%17}); }}\n")
    orders.append(f"Order{i}.Value")
put("orders/Orders.cs", "record Order(int Region,int Price,int Weight);\nstatic class Orders { public static Order[] All = [" + ",".join(orders) + "]; }\n")
put("discount/src/lib.rs","".join(rust) + '#[no_mangle]\npub extern "C" fn discount(id:i32,p:i32)->i32 { match id {\n' +
    "".join(f"{i} => r{i}::discount(p),\n" for i in range(100)) + "_ => 0 } }\n")
put("freight/freight.cpp","".join(cpp) + 'extern "C" __declspec(dllexport) int freight(int id,int w) { switch(id) {\n' +
    "".join(f"case {i}: return z{i}(w);\n" for i in range(100)) + "default: return 0; } }\n")
