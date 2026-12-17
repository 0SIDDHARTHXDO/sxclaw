using System;
using System.Runtime.InteropServices;
class Ledger {
    [DllImport("Prices.dll")]
    static extern int Price(int quantity, int cents);
    static int Main(string[] args) {
        int value = Price(7, 150);
        Console.WriteLine(value);
        return value == 1050 ? 0 : 1;
    }
}
