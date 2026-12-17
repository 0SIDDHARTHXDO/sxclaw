extern "C" __declspec(dllexport) int Price(int quantity,int cents) {
    int sum=quantity*cents;
    return sum;
}
