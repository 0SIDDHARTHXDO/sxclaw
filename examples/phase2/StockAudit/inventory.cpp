// Integer stock arithmetic. Parse a UTF-8/ASCII numeric ledger without
// transferring the input into managed memory. No exceptions cross the ABI.
#include <charconv>
#include <filesystem>
#include <fstream>
#include <map>
#include <string_view>
#include <utility>
#include <cstdint>

struct Summary {
    std::int64_t rows, locations, units, negative, errorLine;
};

namespace {
bool readInt(std::string_view& line, int& number, bool last = false) {
    const char* end = line.data() + line.size();
    auto [p, error] = std::from_chars(line.data(), end, number);
    if (error != std::errc{}) return false;
    if (last) return p == end;
    if (p == end || *p != ',') return false;
    line.remove_prefix(static_cast<size_t>(p + 1 - line.data()));
    return true;
}
}

extern "C" __declspec(dllexport) int audit(const wchar_t* path, Summary* result) noexcept {
    if (!path || !result) return 1;
    *result = {};
    try {
        std::ifstream input{std::filesystem::path(path)};
        if (!input) return 1;
        char buffer[256];
        result->errorLine = 1;
        if (!input.getline(buffer,sizeof(buffer))) return 2;
        std::string_view header(buffer);
        if (header.starts_with("\xef\xbb\xbf")) header.remove_prefix(3);
        if (header != "warehouse,sku,change") return 2;
        std::map<std::pair<int,int>, std::int64_t> balances;
        while (input.peek() != std::char_traits<char>::eof()) {
            result->errorLine = result->rows + 2;
            if (!input.getline(buffer,sizeof(buffer))) return 2;
            const auto length = static_cast<size_t>(input.gcount()) - (input.eof() ? 0 : 1);
            std::string_view line(buffer, length);
            int warehouse = 0, sku = 0, change = 0;
            if (!readInt(line,warehouse) || !readInt(line,sku) || !readInt(line,change,true)
                || warehouse <= 0 || sku <= 0) return 2;
            if (++result->rows > 10000000) return 3;
            balances[{warehouse,sku}] += change;
            if (balances.size() > 1000000) return 3;
            result->units += change;
        }
        if (input.bad()) return 1;
        result->locations = static_cast<std::int64_t>(balances.size());
        for (const auto& entry : balances) if (entry.second < 0) ++result->negative;
        result->errorLine = 0;
        return 0;
    } catch (...) { return 1; }
}
