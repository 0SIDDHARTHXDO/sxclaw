# Stock Audit

This sample uses a .NET 10 WinForms application with a C++20 inventory library.
Build on x64 Windows with Visual Studio 2022 desktop C++ tools, the .NET SDK and CMake.

Open this folder in SXCLAW. Configure and build CMake first to produce the native DLL.
Build the matching configuration of StockAudit.csproj, then run it to choose a CSV file.
The application has a CLI mode when given one file path. The inventory code runs locally.

```powershell
cmake -S . -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Debug
dotnet build StockAudit.csproj -c Debug
.\bin\Debug\net10.0-windows\StockAudit.exe .\sample.csv
```

## Input

Use the exact header in sample.csv. Each line contains three unquoted integers separated by commas.
Warehouse IDs and SKUs start at 1. Changes are signed integers. The native reader limits the number
of records to 10 million, the number of warehouse/SKU pairs to 1 million and the line buffer to 256 bytes.
It reports the first rejected record. The totals include positions whose final balance is zero.

## Validation

Run `python verify.py ..\StockAudit-check` with a destination that does not exist.
The script builds Debug and Release, generates a million movements and independently computes
balances in Python. It checks invalid input, no trailing newline and a missing file.
The output folder includes the Windows executable, its native DLL, symbols and the CSV.
For mixed debugging select StockAudit.csproj, Debug, Mixed C# + C++ and add the CSV path as
a single argument. Place breakpoints in Program.Check and audit in inventory.cpp.
