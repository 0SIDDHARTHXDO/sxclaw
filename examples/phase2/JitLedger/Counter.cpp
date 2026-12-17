extern "C" __declspec(dllexport) long long Add(long long credits, long long debits) {
    long long total = credits - debits;
    return total;
}
